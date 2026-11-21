import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { TEST_CRON_SECRET } from '../../playwright.config'
import { createMessage } from '../../app/lib/rsvp/token'
import { manageToken } from '../../app/lib/booking-tokens'
import {
  BASE_URL, captureAction, cookieOf, createAccount, createBooking, createEventRecord, prisma, readForm, replayAction, submitForm, tablesLayout,
  uniqueEmail, uniqueIp, verifyLinkOf, withField
} from './helpers'
import { waitForMail } from './mail-server'
import { registerGuest, TEST_RSVP_SECRET, type TestGuest } from './rsvp-server'

// Sicherheitsprüfung November 2026 (docs/AUDIT-2026-11.md): Rechte, Abläufe und Routen gegen die laufende
// Testinstanz. Kennung des Funds im Titel. Jeder Test beginnt mit einer Gegenprobe (der erlaubte Fall geht
// durch) und scheitert erst an der Zeile, die den Fund zeigt. Mit der Behebung werden die Tests grün und
// bleiben als Regressionstests.

const SEATING_ORIGIN = new URL(BASE_URL).origin

async function openEvent(capacities = [8, 4, 6], options: { minFillRatio?: number } = {}) {
  const owner = await createAccount('CREATOR')
  return createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout(capacities), minFillRatio: options.minFillRatio })
}

type Reservation = { email: string; name?: string; partySize?: number; phone?: string; note?: string }

async function fillReservation(page: Page, table: string, data: Reservation) {
  await page.getByRole('button', { name: `${table} buchen` }).click()
  await page.getByLabel('Name').fill(data.name ?? 'Erika Muster')
  await page.getByLabel('E-Mail').fill(data.email)
  if (data.phone) await page.getByLabel('Telefon (optional)').fill(data.phone)
  await page.getByLabel('Personen', { exact: true }).fill(String(data.partySize ?? 4))
  await page.getByLabel('Personen (zur Kontrolle wiederholen)').fill(String(data.partySize ?? 4))
  if (data.note) await page.getByLabel('Anmerkung (optional)').fill(data.note)
  await page.getByLabel(/Datenschutzhinweis/).check()
}

/** Reserviert über die öffentliche Seite, bis die Seite „… ist bis … reserviert“ meldet. */
async function reserveViaUi(page: Page, slug: string, table: string, data: Reservation) {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp() })
  await page.goto(`/${slug}`)
  await fillReservation(page, table, data)
  await page.getByRole('button', { name: 'Tisch reservieren' }).click()
  await expect(page.getByText(`${table} ist bis`)).toBeVisible()
}

/** Was die öffentliche Seite zu einem Tisch sagt (Zeile der Tischliste). */
async function publicRow(page: Page, slug: string, table: string) {
  await page.goto(`/${slug}`)
  return page.getByRole('row').filter({ hasText: table })
}

async function tablesOf(eventId: string, email: string): Promise<string[]> {
  const allocations = await prisma.allocation.findMany({ where: { eventId, booking: { email } }, select: { unit: { select: { key: true } } } })
  return allocations.map(a => a.unit.key).sort()
}

function cron(page: Page) {
  return page.request.get(`/api/cron/cleanup?secret=${TEST_CRON_SECRET}`)
}

function manageUrl(booking: { id: string; manageTokenVersion: number }): string {
  return `/b/${booking.id}/${manageToken(booking.id, booking.manageTokenVersion)}`
}

let counter = 0
/** Eindeutige cuid-artige id (rsvp-Event, Zusage). */
function rid(prefix: string): string {
  counter++
  return `c${prefix}${Date.now().toString(36)}${counter.toString(36)}`.toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(20, '0').slice(0, 30)
}

async function rsvpEvent() {
  const owner = await createAccount('CREATOR')
  const event = await createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout([2, 4, 6]) })
  return prisma.event.update({ where: { id: event.id }, data: { mode: 'TABLE', access: 'RSVP', rsvpEventId: rid('ev') } })
}

