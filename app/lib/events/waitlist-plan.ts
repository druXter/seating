// app/lib/events/waitlist-plan.ts
import type { Event } from '@prisma/client'
import { prisma } from '../prisma'
import { bookingAvailable } from '../booking-mail'
import { bookingWindow } from './booking-rules'
import { seatContext, type Place } from './places'
import { suggestSeats } from './seat-rules'
import { loadUnitStates } from './store'
import { planOffers } from './waitlist-rules'
import type { Tx } from './booking-tx'

/**
 * Wem stehen freie Tische bzw. Plätze gerade zu? (docs/KONZEPT.md Abschnitt 5, Audit S-01.) Ein frei gewordener
 * Tisch gehört dem am längsten wartenden passenden Eintrag - nicht erst, wenn der nächste Durchlauf das Angebot macht,
 * sondern sofort. Dieselbe Rechnung nutzen drei Stellen, damit sie sich nie widersprechen:
 *
 * - offerWaitlist (waitlist.ts) macht genau diese Angebote,
 * - Reservieren und Tischwechsel lehnen ein Ziel ab, das einem Eintrag zusteht (booking.ts),
 * - die öffentliche Seite und die Verwaltungsseite zeigen es als belegt.
 *
 * Ohne Warteliste, außerhalb des Buchungsfensters oder ohne Mailversand gibt es keine Angebote - dann steht
 * auch niemandem etwas zu.
 */

export type FreeTable = { id: string; key: string; label: string; capacity: number; bookable: boolean; free: boolean }

export type WaitlistPlan =
  | { mode: 'TABLE'; offers: { bookingId: string; table: FreeTable }[] }
  | { mode: 'SEAT'; offers: { bookingId: string; keys: string[]; places: Place[] }[] }

type Db = Tx | typeof prisma

export async function tablesOf(eventId: string, now: Date, db: Db = prisma): Promise<FreeTable[]> {
  const [{ states }, units] = await Promise.all([
    loadUnitStates(eventId, now, db),
    db.unit.findMany({ where: { eventId, kind: 'TABLE' }, select: { id: true, key: true, label: true, capacity: true, bookable: true } })
  ])
  return units.map(unit => ({ ...unit, free: states.get(unit.key) === 'free' }))
}

type PlanEvent = Pick<Event, 'id' | 'layout' | 'mode' | 'access' | 'status' | 'waitlistEnabled' | 'minFillRatio' | 'startsAt' | 'endsAt' | 'bookingOpensAt' | 'bookingClosesAt' | 'timezone'>

/** Die Angebote, die jetzt fällig wären - der am längsten wartende passende Eintrag zuerst. */
export async function planWaitlist(event: PlanEvent, now: Date, db: Db = prisma): Promise<WaitlistPlan | null> {
  if (!event.waitlistEnabled || !bookingWindow(event, now).open || !bookingAvailable()) return null
  const entries = await db.booking.findMany({
    where: { eventId: event.id, status: 'WAITLISTED', emailVerifiedAt: { not: null }, waitlistedAt: { not: null } },
    select: { id: true, partySize: true, waitlistedAt: true }
  })
  if (entries.length === 0) return null
  const waiting = entries.map(e => ({ ...e, waitlistedAt: e.waitlistedAt! }))

  if (event.mode === 'SEAT') {
    // Plätze nebeneinander, jeweils der erste Treffer (seat-rules.ts, suggestSeats); wer nicht zusammensitzen
    // kann, wartet weiter.
    const context = await seatContext(event, now, { db })
    const free = new Set([...context.states].filter(([, state]) => state === 'free').map(([key]) => key))
    const offers: { bookingId: string; keys: string[]; places: Place[] }[] = []
    for (const entry of [...waiting].sort((a, b) => a.waitlistedAt.getTime() - b.waitlistedAt.getTime() || a.id.localeCompare(b.id))) {
      const keys = suggestSeats(context.groups, free, entry.partySize)
      if (!keys) continue
      for (const key of keys) free.delete(key)
      offers.push({ bookingId: entry.id, keys, places: keys.map(key => context.units.get(key)!) })
    }
    return { mode: 'SEAT', offers }
  }

  const free = (await tablesOf(event.id, now, db)).filter(table => table.bookable && table.free)
  return { mode: 'TABLE', offers: planOffers(free, waiting, event.minFillRatio) }
}

/** Schlüssel der Tische bzw. Plätze, die gerade einem wartenden Eintrag zustehen. */
export async function waitlistClaims(event: PlanEvent, now: Date, db: Db = prisma): Promise<Set<string>> {
  const plan = await planWaitlist(event, now, db)
  if (!plan) return new Set()
  return new Set(plan.mode === 'SEAT' ? plan.offers.flatMap(o => o.keys) : plan.offers.map(o => o.table.key))
}
