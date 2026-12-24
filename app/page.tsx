// app/page.tsx
import { InstallHint } from './ui/kit'
import Link from 'next/link'
import { connection } from 'next/server'
import { APP_NAME } from './lib/app'
import { bookingAvailable } from './lib/booking-mail'
import MyLinksForm from './ui/my-links-form'

/**
 * Startseite. Buchende kommen über den Link zu ihrem Event (/<slug>) und sehen
 * diese Seite normalerweise nie - sie verrät deshalb bewusst keine Liste von Events.
 */
export default async function HomePage() {
  // SMTP und Secrets stehen erst zur Laufzeit fest, nicht beim Bauen
  await connection()
  return (
    <main className="flex items-center justify-center px-4 py-16">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 p-6 sm:p-8 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm space-y-4 text-gray-900 dark:text-gray-100">
        <h1 className="text-2xl font-semibold">{APP_NAME}</h1>
        <p className="text-gray-700 dark:text-gray-300">
          Raumpläne, Tischreservierung, Platzwahl und Sitzordnung für Veranstaltungen.
        </p>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Du möchtest einen Platz buchen? Nutze bitte den Link, den du von den Veranstalter*innen bekommen hast.
        </p>
        {bookingAvailable() && (
          <section id="meine-links" className="border-t border-gray-200 dark:border-gray-700 pt-4 space-y-3">
            <h2 className="font-semibold">Link zu deiner Buchung verloren?</h2>
            <MyLinksForm />
          </section>
        )}
        <p className="text-sm">
          <Link href="/login" className="text-blue-700 dark:text-blue-300 hover:underline">Anmelden für Veranstalter*innen</Link>
        </p>
        <InstallHint />
      </div>
    </main>
  )
}
