// app/datenschutz/page.tsx
import Link from 'next/link'

// ENTWURF: Beschreibt, was dieses Tool tatsächlich speichert und verarbeitet. Er ersetzt keine
// Rechtsberatung - vor dem Einsatz mit Externen bitte einmal prüfen lassen und bei jeder
// Änderung der Datenverarbeitung mitpflegen. Stand: Phase 8 (Konten der Veranstalter*innen,
// Raumpläne mit Hintergrundbildern, Events mit öffentlicher Planansicht und Freigaben, Tischbuchung
// ohne Konto mit Mail-Bestätigung, Verwaltungslink, Buchungsmails mit .ics und Löschfristen;
// Buchungsverwaltung durch Veranstalter*innen mit interner Notiz, Rundmail und CSV-Export;
// Warteliste mit Nachrück-Angebot, Phase 4b; Einzelplätze, Phase 5; Sitzordnung mit Gästeliste der
// Veranstalter*innen, Phase 6; Anbindung an rsvp-app, Phase 7; Anmeldung mit Konten anderer Tools der
// Suite, Phase 8; installierbare App mit Service Worker).
//
// Liest Verantwortlichen- und Infrastruktur-Angaben zur Laufzeit aus der (nicht
// versionierten) .env, analog zu app/impressum/page.tsx - force-dynamic verhindert, dass
// Next die Platzhalter beim Docker-Build dauerhaft in die statische HTML einbrennt.
export const dynamic = 'force-dynamic'