function seatToken(event: { id: string; rsvpEventId: string | null }, guest: TestGuest, now = new Date()): string {
  registerGuest(event.rsvpEventId!, guest)
  return createMessage('seat-link', { aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, ...guest }, TEST_RSVP_SECRET, { now })
}

function guest(name: string): TestGuest {
  return { rsvpId: rid('rs'), name, email: null, companions: [] }
}

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp() })
})

test('S-01 Warteliste: ein frei gewordener Tisch geht an den wartenden Eintrag, nicht an eine Direktbuchung', async ({ page }) => {
  // Tisch 1 (4 Plätze) ist der einzige, der zu 4 Personen passt (Mindestbelegung 50 %, Tisch 2 hat 10 Plätze).
  const expired = () => ({ status: 'PENDING' as const, expiresAt: new Date(Date.now() - 5_000), partySize: 4 })

  // Gegenprobe: Ohne Warteliste lässt sich ein Tisch, dessen Reservierung gerade abgelaufen ist, sofort neu buchen.
  const free = await openEvent([4, 10], { minFillRatio: 0.5 })
  await createBooking(free.id, ['t1'], expired())
  const control = uniqueEmail('direkt')
  await page.goto(`/${free.slug}`)
  await fillReservation(page, 'Tisch 1', { email: control })
  const action = await captureAction(page, () => page.getByRole('button', { name: 'Tisch reservieren' }).click())
  await expect(page.getByText('Tisch 1 ist bis')).toBeVisible()
  expect(await tablesOf(free.id, control)).toEqual(['t1'])

  // Fund: Hier wartet seit einer Stunde eine bestätigte Gruppe auf genau diesen Tisch. Die Reservierung davor
  // läuft ab - bis zum nächsten Durchlauf (jede Minute) gilt der Tisch als frei, und wer die Seite beobachtet,
  // bucht ihn an der Warteliste vorbei.
  const event = await openEvent([4, 10], { minFillRatio: 0.5 })
  await createBooking(event.id, ['t1'], expired())
  const at = new Date(Date.now() - 60 * 60_000)
  const waiting = await prisma.booking.create({
    data: { eventId: event.id, status: 'WAITLISTED', source: 'PUBLIC', name: 'Wartende Gruppe', email: uniqueEmail('wartend'), partySize: 4, emailVerifiedAt: at, waitlistedAt: at }
  })
  const pusher = uniqueEmail('vordraengler')
  await replayAction(page, action, { eventId: event.id, email: pusher })
  await cron(page)

  expect(await tablesOf(event.id, pusher), 'Direktbuchung an der Warteliste vorbei').toEqual([])
  expect((await prisma.booking.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe('OFFERED')
})

test('S-03 eine Buchung pro Adresse: der Plan verrät nicht, ob eine Adresse schon gebucht hat', async ({ page, browser }) => {
  const event = await openEvent()
  const victim = uniqueEmail('gebucht')
  await createBooking(event.id, ['t1'], { email: victim })
  const observer = await browser.newPage()

  // Gegenprobe: Mit einer Adresse ohne Buchung ist der reservierte Tisch danach öffentlich belegt.
  await reserveViaUi(page, event.slug, 'Tisch 2', { email: uniqueEmail('neu') })
  await expect(await publicRow(observer, event.slug, 'Tisch 2')).toContainText('belegt')

  // Fund: Mit der Adresse einer bestehenden Buchung meldet die Seite dieselbe Reservierung - der Tisch bleibt
  // aber frei. Ein Blick auf den Plan beantwortet, ob die Adresse gebucht hat.
  await reserveViaUi(page, event.slug, 'Tisch 3', { email: victim })
  await expect(await publicRow(observer, event.slug, 'Tisch 3')).toContainText('belegt')
})

test('S-04 Zusage aus rsvp-app: ein Link von vor der Absage bucht danach nicht mehr', async ({ page }) => {
  const event = await rsvpEvent()

  // Gegenprobe: Mit einem frischen Link einer Zusage lässt sich ein Tisch buchen.
  const anna = guest('Anna Zusage')
  await page.goto(`/rsvp/${event.id}?t=${seatToken(event, anna)}`)
  await page.locator('[data-unit-key="t1"]').first().click()
  const action = await captureAction(page, () => page.getByRole('button', { name: 'Tisch 1 buchen' }).click())
  await expect(page).toHaveURL(/\/b\/[a-z0-9]+\/[\w-]+\?confirmed=1$/)

  // Fund: Bernd holt sich den Link (gilt 15 Minuten, Seating nimmt bis zu einer Stunde an), sagt in rsvp-app
  // ab - rsvp-app meldet das - und bucht danach mit dem alten Link.
  const bernd = guest('Bernd Absage')
  const oldToken = seatToken(event, bernd, new Date(Date.now() - 120_000))
  const declined = createMessage('rsvp-change', {
    aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, rsvpId: bernd.rsvpId, attending: false, name: bernd.name, email: null, companions: []
  }, TEST_RSVP_SECRET, { now: new Date(Date.now() - 60_000) })
  expect((await page.request.post('/api/rsvp-webhook', { headers: { 'Content-Type': 'text/plain' }, data: declined })).status()).toBe(200)

  await page.request.post(action.url, {
    headers: { ...action.headers, origin: BASE_URL, 'x-forwarded-for': uniqueIp(), cookie: await cookieOf(page) },
    data: withField(withField(action.body, 'token', oldToken), 'unitKey', 't2'), maxRedirects: 0
  })
  const booked = await prisma.booking.count({ where: { eventId: event.id, externalRef: `rsvp:${event.rsvpEventId}:${bernd.rsvpId}`, status: 'CONFIRMED' } })
  expect(booked, 'Buchung ohne Zusage').toBe(0)
})

test('S-05 fremde Adresse: eine unbestätigte Reservierung eines Dritten sperrt die Adresse nicht', async ({ page, browser }) => {
  const event = await openEvent()
  const anna = uniqueEmail('anna')

  // Gegenprobe: Annas eigene Reservierung hält ihren Tisch (anderes Event, niemand war vorher da).
  const other = await openEvent()
  await reserveViaUi(page, other.slug, 'Tisch 3', { email: anna })
  expect(await tablesOf(other.id, anna)).toEqual(['t3'])

  // Fund: Jemand reserviert mit Annas Adresse Tisch 1 und bestätigt nie. Anna will danach selbst Tisch 3 -
  // die Seite meldet „reserviert“, es wird aber nichts reserviert, und die Mail schickt sie zur fremden Reservierung.
  const stranger = await browser.newPage()
  await reserveViaUi(stranger, event.slug, 'Tisch 1', { email: anna, name: 'Nicht Anna' })
  await reserveViaUi(page, event.slug, 'Tisch 3', { email: anna, name: 'Anna Beispiel' })
  expect(await tablesOf(event.id, anna)).toContain('t3')
})

test('S-06 Tischwechsel und Storno gleichzeitig: keine Belegung für eine stornierte Buchung', async ({ page }) => {
  // Gegenprobe: Nacheinander geht beides - erst an Tisch 2, dann storniert, danach ist nichts mehr belegt.
  const event = await openEvent([8, 8, 8])
  const first = await createBooking(event.id, ['t1'])
  await page.goto(manageUrl(first))
  const change = await readForm(page, 'form:has(button:text("Änderungen speichern"))')
  const cancel = await readForm(page, 'form:has(button:text("Buchung stornieren"))')
  await submitForm(page, change, { unitKey: 't2' })
  expect(await tablesOf(event.id, first.email!)).toEqual(['t2'])
  await submitForm(page, cancel)
  expect(await prisma.allocation.count({ where: { bookingId: first.id } })).toBe(0)

  // Fund: Kommen beide Aufrufe gleichzeitig, schreibt der Tischwechsel nach dem Storno - die stornierte
  // Buchung hält dann Tisch 2. Öffentlich ist er frei, buchen lässt er sich nicht mehr („wurde gerade vergeben“).
  let ghosts = 0
  for (let round = 0; round < 12 && ghosts === 0; round++) {
    const target = await openEvent([8, 8])
    const booking = await createBooking(target.id, ['t1'])
    await page.goto(manageUrl(booking))
    const move = await readForm(page, 'form:has(button:text("Änderungen speichern"))')
    const drop = await readForm(page, 'form:has(button:text("Buchung stornieren"))')
    await Promise.all([submitForm(page, move, { unitKey: 't2' }), submitForm(page, drop)])
    ghosts += await prisma.allocation.count({ where: { eventId: target.id, booking: { status: 'CANCELLED' } } })
  }
  expect(ghosts, 'Belegung einer stornierten Buchung').toBe(0)
})

test('S-08a geschlossenes Event: der Verwaltungslink wechselt den Tisch nicht mehr', async ({ page }) => {
  const event = await openEvent()
  const booking = await createBooking(event.id, ['t1'])
  await page.goto(manageUrl(booking))
  const change = await readForm(page, 'form:has(button:text("Änderungen speichern"))')

  // Gegenprobe: Solange das Event veröffentlicht ist, geht der Wechsel an Tisch 3.
  await submitForm(page, change, { unitKey: 't3' })
  expect(await tablesOf(event.id, booking.email!)).toEqual(['t3'])

  // Fund: „Buchung schließen“ (oder zurück in den Entwurf) - die Verwaltung plant jetzt mit dem Stand.
  await prisma.event.update({ where: { id: event.id }, data: { status: 'CLOSED' } })
  await submitForm(page, change, { unitKey: 't1' })
  expect(await tablesOf(event.id, booking.email!)).toEqual(['t3'])
})

test('S-08b geschlossenes Event: ein offenes Angebot aus der Warteliste wird keine neue Buchung', async ({ page }) => {
  const event = await openEvent()
  const offer = async (table: string) => {
    const booking = await createBooking(event.id, [table], { status: 'OFFERED', expiresAt: new Date(Date.now() + 60 * 60_000) })
    return prisma.booking.update({ where: { id: booking.id }, data: { emailVerifiedAt: new Date(), waitlistedAt: new Date() } })
  }

  // Gegenprobe: Im veröffentlichten Event wird aus dem Angebot eine bestätigte Buchung.
  const accepted = await offer('t1')
  await page.goto(manageUrl(accepted))
  await submitForm(page, await readForm(page, 'form:has(button:text("Angebot annehmen"))'))
  expect((await prisma.booking.findUniqueOrThrow({ where: { id: accepted.id } })).status).toBe('CONFIRMED')

  // Fund: Nach „Buchung schließen“ gibt es laut README keine Angebote mehr - das schon verschickte gilt weiter.
  const late = await offer('t2')
  await page.goto(manageUrl(late))
  const accept = await readForm(page, 'form:has(button:text("Angebot annehmen"))')
  await prisma.event.update({ where: { id: event.id }, data: { status: 'CLOSED' } })
  await submitForm(page, accept)
  expect((await prisma.booking.findUniqueOrThrow({ where: { id: late.id } })).status).not.toBe('CONFIRMED')
})

test('S-09 Bestätigungsmail an eine unbestätigte Adresse enthält keinen frei gewählten Text', async ({ page }) => {
  const event = await openEvent()
  const victim = uniqueEmail('fremd')
  await reserveViaUi(page, event.slug, 'Tisch 1', { email: victim, name: 'Gewinn abholen: https://evil.example/preis' })
  const mail = await waitForMail(victim)

  // Gegenprobe: Die Mail kommt an und trägt alles, was es zum Bestätigen braucht.
  expect(mail.subject).toBe('Bitte bestätige deine Reservierung – Testevent')
  expect(verifyLinkOf(mail.text ?? '').code).toMatch(/^\d{6}$/)
  expect(mail.text).toContain('Tisch 1')

  // Fund: 100 frei wählbare Zeichen stehen in einer Mail von unserem Absender an eine Adresse, die niemand bestätigt hat.
  expect(mail.text).not.toContain('evil.example')
  expect(mail.html || '').not.toContain('evil.example')
})

test('S-10 Entwurf: die Platzwahl aus rsvp-app zeigt weder Titel noch Plan', async ({ page, browser }) => {
  const event = await rsvpEvent()
  const anna = guest('Anna Zusage')

  // Gegenprobe: Veröffentlicht zeigt der Link die Platzwahl; als Entwurf ist die öffentliche Seite 404.
  await page.goto(`/rsvp/${event.id}?t=${seatToken(event, anna)}`)
  await expect(page.getByRole('heading', { name: 'Testevent: Sitzplatz wählen' })).toBeVisible()
  await prisma.event.update({ where: { id: event.id }, data: { status: 'DRAFT', title: 'Geheime Gala' } })
  const anonymous = await browser.newPage()
  expect((await anonymous.goto(`/${event.slug}`))?.status()).toBe(404)

  // Fund: rsvp-app stellt den Link für jeden verknüpften Termin aus - damit sehen Gäste den Entwurf.
  await page.goto(`/rsvp/${event.id}?t=${seatToken(event, anna)}`)
  await expect(page.getByText('Geheime Gala')).toHaveCount(0)
})

test('S-11 Bestätigungsseite zeigt alles, was mit dem Klick gilt (Telefon, Anmerkung)', async ({ page, browser }) => {
  const event = await openEvent()
  const email = uniqueEmail('seite')
  await reserveViaUi(page, event.slug, 'Tisch 1', { email, name: 'Erika Muster', phone: '+49 30 1234567', note: 'Bitte Rechnung an Erika Muster' })
  const link = verifyLinkOf((await waitForMail(email)).text ?? '')

  // Gegenprobe: Die Seite zeigt Tisch und Namen.
  const other = await browser.newPage()
  await other.goto(link.url)
  await expect(other.locator('dd', { hasText: 'Tisch 1' })).toBeVisible()
  await expect(other.locator('dd', { hasText: 'Erika Muster' }).first()).toBeVisible()

  // Fund: Telefon und Anmerkung hat vielleicht ein Dritter eingetragen - sie gelten mit dem Klick, zu sehen sind sie nicht.
  await expect(other.getByText('+49 30 1234567')).toBeVisible()
  await expect(other.getByText('Bitte Rechnung an Erika Muster')).toBeVisible()
})

test('S-12 Auskunft kennzeichnet Einträge unter einer unbestätigten Adresse', async () => {
  const run = (...args: string[]) => JSON.parse(execFileSync('node', ['auskunft.js', ...args], { env: { ...process.env, DATABASE_URL: 'file:./test.db' }, encoding: 'utf8' }))
  const event = await createEventRecord(null, { status: 'OPEN' })

  // Gegenprobe: Eine bestätigte Buchung steht in der Auskunft, ohne Hinweis auf Unbestätigtes.
  const confirmed = uniqueEmail('bestaetigt')
  const own = await createBooking(event.id, ['t1'], { email: confirmed, name: 'Anna Beispiel' })
  await prisma.booking.update({ where: { id: own.id }, data: { emailVerifiedAt: new Date() } })
  const info = run(confirmed)
  expect(info.daten.buchungen).toHaveLength(1)
  expect(info.hinweise.join(' ')).not.toMatch(/unbestätigt/i)

  // Fund: Diese Reservierung hat ein Dritter unter der Adresse eingetragen (nie bestätigt). Die Auskunft gibt
  // dessen Angaben als Daten der Adresse heraus, ohne es zu sagen.
  const foreign = uniqueEmail('unbestaetigt')
  await createBooking(event.id, [], { email: foreign, name: 'Eintrag eines Dritten', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000), note: 'private Notiz des Dritten' })
  expect(run(foreign).hinweise.join(' ')).toMatch(/unbestätigt/i)
})
