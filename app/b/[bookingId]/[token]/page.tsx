// app/b/[bookingId]/[token]/page.tsx
import { Notice } from '../../../ui/kit'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatDateTime, formatRange } from '../../../lib/timezone'
import { bookingSecretsConfigured } from '../../../lib/booking-tokens'
import { canSelfEdit, selfEditDeadline } from '../../../lib/events/booking-rules'
import { CHANGES_CLOSED, loadManagedBooking } from '../../../lib/events/booking'
import { waitlistClaims } from '../../../lib/events/waitlist-plan'
import { loadUnitStates } from '../../../lib/events/store'
import { seatPickerData } from '../../../lib/events/places'
import { parseLayout } from '../../../lib/floorplan/schema'
import { acceptOfferAction, declineOfferAction, leaveWaitlistAction } from '../../actions'
import { CancelForm, ChangeForm, ManageButtonForm } from './manage-forms'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Deine Buchung', robots: { index: false, follow: false } }

type Search = {
  confirmed?: string; changed?: string; unchanged?: string; cancelled?: string; waitlisted?: string; accepted?: string; declined?: string; left?: string
}

/**
 * Persönliche Verwaltungsseite einer Buchung (/b/<id>/<token>, docs/KONZEPT.md Abschnitt 6).
 * Falscher Token -> 404, ohne zu verraten, ob es die Buchung gibt. Header: Regel "/b/:path*" in
 * next.config.ts (no-store, no-referrer, noindex, kein Einbetten).
 */
