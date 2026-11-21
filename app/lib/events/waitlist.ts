// app/lib/events/waitlist.ts
import type { Booking, Event } from '@prisma/client'
import { after } from 'next/server'
import { prisma } from '../prisma'
import { newVerifyCode, newVerifyToken } from '../booking-tokens'
import { sendAlreadyBookedMail, sendConfirmedMail, sendWaitlistVerifyMail } from '../booking-mail'
import type { WaitlistInput } from './booking-rules'
import { PlacesTaken, type ChangeResult, type ManagedBooking } from './booking'
import { describePlaces, seatContext, setAllocations } from './places'
import { largestTogether, suggestSeats } from './seat-rules'
import { audit, emailBlockingWhere, isUniqueViolation, lockEvent, releaseStaleHolds, replaceUnconfirmed, tableSeatsTaken } from './booking-tx'
import { planWaitlist, tablesOf, waitlistClaims } from './waitlist-plan'
import { processMailQueue } from './mail-queue'
import { reportPlacements } from '../rsvp/notify'
import { WAITLIST_VERIFY_HOURS, offerDeadline, waitlistChoice, type WaitlistChoice } from './waitlist-rules'

/**
 * Warteliste mit Nachrück-Angebot (docs/KONZEPT.md Abschnitt 5):
 *
 * 1. Eintragen (nur wenn kein passender Tisch frei ist), bestätigt per Link/Code wie beim Buchen -
 *    erst dann zählt der Eintrag (booking.ts, markWaitlisted).
 * 2. Wird ein Tisch frei, bekommt der am längsten wartende passende Eintrag ein Angebot: OFFERED mit
 *    Allocation (Unique-Index wie immer die Garantie) bis zur Frist, Mail über die Warteschlange.
 * 3. Annehmen -> CONFIRMED; ablehnen -> Eintrag endet, der Tisch geht weiter; nicht reagiert ->
 *    EXPIRED (Hintergrund-Durchlauf, sweep.ts) und der Tisch geht weiter.
 *
 * Was einem Eintrag zusteht, gilt schon vor dem Angebot als vergeben (waitlist-plan.ts, Audit S-01).
 *
 * Angebote stößt jedes Ereignis an, das einen Tisch frei machen kann (Storno, Tischwechsel, Löschen,
 * Planänderung, Einstellungen, bestätigter Eintrag) - per after() aus den Server Actions - und der
 * Hintergrund-Durchlauf, der auch abgelaufene Reservierungen und Angebote bemerkt.
 */

export type JoinResult =
  | { kind: 'joined'; bookingId: string; email: string; expiresAt: Date }
  | { kind: 'free' }
  | { kind: 'too-large' }
  | { kind: 'off' }
  | { kind: 'mail-failed' }

/**
 * Auf die Warteliste setzen (WAITLISTED, unbestätigt, ohne Allocation) und Bestätigungsmail schicken.
 *
 * oneBookingPerEmail: Nur was die Adresse selbst bestätigt hat, sperrt sie (Audit S-05) - ein unbestätigter Eintrag
 * oder eine unbestätigte Reservierung derselben Adresse wird ersetzt. Hat die Adresse schon gebucht, entsteht ein
 * Eintrag, der sich nicht bestätigen lässt (Dublette, Audit S-03): Code-Eingabe und „erneut senden“ verhalten sich
 * damit wie bei jedem Eintrag, und die Adresse bekommt statt der Bestätigungsmail einen Hinweis.
 */
