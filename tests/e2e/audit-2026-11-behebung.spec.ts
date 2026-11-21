import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { ipHash } from '../../app/lib/booking-tokens'
import { createMessage } from '../../app/lib/rsvp/token'
import {
  BASE_URL, createAccount, createBooking, createEventRecord, login, openSettings, prisma, tablesLayout, uniqueEmail, uniqueIp, verifyLinkOf
} from './helpers'
import { waitForMail } from './mail-server'
import { registerGuest, RSVP_DIR, setGuestStatus, TEST_RSVP_SECRET, waitForPlacements } from './rsvp-server'

// Behebung der Sicherheitsprüfung November 2026 (docs/AUDIT-2026-11.md, Abschnitt „Behebung“): was die Tests in
// audit-2026-11.spec.ts nicht schon zeigen - die Anzeige zu S-01, S-03 beim erneuten Senden, S-04 mit einem Link nach
// der Absage, S-08 b beim Bestätigen per Code, und die Beobachtungen (Plätze je Anschluss im Modus SEAT, leerer Stand
// an den bisher verknüpften Termin). Jeder Test mit Gegenprobe.

const SEATING_ORIGIN = new URL(BASE_URL).origin

async function openEvent(capacities = [8, 4, 6], options: { minFillRatio?: number } = {}) {
  const owner = await createAccount('CREATOR')
  return createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout(capacities), minFillRatio: options.minFillRatio })
}

async function reserveViaUi(page: Page, slug: string, table: string, data: { email: string; partySize?: number }) {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp() })
  await page.goto(`/${slug}`)
  await page.getByRole('button', { name: `${table} buchen` }).click()
  await page.getByLabel('Name').fill('Erika Muster')
  await page.getByLabel('E-Mail').fill(data.email)
  await page.getByLabel('Personen', { exact: true }).fill(String(data.partySize ?? 4))
  await page.getByLabel('Personen (zur Kontrolle wiederholen)').fill(String(data.partySize ?? 4))
  await page.getByLabel(/Datenschutzhinweis/).check()
  await page.getByRole('button', { name: 'Tisch reservieren' }).click()
  await expect(page.getByText(`${table} ist bis`)).toBeVisible()
}

async function publicState(page: Page, slug: string, table: string) {
  await page.goto(`/${slug}`)
  return page.getByRole('row').filter({ hasText: table })
}

test('S-01 Anzeige: ein Tisch, der einem wartenden Eintrag zusteht, ist öffentlich belegt', async ({ page }) => {
  const expired = { status: 'PENDING' as const, expiresAt: new Date(Date.now() - 5_000), partySize: 4 }

  // Gegenprobe: Ohne Warteliste ist der Tisch nach Ablauf der Reservierung frei.
  const free = await openEvent([4, 10], { minFillRatio: 0.5 })
  await createBooking(free.id, ['t1'], expired)
  await expect(await publicState(page, free.slug, 'Tisch 1')).toContainText('frei')

  // Mit einer bestätigten Gruppe auf der Warteliste, für die genau Tisch 1 passt: belegt, bis das Angebot kommt.
  const event = await openEvent([4, 10], { minFillRatio: 0.5 })
  await createBooking(event.id, ['t1'], expired)
  const at = new Date(Date.now() - 60 * 60_000)
  await prisma.booking.create({
    data: { eventId: event.id, status: 'WAITLISTED', source: 'PUBLIC', name: 'Wartende Gruppe', email: uniqueEmail('wartend'), partySize: 4, emailVerifiedAt: at, waitlistedAt: at }
  })
  await expect(await publicState(page, event.slug, 'Tisch 1')).toContainText('belegt')
  // Tisch 2 passt der Gruppe nicht (Mindestbelegung) - er bleibt frei.
  await expect(await publicState(page, event.slug, 'Tisch 2')).toContainText('frei')
})