export default async function ManagePage({ params, searchParams }: {
  params: Promise<{ bookingId: string; token: string }>
  searchParams: Promise<Search>
}) {
  const { bookingId, token } = await params
  if (!bookingSecretsConfigured()) notFound()
  const booking = await loadManagedBooking(bookingId, token)
  if (!booking) notFound()
  const search = await searchParams
  const { event } = booking
  const now = new Date()
  const editable = booking.status === 'CONFIRMED' && canSelfEdit(event, now)
  // Nach „Buchung schließen“ nur noch stornieren (Audit S-08 a), ein Angebot nicht mehr annehmen (S-08 b).
  const changeable = editable && event.status === 'OPEN'
  const bookable = event.status === 'OPEN'
  // Warteliste (Konzept Abschnitt 5): Eintrag, offenes Angebot, beendeter Eintrag.
  const waiting = booking.status === 'WAITLISTED'
  const offerOpen = booking.status === 'OFFERED' && booking.expiresAt !== null && booking.expiresAt > now
  const fromWaitlist = booking.waitlistedAt !== null
  const showTable = booking.status === 'CONFIRMED' || booking.status === 'OFFERED'
  // Aus einer Zusage in rsvp-app: Personenzahl von dort; weicht sie ab, müssen Tisch bzw. Plätze passen.
  const fromRsvp = booking.source === 'RSVP'
  const rsvpParty = fromRsvp ? booking.rsvpPartySize ?? booking.partySize : null
  const mismatch = rsvpParty !== null && rsvpParty !== booking.partySize && booking.status === 'CONFIRMED'

  let tables: { key: string; label: string; capacity: number }[] = []
  const layout = parseLayout(event.layout)
  // Was einem wartenden Eintrag zusteht, ist für einen Wechsel nicht frei (Audit S-01).
  const claims = changeable ? await waitlistClaims(event, now) : new Set<string>()
  const seatData = changeable && event.mode === 'SEAT' && layout.ok ? await seatPickerData(event, now, { ownBookingId: booking.id, claimed: claims }) : null
  if (changeable && !seatData) {
    const { units, states } = await loadUnitStates(event.id, now)
    tables = units
      .filter(unit => unit.kind === 'TABLE' && unit.bookable && (unit.key === booking.table?.key || (states.get(unit.key) === 'free' && !claims.has(unit.key))))
      .filter(unit => rsvpParty === null || unit.capacity >= rsvpParty)
      .map(unit => ({ key: unit.key, label: unit.label, capacity: unit.capacity }))
      .sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }))
  }

  return (
    <main className="py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-4 text-gray-900 dark:text-gray-100">
        <h1 className="text-2xl font-semibold">{waiting || (fromWaitlist && booking.status !== 'CONFIRMED') ? 'Dein Eintrag auf der Warteliste' : 'Deine Buchung'}</h1>
        {search.waitlisted === '1' && <Notice tone="success">Du stehst jetzt auf der Warteliste. Wird ein passender Tisch frei, bekommst du ein Angebot per Mail.</Notice>}
        {search.accepted === '1' && <Notice tone="success">Angebot angenommen – deine Buchung ist bestätigt. Die Bestätigungsmail mit Kalendereintrag ist unterwegs.</Notice>}
        {search.declined === '1' && <Notice tone="success">Du hast das Angebot abgelehnt, dein Eintrag ist beendet. Der Tisch geht an die nächste Gruppe.</Notice>}
        {search.left === '1' && <Notice tone="success">Du bist von der Warteliste ausgetragen.</Notice>}
        {search.confirmed === '1' && (
          <Notice tone="success">
            Deine Buchung ist bestätigt.{booking.email ? ' Die Bestätigungsmail mit Kalendereintrag ist unterwegs.' : ' Speichere dir diese Seite – über „Sitzplatz wählen“ in rsvp-app kommst du jederzeit wieder hierher.'}
          </Notice>
        )}
        {mismatch && (
          <Notice tone="warning">
            In rsvp-app hast du jetzt {rsvpParty} {rsvpParty === 1 ? 'Person' : 'Personen'} angegeben, gebucht sind {booking.partySize}. Bitte passe
            {event.mode === 'SEAT' ? ' die Plätze' : ' den Tisch'} unten an{editable ? '' : ' – oder wende dich an die Veranstalter*innen'}.
          </Notice>
        )}
        {search.changed === '1' && <Notice tone="success">Änderungen gespeichert. Du bekommst eine Mail mit dem aktualisierten Kalendereintrag.</Notice>}
        {search.unchanged === '1' && <Notice tone="info">Es gab nichts zu ändern.</Notice>}
        {search.cancelled === '1' && <Notice tone="success">Deine Buchung ist storniert. Du bekommst eine Bestätigung per Mail.</Notice>}
        {booking.status === 'CANCELLED' && !search.cancelled && !search.declined && !search.left && (
          <Notice tone="warning">{fromWaitlist ? 'Dieser Eintrag ist beendet.' : 'Diese Buchung wurde storniert.'}</Notice>
        )}
        {booking.status === 'EXPIRED' && <Notice tone="warning">Das Angebot ist verfallen, dein Eintrag ist beendet. Du kannst dich auf der Seite der Veranstaltung erneut eintragen.</Notice>}
        {booking.status === 'OFFERED' && !offerOpen && <Notice tone="warning">Das Angebot ist abgelaufen, der Tisch geht an die nächste Gruppe.</Notice>}

        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
          <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-gray-600 dark:text-gray-400">Veranstaltung</dt><dd><Link href={`/${event.slug}`} className="text-blue-700 dark:text-blue-300 hover:underline">{event.title}</Link></dd>
            <dt className="text-gray-600 dark:text-gray-400">Wann</dt><dd>{formatRange(event.startsAt, event.endsAt, event.timezone)}</dd>
            {event.location && <><dt className="text-gray-600 dark:text-gray-400">Wo</dt><dd>{event.location}</dd></>}
            {showTable && <><dt className="text-gray-600 dark:text-gray-400">{event.mode === 'SEAT' ? 'Plätze' : 'Tisch'}</dt><dd>{booking.placeLabel}</dd></>}
            {waiting && booking.waitlistedAt && <><dt className="text-gray-600 dark:text-gray-400">Auf der Warteliste seit</dt><dd>{formatDateTime(booking.waitlistedAt, event.timezone)}</dd></>}
            <dt className="text-gray-600 dark:text-gray-400">Personen</dt><dd>{booking.partySize}</dd>
            <dt className="text-gray-600 dark:text-gray-400">Name</dt><dd>{booking.name}</dd>
            <dt className="text-gray-600 dark:text-gray-400">E-Mail</dt><dd>{booking.email ?? '–'}</dd>
            {fromRsvp && <><dt className="text-gray-600 dark:text-gray-400">Über</dt><dd>deine Zusage in rsvp-app</dd></>}
            {booking.phone && <><dt className="text-gray-600 dark:text-gray-400">Telefon</dt><dd>{booking.phone}</dd></>}
            {booking.note && <><dt className="text-gray-600 dark:text-gray-400">Anmerkung</dt><dd className="whitespace-pre-line">{booking.note}</dd></>}
          </dl>
        </div>

        {waiting && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              Wird ein passender Tisch frei, bekommst du ein Angebot per Mail. Es gilt {event.offerTtlHours} {event.offerTtlHours === 1 ? 'Stunde' : 'Stunden'}
              {' '}(höchstens bis Buchungsschluss). Die Reihenfolge richtet sich nach dem Zeitpunkt der Anmeldung – Gruppen, für die ein frei
              gewordener Tisch passt, kommen zuerst dran.
            </p>
            <ManageButtonForm action={leaveWaitlistAction} bookingId={booking.id} token={token} label="Von der Warteliste austragen" confirmMessage="Wirklich von der Warteliste austragen?" />
          </div>
        )}

        {offerOpen && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3 border-2 border-green-300 dark:border-green-700">
            <h2 className="font-semibold">{event.mode === 'SEAT' ? 'Plätze sind für euch frei' : 'Ein Tisch ist für euch frei'}</h2>
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {booking.placeLabel}: für euch reserviert bis <strong>{formatDateTime(booking.expiresAt!, event.timezone)}</strong>.
              Nimmst du das Angebot bis dahin nicht an, geht es an die nächste Gruppe.
            </p>
            {bookable
              ? <ManageButtonForm action={acceptOfferAction} bookingId={booking.id} token={token} label="Angebot annehmen" primary />
              : <Notice tone="info">Die Buchung ist inzwischen geschlossen – das Angebot lässt sich nicht mehr annehmen. Bei Fragen wende dich an die Veranstalter*innen.</Notice>}
            <ManageButtonForm action={declineOfferAction} bookingId={booking.id} token={token} label="Angebot ablehnen" confirmMessage="Angebot wirklich ablehnen? Dein Eintrag auf der Warteliste endet damit." />
          </div>
        )}

        {editable ? (
          <>
            {!changeable && <Notice tone="info">{CHANGES_CLOSED}</Notice>}
            {changeable && <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
              <h2 className="font-semibold">Buchung ändern</h2>
              <p className="text-sm text-gray-600 dark:text-gray-400">Möglich bis {formatDateTime(selfEditDeadline(event), event.timezone)}.</p>
              <ChangeForm values={{
                bookingId: booking.id, token, name: booking.name, phone: booking.phone ?? '', note: booking.note ?? '',
                partySize: rsvpParty ?? booking.partySize, fixedFromRsvp: fromRsvp, unitKey: booking.table?.key ?? '', requirePhone: event.requirePhone, tables,
                seats: seatData && layout.ok ? {
                  layout: layout.layout, backgroundUrl: event.backgroundFile ? `/${event.slug}/background?v=${event.backgroundFile.slice(0, 8)}` : null,
                  seats: seatData.seats, groups: seatData.groups, initial: booking.places.map(p => p.key), max: rsvpParty ?? event.maxSeatsPerBooking
                } : undefined
              }} />
            </div>}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-2">
              <h2 className="font-semibold">Stornieren</h2>
              <CancelForm bookingId={booking.id} token={token} />
            </div>
          </>
        ) : booking.status === 'CONFIRMED' && (
          <Notice tone="info">
            Änderungen und Stornierungen sind nur bis {formatDateTime(selfEditDeadline(event), event.timezone)} selbst möglich.
            Bitte wende dich an die Veranstalter*innen{event.replyTo ? ` (${event.replyTo})` : ''}.
          </Notice>
        )}
        <p className="text-xs text-gray-600 dark:text-gray-400">
          Dieser Link ist dein persönlicher Zugang zu deiner Buchung – bitte gib ihn nicht weiter.
        </p>
      </div>
    </main>
  )
}