export async function joinWaitlist(event: Event, input: WaitlistInput, now = new Date()): Promise<JoinResult> {
  // Was einem wartenden Eintrag zusteht, ist für Neue nicht frei (S-01).
  const claims = await waitlistClaims(event, now)
  const choice = event.mode === 'SEAT'
    ? await seatWaitlistChoice(event, input.partySize, claims, now)
    : waitlistChoice((await tablesOf(event.id, now)).map(t => ({ ...t, free: t.free && !claims.has(t.key) })), input.partySize, event.minFillRatio, event.waitlistEnabled)
  if (choice !== 'waitlist') return { kind: choice }

  const expiresAt = new Date(now.getTime() + WAITLIST_VERIFY_HOURS * 60 * 60 * 1000)
  const verify = newVerifyToken()
  const { booking: created, existing } = await prisma.$transaction(async tx => {
    await lockEvent(tx, event.id)
    let existing: Booking | null = null
    if (event.oneBookingPerEmail) {
      existing = await tx.booking.findFirst({ where: { eventId: event.id, email: input.email, ...emailBlockingWhere(now) } })
      await replaceUnconfirmed(tx, event.id, input.email, now)
    }
    const booking = await tx.booking.create({
      data: {
        eventId: event.id, status: 'WAITLISTED', source: 'PUBLIC', name: input.name, email: input.email, phone: input.phone,
        note: input.note, partySize: input.partySize, expiresAt, verifyTokenHash: existing ? null : verify.hash, duplicate: existing !== null
      }
    })
    await audit(tx, { eventId: event.id, bookingId: booking.id, actor: 'customer', action: 'waitlist-joined', diff: { partySize: input.partySize, ...(existing ? { duplicate: true } : {}) } })
    return { booking, existing }
  })

  let sent: boolean
  if (existing) {
    sent = await sendAlreadyBookedMail(event, existing)
  } else {
    const code = newVerifyCode(created.id)
    const booking = await prisma.booking.update({ where: { id: created.id }, data: { verifyCodeHmac: code.hmac } })
    sent = await sendWaitlistVerifyMail(event, booking, verify.token, code.code, expiresAt)
  }
  if (!sent) {
    await prisma.booking.update({ where: { id: created.id }, data: { status: 'EXPIRED', verifyTokenHash: null, verifyCodeHmac: null } })
    await audit(prisma, { eventId: event.id, bookingId: created.id, actor: 'system', action: 'mail-failed' })
    return { kind: 'mail-failed' }
  }
  return { kind: 'joined', bookingId: created.id, email: input.email, expiresAt }
}

/**
 * Modus SEAT: "free", wenn gerade N Plätze nebeneinander frei sind; "too-large", wenn mehr als
 * maxSeatsPerBooking oder nirgends so viele Plätze nebeneinander liegen.
 */
async function seatWaitlistChoice(event: Event, partySize: number, claims: ReadonlySet<string>, now: Date): Promise<WaitlistChoice> {
  const context = await seatContext(event, now, { claimed: claims })
  const free = new Set([...context.states].filter(([, state]) => state === 'free').map(([key]) => key))
  const bookable = new Set([...context.states].filter(([, state]) => state !== 'unavailable').map(([key]) => key))
  if (suggestSeats(context.groups, free, partySize)) return 'free'
  if (partySize > event.maxSeatsPerBooking || largestTogether(context.groups, bookable) < partySize) return 'too-large'
  return event.waitlistEnabled ? 'waitlist' : 'off'
}

/**
 * Freie Tische bzw. Plätze an wartende Einträge anbieten - genau die Angebote aus planWaitlist (waitlist-plan.ts,
 * Zuteilung: waitlist-rules.ts bzw. im Modus SEAT N Plätze nebeneinander). Jedes Angebot in einer eigenen
 * Transaktion; ist das Ziel inzwischen weg oder der Eintrag nicht mehr auf der Liste, wird es übersprungen - der
 * nächste Anstoß holt es nach. Angebote gibt es nur, solange das Event buchbar ist. Gibt die Zahl der Angebote zurück.
 */
export async function offerWaitlist(eventId: string, now = new Date()): Promise<number> {
  const event = await prisma.event.findUnique({ where: { id: eventId } })
  const plan = event ? await planWaitlist(event, now) : null
  if (!event || !plan) return 0
  const expiresAt = offerDeadline(now, event)

  const offers = plan.mode === 'TABLE'
    ? plan.offers.map(o => ({ bookingId: o.bookingId, table: o.table, places: null }))
    : plan.offers.map(o => ({ bookingId: o.bookingId, table: null, places: o.places }))
  let made = 0
  for (const offer of offers) {
    try {
      const done = await prisma.$transaction(async tx => {
        await lockEvent(tx, eventId)
        if (offer.table) {
          await releaseStaleHolds(tx, eventId, [offer.table.id], now)
          if (await tableSeatsTaken(tx, eventId, offer.table.key, now)) return false
        }
        const updated = await tx.booking.updateMany({
          where: { id: offer.bookingId, status: 'WAITLISTED', emailVerifiedAt: { not: null } },
          data: { status: 'OFFERED', expiresAt }
        })
        if (updated.count === 0) return false
        if (offer.table) {
          await tx.allocation.create({ data: { eventId, unitId: offer.table.id, bookingId: offer.bookingId } })
        } else if (!(await setAllocations(tx, eventId, offer.bookingId, offer.places, now))) {
          throw new PlacesTaken()
        }
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: offer.bookingId }, select: { email: true } })
        await audit(tx, {
          eventId, bookingId: offer.bookingId, actor: 'system', action: 'offered',
          diff: offer.table ? { table: offer.table.key } : { seats: describePlaces(offer.places) }
        })
        if (booking.email) {
          await tx.mailLog.create({ data: { eventId, bookingId: offer.bookingId, type: 'offer', recipient: booking.email, status: 'queued' } })
        }
        return true
      })
      if (done) made++
    } catch (error) {
      // Gleichzeitig vergeben (Unique-Index, gemischte Belegung): Dieses Angebot entfällt, alles andere bleibt.
      if (!isUniqueViolation(error) && !(error instanceof PlacesTaken)) throw error
    }
  }
  return made
}