test('S-03 erneut senden: bei einer Dublette kommt der Hinweis noch einmal, nie ein Bestätigungscode', async ({ page }) => {
  const event = await openEvent()
  const email = uniqueEmail('dublette')
  await createBooking(event.id, ['t1'], { email })

  await reserveViaUi(page, event.slug, 'Tisch 2', { email })
  expect((await waitForMail(email)).subject).toBe('Deine Buchung – Testevent')
  await page.getByRole('button', { name: 'Keine Mail bekommen? Erneut senden' }).click()
  await expect(page.getByText('Falls die Reservierung bzw. der Eintrag noch besteht, ist eine neue Mail unterwegs.')).toBeVisible()
  const again = await waitForMail(email, 2)
  expect(again.subject).toBe('Deine Buchung – Testevent')
  expect(again.text).not.toMatch(/Code: \d{6}/)

  // Gegenprobe: Bei einer neuen Adresse kommt beim erneuten Senden ein neuer Code.
  const fresh = uniqueEmail('neu')
  await reserveViaUi(page, event.slug, 'Tisch 3', { email: fresh, partySize: 5 })
  const first = verifyLinkOf((await waitForMail(fresh)).text ?? '')
  await page.getByRole('button', { name: 'Keine Mail bekommen? Erneut senden' }).click()
  const second = verifyLinkOf((await waitForMail(fresh, 2)).text ?? '')
  expect(second.bookingId).toBe(first.bookingId)
  expect(second.token).not.toBe(first.token)
})

test('S-04 Absage und neue Zusage: ein Link von danach bucht, einer von davor nicht', async ({ page }) => {
  const owner = await createAccount('CREATOR')
  const created = await createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout([2, 4, 6]) })
  const event = await prisma.event.update({ where: { id: created.id }, data: { mode: 'TABLE', access: 'RSVP', rsvpEventId: `cev${Date.now().toString(36)}`.padEnd(20, '0') } })
  const guest = { rsvpId: `crs${Date.now().toString(36)}`.padEnd(20, '0'), name: 'Bernd', email: null, companions: [] }
  const link = (at: Date) => createMessage('seat-link', { aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, ...guest }, TEST_RSVP_SECRET, { now: at })
  registerGuest(event.rsvpEventId!, guest)
  const decline = createMessage('rsvp-change', {
    aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, ...guest, attending: false
  }, TEST_RSVP_SECRET, { now: new Date(Date.now() - 60_000) })
  expect((await page.request.post('/api/rsvp-webhook', { headers: { 'Content-Type': 'text/plain' }, data: decline })).status()).toBe(200)

  // Link von vor der Absage: kein Plan, Hinweis auf einen frischen Link.
  await page.goto(`/rsvp/${event.id}?t=${link(new Date(Date.now() - 120_000))}`)
  await expect(page.getByText('Deine Zusage in rsvp-app hat sich geändert')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tisch 1 buchen' })).toHaveCount(0)

  // Gegenprobe: rsvp-app stellt danach wieder einen Link aus (Bernd hat erneut zugesagt) - der bucht.
  await page.goto(`/rsvp/${event.id}?t=${link(new Date())}`)
  await page.locator('[data-unit-key="t1"]').first().click()
  await page.getByRole('button', { name: 'Tisch 1 buchen' }).click()
  await expect(page).toHaveURL(/\/b\/[a-z0-9]+\/[\w-]+\?confirmed=1$/)

  // Länger als 15 Minuten gültige Links nimmt Seating nicht an (rsvp-app stellt 15 Minuten aus).
  const long = createMessage('seat-link', { aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, ...guest }, TEST_RSVP_SECRET, { ttlSeconds: 30 * 60 })
  await page.goto(`/rsvp/${event.id}?t=${long}`)
  await expect(page.getByText('Dieser Link ist ungültig oder abgelaufen.')).toBeVisible()
})

