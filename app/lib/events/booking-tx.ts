// app/lib/events/booking-tx.ts
import { Prisma } from '@prisma/client'
import { prisma } from '../prisma'
import { HOLDING_STATUSES } from './occupancy'

/**
 * Bausteine, die Buchende (booking.ts) und Veranstalter*innen (admin-booking.ts) gleich brauchen:
 * Protokoll, Sperre pro Event, Freigabe abgelaufener Holds. Doppelbuchung verhindert weiterhin der
 * Unique-Index Allocation(eventId, unitId) - die Funktionen hier bereiten das Einfügen nur vor.
 */

export type Tx = Prisma.TransactionClient

/** "customer", "system" oder die id des handelnden Kontos. */
export type Actor = 'customer' | 'system' | (string & {})

export async function audit(
  db: Tx | typeof prisma,
  entry: { eventId: string; bookingId: string | null; actor: Actor; action: string; diff?: Prisma.InputJsonValue }
) {
  await db.auditLog.create({ data: { ...entry, diff: entry.diff ?? {} } })
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

/** Aktive Buchung: bestätigt oder mit noch gültigem Hold (Konzept Abschnitt 5). */
export function activeWhere(now: Date): Prisma.BookingWhereInput {
  return { OR: [{ status: 'CONFIRMED' }, { status: { in: [...HOLDING_STATUSES] }, expiresAt: { gt: now } }] }
}

/**
 * Aktive Buchungen, Angebote und Einträge auf der Warteliste - bestätigte immer, unbestätigte bis zu ihrer Frist.
 * Für Fragen wie „hat das Event noch etwas, das am Modus hängt?“ (Einstellungen), nicht für „eine Buchung pro
 * Adresse“ (emailBlockingWhere).
 */
export function activeOrWaitingWhere(now: Date): Prisma.BookingWhereInput {
  return {
    OR: [
      ...(activeWhere(now).OR as Prisma.BookingWhereInput[]),
      { status: 'WAITLISTED', OR: [{ emailVerifiedAt: { not: null } }, { expiresAt: { gt: now } }] }
    ]
  }
}

/**
 * Belegt diese Adresse schon etwas (oneBookingPerEmail)? Nur, was sie selbst bestätigt hat (Audit S-05): bestätigte
 * Buchungen, offene Angebote (sie kommen nur aus bestätigten Einträgen) und bestätigte Einträge auf der Warteliste.
 * Eine unbestätigte Reservierung bzw. ein unbestätigter Eintrag kann von einem Dritten stammen - er sperrt die
 * Adresse nicht, eine neue Anfrage ersetzt ihn (replaceUnconfirmed). Dubletten (S-03) sperren nie.
 */
export function emailBlockingWhere(now: Date): Prisma.BookingWhereInput {
  return {
    duplicate: false,
    OR: [
      { status: 'CONFIRMED' },
      { status: 'OFFERED', expiresAt: { gt: now } },
      { status: 'WAITLISTED', emailVerifiedAt: { not: null } }
    ]
  }
}

/**
 * Eine neue Anfrage derselben Adresse ersetzt deren unbestätigte Reservierungen und Einträge (Audit S-05): Sie
 * verfallen, ihre Plätze werden frei, Link und Code gelten nicht mehr. Läuft in derselben Transaktion wie das
 * Anlegen (nach lockEvent), damit „eine Buchung pro Adresse“ für Bestätigtes atomar bleibt.
 */
export async function replaceUnconfirmed(tx: Tx, eventId: string, email: string, now: Date) {
  const open = await tx.booking.findMany({
    where: { eventId, email, emailVerifiedAt: null, OR: [{ status: 'PENDING' }, { status: 'WAITLISTED' }] },
    select: { id: true }
  })
  if (open.length === 0) return
  const ids = open.map(b => b.id)
  await tx.allocation.deleteMany({ where: { bookingId: { in: ids } } })
  await tx.booking.updateMany({
    where: { id: { in: ids } },
    data: { status: 'EXPIRED', expiresAt: now, pendingIpHash: null, verifyTokenHash: null, verifyCodeHmac: null }
  })
  for (const id of ids) await audit(tx, { eventId, bookingId: id, actor: 'system', action: 'replaced' })
}

/**
 * Ein Angebot aus der Warteliste ist verfallen: Mail "Angebot verfallen" in die Warteschlange
 * (app/lib/events/mail-queue.ts) - in derselben Transaktion wie der Statuswechsel, damit sie nicht
 * verloren geht.
 */
export async function queueOfferExpiredMail(tx: Tx, booking: { id: string; eventId: string; email: string | null }) {
  if (!booking.email) return
  await tx.mailLog.create({ data: { eventId: booking.eventId, bookingId: booking.id, type: 'offer-expired', recipient: booking.email, status: 'queued' } })
}

/**
 * SQLite erlaubt nur einen Schreiber gleichzeitig, sperrt bei einer "deferred" Transaktion aber erst
 * beim ersten Schreiben. Diese Anweisung schreibt als ERSTES - damit sehen die folgenden Prüfungen
 * (eine Buchung pro E-Mail, Obergrenze pro IP) einen festen Stand, und zwei gleichzeitige Anfragen
 * können nicht beide an ihnen vorbeikommen.
 */
export async function lockEvent(tx: Tx, eventId: string) {
  await tx.$executeRaw`UPDATE "Event" SET "id" = "id" WHERE "id" = ${eventId}`
}

/**
 * Abgelaufene Holds auf den angegebenen Einheiten auf EXPIRED setzen und ihre Allocations löschen (Konzept Abschnitt 5,
 * Schritt 1) - dazu Reste beendeter Buchungen.
 */
export async function releaseStaleHolds(tx: Tx, eventId: string, unitIds: string[], now: Date) {
  const stale = await tx.booking.findMany({
    where: { eventId, status: { in: [...HOLDING_STATUSES] }, expiresAt: { lte: now }, allocations: { some: { unitId: { in: unitIds } } } },
    select: { id: true, eventId: true, status: true, email: true }
  })
  // Netz unter S-06: Belegungen beendeter Buchungen auf den Zielen räumen (sollte es nicht geben - eine stornierte
  // Buchung hielte den Platz sonst unsichtbar, und der Unique-Index ließe niemanden mehr buchen).
  await tx.allocation.deleteMany({ where: { eventId, unitId: { in: unitIds }, booking: { status: { in: ['CANCELLED', 'EXPIRED'] } } } })
  if (stale.length === 0) return
  const ids = stale.map(b => b.id)
  await tx.allocation.deleteMany({ where: { bookingId: { in: ids } } })
  await tx.booking.updateMany({ where: { id: { in: ids } }, data: { status: 'EXPIRED', pendingIpHash: null, verifyTokenHash: null, verifyCodeHmac: null } })
  for (const booking of stale) {
    await audit(tx, { eventId, bookingId: booking.id, actor: 'system', action: 'expired' })
    if (booking.status === 'OFFERED') await queueOfferExpiredMail(tx, booking)
  }
}

/**
 * Gemischte Belegung (Konzept Abschnitt 3): Ist einer der Plätze dieses Tisches einzeln belegt, ist
 * der Tisch nicht frei. Im Modus TABLE gibt es keine Platz-Buchungen, geprüft wird trotzdem.
 * excludeBookingId: die eigene Buchung (beim Wechsel) zählt nicht.
 */
export async function tableSeatsTaken(tx: Tx, eventId: string, tableKey: string, now: Date, excludeBookingId?: string): Promise<boolean> {
  const count = await tx.allocation.count({
    where: {
      eventId, unit: { tableKey }, booking: activeWhere(now),
      ...(excludeBookingId ? { bookingId: { not: excludeBookingId } } : {})
    }
  })
  return count > 0
}