/** Angebote für alle Events mit bestätigten Einträgen (Hintergrund-Durchlauf, Cron). */
export async function offerAllWaitlists(now = new Date()): Promise<number> {
  const events = await prisma.booking.findMany({
    where: { status: 'WAITLISTED', emailVerifiedAt: { not: null }, event: { waitlistEnabled: true, status: 'OPEN' } },
    select: { eventId: true },
    distinct: ['eventId']
  })
  let made = 0
  for (const { eventId } of events) made += await offerWaitlist(eventId, now)
  return made
}

// --- Über den Verwaltungslink --------------------------------------------------------------------

/** Angebot annehmen: OFFERED (Frist noch nicht vorbei) -> CONFIRMED, Bestätigungsmail mit .ics. */
export async function acceptOffer(managed: ManagedBooking, now = new Date()): Promise<ChangeResult> {
  if (managed.status !== 'OFFERED') return { ok: false, errors: ['Dieses Angebot ist nicht mehr offen.'] }
  // Nach „Buchung schließen“ (oder zurück in den Entwurf) wird aus einem Angebot keine Buchung mehr (Audit S-08 b):
  // Die Verwaltung plant ab dann mit dem Stand. Das Angebot verfällt mit seiner Frist.
  if (managed.event.status !== 'OPEN') return { ok: false, errors: ['Die Buchung ist inzwischen geschlossen – das Angebot lässt sich nicht mehr annehmen. Bei Fragen wende dich an die Veranstalter*innen.'] }
  const updated = await prisma.booking.updateMany({
    where: { id: managed.id, status: 'OFFERED', expiresAt: { gt: now } },
    data: { status: 'CONFIRMED', expiresAt: null }
  })
  if (updated.count === 0) return { ok: false, errors: ['Das Angebot ist leider abgelaufen, der Tisch geht an die nächste Gruppe.'] }
  await audit(prisma, { eventId: managed.eventId, bookingId: managed.id, actor: 'customer', action: 'offer-accepted' })
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: managed.id } })
  await sendConfirmedMail(managed.event, booking, managed.placeLabel)
  return { ok: true, changed: true }
}

/** Angebot ablehnen: Eintrag endet, der Tisch wird frei (die aufrufende Action bietet ihn weiter an). */
export async function declineOffer(managed: ManagedBooking, now = new Date()): Promise<ChangeResult> {
  if (managed.status !== 'OFFERED') return { ok: false, errors: ['Dieses Angebot ist nicht mehr offen.'] }
  const declined = await prisma.$transaction(async tx => {
    const result = await tx.booking.updateMany({ where: { id: managed.id, status: 'OFFERED' }, data: { status: 'CANCELLED', cancelledAt: now, expiresAt: null } })
    if (result.count === 0) return false
    await tx.allocation.deleteMany({ where: { bookingId: managed.id } })
    await audit(tx, { eventId: managed.eventId, bookingId: managed.id, actor: 'customer', action: 'offer-declined', diff: { table: managed.table?.key ?? null } })
    return true
  })
  return declined ? { ok: true, changed: true } : { ok: false, errors: ['Dieses Angebot ist nicht mehr offen.'] }
}

/** Von der Warteliste austragen (jederzeit, auch nach der Änderungsfrist). */
export async function leaveWaitlist(managed: ManagedBooking, now = new Date()): Promise<ChangeResult> {
  const result = await prisma.booking.updateMany({ where: { id: managed.id, status: 'WAITLISTED' }, data: { status: 'CANCELLED', cancelledAt: now } })
  if (result.count === 0) return { ok: false, errors: ['Du stehst nicht mehr auf der Warteliste.'] }
  await audit(prisma, { eventId: managed.eventId, bookingId: managed.id, actor: 'customer', action: 'waitlist-left' })
  return { ok: true, changed: true }
}

/**
 * Nach der Antwort, für Server Actions und Route Handler nach jeder Änderung an Buchungen oder Plätzen:
 * frei gewordene Tische der Warteliste anbieten, die Mail-Warteschlange fortsetzen und - bei einem mit
 * rsvp-app verknüpften Event - die Platzierungen dorthin melden (app/lib/rsvp/notify.ts). Ohne
 * wartende Einträge bzw. ohne Verknüpfung jeweils ein Leerlauf.
 */
export function afterBookingChange(eventId: string) {
  after(async () => {
    await offerWaitlist(eventId)
    await processMailQueue()
    await reportPlacements(eventId)
  })
}