test('S-04 Rückfrage bei rsvp-app: verlorene Absage, geänderte Begleitung und kein Kontakt buchen nicht', async ({ page }) => {
  const owner = await createAccount('CREATOR')
  const created = await createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout([2, 4, 6]) })
  const event = await prisma.event.update({ where: { id: created.id }, data: { mode: 'TABLE', access: 'RSVP', rsvpEventId: `cq${Date.now().toString(36)}`.padEnd(20, '0') } })
  let n = 0
  const guestWith = (companions: string[]) => ({ rsvpId: `cg${Date.now().toString(36)}${n++}`.padEnd(20, '0'), name: 'Gast', email: null, companions })
  const book = async (guest: ReturnType<typeof guestWith>, table = 3) => {
    await page.goto(`/rsvp/${event.id}?t=${createMessage('seat-link', { aud: SEATING_ORIGIN, seatingEventId: event.id, rsvpEventId: event.rsvpEventId!, ...guest }, TEST_RSVP_SECRET)}`)
    await page.locator(`[data-unit-key="t${table}"]`).first().click()
    await page.getByRole('button', { name: `Tisch ${table} buchen` }).click()
  }
  const booked = (guest: { rsvpId: string }) => prisma.booking.count({ where: { eventId: event.id, externalRef: `rsvp:${event.rsvpEventId}:${guest.rsvpId}`, status: 'CONFIRMED' } })

  // Gegenprobe: rsvp-app bestätigt die Zusage mit derselben Personenzahl - gebucht.
  const anna = guestWith(['Ben'])
  setGuestStatus(event.rsvpEventId!, anna.rsvpId, { attending: true, partySize: 2 })
  await book(anna, 2)
  await expect(page).toHaveURL(/\?confirmed=1$/)

  // Abgesagt, aber die Meldung kam nie an: rsvp-app sagt es auf die Rückfrage.
  const bernd = guestWith([])
  setGuestStatus(event.rsvpEventId!, bernd.rsvpId, { attending: false, partySize: 0 })
  await book(bernd)
  await expect(page.getByText('Deine Zusage in rsvp-app hat sich geändert')).toBeVisible()
  expect(await booked(bernd)).toBe(0)

  // Begleitung inzwischen geändert (Link sagt 3, rsvp-app jetzt 1).
  const cleo = guestWith(['Dora', 'Emil'])
  setGuestStatus(event.rsvpEventId!, cleo.rsvpId, { attending: true, partySize: 1 })
  await book(cleo)
  await expect(page.getByText('Deine Zusage in rsvp-app hat sich geändert')).toBeVisible()
  expect(await booked(cleo)).toBe(0)

  // rsvp-app kennt die Zusage bzw. Verknüpfung nicht (404): nicht gebucht.
  const dana = guestWith([])
  await book(dana)
  await expect(page.getByText('Deine Zusage in rsvp-app hat sich geändert')).toBeVisible()
  expect(await booked(dana)).toBe(0)
})

