// app/verify/[bookingId]/[token]/page.tsx
import { Notice } from '../../../ui/kit'
import type { Metadata } from 'next'
import Link from 'next/link'
import { formatDateTime, formatRange } from '../../../lib/timezone'
import { bookingForVerifyLink } from '../../../lib/events/booking'
import { placeLabelOf } from '../../../lib/events/places'
import ConfirmButton from './confirm-button'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Buchung bestätigen', robots: { index: false, follow: false } }

/**
 * Zielseite des Links aus der Verifizierungsmail. GET zeigt nur an - bestätigt wird erst mit dem
 * Button (POST, siehe ../../actions.ts). Header: Regel "/verify/:path*" in next.config.ts
 * (kein Einbetten, kein Caching, kein Referer - der Token steht in der URL).
 */
export default async function VerifyPage({ params }: { params: Promise<{ bookingId: string; token: string }> }) {
  const { bookingId, token } = await params
  const booking = await bookingForVerifyLink(bookingId, token)
  const now = new Date()
  const placeLabel = booking ? await placeLabelOf(booking.id) : null
  // Reservierung oder (noch unbestätigter) Eintrag auf der Warteliste, jeweils innerhalb der Frist.
  const waitlist = booking?.status === 'WAITLISTED'
  const valid = booking && (booking.status === 'PENDING' || (waitlist && !booking.emailVerifiedAt)) && booking.expiresAt && booking.expiresAt > now

  return (
    <main className="flex items-center justify-center px-4 py-16">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 p-6 sm:p-8 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm space-y-4 text-gray-900 dark:text-gray-100">
        <h1 className="text-2xl font-semibold">{waitlist ? 'Eintrag auf der Warteliste bestätigen' : 'Buchung bestätigen'}</h1>
        {!booking ? (
          <Notice tone="error">
            Dieser Link ist ungültig, wurde schon verwendet oder durch eine neuere Mail ersetzt. Hast du bereits bestätigt,
            findest du den Link zu deiner Buchung in der Bestätigungsmail.
          </Notice>
        ) : !valid ? (
          <>
            <Notice tone="error">{waitlist ? 'Die Frist für die Bestätigung ist abgelaufen.' : 'Die Reservierung ist abgelaufen, der Tisch ist wieder frei.'}</Notice>
            <p className="text-sm"><Link href={`/${booking.event.slug}`} className="text-blue-700 dark:text-blue-300 underline">{waitlist ? 'Neu eintragen' : 'Neu buchen'}</Link></p>
          </>
        ) : (
          <>
            <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-gray-600 dark:text-gray-400">Veranstaltung</dt><dd>{booking.event.title}</dd>
              <dt className="text-gray-600 dark:text-gray-400">Wann</dt><dd>{formatRange(booking.event.startsAt, booking.event.endsAt, booking.event.timezone)}</dd>
              {!waitlist && <><dt className="text-gray-600 dark:text-gray-400">{booking.event.mode === 'SEAT' ? 'Plätze' : 'Tisch'}</dt><dd>{placeLabel}</dd></>}
              <dt className="text-gray-600 dark:text-gray-400">Personen</dt><dd>{booking.partySize}</dd>
              <dt className="text-gray-600 dark:text-gray-400">Name</dt><dd>{booking.name}</dd>
              {booking.phone && <><dt className="text-gray-600 dark:text-gray-400">Telefon</dt><dd>{booking.phone}</dd></>}
              {booking.note && <><dt className="text-gray-600 dark:text-gray-400">Anmerkung</dt><dd className="whitespace-pre-line break-words">{booking.note}</dd></>}
            </dl>
            {/* Audit S-11: Mit dem Klick gelten alle Angaben - auch die, die vielleicht jemand anderes eingetragen hat. */}
            <p className="text-sm text-gray-700 dark:text-gray-300">Stimmt etwas davon nicht, bestätige nicht und {waitlist ? 'trag dich neu ein' : 'buche neu'} – diese Angaben gelten sonst als deine.</p>
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {waitlist
                ? `Bitte bis ${formatDateTime(booking.expiresAt!, booking.event.timezone)} bestätigen. Mit dem Klick bestätigst du deine E-Mail-Adresse und stehst auf der Warteliste.`
                : `Reserviert bis ${formatDateTime(booking.expiresAt!, booking.event.timezone)}. Mit dem Klick bestätigst du deine E-Mail-Adresse, und die Buchung gilt.`}
            </p>
            <ConfirmButton bookingId={booking.id} token={token} label={waitlist ? 'Eintrag bestätigen' : 'Buchung bestätigen'} />
          </>
        )}
      </div>
    </main>
  )
}