export default function DatenschutzPage() {
  const name = process.env.IMPRESSUM_NAME || '[Dein Vorname] [Dein Nachname]'
  const street = process.env.IMPRESSUM_STREET || '[Deine Straße und Hausnummer]'
  const zip = process.env.IMPRESSUM_ZIP || '[PLZ]'
  const city = process.env.IMPRESSUM_CITY || '[Ort]'
  const email = process.env.IMPRESSUM_EMAIL || '[Deine E-Mail-Adresse]'
  const phone = process.env.IMPRESSUM_PHONE || '[Deine Telefonnummer - Optional]'
  const smtpHost = process.env.SMTP_HOST || '[E-Mail-Server noch nicht konfiguriert]'

  return (
    <main className="py-8 px-4">
      <div className="max-w-3xl mx-auto bg-white dark:bg-gray-800 p-6 sm:p-8 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm text-gray-800 dark:text-gray-200 space-y-6">
        <h1 className="text-2xl font-semibold border-b border-gray-200 dark:border-gray-700 pb-4">Datenschutzerklärung</h1>

        <div>
          <h2 className="font-semibold text-lg">1. Verantwortlicher</h2>
          <p className="mt-2">
            Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO) für die Datenverarbeitung auf dieser
            Website ist:
          </p>
          <p className="mt-2">
            {name}<br />
            {street}<br />
            {zip} {city}<br />
            E-Mail: {email}<br />
            Telefon: {phone}
          </p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            Weitere Angaben findest du im <Link href="/impressum" className="underline">Impressum</Link>.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">2. Worum es geht</h2>
          <p className="mt-2">
            Mit dieser Anwendung verwalten Veranstalter*innen Raumpläne und Sitzplätze für Veranstaltungen. Ein Konto
            brauchen nur Personen, die Veranstaltungen anlegen oder verwalten. Wir verarbeiten nur, was dafür nötig ist
            (Art. 6 Abs. 1 lit. b und f DSGVO - Bereitstellung der Funktionen bzw. Betrieb und Sicherheit der
            Anwendung). Es gibt kein Tracking und keine Analyse-Werkzeuge.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">3. Konto (für Veranstalter*innen)</h2>
          <p className="mt-2">Für ein Konto speichern wir:</p>
          <ul className="list-disc list-inside mt-2 space-y-1 text-sm">
            <li>E-Mail-Adresse, optional einen Namen, deine Rolle, den Zeitpunkt der Anlage und der letzten Anmeldung,</li>
            <li>dein Passwort ausschließlich als <strong>Hash</strong> (scrypt) - niemals im Klartext,</li>
            <li>
              deine Anmelde-Sitzungen (nur ein Hash des Sitzungs-Tokens und das Ablaufdatum, 30 Tage) sowie
              Einmal-Links für Einladung, Passwort-Reset und erstes Passwort (ebenfalls nur als Hash, befristet).
            </li>
          </ul>
          <p className="mt-2">
            Konten werden nicht öffentlich registriert, sondern von einer berechtigten Person eingeladen oder - falls
            eingerichtet - durch die Anmeldung mit einem Konto eines anderen Tools angelegt (Punkt 3a). Solche Konten
            haben bei uns kein Passwort.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">3a. Anmeldung mit dem Konto eines anderen Tools (optional)</h2>
          <p className="mt-2">
            Ist dies vom Betreiber eingerichtet, kannst du dich hier mit einem Konto eines verbundenen Tools anmelden
            (z.B. rsvp-app), und umgekehrt kann man sich dort mit einem Konto von hier anmelden. Das geschieht{' '}
            <strong>nur, wenn du es aktiv anstößt</strong>, und nur zwischen Tools, die der Betreiber ausdrücklich
            freigegeben hat.
          </p>
          <p className="mt-2">
            Dabei übermittelt das Tool, bei dem du angemeldet bist, an das andere Tool eine kurz gültige (etwa eine
            Minute), digital signierte Bestätigung mit <strong>deiner Konto-Kennung, E-Mail-Adresse, ggf. deinem
            Namen und deiner Rolle</strong>. Dein Passwort und deine Sitzung werden nie übermittelt. Wir speichern zu
            einem verknüpften Konto nur, welches Tool es ist und die Konto-Kennung dort. Je nach Einstellung legen wir
            beim ersten Mal ein Konto (ohne Passwort) für dich an, oder du verknüpfst ein bestehendes Konto selbst unter
            &quot;Mein Konto&quot;. Dort kannst du die Verknüpfung auch wieder entfernen oder dir einen Link zuschicken
            lassen, um ein eigenes Passwort festzulegen (dann kommst du auch ohne das andere Tool hinein). Ändert sich deine
            E-Mail-Adresse beim anderen Tool, übernehmen wir sie bei der nächsten Anmeldung, wenn dein Konto hier
            kein eigenes Passwort hat.
          </p>
          <p className="mt-2">
            Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (die von dir angestoßene Anmeldung).
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">4. Raumpläne, Veranstaltungen und hochgeladene Bilder</h2>
          <p className="mt-2">
            Veranstalter*innen können Raumpläne anlegen und optional ein Bild (z.B. einen Grundriss) als Hintergrund
            hochladen. Gespeichert werden der Plan, sein Name, das Konto, dem er gehört, und das Bild als Datei auf unserem
            Server. Sehen können Plan und Bild nur das besitzende Konto und Administrator*innen sowie – wenn der Plan
            ausdrücklich als gemeinsame Vorlage angeboten wird – andere angemeldete Veranstalter*innen. Öffentlich
            abrufbar ist beides nicht.
          </p>
          <p className="mt-2">
            Raumpläne sollen keine personenbezogenen Daten enthalten; bitte lade keine Bilder hoch, auf denen Personen oder
            Namen zu sehen sind. Beim Hochladen entfernen wir die in der Bilddatei mitgespeicherten Angaben (EXIF, XMP,
            IPTC – etwa Aufnahmeort, Gerät und Zeitpunkt eines Fotos); das Bild selbst bleibt unverändert. Ein Plan bleibt gespeichert, bis er gelöscht wird; mit dem Löschen verschwindet auch das
            Bild. Wird ein Konto gelöscht, gehen seine Raumpläne an eine*n Administrator*in über.
          </p>
          <p className="mt-2">
            Für eine Veranstaltung speichern wir Titel, Adresse der Veranstaltungsseite, Beschreibung, Ort, Zeiten und
            Einstellungen, eine Kopie des Raumplans (mit Bild), das Konto, dem sie gehört, und die Konten, für die sie
            freigegeben wurde. Veröffentlichte Veranstaltungsseiten sind für alle abrufbar, die den Link kennen (auch
            eingebettet auf anderen Webseiten), werden aber nicht für Suchmaschinen freigegeben. Sie zeigen im Plan und
            in der Tischliste nur, ob ein Tisch <strong>frei oder belegt</strong> ist – nie, wer ihn gebucht hat.
            Die Angabe „Wie viele Personen seid ihr?“ zum Hervorheben passender Tische wird nur in deinem Browser
            ausgewertet und nicht an uns übertragen. Wird ein Konto gelöscht, gehen seine Veranstaltungen an eine*n
            Administrator*in über.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">5. Buchen eines Tisches (ohne Konto)</h2>
          <p className="mt-2">
            Wenn du einen Tisch buchst, speichern wir deinen <strong>Namen</strong>, deine{' '}
            <strong>E-Mail-Adresse</strong>, die <strong>Personenzahl</strong>, den gewählten Tisch bzw. die gewählten Plätze, eine optionale
            Anmerkung und – nur wenn du sie angibst oder die Veranstaltung sie verlangt – deine{' '}
            <strong>Telefonnummer</strong>, dazu die Zeitpunkte von Buchung, Bestätigung, Änderungen und Stornierung.
            Rechtsgrundlage ist die Durchführung der Buchung (Art. 6 Abs. 1 lit. b DSGVO).
          </p>
          <p className="mt-2">
            Die Buchung gilt erst, wenn du deine E-Mail-Adresse per Link oder 6-stelligem Code bestätigst. Link und Code
            speichern wir nur als Hash bzw. mit einem geheimen Schlüssel verrechnet und löschen sie mit der Bestätigung.
            Bis dahin ist der Tisch kurz für dich reserviert (voreingestellt 30 Minuten); ohne Bestätigung verfällt die
            Reservierung. Solange sie unbestätigt ist, speichern wir außerdem einen Hash deiner IP-Adresse, um die Zahl
            gleichzeitiger Reservierungen zu begrenzen – er wird mit der Bestätigung oder dem Verfall gelöscht.
          </p>
          <p className="mt-2">
            Weil jede*r eine beliebige Adresse eintippen kann, schicken wir an eine noch unbestätigte Adresse keine frei
            gewählten Angaben (auch nicht den Namen), und eine unbestätigte Reservierung unter deiner Adresse hindert dich
            nicht am Buchen: Buchst du selbst, verfällt sie. Hat deine Adresse für die Veranstaltung schon eine Buchung,
            wird keine zweite daraus; die neue Anfrage hält den gewählten Tisch nur bis zu ihrer Frist, und du bekommst
            per Mail einen Hinweis mit dem Link zu deiner bestehenden Buchung. Korrigieren die Veranstalter*innen eine
            vertippte Adresse, speichern wir die alte nicht im Änderungsprotokoll.
          </p>
          <p className="mt-2">
            Deine Angaben sehen nur die Veranstalter*innen dieser Veranstaltung (die Konten, die sie verwalten). Auf der
            öffentlichen Seite erscheint dein Tisch nur als „belegt“ – ohne Namen. Mit dem persönlichen Link aus der
            Bestätigungsmail kannst du deine Buchung ansehen, ändern und stornieren; wer diesen Link hat, kann das
            ebenfalls – gib ihn deshalb nicht weiter. Welche Mails wir dir geschickt haben und welche Änderungen es an
            der Buchung gab, protokollieren wir (Art, Zeitpunkt, Empfängeradresse, Zustellstatus bzw. alte und neue
            Werte), um Rückfragen beantworten zu können.
          </p>
          <p className="mt-2">
            Die Veranstalter*innen können deine Buchung ändern (z. B. einen anderen Tisch zuweisen), stornieren oder
            löschen – darüber informieren sie dich in der Regel per Mail mit einer Gegenüberstellung alt/neu. Sie können
            zu einer Buchung eine <strong>interne Notiz</strong> hinterlegen (z. B. „Rollstuhlplatz“), die du nicht
            siehst, und die Buchungen für die Durchführung der Veranstaltung als Liste ausdrucken oder als CSV-Datei
            exportieren (z. B. Tischliste für den Einlass). Für den Export sind die Veranstalter*innen selbst
            verantwortlich; wir empfehlen, ihn nach der Veranstaltung zu löschen.
          </p>
          <p className="mt-2">
            Reservierst du telefonisch oder auf anderem Weg, können die Veranstalter*innen die Buchung auch selbst
            anlegen – dann mit den Angaben, die du ihnen gibst; eine E-Mail-Adresse ist dafür nicht nötig (ohne Adresse
            bekommst du keine Mails und keinen persönlichen Link).
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">5a. Warteliste</h2>
          <p className="mt-2">
            Ist für deine Gruppe gerade kein passender Tisch frei, kannst du dich auf die Warteliste setzen. Wir speichern
            dieselben Angaben wie bei einer Buchung (ohne Tisch) und den Zeitpunkt deines Eintrags, der die Reihenfolge
            bestimmt. Der Eintrag gilt erst, wenn du deine E-Mail-Adresse per Link oder Code bestätigst; unbestätigte Einträge
            verfallen nach 24 Stunden.
          </p>
          <p className="mt-2">
            Wird ein passender Tisch frei, reservieren wir ihn für eine begrenzte Zeit für dich und schicken dir ein Angebot
            per Mail. Nimmst du es an, wird daraus eine Buchung (siehe Punkt 5). Lehnst du ab, reagierst du nicht rechtzeitig
            oder trägst du dich aus, endet der Eintrag. Die Veranstalter*innen sehen die Warteliste und können dir auch direkt
            einen Tisch zuweisen. Rechtsgrundlage ist wie bei der Buchung Art. 6 Abs. 1 lit. b DSGVO; zur Speicherdauer siehe
            Punkt 10 (beendete Einträge wie stornierte Buchungen).
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">5b. Sitzordnung (Gästeliste der Veranstalter*innen)</h2>
          <p className="mt-2">
            Bei manchen Veranstaltungen (z. B. einer Hochzeit) bucht man nicht selbst, sondern die Veranstalter*innen legen
            fest, wer wo sitzt. Dafür tragen sie ihre Gäste ein – von Hand oder aus einer eigenen Liste (CSV-Datei). Wir
            speichern dann nur die <strong>Namen</strong> der Gäste, ihre Zuordnung zu Gruppen (z. B. „Familie Muster“), den
            zugewiesenen <strong>Platz</strong> und eine <strong>interne Notiz</strong> der Veranstalter*innen (z. B.
            Essenswünsche), dazu ein Protokoll, wer wann wen auf welchen Platz gesetzt hat. E-Mail-Adressen oder
            Telefonnummern werden dafür nicht erfasst, und Gäste bekommen von diesem Dienst keine Mails.
          </p>
          <p className="mt-2">
            Die Sitzordnung sehen nur die Veranstalter*innen und die Konten, denen sie die Veranstaltung freigegeben haben;
            sie können sie ausdrucken (Tischliste, Tischkarten) oder als CSV-Datei herunterladen. Die öffentliche Seite der
            Veranstaltung zeigt keine Namen, nur welche Plätze besetzt sind. Ist die Veranstaltung mit rsvp-app verknüpft
            (Punkt 5c), können die Veranstalter*innen zusätzlich einschalten, dass Gäste mit Zusage über „Sitzplatz“ die
            Sitzordnung sehen: <strong>nur Namen und Plätze</strong> der platzierten Gäste, ohne Gruppen, Notizen oder
            Kontaktdaten, und nur über den kurz gültigen, signierten Link aus rsvp-app. Rechtsgrundlage ist das berechtigte Interesse der
            Veranstalter*innen an der Organisation ihrer Veranstaltung (Art. 6 Abs. 1 lit. f DSGVO). Zur Speicherdauer siehe
            Punkt 10 (abgesagte Gruppen wie stornierte Buchungen).
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">5c. Sitzplatz über deine Zusage in rsvp-app</h2>
          <p className="mt-2">
            Manche Veranstaltungen sind mit einem Termin in rsvp-app verknüpft, dem Anmeldetool der Veranstalter*innen. Wählst
            du dort bei deiner Zusage „Sitzplatz wählen“, übergibt rsvp-app uns über einen kurz gültigen, signierten Link
            deinen <strong>Namen</strong>, ggf. deine <strong>E-Mail-Adresse</strong>, die Zahl und – falls angegeben – die
            <strong> Namen deiner Begleitungen</strong> sowie eine Kennung deiner Zusage. Damit legen wir deine Buchung an
            (ohne weitere Bestätigung per Mail) und schicken dir, wenn wir eine Adresse haben, die Bestätigung mit
            Kalendereintrag. Ändert sich deine Zusage oder sagst du ab, teilt rsvp-app uns das mit; eine Absage storniert
            deine Buchung. Damit ein älterer Link danach nicht mehr bucht, merken wir uns zu jeder Zusage den zuletzt
            gemeldeten Stand – nur die Kennung der Zusage, ob sie gilt, die Personenzahl und den Zeitpunkt, ohne Namen oder
            Adresse. Er wird mit der Veranstaltung gelöscht (Punkt 10). Bevor wir über deine Zusage buchen, fragen wir bei
            rsvp-app nach, ob sie noch gilt und für wie viele Personen – dabei geht nur die Kennung deiner Zusage hin, und es
            kommt nur diese Auskunft zurück.
          </p>
          <p className="mt-2">
            Bei einer Sitzordnung (Punkt 5b) können die Veranstalter*innen die Gästeliste aus rsvp-app übernehmen – dann
            speichern wir die Namen von dort, aber keine Kontaktdaten. In beiden Fällen melden wir <strong>deinen Platz</strong>
            (z. B. „Tisch 7, Plätze 3, 4“) an rsvp-app zurück, damit du ihn dort siehst und er beim Einlass angezeigt werden kann,
            und – soweit bekannt – Tisch und Platz jeder Person deiner Gruppe, damit die Küche weiß, was an welchen Tisch geht.
            Rechtsgrundlage ist die Durchführung deiner Anmeldung und Buchung (Art. 6 Abs. 1 lit. b DSGVO); zur Speicherdauer
            siehe Punkt 10.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">6. Schutz vor Missbrauch (Drosselung)</h2>
          <p className="mt-2">
            Um das Erraten von Passwörtern und das massenhafte Auslösen von Mails zu verhindern, zählen wir
            fehlgeschlagene Anmeldeversuche, Passwort-Reset-Anfragen, Reservierungen, Code-Eingaben und angeforderte
            Bestätigungsmails. Dazu wird deine{' '}
            <strong>IP-Adresse</strong> (bei IPv6 nur der vordere Teil, der deinen Anschluss kennzeichnet) ausgelesen und
            zusammen mit der eingegebenen E-Mail-Adresse{' '}
            <strong>nur als nicht umkehrbarer Hash</strong> für ein kurzes Zeitfenster (15 Minuten bzw. 1 Stunde)
            gespeichert; veraltete Zähler werden nach spätestens 24 Stunden entfernt. Rechtsgrundlage ist unser
            berechtigtes Interesse an der Sicherheit der Anwendung (Art. 6 Abs. 1 lit. f DSGVO).
          </p>
          <p className="mt-2">
            <strong>Rechenaufgabe vor dem Absenden (Bot-Schutz):</strong> Bevor eine Reservierung, ein Eintrag auf der Warteliste oder die Anfrage deiner Links abgeschickt wird, löst dein
            Browser im Hintergrund eine kleine Rechenaufgabe, die unser Server stellt und prüft. Das hält automatisierte
            Massen-Anfragen ab. Dabei werden keine Cookies gesetzt, keine Dienste Dritter eingebunden und keine Daten über
            dich gespeichert; der Server merkt sich nur für höchstens 10 Minuten, welche Aufgabe schon gelöst wurde. Ohne
            JavaScript lassen sich diese Formulare deshalb nicht abschicken.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">7. E-Mails</h2>
          <p className="mt-2">
            Wir verschicken E-Mails nur für Kontofunktionen (Einladung zu einem neuen Konto, auf Wunsch angeforderter
            Passwort-Reset) und für deine Buchung: die Bitte um Bestätigung (mit Link und Code), die Bestätigung mit
            Kalenderdatei und persönlichem Link, Änderungen und Stornierungen (durch dich oder die Veranstalter*innen),
            einen neuen persönlichen Link, falls der alte ersetzt wurde, einen Hinweis, falls mit deiner Adresse erneut
            gebucht werden sollte, für die Warteliste die Bitte um Bestätigung, die Bestätigung deines Eintrags, ein Angebot
            für einen frei gewordenen Tisch und ggf. den Hinweis, dass das Angebot verfallen ist, sowie <strong>Rundmails der Veranstalter*innen</strong> zur Veranstaltung, für die
            du gebucht hast (z. B. geänderte Einlasszeiten). Antworten auf Buchungsmails gehen an die Veranstalter*innen, sofern sie
            eine Antwortadresse hinterlegt haben. Gibst du auf der Startseite deine E-Mail-Adresse ein, schicken wir an sie
            die persönlichen Links zu allen kommenden Buchungen; die Eingabe selbst speichern wir nicht, und die Seite
            antwortet immer gleich. Werbung oder Newsletter gibt es nicht.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">8. Cookies</h2>
          <p className="mt-2">
            Wir setzen ausschließlich technisch notwendige Cookies ein (Art. 6 Abs. 1 lit. b/f DSGVO, § 25 Abs. 2 Nr. 2
            TDDDG) - eine Einwilligung ist dafür nicht erforderlich. Es gibt keine Tracking-, Analyse- oder
            Marketing-Cookies.
          </p>
          <ul className="list-disc list-inside mt-2 space-y-1 text-sm">
            <li><code>__Host-session</code> - Anmeldung an deinem Konto (30 Tage)</li>
            <li><code>__Host-suite-state</code> - nur während einer Anmeldung über ein anderes Tool (höchstens 10 Minuten)</li>
            <li><code>invite_link</code> - nur kurz (2 Minuten), wenn ein Konto einen Einladungslink zum Weitergeben angezeigt bekommt</li>
          </ul>
          <p className="mt-2">
            <strong>Installation als App:</strong> Seating lässt sich auf dem Gerät als App installieren. Dafür
            registriert dein Browser einen Service Worker. Er speichert ausschließlich eine statische Seite
            (&quot;Du bist offline&quot;) zwischen - keine Buchungen, keine Konto- oder Verwaltungsseiten und keine
            personenbezogenen Daten. Er schickt nichts an uns und ist über die Website-Einstellungen deines Browsers
            jederzeit entfernbar.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">9. Empfänger und Auftragsverarbeiter</h2>
          <p className="mt-2">
            <strong>E-Mail-Versand:</strong> Einladungs-, Passwort-Reset- und Buchungsmails versenden wir über den
            E-Mail-Server <code>{smtpHost}</code>. Mit dem Betreiber dieses Servers besteht, soweit es sich um einen
            externen Anbieter handelt, ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO.
          </p>
          <p className="mt-2">
            <strong>rsvp-app:</strong> Bei Veranstaltungen, die mit rsvp-app verknüpft sind, tauschen beide Tools die unter
            Punkt 5c genannten Angaben direkt miteinander aus (signiert, über eine verschlüsselte Verbindung). Andere
            Veranstaltungen sind davon nicht betroffen.
          </p>
          <p className="mt-2">
            <strong>Andere Tools der Suite:</strong> Meldest du dich über ein anderes Tool an oder mit deinem Konto von hier
            bei einem anderen Tool, gehen die unter Punkt 3a genannten Angaben direkt an dieses Tool - nur an Tools, die
            der Betreiber freigegeben hat.
          </p>
          <p className="mt-2">
            <strong>Hosting:</strong> Diese Anwendung wird auf einem vom Verantwortlichen selbst betriebenen und
            administrierten Server gehostet. Die Daten liegen nur dort; einen externen Hosting-Anbieter gibt es nicht.
          </p>
          <p className="mt-2">
            <strong>Cloudflare (Erreichbarkeit und Schutz):</strong> Der Server ist nicht direkt aus dem Internet erreichbar.
            Alle Aufrufe dieser Anwendung laufen verschlüsselt über das Netz der Cloudflare, Inc. (101 Townsend St., San
            Francisco, CA 94107, USA), das die Verbindung zum Server herstellt (Cloudflare Tunnel) und ihn vor Angriffen und
            Überlastung schützt. Dabei verarbeitet Cloudflare technisch zwangsläufig alles, was beim Aufruf übertragen wird
            - IP-Adresse, Browserangaben, Cookies und die Inhalte von Seiten und Formularen - und führt dazu Protokolle;
            öffentliche Dateien wie Bilder und Skripte können bei Cloudflare zwischengespeichert werden. Cloudflare handelt
            als Auftragsverarbeiter (Art. 28 DSGVO) nach dem Auftragsverarbeitungsvertrag, der Teil der
            Nutzungsbedingungen von Cloudflare ist. Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren und
            zuverlässigen Betrieb (Art. 6 Abs. 1 lit. f DSGVO). Cloudflare ist nach dem EU-US Data Privacy Framework
            zertifiziert (Angemessenheitsbeschluss, Art. 45 DSGVO); zusätzlich gelten die Standardvertragsklauseln der
            EU-Kommission. Mehr unter{' '}
            <a href="https://www.cloudflare.com/de-de/privacypolicy/" className="underline">cloudflare.com/privacypolicy</a>.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">10. Speicherdauer</h2>
          <p className="mt-2">
            Ein Konto wird automatisch gelöscht, wenn du dich <strong>2 Jahre</strong> lang nicht mehr angemeldet
            hast und dir keine Raumpläne und Veranstaltungen mehr gehören - inklusive Sitzungen, Verknüpfungen zu anderen
            Tools und Freigaben.
            Konten mit Admin-Rolle sind von dieser
            automatischen Löschung ausgenommen.
            Unabhängig davon kannst du jederzeit unter der oben genannten Adresse um frühere Löschung deines Kontos
            bitten.
          </p>
          <p className="mt-2">
            Sitzungen laufen nach 30 Tagen ab, Einladungs- und Reset-Links nach 7 Tagen bzw. 1 Stunde und werden dann
            entfernt. Drossel-Zähler siehe Punkt 6.
          </p>
          <p className="mt-2">
            Veranstaltungen werden <strong>18 Monate nach ihrem Ende</strong> automatisch gelöscht, samt Raumplan, Bild,
            Freigaben und allen zugehörigen Buchungen.
          </p>
          <p className="mt-2">
            Verfallene und stornierte Buchungen, beendete Einträge der Warteliste und abgesagte Gruppen einer Sitzordnung
            löschen wir <strong>30 Tage</strong> nach ihrer letzten Änderung, samt
            Mail- und Änderungsprotokoll. Bestätigte Buchungen bleiben bis zur Löschung der Veranstaltung gespeichert
            (siehe oben) – oder bis die Veranstalter*innen sie früher löschen.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">11. Deine Rechte</h2>
          <p className="mt-2">
            Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16 DSGVO), Löschung (Art. 17 DSGVO),
            Einschränkung der Verarbeitung (Art. 18 DSGVO), Datenübertragbarkeit (Art. 20 DSGVO) und Widerspruch (Art.
            21 DSGVO). Bitte kontaktiere uns dafür über die oben genannte Adresse. Dein Passwort kannst du jederzeit
            unter &quot;Mein Konto&quot; selbst ändern.
          </p>
          <p className="mt-2">
            Unabhängig davon hast du das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren, wenn du der
            Ansicht bist, dass die Verarbeitung deiner Daten gegen die DSGVO verstößt.
          </p>
        </div>

        <div>
          <h2 className="font-semibold text-lg">12. Datensicherheit</h2>
          <p className="mt-2">
            Die Übertragung erfolgt verschlüsselt (TLS/HTTPS). Anmelde-Cookies sind <code>httpOnly</code> gesetzt und
            damit per JavaScript nicht auslesbar. Passwörter, Sitzungs-Tokens und Einmal-Links werden nur als Hash
            gespeichert, sodass eine Kopie der Datenbank allein keinen Zugang zu Konten ermöglicht.
          </p>
        </div>

        <div className="pt-6 border-t">
          <Link href="/" className="text-blue-600 dark:text-blue-400 hover:underline">
            &larr; Zurück zur Startseite
          </Link>
        </div>
      </div>
    </main>
  )
}
