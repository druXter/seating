// app/account/page.tsx
import { ConfirmForm, inputClass, labelClass, Notice, SubmitButton } from '../ui/kit'
import { prisma } from '../lib/prisma'
import { requireUser } from '../lib/auth'
import { isMailConfigured } from '../lib/mail'
import { MIN_PASSWORD_LENGTH } from '../lib/password'
import { ROLE_LABELS } from '../lib/roles'
import { getIdps, idpLabel, issuerLabel } from '../lib/suite'
import { changePassword, requestFirstPassword, unlinkIdentity } from '../auth-actions'

export const dynamic = 'force-dynamic'

const ERRORS: Record<string, string> = {
  wrongpassword: 'Das aktuelle Passwort ist falsch.',
  mismatch: 'Die beiden neuen Passwörter stimmen nicht überein.',
  weak: `Das neue Passwort ist zu schwach: mindestens ${MIN_PASSWORD_LENGTH} Zeichen, nicht zu naheliegend und nicht deine E-Mail-Adresse.`,
  locked: 'Zu viele Fehlversuche. Bitte warte etwa 15 Minuten.',
  linklimit: 'Du hast schon mehrere Links angefordert. Bitte warte etwa eine Stunde.',
  nomail: 'Die Mail konnte nicht verschickt werden. Bitte versuche es später erneut.',
  nopassword: 'Für dieses Konto ist kein Passwort hinterlegt - die Anmeldung läuft über ein anderes Tool.',
  lastlogin: 'Das ist deine einzige Anmeldemöglichkeit - ohne sie kämst du nicht mehr in dein Konto. Die Verknüpfung bleibt.',
  nochain: 'Dieses Konto wird über ein anderes Tool angemeldet und kann deshalb keine Anmeldung für weitere Tools bestätigen.',
  'linked-other': 'Dieses Konto des anderen Tools ist bereits mit einem anderen Konto hier verknüpft.',
  'idp-unreachable': 'Das andere Tool ist gerade nicht erreichbar. Bitte versuche es später erneut.',
  sso: 'Die Verknüpfung mit dem anderen Tool ist fehlgeschlagen. Bitte versuche es erneut.'
}

// Verknüpfte Konten anderer Tools (Föderation über suite-kit, app/api/suite/*): Verknüpfen geht nur aus
// einer bestehenden Sitzung heraus, nie automatisch über die E-Mail-Adresse.
export default async function AccountPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string; passwordChanged?: string; passwordLink?: string; linked?: string; unlinked?: string }>
}) {
  const user = await requireUser('/account')
  const { error, passwordChanged, passwordLink, linked, unlinked } = await searchParams

  const identities = await prisma.externalIdentity.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })
  const linkable = getIdps().filter(idp => !identities.some(i => i.issuer === idp.issuer))

  return (
    <main className="py-8 px-4">
      <div className="max-w-xl mx-auto space-y-6 text-gray-900 dark:text-gray-100">
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
          <h1 className="text-2xl font-semibold">Mein Konto</h1>
          {passwordChanged === '1' && <Notice tone="success">Passwort geändert. Andere Geräte wurden abgemeldet.</Notice>}
          {passwordLink === '1' && <Notice tone="success">Link verschickt an {user.email}. Er gilt 1 Stunde.</Notice>}
          {linked === '1' && <Notice tone="success">Konto verknüpft.</Notice>}
          {unlinked === '1' && <Notice tone="success">Verknüpfung entfernt.</Notice>}
          {error && ERRORS[error] && <Notice tone="error">{ERRORS[error]}</Notice>}

          <dl className="text-sm grid grid-cols-[8rem_1fr] gap-y-1">
            <dt className="text-gray-600 dark:text-gray-400">E-Mail</dt>
            <dd>{user.email}</dd>
            {user.name && (<><dt className="text-gray-600 dark:text-gray-400">Name</dt><dd>{user.name}</dd></>)}
            <dt className="text-gray-600 dark:text-gray-400">Rolle</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
          </dl>
        </div>

        {!user.hasPassword && isMailConfigured() && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
            <h2 className="font-semibold">Eigenes Passwort festlegen</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Du meldest dich hier bisher nur über ein anderes Tool an. Mit einem eigenen Passwort kommst du auch hinein,
              wenn das andere Tool nicht erreichbar ist. Wir schicken dir dafür einen Link an {user.email}.
            </p>
            <form action={requestFirstPassword}>
              <SubmitButton>Link zuschicken</SubmitButton>
            </form>
          </div>
        )}

        {user.hasPassword && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
            <h2 className="font-semibold">Passwort ändern</h2>
            <form action={changePassword} className="space-y-3">
              <div>
                <label htmlFor="currentPassword" className={labelClass}>Aktuelles Passwort</label>
                <input
                  id="currentPassword" type="password" name="currentPassword" required autoComplete="current-password"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="newPassword" className={labelClass}>Neues Passwort</label>
                <input
                  id="newPassword" type="password" name="newPassword" required minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password" className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="newPasswordConfirm" className={labelClass}>Neues Passwort wiederholen</label>
                <input
                  id="newPasswordConfirm" type="password" name="newPasswordConfirm" required minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password" className={inputClass}
                />
              </div>
              <SubmitButton>Passwort ändern</SubmitButton>
            </form>
          </div>
        )}

        {(identities.length > 0 || linkable.length > 0) && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 space-y-3">
            <h2 className="font-semibold">Verknüpfte Konten anderer Tools</h2>
            <p className="text-xs text-gray-600 dark:text-gray-400">
              Damit meldest du dich hier ohne eigenes Passwort an. Dein Passwort dort erfährt Seating nie.
            </p>

            {identities.map(identity => (
              <div key={identity.id} className="flex items-center justify-between gap-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                <span>{issuerLabel(identity.issuer)}</span>
                <ConfirmForm action={unlinkIdentity} message="Verknüpfung wirklich entfernen?">
                  <input type="hidden" name="identityId" value={identity.id} />
                  <button type="submit" className="text-red-700 dark:text-red-300 hover:underline">Entfernen</button>
                </ConfirmForm>
              </div>
            ))}

            {linkable.map(idp => (
              // Bewusst <a> statt <Link>: ein Route Handler, der nicht vorab geladen werden soll.
              <a
                key={idp.issuer}
                href={`/api/suite/login?mode=link&idp=${encodeURIComponent(idp.issuer)}&next=${encodeURIComponent('/account')}`}
                className="block text-center border border-gray-300 dark:border-gray-600 rounded-lg py-2 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                Mit {idpLabel(idp)} verknüpfen
              </a>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