test('S-08 b: nach dem Schließen lässt sich eine Reservierung nicht mehr per Code bestätigen', async ({ page }) => {
  const event = await openEvent()
  const email = uniqueEmail('spaet')
  await reserveViaUi(page, event.slug, 'Tisch 1', { email })
  const { code, bookingId } = verifyLinkOf((await waitForMail(email)).text ?? '')

  await prisma.event.update({ where: { id: event.id }, data: { status: 'CLOSED' } })
  await page.getByLabel('Code aus der Mail').fill(code)
  await page.getByRole('button', { name: 'Bestätigen' }).click()
  await expect(page.getByText('Die Buchung ist inzwischen geschlossen')).toBeVisible()
  expect((await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('PENDING')

  // Gegenprobe: wieder geöffnet, bestätigt derselbe Code.
  await prisma.event.update({ where: { id: event.id }, data: { status: 'OPEN' } })
  await page.getByLabel('Code aus der Mail').fill(code)
  await page.getByRole('button', { name: 'Bestätigen' }).click()
  await expect(page.getByText('Die Buchung ist inzwischen geschlossen')).toHaveCount(0)
  await expect.poll(async () => (await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('CONFIRMED')
})

test('Beobachtung: im Modus SEAT zählt die Obergrenze je Anschluss auch Plätze', async ({ page }) => {
  const owner = await createAccount('CREATOR')
  // Zwei Reihen à 6 Plätze (wie in seats.spec.ts)
  const layout = {
    schemaVersion: 1, width: 2000, height: 1200, grid: 50, nextId: 2,
    elements: [{
      id: 'blk1', type: 'seatBlock', x: 1000, y: 400, rotation: 0, rows: 2, seatsPerRow: 6, seatSpacing: 55, rowSpacing: 90,
      rowLabels: 'letters', rowStart: 1, numbering: 'ltr', seatStart: 1, aisles: [3], omitted: [], curveRadius: 0, bookable: true
    }]
  }
  const created = await createEventRecord(owner.id, { status: 'OPEN', layout })
  const event = await prisma.event.update({ where: { id: created.id }, data: { mode: 'SEAT', maxSeatsPerBooking: 2 } })
  const ip = uniqueIp()
  // Schon sechs unbestätigte Plätze von diesem Anschluss (Obergrenze: 4 × 2 Plätze).
  const earlier = await createBooking(event.id, ['blk1-r2-s1', 'blk1-r2-s2', 'blk1-r2-s3', 'blk1-r2-s4', 'blk1-r2-s5', 'blk1-r2-s6'], { status: 'PENDING', expiresAt: new Date(Date.now() + 20 * 60_000), partySize: 6 })
  await prisma.booking.update({ where: { id: earlier.id }, data: { pendingIpHash: ipHash(ip) } })

  const reserveSeats = async (email: string) => {
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': ip })
    await page.goto(`/${event.slug}`)
    await page.getByLabel('Wie viele Plätze nebeneinander?').fill('2')
    await page.getByRole('button', { name: 'Plätze vorschlagen' }).click()
    await page.getByLabel('Name').fill('Sina Sitz')
    await page.getByLabel('E-Mail').fill(email)
    await page.getByLabel(/Datenschutzhinweis/).check()
    await page.getByRole('button', { name: 'Plätze reservieren' }).click()
  }

  // Gegenprobe: zwei weitere Plätze gehen noch (8 von 8).
  await reserveSeats(uniqueEmail('sitz'))
  await expect(page.getByText('Wir haben eine Mail an')).toBeVisible()
  // Zwei mehr nicht - obwohl es erst zwei Reservierungen sind (Grenze: acht).
  await reserveSeats(uniqueEmail('sitz'))
  await expect(page.getByText('Von deinem Anschluss aus gibt es schon mehrere unbestätigte Reservierungen.')).toBeVisible()
})

test('Beobachtung: Verknüpfung mit rsvp-app geändert - der bisherige Termin bekommt einen leeren Stand', async ({ page }) => {
  const owner = await createAccount('CREATOR')
  const created = await createEventRecord(owner.id, { status: 'OPEN', layout: tablesLayout([4]) })
  const previous = `cold${Date.now().toString(36)}`.padEnd(20, '0')
  const event = await prisma.event.update({ where: { id: created.id }, data: { mode: 'TABLE', access: 'RSVP', rsvpEventId: previous } })
  // Ein alter Stand liegt noch bei rsvp-app (etwa weil eine frühere Meldung nicht ankam).
  mkdirSync(RSVP_DIR, { recursive: true })
  writeFileSync(join(RSVP_DIR, `placements-${previous}.json`), JSON.stringify([{ rsvpId: 'calterstand0000000000', label: 'Tisch 1' }]))

  await login(page, owner.email)
  await openSettings(page, event.id, 'rsvp')
  const next = `cnew${Date.now().toString(36)}`.padEnd(20, '0')
  await page.getByLabel(/rsvp-app-Event-ID/).fill(next)
  await page.getByRole('button', { name: 'Einstellungen speichern' }).click()
  await expect(page).toHaveURL(/saved=1/)
  expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).rsvpEventId).toBe(next)
  await waitForPlacements(previous, placements => placements.length === 0)
})
