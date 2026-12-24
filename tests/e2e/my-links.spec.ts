import { expect, test, type Page } from '@playwright/test'
import { manageUrl } from '../../app/lib/booking-mail'
import { createBooking, createEventRecord, powSolution, prisma, readForm, submitForm, uniqueEmail, uniqueIp, uniqueSlug } from './helpers'
import { mailsTo, waitForMail } from './mail-server'

// „Meine Links zuschicken“ (Idee Q17 der Suite): Formular auf der Startseite, eine Mail mit allen kommenden Buchungen.

const DAY = 24 * 60 * 60 * 1000

async function openForm(page: Page) {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': uniqueIp() })
  await page.goto('/')
}

test('Eine Mail mit allen kommenden Buchungen der Adresse - ohne Unbestätigtes, Storniertes, Vergangenes und Fremdes', async ({ page }) => {
  const email = uniqueEmail('viele')
  const event = (title: string, options: Parameters<typeof createEventRecord>[1] = {}) =>
    createEventRecord(null, { status: 'OPEN', title: uniqueSlug(title), ...options })
  const ball = await event('Winterball')
  const closed = await event('Geschlossen', { status: 'CLOSED' })
  const waitlist = await event('Warteliste')
  const booked = await createBooking(ball.id, ['t1'], { email })
  const second = await createBooking(closed.id, ['t1'], { email })
  const waiting = await createBooking(waitlist.id, [], { email, status: 'WAITLISTED' })
  await prisma.booking.update({ where: { id: waiting.id }, data: { emailVerifiedAt: new Date(), waitlistedAt: new Date() } })
  const stranger = await createBooking(waitlist.id, ['t1'])

  const hidden = [
    await event('Vergangen', { startsAt: new Date(Date.now() - 2 * DAY) }), await event('Archiv', { status: 'ARCHIVED' }),
    await event('Storniert'), await event('Unbestätigt'), await event('Unbestätigter-Eintrag')
  ]
  await createBooking(hidden[0].id, ['t1'], { email })
  await createBooking(hidden[1].id, ['t1'], { email })
  await createBooking(hidden[2].id, [], { email, status: 'CANCELLED' })
  await createBooking(hidden[3].id, ['t1'], { email, status: 'PENDING', expiresAt: new Date(Date.now() + DAY) })
  await createBooking(hidden[4].id, [], { email, status: 'WAITLISTED' })

  await openForm(page)
  await page.getByLabel('Deine E-Mail-Adresse').fill(email.toUpperCase())
  await page.getByRole('button', { name: 'Meine Links zuschicken' }).click()
  await expect(page.getByTestId('my-links-form').getByText(`Falls es zu ${email} kommende Buchungen gibt`)).toBeVisible()

  const { text } = await waitForMail(email)
  for (const booking of [booked, second, waiting]) expect(text).toContain(manageUrl(booking))
  for (const { title } of [ball, closed, waitlist]) expect(text).toContain(title)
  for (const { title } of hidden) expect(text).not.toContain(title)
  expect(text).not.toContain(stranger.id)

  await page.goto(manageUrl(booked))
  await expect(page.getByText(ball.title).first()).toBeVisible()
})

test('Unbekannte Adresse: gleiche Antwort, keine Mail; ohne Rechenaufgabe nichts; höchstens drei Anfragen je Adresse', async ({ page }) => {
  const event = await createEventRecord(null, { status: 'OPEN' })
  const known = uniqueEmail('bekannt')
  const unknown = uniqueEmail('fremd')
  await createBooking(event.id, ['t1'], { email: known })
  await openForm(page)
  const form = await readForm(page, 'form:has(#my-links-email)')
  const send = async (email: string, pow?: string) =>
    (await submitForm(page, form, { email, pow: pow ?? await powSolution(page) })).text()

  expect(await send(known, 'irgendwas')).not.toContain(`Falls es zu ${known}`)
  expect(await send(unknown)).toContain(`Falls es zu ${unknown} kommende Buchungen gibt`)
  for (let i = 0; i < 3; i++) expect(await send(known)).toContain(`Falls es zu ${known} kommende Buchungen gibt`)
  expect(await send(known)).toContain('Zu viele Versuche')
  await waitForMail(known, 3)
  expect(await mailsTo(known)).toHaveLength(3)
  expect(await mailsTo(unknown)).toHaveLength(0)
})
