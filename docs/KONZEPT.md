# Seating – Konzept

Sitzplatz-Tool der App-Suite (siehe `suite-kit`). Wie alle Tools der Suite **eigenständig zuerst**: eigene Datenbank,
eigene Verwaltungskonten, eigenes Deployment. Anbindung an rsvp-app und Konto-Föderation sind optionale Zusätze.

Dieses Dokument ist die fachliche Grundlage. Alles unter "Offene Entscheidungen" ist noch nicht festgelegt.

---

## 1. Szenarien → zwei unabhängige Achsen

Statt pro Szenario eine eigene Logik zu bauen, hat jedes Event einen **Modus** (wer wählt was) und einen **Zugang**
(wer darf überhaupt buchen). Die Szenarien sind Kombinationen daraus.

| Modus | Wer wählt | Buchbare Einheit | Typisch |
| --- | --- | --- | --- |
| `TABLE` | Kund*in | ganzer Tisch für eine Gruppe | Tischreservierung für Gruppen |
| `SEAT` | Kund*in | einzelne Plätze (N Stück pro Buchung) | Kino, Winterball |
| `ASSIGNED` | nur Admin | einzelne Plätze, Personen werden zugeordnet | Hochzeit, Gala mit Sitzordnung |

| Zugang | Bedeutung | Mail-Verifizierung |
| --- | --- | --- |
| `OPEN` | Jede*r mit Link zum Event | ja, per Code/Link |
| `RSVP` | Nur mit gültiger Zusage aus einem verknüpften rsvp-app-Event | nein – Adresse ist durch rsvp-app bereits bestätigt |
| `NONE` | Keine Selbstbuchung (nur bei `ASSIGNED`) | – |

| Szenario | Modus | Zugang |
| --- | --- | --- |
| Tischbuchung für Gruppen | `TABLE` | `OPEN` (optional `RSVP`) |
| Kino | `SEAT` | `OPEN` |
| Winterball | `SEAT` | `RSVP` |
| Hochzeit | `ASSIGNED` | `NONE` (Gästeliste aus rsvp-app importiert) |

Der Admin kann in **allen** Modi Buchungen anlegen, verschieben, ändern und löschen.

---

## 2. Raumplan

### Vorlage und Event-Plan

* **Vorlagen** (`FloorPlan`) sind wiederverwendbare Raumpläne ("Festsaal", "Hörsaal M001").
* Beim Anlegen eines Events wird die Vorlage **kopiert** (Snapshot). Spätere Änderungen an der Vorlage verändern keine
  laufenden Events – sonst könnten gebuchte Tische verschwinden.
* Der Event-Plan ist danach separat bearbeitbar. Sobald Buchungen existieren, prüft der **Server**: belegte Einheiten
  dürfen nicht gelöscht, nicht unter die belegte Kapazität verkleinert und nicht auf „nicht buchbar“ gesetzt werden
  (Letzteres ergänzt in Phase 2). Umbenennen und Verschieben geht immer. Umgesetzt in `app/lib/events/save-layout.ts`
  (eine Transaktion: Version prüfen, abgelaufene Holds verfallen lassen, prüfen, Units abgleichen); zusätzlich
  verhindert die Datenbank das Löschen einer belegten Einheit (`Allocation.unit` mit `onDelete: NoAction`).
* „Plan aus Vorlage neu übernehmen“ (Phase 2): holt Plan und Hintergrundbild der Vorlage erneut, mit denselben
  Prüfungen. Nur für Konten, die die Vorlage selbst sehen dürfen.

### Elemente

| Typ | Beschreibung |
| --- | --- |
| `table` | rund, rechteckig, oval; Plätze werden automatisch rundherum erzeugt (Anzahl einstellbar, einzelne Seiten abschaltbar, z. B. Tafel an der Wand) |
| `seat` | einzelner Stuhl |
| `seatBlock` | Reihen-Generator (Kino/Saal): Reihen × Plätze, Reihenbeschriftung (A, B, …), Lücken/Gänge, Krümmung optional |
| `static` | nicht buchbar: Bühne, Tanzfläche, Bar, Buffet, Tür, Säule, Text-Label |
| Hintergrund | optional ein hochgeladener Grundriss als Unterlage (Deckkraft einstellbar) |

* Koordinaten in abstrakten Einheiten (Vorschlag: 1 Einheit = 1 cm), Darstellung als **SVG mit viewBox** – skaliert
  sauber, lässt sich stylen, drucken und für Screenreader beschriften.
* Jede buchbare Einheit hat einen **stabilen, unveränderlichen Schlüssel** (`key`, z. B. `t12`, `t12-s3`, `s5`,
  `blk1-r1-s12`) und ein frei änderbares **Label** ("Tisch 12", "Reihe A, Platz 12"). Buchungen referenzieren die
  Einheit, nie das Label. Plätze in Reihenblöcken bekommen ihren Schlüssel aus der **Position** (Reihe von vorne, Platz
  von links), nicht aus der Beschriftung – sonst würde eine geänderte Reihenzählung (A → C) Schlüssel verschieben
  (umgesetzt in Phase 1, `app/lib/floorplan/units.ts`). Element-Nummern laufen nur vorwärts (`nextId`); eine gelöschte
  Nummer wird nie neu vergeben.
* Import/Export als JSON mit `schemaVersion`, damit Pläne zwischen Instanzen wandern können. Format und Prüfregeln
  (zod): `app/lib/floorplan/schema.ts`. Ein Import legt immer einen neuen Plan an; das Hintergrundbild gehört nicht zur
  Datei.
* **Sichtbarkeit:** Pläne sind privat (besitzendes Konto und Admins). Jeder Plan lässt sich als **gemeinsame
  Vorlage** anbieten – andere Creator können ihn dann ansehen, exportieren und duplizieren, aber nicht ändern.
* **Hintergrundbild:** PNG/JPEG/WebP bis 5 MB, Dateiart am Inhalt erkannt (kein SVG), abgelegt als Datei mit
  Zufallsnamen außerhalb von `public/`, ausgeliefert nur an Konten mit Zugriff. Upload über einen Route Handler statt
  einer Server Action, damit das 1-MB-Limit der Server Actions für alle anderen Formulare bestehen bleibt.

### Editor (Admin)

Auswählen, Ziehen, Drehen, Duplizieren, Mehrfachauswahl, Raster mit Einrasten, Rückgängig/Wiederholen, Zoom/Pan.
Tastatursteuerung für Feinjustierung (Pfeiltasten). Kein schwergewichtiges Canvas-Framework nötig; SVG + Pointer Events
reicht für die zu erwartende Elementzahl (ein paar hundert).

### Modus `SEAT` (Phase 5, umgesetzt)

Umgesetzt in `app/lib/events/seat-rules.ts` (Regeln), `places.ts` (Prüfung gegen die Belegung, Belegung setzen) und
`app/ui/plan/seat-picker.tsx` (Platzwahl), mit diesen Festlegungen:

* Buchbar sind alle Platz-Einheiten: Plätze aus Reihenblöcken, einzelne Stühle, Plätze an Tischen (einzeln – ein
  belegter Platz sperrt den Tisch als Ganzes, aber nicht die übrigen Plätze daran; korrigiert in Phase 5, vorher
  hat die Belegungslogik einen Platz auf alle Plätze des Tisches übertragen). Tische selbst sind im Modus `SEAT`
  nicht buchbar.
* **Platzwahl:** selbst wählen (Plan oder gleichwertige Liste) plus „N Plätze nebeneinander vorschlagen“ (erster
  Treffer). Nebeneinander heißt: gleiche Reihe, aufeinanderfolgende Positionen ohne Gang (`aisles`) oder
  ausgelassenen Platz dazwischen; an einem Tisch beliebige Plätze desselben Tisches.
* `maxSeatsPerBooking` (Standard 10, 1–50) gilt für Buchende, nicht für Veranstalter\*innen; diese dürfen auch nicht
  buchbare, freie Plätze vergeben. `partySize` ist die Zahl der Plätze.
* **Lückenregel** (kein einzelner freier Platz zwischen Buchungen): **nicht erzwungen**, nur ein Hinweis – soll aber
  schnell nachrüstbar bleiben. Die Prüfung ist fertig und getestet (`singleGapProblems`, eingebunden in
  `validateSeatSelection` über `forbidSingleGaps`); `gapRuleFor(event)` liefert vorerst immer `false`. Nachrüsten:
  Event-Feld plus Checkbox, Wert in `gapRuleFor` zurückgeben.
* **Moduswechsel** `TABLE` ↔ `SEAT` nur ohne aktive Buchungen und Wartelisten-Einträge.
* Mails, `.ics`, Listen: Plätze in Kurzform (`compactSeatLabels`), Zeile „Plätze“ statt „Tisch“.
* Nebenbei behoben: Ein Mausklick auf eine Einheit im Plan kam wegen Pointer-Capture (für das Ziehen) nie bei ihr an;
  die Einheit wird jetzt beim Drücken gemerkt.

### Kundenansicht

* Plan mit Zoom/Pan, touchtauglich (die meisten buchen am Handy).
* Nach Eingabe der Gruppengröße werden **passende** Tische hervorgehoben, unpassende abgeblendet.
* Status nicht nur über Farbe (zusätzlich Muster/Symbol + Text), Legende.
* **Listenansicht** als gleichwertige Alternative ("Tisch 5 · 8 Plätze · frei") – für Barrierefreiheit und kleine
  Bildschirme.
* Umgesetzt in Phase 2 (`app/[slug]`): Zoom/Pan mit „kooperativen“ Gesten (ein Finger scrollt die Seite, zwei Finger
  zoomen/verschieben, Maus zieht, Strg + Mausrad zoomt). Öffentlich nur frei / belegt / nicht buchbar – bestätigt und
  unbestätigt sehen gleich aus. Entwurf und Archiv ergeben 404, Konten mit Zugriff sehen eine Vorschau.
* **Einbettbar** per iFrame wie in rsvp-app (`frame-ancestors *`, kein `X-Frame-Options`), nicht indexiert
  (`noindex`). Fest im Code, weil Next.js die Header beim Build festschreibt – eine Env-Variable würde im Container
  nicht greifen. Alle übrigen Seiten bleiben `frame-ancestors 'none'`.

---

## 3. Datenmodell (Entwurf)

Pseudo-Schema, Feldnamen englisch. Konten-Tabellen (`User`, `Session`, `ExternalIdentity`, `LoginThrottle`) wie in der
Referenzimplementierung (Abstimmungstool).

Felder kommen mit der Phase, die sie nutzt (umgesetzt: `FloorPlan` in Phase 1; `Event` mit den Feldern für
Anzeige, Status, Buchungszeitraum und `minFillRatio`, `EventAccess`, `Unit`, `Booking`/`Allocation` im Kern in
Phase 2; Buchungs-Einstellungen, Verifizierung, Verwaltungslink, `MailLog`, `AuditLog`, `BookingThrottle` in
Phase 3; `adminNote`, `Broadcast` und die Warteschlangen-Felder von `MailLog` in Phase 4; Warteliste in Phase 4b:
`Event.waitlistEnabled`, `Event.offerTtlHours`, `Booking.waitlistedAt`; `Attendee` in Phase 6; `externalRef`,
`Event.rsvpEventId`/`rsvpChangedAt`, `Booking.rsvpPartySize`/`rsvpSyncedAt`, `Attendee.externalKey` in Phase 7).
Zusätzlich zum Entwurf: `Event.replyTo`, `Event.mailNote`, `Booking.pendingIpHash`, `Booking.waitlistedAt`, `Broadcast`, `MailLog.broadcastId`/`claimedAt`. **Abweichung (Phase 4):** `Booking.email` ist
optional – nur bei `source = ADMIN` leer (telefonische Reservierung ohne Adresse, siehe Abschnitt 8).
**Abweichung (Phase 6):** Statt `Allocation.attendeeName` gibt es eine eigene Tabelle `Attendee` (Person einer
Buchung) und `Allocation.attendeeId` (eindeutig). Personen müssen schon vor der Platzierung mit Namen existieren
(Gästeliste, „noch nicht platziert“, Tischkarten) – ein Name an der Allocation gäbe es erst mit einem Platz.

```text
FloorPlan        id, name, ownerId?, shared (bool), layout (JSON), version (int, für Konflikterkennung),
                 backgroundFile?, backgroundType?, createdAt, updatedAt   -- umgesetzt in Phase 1

Event            id, slug (unique), title, description, location,
                 startsAt, endsAt, timezone ("Europe/Berlin"),
                 mode (TABLE|SEAT|ASSIGNED), access (OPEN|RSVP|NONE),
                 status (DRAFT|OPEN|CLOSED|ARCHIVED),
                 bookingOpensAt?, bookingClosesAt?,
                 selfEditHoursBefore,        -- Selbständerung bis startsAt − N h (Standard 24, 0 = bis Beginn)
                 oneBookingPerEmail (bool),  -- Standard true, siehe Abschnitt 4
                 pendingTtlMinutes,          -- Verfall unbestätigter Buchungen
                 minFillRatio?,              -- TABLE: z. B. 0.5 → 8er-Tisch ab 4 Personen
                 maxSeatsPerBooking?,        -- SEAT
                 requirePhone (bool),
                 waitlistEnabled (bool), offerTtlHours,   -- Warteliste, siehe Abschnitt 5
                 layout (JSON, Snapshot), layoutVersion,
                 backgroundFile?, backgroundType?,   -- eigene Kopie des Bilds der Vorlage
                 ownerId?, sourcePlanId?     -- Besitz (wie FloorPlan) und "aus Vorlage X" (nur Info)
                 rsvpEventId?, rsvpChangedAt?  -- Verknüpfung zu rsvp-app, siehe Abschnitt 9 (Phase 7)

EventAccess      id, eventId, userId, createdAt   UNIQUE(eventId, userId)   -- Freigabe, analog PollAccess

Unit             id, eventId, key, kind (TABLE|SEAT), label,
                 tableKey?  (Platz gehört zu Tisch), capacity (Tisch) | 1 (Platz),
                 bookable (bool)
                 UNIQUE(eventId, key)

Booking          id, eventId, status (PENDING|CONFIRMED|CANCELLED|EXPIRED|WAITLISTED|OFFERED),
                 source (PUBLIC|RSVP|ADMIN),
                 name, email, phone?, partySize, note?, adminNote?,
                 emailVerifiedAt?, expiresAt?,             -- nur bei PENDING
                 verifyTokenHash?, verifyCodeHmac?, verifyAttempts,   -- siehe Abschnitt 6
                 manageTokenVersion (int),                 -- siehe Abschnitt 6
                 icsSequence (int),
                 externalRef?  (rsvp:<rsvpEventId>:<rsvpId>), rsvpPartySize?, rsvpSyncedAt?,
                 createdAt, updatedAt, cancelledAt?

Allocation       id, eventId, unitId, bookingId, attendeeId? (UNIQUE)
                 UNIQUE(eventId, unitId)                   -- DIE Garantie gegen Doppelbuchung

Attendee         id, eventId, bookingId, name, position, externalKey?, createdAt   -- Person einer Gruppe (ASSIGNED, Phase 6)

MailLog          id, bookingId?, eventId, broadcastId?, type, recipient, status, error?, claimedAt?, createdAt
Broadcast        id, eventId, subject, body, includeIcs, createdById?, createdAt   -- Rundmail (Phase 4)
AuditLog         id, eventId, bookingId?, actor (userId|"customer"|"system"), action, diff (JSON), createdAt
BookingThrottle  analog LoginThrottle (IP / E-Mail)
```

* `TABLE`: eine Allocation auf die Tisch-Einheit.
* `SEAT`: eine Allocation pro Platz.
* `ASSIGNED`: eine Buchung pro Gruppe ("Familie Muster"), ein `Attendee` pro Person ("Oma Erna", "Begleitung von
  Max"), eine Allocation pro platzierter Person (mit `attendeeId`). `partySize` = Zahl der Personen.
* `eventId` steht in `Allocation` redundant, damit der Unique-Index pro Event greift.
* **Gemischte Belegung** verhindern: Ist ein Tisch als Ganzes vergeben, sind seine Plätze belegt und umgekehrt. Das prüft
  die Buchungslogik (im Modus `TABLE` gibt es ohnehin nur Tisch-Einheiten, im Modus `SEAT` nur Plätze).

---

## 4. Ablauf Tischbuchung (`TABLE` + `OPEN`)

1. Kund*in öffnet `domain.de/<slug>`, sieht Plan und Eventinfos.
2. Gibt Gruppengröße an → passende Tische werden hervorgehoben (`partySize ≤ capacity` und ggf.
   `partySize ≥ ceil(capacity × minFillRatio)`).
3. Wählt Tisch, gibt Kontaktdaten ein: Name, E-Mail, ggf. Telefon, **Gruppengröße erneut** zur Kontrolle, optional
   Anmerkung, Zustimmung Datenschutzhinweis.
4. Server legt Buchung `PENDING` an, **reserviert den Tisch sofort** bis `expiresAt = now + pendingTtlMinutes` und schickt
   die Verifizierungsmail (Link **und** 6-stelliger Code). Die Seite zeigt: "Tisch 12 ist bis 14:30 für dich reserviert –
   bitte bestätige deine Adresse."
5. Bestätigung per Link **oder** Code-Eingabe auf der Seite.
   * **Der Link bestätigt nicht per GET.** Mail-Scanner (Outlook Safe Links, Uni-Mailfilter) rufen Links vorab auf.
     Der Link öffnet eine Seite mit Button "Buchung bestätigen" → POST.
6. Buchung wird `CONFIRMED`, Verifizierungstoken/-code werden gelöscht, Bestätigungsmail mit `.ics` und persönlichem
   Verwaltungslink geht raus.
7. Über den Verwaltungslink (bis `startsAt − selfEditHoursBefore`): Gruppengröße ändern (innerhalb der Tischregeln), auf freien Tisch
   wechseln, Name/Telefon/Anmerkung ändern, stornieren. **E-Mail nicht änderbar.**

Regeln:

* Pro E-Mail höchstens eine aktive (`PENDING` oder `CONFIRMED`) Buchung je Event – Voreinstellung, pro Event abschaltbar
  (`oneBookingPerEmail`), z. B. wenn Firmen oder Vereine mehrere Tische buchen. Geprüft in derselben Transaktion wie
  die Buchung (eine teilweise eindeutige Bedingung "nur aktive Buchungen" kann Prisma für SQLite nicht ausdrücken).
  Die Meldung verrät nicht, ob die Adresse schon gebucht hat, sondern verweist auf die Mail mit dem Verwaltungslink.
* Kund*innen ändern und stornieren selbst bis `startsAt − selfEditHoursBefore` (Standard 24 h, pro Event anpassbar,
  0 = bis Beginn). Bewusst als Abstand statt als fester Zeitpunkt gespeichert, damit die Frist mitwandert, wenn der
  Admin das Event verschiebt. Danach nur noch über den Admin.
* Unbestätigte Buchungen blockieren den Tisch – deshalb Drosselung (pro IP und pro E-Mail, wie Login-Drosselung der Suite)
  und eine Obergrenze gleichzeitiger `PENDING`-Buchungen pro IP. Hinter Cloudflare optional Turnstile.
* Verfallene Buchungen werden `EXPIRED`, der Tisch wird frei (siehe Abschnitt 5). Optional kurze Info-Mail.

Die Modi `SEAT` und Zugang `RSVP` nutzen denselben Ablauf mit anderer Einheit bzw. ohne Schritt 4–5.

Umgesetzt in Phase 3 (`app/lib/events/booking.ts`), mit diesen Festlegungen:

* Standardwerte: `pendingTtlMinutes` 30 (5–1440), `selfEditHoursBefore` 24, `oneBookingPerEmail` an. Buchbar bis
  `bookingClosesAt` bzw. spätestens bis Beginn.
* Drosselung (eigene Tabelle `BookingThrottle`): Reservieren 30/IP und 5/E-Mail je Stunde, Code 60/IP je 15 Minuten,
  erneut senden 3/Buchung und 20/IP je Stunde; höchstens 8 gleichzeitig unbestätigte Reservierungen pro IP und Event
  (`Booking.pendingIpHash`, SHA-256 der IP, nur bis zur Bestätigung bzw. zum Verfall).
* **Mailversand gescheitert:** Die Reservierung wird sofort freigegeben (`EXPIRED`), sonst hinge ein Tisch an einer Mail,
  die nie ankommt. Ohne SMTP oder ohne Secrets ist das Buchen ganz abgeschaltet.
* Nach dem Reservieren zeigt die Seite Frist, Code-Feld und „erneut senden“ als Ergebnis der Server Action (ohne
  Cookie); nach dem Neuladen geht es über die Mail weiter.
* **`oneBookingPerEmail` ohne Hinweis auf der Seite:** Hat die Adresse schon eine aktive Buchung, wird nichts reserviert,
  die Seite antwortet aber wie bei Erfolg (mit Schein-id), und die Adresse bekommt eine Mail mit dem Link zur bestehenden
  Buchung. Bewusst hingenommene Restrisiken: Wer danach den Plan neu lädt, sieht den Tisch weiter frei; bei der
  Schein-id sperrt die Code-Eingabe nach 5 Versuchen nicht. Beides verrät nur mit Aufwand, dass eine Adresse gebucht hat.
* Selbständerung über den Verwaltungslink: Name, Telefon, Anmerkung, Personenzahl (im Rahmen der Tischregeln) und
  Tisch (Auswahl aus eigenem und freien Tischen, Wechsel in einer Transaktion mit demselben Unique-Index), Storno.
* Veranstalter*innen verwalten die Buchungen seit Phase 4 im Admin-Bereich (Abschnitt 8).

---

## 5. Nebenläufigkeit und Verfall

* Der **Unique-Index auf `Allocation(eventId, unitId)`** ist die eigentliche Sicherung. Keine "erst prüfen, dann
  schreiben"-Logik als alleinige Absicherung – zwei gleichzeitige Anfragen würden beide durchkommen.
* Buchen in **einer Transaktion**:
  1. abgelaufene `PENDING`-Buchungen, die eine der gewünschten Einheiten halten, auf `EXPIRED` setzen und deren
     Allocations löschen,
  2. Allocations einfügen,
  3. bei Unique-Verletzung: Abbruch, freundliche Meldung "wurde gerade vergeben", Plan neu laden.
* Belegt gilt eine Einheit, wenn sie eine Allocation hat, deren Buchung `CONFIRMED` ist oder `PENDING` mit
  `expiresAt > now`. Abgelaufenes wird also schon **beim Lesen** ignoriert; der Cron räumt nur auf.
* Cron `/api/cron/cleanup` (wie in der Suite): abgelaufene `PENDING` → `EXPIRED`, Löschfristen umsetzen.
* Die optionale Info-Mail beim Verfall wird **nicht** verschickt (entschieden in Phase 3): Wer nicht bestätigt, hat
  meist kein Interesse mehr, und jede zusätzliche Mail an eine womöglich falsche Adresse ist unnötig.
* Erneutes Senden der Verifizierung (Kund*in oder Admin): neuer Token/Code, alter wird ungültig, Versuchszähler auf 0.
  **Durch die Kund*in verlängert es den Verfall nicht** – sonst ließe sich ein Tisch durch wiederholtes Anfordern
  beliebig lange blockieren. Der Admin kann beim erneuten Senden wählen, ob `expiresAt` neu gesetzt wird (umgesetzt in
  Phase 4, standardmäßig an). Mit neuer Frist lässt sich auch eine abgelaufene, aber noch nicht aufgeräumte Reservierung
  (Status noch `PENDING`, Allocation noch da) wiederbeleben – wurde der Tisch inzwischen vergeben, ist sie längst `EXPIRED`.

### Warteliste (Phase 4b, umgesetzt)

Angelehnt an rsvp-app (Nachrücken in Reihenfolge der Anmeldung, Admin kann direkt zulassen), aber mit **Angebot statt
automatischer Zuteilung**: Ein frei werdender Tisch ist ein bestimmter Tisch, den die Gruppe nicht selbst ausgesucht hat
– und eine Gruppe, die längst andere Pläne hat, würde ihn sonst leer stehen lassen. Pro Event abschaltbar
(`waitlistEnabled`).

1. **Eintragen:** Ist kein passender Tisch frei, kann man sich mit Name, E-Mail und Gruppengröße eintragen. Bei Zugang
   `OPEN` mit derselben Mail-Verifizierung wie beim Buchen; erst danach gilt der Eintrag (`WAITLISTED`, ohne Allocation).
   `oneBookingPerEmail` zählt Wartelisten-Einträge mit.
2. **Angebot:** Wird eine Einheit frei (Storno, Verfall, Löschen, Admin vergrößert/ergänzt den Plan), bekommt der am
   längsten wartende Eintrag, **für den sie passt** (Gruppengröße und `minFillRatio`), ein Angebot: Die Buchung wird
   `OFFERED`, erhält die Allocation (Unique-Index wie immer die Garantie) und `expiresAt = now + offerTtlHours`. Mail mit
   Link zur Annahme (Seite mit Button, POST – GET verändert nichts).
3. **Annehmen** → `CONFIRMED`, Bestätigungsmail mit `.ics` und Verwaltungslink wie bei einer normalen Buchung.
   **Nicht reagiert** → `EXPIRED`, Allocation weg, das Angebot geht an den nächsten passenden Eintrag. Ausdrücklich
   **ablehnen** geht ebenfalls (Eintrag endet).
4. **Admin:** kann einem Eintrag direkt einen Tisch zuweisen (auch am Nachrück-Verfahren vorbei), Einträge löschen und
   die Reihenfolge einsehen. Da passende Einträge vorgezogen werden, können große Gruppen länger warten – das sieht der
   Admin in der Liste.
5. Belegt ist eine Einheit auch durch `OFFERED` mit `expiresAt > now` (gleiche Regel wie `PENDING`). Der Cron setzt
   abgelaufene Angebote auf `EXPIRED` und stößt das nächste Angebot an; zusätzlich passiert das sofort bei jedem Ereignis,
   das eine Einheit frei macht.

Umgesetzt in Phase 4b (`app/lib/events/waitlist.ts`, Regeln in `waitlist-rules.ts`), mit diesen Festlegungen:

* **Eintragen** nur, wenn für die Gruppengröße kein passender Tisch frei ist, es aber passende (buchbare) Tische
  gibt – zu große Gruppen würden nie ein Angebot bekommen. Unbestätigte Einträge sind `WAITLISTED` ohne
  `emailVerifiedAt`, zählen nicht und verfallen nach **24 Stunden** (es wird kein Tisch blockiert, also keine Eile).
  Reihenfolge: `Booking.waitlistedAt` (Zeitpunkt der Bestätigung).
* **Zuteilung:** freie buchbare Tische, kleinste zuerst, jeweils an den am längsten wartenden passenden Eintrag (so
  bleiben große Tische für große Gruppen). Jedes Angebot in einer eigenen Transaktion; der Unique-Index verhindert,
  dass zwei gleichzeitige Durchläufe denselben Tisch anbieten.
* **Frist:** `offerTtlHours` (Standard 24, 1–168), nie über Buchungsschluss bzw. Beginn hinaus. Angebote gibt es nur,
  solange das Event buchbar ist (`bookingWindow`).
* **Annehmen/Ablehnen über die Verwaltungsseite** (`/b/<id>/<token>`) statt eines eigenen Links: Den persönlichen
  Link bekommt man mit der Bestätigung des Eintrags; die Seite zeigt je nach Stand Eintrag (austragen), Angebot
  (annehmen/ablehnen, POST) oder beendeten Eintrag.
* **Verfall bemerken:** Ein Hintergrund-Durchlauf im Serverprozess (`app/lib/events/sweep.ts`, jede Minute,
  `SWEEP_INTERVAL_SECONDS`) setzt abgelaufene Reservierungen, Angebote und unbestätigte Einträge auf `EXPIRED`, bietet
  frei gewordene Tische an und setzt die Mail-Warteschlange fort; der Cron ruft denselben Durchlauf auf. Nur mit dem
  täglichen Cron würde ein frei gewordener Tisch bis zu einem Tag niemandem angeboten.
* **Mails:** Angebot und „Angebot verfallen“ gehen über die Mail-Warteschlange (`app/lib/events/mail-queue.ts`, aus
  der Rundmail-Warteschlange verallgemeinert) und werden in derselben Transaktion eingereiht wie die Statusänderung –
  so geht keine verloren. Einzelmails vor Rundmails.
* **Admin:** direkt zuweisen setzt den Eintrag sofort auf `CONFIRMED`; ein offenes Angebot kann der Admin für die
  Gruppe annehmen; „Eintrag beenden“ = stornieren. Nach jeder Admin-Aktion, die einen Tisch frei machen kann, wird
  angeboten.
* „Event absagen“ (Abschnitt 8) ist weiterhin nicht umgesetzt.

* **`SEAT`:** Das Angebot gilt für N konkrete Plätze, **nur nebeneinander** (entschieden in Phase 5): in einer Reihe
  ohne Gang oder Lücke dazwischen oder an einem Tisch; der am längsten wartende Eintrag zuerst, jeweils der erste
  Treffer. Sind nur verstreute Plätze frei, wartet der Eintrag weiter – der Admin kann direkt zuweisen.
* **Zugang `RSVP`:** keine eigene Warteliste – dort wartet man in rsvp-app; wer nachrückt, kommt über den normalen Weg
  (Abschnitt 9 A) zur Platzwahl.

---

## 6. Links und Tokens

| Token | Erzeugung | Speicherung | Gültigkeit |
| --- | --- | --- | --- |
| Verifizierungslink | 32 Byte Zufall | nur SHA-256-Hash | einmalig, bis `expiresAt` |
| Verifizierungscode | 6 Ziffern | `HMAC-SHA256(VERIFY_CODE_SECRET, bookingId ":" code)` | max. 5 Versuche, dann neuer Code nötig |
| Verwaltungslink | `HMAC-SHA256(MANAGE_LINK_SECRET, bookingId ":" manageTokenVersion)` | **gar nicht** | bis Storno / Löschung |

**Warum der Verwaltungslink abgeleitet statt gespeichert wird:** Er muss in *jeder* späteren Mail wieder auftauchen
(Änderungsmail, Rundmail, neue `.ics`). Ein nur als Hash gespeicherter Zufallstoken ließe sich nicht erneut versenden,
ohne den alten Link (und damit den Link in bereits importierten Kalendereinträgen) zu entwerten. Die HMAC-Variante ist
reproduzierbar, ein reiner Datenbank-Abzug verrät keine Links, und "Link neu erzeugen" (Admin) erhöht einfach
`manageTokenVersion`. Für Schlüsselrotation `MANAGE_LINK_SECRET_PREVIOUS` beim Prüfen mit akzeptieren.

**Warum der Code per HMAC statt als reiner Hash gespeichert wird:** Es gibt nur 10⁶ sechsstellige Codes. Aus einem
reinen SHA-256-Hash ließe sich der Code bei einem Datenbank-Abzug in Millisekunden zurückrechnen; das Versuchslimit
schützt nur den Online-Weg. Mit dem Server-Secret (liegt nicht in der Datenbank) geht das nicht. Die `bookingId` im
HMAC sorgt dafür, dass gleiche Codes verschiedener Buchungen verschieden aussehen. Rotation ist unkritisch: Ein neues
Secret entwertet nur gerade offene Codes, der Verifizierungslink funktioniert weiter. Der Verifizierungslink selbst
bleibt ein reiner SHA-256-Hash – bei 32 Byte Zufall ist Zurückrechnen ausgeschlossen.

URL-Form: `/b/<bookingId>/<token>`, Verifizierungslink `/verify/<bookingId>/<token>`. Vergleich mit konstanter
Laufzeit. Secrets müssen mindestens 32 Zeichen lang sein; fehlt eins, ist das Buchen abgeschaltet (umgesetzt in
Phase 3, `app/lib/booking-tokens.ts`). Verwaltungsseite mit
`Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `frame-ancestors 'none'`.

---

## 7. E-Mails und `.ics`

| Anlass | Empfänger | Anhang |
| --- | --- | --- |
| Verifizierung (auch erneut ausgelöst) | Buchende*r | – |
| Buchung bestätigt | Buchende*r | `.ics` (PUBLISH) |
| Änderung durch Kund*in | Buchende*r | `.ics` (SEQUENCE + 1) |
| Änderung durch Admin (verschoben, Personenzahl, Kontakt) | Buchende*r, mit Gegenüberstellung alt → neu | `.ics` (SEQUENCE + 1) |
| Stornierung (durch wen auch immer) | Buchende*r | `.ics` (CANCEL) |
| Verfallen (optional) | Buchende*r | – |
| Wartelisten-Eintrag bestätigt | Wartende*r | – |
| Nachrück-Angebot (mit Frist) | Wartende*r | – |
| Angebot verfallen | Wartende*r | – |
| Rundmail | gefilterte Buchende | optional aktuelle `.ics` |
| Hinweis „bereits gebucht“ (`oneBookingPerEmail`, Phase 3) | Adresse mit bestehender Buchung | – |

* Jede Mail enthält den persönlichen Verwaltungslink (außer der Verifizierungsmail).
* Admin-Änderungen: Checkbox "Kund*in benachrichtigen", standardmäßig an.
* **Rundmail:** Einzelmails (kein BCC), damit jede*r den eigenen Link bekommt. Empfängerfilter (bestätigt / auch
  unbestätigt / einzelne Tische), Vorschau, Testversand an sich selbst, Versand gedrosselt über eine einfache
  Warteschlange, Ergebnis im `MailLog`.
* HTML + Klartext-Teil. **Abweichung (Phase 3):** Pro Event konfigurierbar ist nur das Reply-To (`Event.replyTo`), dazu
  ein freier Hinweis in der Bestätigungsmail (`Event.mailNote`). Der Absender bleibt `SMTP_FROM` – ein pro Event frei
  wählbarer Absender würde SPF/DMARC verletzen und im Spam landen.
* Jede Mail steht im `MailLog` (auch gescheiterte), jede Änderung an einer Buchung im `AuditLog` (geschrieben ab
  Phase 3, angezeigt ab Phase 4).
* Umgesetzt in Phase 4:
  * Änderungsmail (Kund\*in und Admin) mit Gegenüberstellung alt → neu. Mails an bestätigte Buchungen,
    unbestätigte bekommen keine Änderungs- oder Stornomail.
  * Zusätzliche Mail „Neuer Verwaltungslink“.
  * **Rundmail über eine Warteschlange in der Datenbank:**
    * Pro Empfänger\*in eine `MailLog`-Zeile `queued`. Ein Worker im Serverprozess setzt sie atomar auf
      `sending`, verschickt und setzt `sent`/`failed`.
    * Tempo per `BROADCAST_MAILS_PER_MINUTE`, Standard 30.
    * Angestoßen per `after()` nach dem Absenden, beim Serverstart (`instrumentation.ts`) und vom Cron.
    * Hängt eine Zeile nach einem Neustart in `sending`, setzt der Cron sie nach 10 Minuten auf `failed`, statt sie
      womöglich doppelt zu schicken.
    * Text und Buchungsdaten werden erst beim Versand zusammengesetzt. Inzwischen Storniertes wird `skipped`.
    * Den Verwaltungslink und die optionale `.ics` bekommen nur bestätigte Buchungen.
    * Der Testversand geht mit Beispieldaten an das eigene Konto.

`.ics`-Details:

* `UID: booking-<id>@<host>` – stabil über alle Änderungen, `SEQUENCE` aus `Booking.icsSequence`. Die Sequenz steigt
  bei Änderungen, die im Kalendereintrag stehen (Personenzahl, Tisch), und beim Storno – nicht bei Name, Telefon oder
  Anmerkung.
* Eigener kleiner Generator (`app/lib/ics.ts`) statt einer Bibliothek; geprüft mit Unit-Tests und dem Python-Parser
  `icalendar`.
* `METHOD:PUBLISH` (kein `REQUEST` – sonst behandeln Clients es als Einladung mit Antwort an den Organisator);
  Storno mit `METHOD:CANCEL` und `STATUS:CANCELLED`.
* `DESCRIPTION` mit Tisch/Plätzen, Personenzahl und Verwaltungslink, zusätzlich `URL:`.
* Zeiten in UTC (`...Z`) oder mit `TZID=Europe/Berlin` + `VTIMEZONE`. CRLF-Zeilenenden, Zeilen nach 75 Oktetten falten,
  `,;\` und Zeilenumbrüche escapen. Content-Type `text/calendar; charset=utf-8; method=PUBLISH`.
* Kalender-Updates werden nicht von jedem Client zuverlässig übernommen (v. a. Google bei Anhängen). Maßgeblich ist
  immer die Verwaltungsseite – das steht auch so in der Mail.

---

## 8. Verwaltungsbereich

**Events:** anlegen/bearbeiten, Slug, Modus, Zugang, Status, Buchungszeitraum, `pendingTtlMinutes`, `minFillRatio`,
`maxSeatsPerBooking`, `selfEditHoursBefore`, `oneBookingPerEmail`, Pflichtfelder, Texte (Beschreibung, Hinweise in Mails), RSVP-Verknüpfung.

**Slugs:** Kleinbuchstaben, Ziffern, Bindestrich. Reservierte Namen ablehnen (`admin`, `api`, `login`, `logout`,
`account`, `b`, `verify`, `plans`, `_next`, `.well-known`, `impressum`, `datenschutz`, `forgot-password`,
`reset-password`, …; vollständige Liste in `app/lib/slugs.ts`, ein Unit-Test prüft, dass jede Route dort steht).
Pfade des Tools sind englisch, nur `/impressum` und `/datenschutz` bleiben deutsch. Achtung: `/admin` passt auch auf `/:slug` – Routing und
Header-Regeln entsprechend ordnen (siehe Stolpersteine im suite-kit-README).

**Übersicht je Event:** Plan mit Belegung (Klick auf Tisch → Buchung), Liste mit Suche/Filter nach Status, Zähler
(Tische/Plätze frei, belegt, unbestätigt), CSV-Export, Druckansicht (Tischliste für Einlass und Deko, Tischkarten).

**Buchungsaktionen:** verschieben (Tisch/Plätze wählen oder ziehen), Personenzahl ändern, Kontakt ändern, stornieren,
endgültig löschen, Verifizierung erneut senden, manuell bestätigen, interne Notiz, Verwaltungslink neu erzeugen,
Buchung manuell anlegen (z. B. telefonische Reservierung, `source = ADMIN`).

**E-Mail-Adresse korrigieren** (Entscheidung 13 Nr. 3): nur solange die Buchung `PENDING` (unbestätigt) ist – typischer
Fall: Tippfehler, die Verifizierungsmail kam nie an, die Person meldet sich telefonisch.

* Neuer Token/Code an die **neue** Adresse, der alte wird ungültig, Versuchszähler auf 0. Ob die Frist neu beginnt,
  wählt der Admin (wie beim erneuten Senden, standardmäßig an – die Person hatte ja keine Chance zu bestätigen).
* **Keine Mail an die alte Adresse:** Bei einem Tippfehler gehört sie vermutlich jemand anderem, der von der Buchung
  nichts erfahren soll.
* `oneBookingPerEmail` wird für die neue Adresse geprüft; Eintrag im Audit-Log (alt → neu).
* Bestätigte Adressen sind nicht änderbar – die Bestätigung wäre sonst wertlos. Wer eine andere Adresse braucht: Buchung
  stornieren und neu anlegen (bzw. neu buchen). Buchungen mit `source = RSVP` übernehmen die Adresse aus rsvp-app und
  sind hier nie änderbar.

**Zuordnungsmodus (`ASSIGNED`):** Gästeliste links (manuell, CSV oder aus rsvp-app), Plan rechts, Personen per
Drag & Drop auf Plätze. Markierung: noch nicht platziert, Begleitungen zusammenhalten.

**Audit-Log:** wer hat wann was an einer Buchung geändert – hilft bei Rückfragen ("ich hatte doch Tisch 4").

Umgesetzt in Phase 4 (`app/lib/events/admin-booking.ts`, Seiten unter `/admin/events/<id>/bookings`, `…/mail`,
`…/export`, `…/print`), mit diesen Festlegungen:

* **Berechtigung:** Besitzer\*in, Admin und freigegebene Konten (auch `MODERATOR`) dürfen alle Buchungsaktionen,
  auch endgültiges Löschen. Das „außer löschen“ der Freigabe meint das Event selbst. Jede Server Action prüft Konto,
  Event-Zugriff und dass die Buchung zu genau diesem Event gehört.
* **Tischregeln für Admins:** Die Kapazität gilt, `minFillRatio` nicht. Mehr Personen als Plätze gehen nicht, denn
  darauf verlässt sich die Planprüfung (Abschnitt 2); wer einen Stuhl mehr braucht, vergrößert den Tisch im Plan. Admins
  dürfen auch freie, **nicht buchbare** Tische vergeben. Die Frist `selfEditHoursBefore` gilt für sie nicht.
* **Konflikterkennung:** Änderungsformulare tragen `Booking.updatedAt`. Hat die Kund\*in oder ein anderes Konto die
  Buchung inzwischen geändert, wird abgelehnt statt still überschrieben.
* **Manuell angelegte Buchungen:** E-Mail optional.
  * Ohne Adresse: direkt bestätigt, keine Mails, kein Verwaltungslink.
  * Mit Adresse: „direkt bestätigt“ (Bestätigungsmail wählbar) oder „Bestätigung per Mail“ wie online (`PENDING`
    mit Frist).
  * `oneBookingPerEmail` gilt auch hier.
* **Manuell bestätigen** setzt `emailVerifiedAt` nicht – die Adresse hat niemand bestätigt.
* **Endgültig löschen** entfernt die Buchung samt `MailLog`/`AuditLog`. Am Event bleibt ein Audit-Eintrag ohne
  Personendaten (Tisch, Personenzahl, Status).
* **Verschieben per Ziehen im Plan ist nicht Teil von Phase 4 (Abweichung):** Der Tisch wird aus einer Liste gewählt,
  ein Klick im Plan führt zur Buchung bzw. zum Anlegen. Drag & Drop kam mit dem Zuordnungsmodus in Phase 6 (siehe
  unten).
* **Export:** CSV mit UTF-8-BOM und `;` (Excel, deutsch), Formel-Schutz gegen CSV-Injection, gleiche Filter wie die
  Liste. **Druckansicht:** Tischliste mit Abhakkästchen und Tischkarten, nur aktive Buchungen.
* **Nicht umgesetzt:** „Event absagen“ (alle Buchungen gesammelt mit Mail stornieren, dann löschen). Beim Löschen
  eines Events bleibt die Warnung; wer die Buchenden informieren will, schickt vorher eine Rundmail oder storniert
  einzeln. Kandidat für Phase 4b, weil es dieselbe Warteschlange nutzen kann.

Zuordnungsmodus und Drag & Drop umgesetzt in Phase 6 (`app/lib/events/assign.ts`, Regeln in `assign-rules.ts`,
Oberfläche `app/ui/plan/arrange-board.tsx`, Seite `/admin/events/<id>/arrange`), mit diesen Festlegungen:

* **Gruppe = Buchung, Person = `Attendee`** (Abweichung vom Datenmodell, siehe Abschnitt 3). Gruppen sind
  `source = ADMIN`, `CONFIRMED`, höchstens 50 Personen. Zugang ist bei `ASSIGNED` immer `NONE` (folgt vorerst aus dem
  Modus, kein eigenes Formularfeld).
* **Keine Kontaktdaten, keine Mails, kein Verwaltungslink** im Modus `ASSIGNED` (Datensparsamkeit). Gespeichert werden
  Gruppenname, Personen, interne Notiz. Kontaktdaten und die Rückmeldung „Dein Platz“ kommen mit rsvp-app (Phase 7).
  Rundmail und „Buchung anlegen“ leiten zur Sitzordnung; ein abgeleiteter Verwaltungslink ergibt 404.
* **Gästeliste:** von Hand (eine Person pro Zeile) oder CSV – eine Zeile pro Person, Spalten `Name` (Pflicht),
  `Gruppe`, `Notiz`, Trenner `;`/`,`/Tab erkannt. Erst Vorschau, dann übernehmen; ganz oder gar nicht; ein Import
  ergänzt nur. Eine Schema-Bibliothek war dafür nicht nötig (eigener kleiner Parser in `app/lib/csv.ts`).
* **Setzen, tauschen, räumen:** Eine Person auf einen besetzten Platz gezogen tauscht mit der Person dort (hatte die
  gezogene keinen Platz, steht die andere danach ohne da). Jede Aktion trägt den Platz, auf dem der Client die Person
  gesehen hat; stimmt er nicht mehr, wird abgelehnt statt überraschend umgesetzt. Alle Plätze sind erlaubt, auch nicht
  buchbare.
* **Begleitungen zusammenhalten:** „Gruppe zusammen setzen“ setzt alle Personen ohne Platz ab dem Zielplatz an
  denselben Tisch (reihum) bzw. nebeneinander in dieselbe Reihe (ohne Gang dazwischen), ganz oder gar nicht. Die Liste
  markiert Gruppen, die auf mehrere Tische bzw. Reihen verteilt sind („getrennt“).
* **Drei gleichwertige Bedienwege:** Ziehen mit Maus/Stift (Pointer Events, kein HTML5-Drag&Drop – das geht auf
  Touch-Geräten nicht), Antippen und Ziel antippen (Finger scrollen weiter die Seite), Tastatur/Screenreader über
  Knöpfe in der Liste und eine Auswahlliste der Plätze.
* **Verschieben von Buchungen (`TABLE`/`SEAT`)** auf derselben Seite: Tisch auf Tisch bzw. ein Platz auf einen
  Platz, immer mit **Rückfrage** vor dem Ausführen und „Kund\*innen benachrichtigen“ (Standard an) – es hängen echte
  Buchungen samt Änderungsmail daran. Läuft über dieselbe Funktion wie das Ändern-Formular. Tauschen zweier
  Buchungen ist nicht vorgesehen. In `ASSIGNED` wirkt das Ziehen sofort (interne Planung).
* **Druck und Export:** Liste je Tisch/Reihe mit Namen, Tischkarte pro Person, CSV eine Zeile pro Person.

---

## 9. Anbindung an rsvp-app

Getrennt von der Konto-Föderation, analog zum bestehenden Vertrag zwischen rsvp-app und Abstimmungstool
(`RSVP_VERIFICATION_SECRET`). Signaturverfahren und Token-Format **von dort übernehmen**, nicht neu erfinden. Pro Event
optional (`Event.rsvpLink`: rsvp-Event-ID, Basis-URL).

**A) Zugang über Zusage (Winterball, optional Tischbuchung)**

1. In der Gästeansicht / Bestätigungsmail der rsvp-app erscheint "Sitzplatz wählen".
2. rsvp-app erzeugt ein signiertes, kurz gültiges Token: `aud` (Seating-BASE_URL), rsvp-Event, Gast-ID, Name, E-Mail,
   Personenzahl (1 + Begleitungen), ggf. Namen der Begleitungen, `exp`.
3. Seating prüft Signatur, `aud`, `exp` und die Event-Verknüpfung, legt die Buchung `source = RSVP` mit
   `externalRef = rsvp:<event>:<gast>` an bzw. öffnet die bestehende. Keine Mail-Verifizierung, Personenzahl fest
   vorgegeben (nicht änderbar durch Kund*in).
4. Seating meldet die Platzierung zurück (analog zur Ergebnis-Meldung des Abstimmungstools), damit rsvp-app sie in der
   Gästeansicht und **beim Einlass** anzeigen kann ("Tisch 7, Plätze 3–4").
5. Sagt der Gast in rsvp-app ab oder ändert die Begleitungen, muss Seating davon erfahren (Rückmeldung von rsvp-app oder
   Abgleich, siehe offene Entscheidungen) und die Plätze freigeben bzw. die Buchung markieren.

**B) Gästeliste übernehmen (Hochzeit)**

* Seating ruft serverseitig die bestätigten Zusagen samt Begleitungen des verknüpften rsvp-Events ab (signierte Anfrage).
* Admin ordnet zu. Button "Abgleichen" zeigt neue, abgesagte und geänderte Gäste; nichts wird still gelöscht.
* Optional: rsvp-app zeigt Gästen "Dein Platz" an (Rückmeldung wie in A.4).

**Nötige Änderungen in rsvp-app** (eigenes Repo, eigene Aufgabe): Button/Link mit Token, Endpunkt für Gästeliste,
Empfang der Platzierung, Anzeige beim Einlass, Benachrichtigung bei Absage/Änderung.

Umgesetzt in Phase 7 auf der Seite von Seating (`app/lib/rsvp/`, Einstieg `app/rsvp/[eventId]`, Webhook
`app/api/rsvp-webhook`); die Gegenstücke in rsvp-app sind ein eigener Schritt dort. Festlegungen und Abweichungen:

* **Identität ist die Zusage (`rsvpId`), nicht die E-Mail** – in rsvp-app ist die Adresse optional. Deshalb anders
  als beim Abstimmungstool auch für Gäste ohne Konto (`editToken`-Link) nutzbar.
* **Verknüpfung mit Zustimmung beider Seiten (Abweichung):** Statt `Event.rsvpLink` (JSON mit Basis-URL) nur
  `Event.rsvpEventId`; die Basis-URL ist `RSVP_APP_BASE_URL` (eine rsvp-app-Instanz). In rsvp-app trägt die
  Besitzer\*in des Termins den Sitzplatz-Link `<Seating>/rsvp/<seatingEventId>` ein. Jede Nachricht nennt beide ids,
  jede Seite prüft ihre Hälfte – sonst könnte jedes Seating-Konto mit einer erratenen rsvp-id eine fremde
  Gästeliste abrufen (das gemeinsame Secret berechtigt das ganze Tool, nicht ein Konto).
* **Format wie beim Abstimmungstool**, aber mit eigenem Secret (`RSVP_SEATING_SECRET`) und in jeder Nachricht `typ`,
  `aud`, `iat`, `exp` (höchstens 1 Stunde): Beide Richtungen teilen ein Secret, ohne `typ` ließe sich eine
  Nachricht als andere ausgeben. Vertrag und Tabelle der Nachrichten: README „Anbindung an rsvp-app“.
* **Begleitungen (Entscheidung 13 Nr. 6):** rsvp-app kennt pro Zusage eine Begleitung mit optionalem Namen; der
  Vertrag erlaubt eine Liste (`companions`). Personenzahl = 1 + Begleitungen, ohne Namen „Begleitung von …“.
* **A – Platzwahl:** Zugang `RSVP` nur für `TABLE`/`SEAT`. Link per GET prüfen und anzeigen, Buchung per POST;
  sofort bestätigt, höchstens eine aktive Buchung je Zusage (in derselben Transaktion geprüft wie das Anlegen),
  Mindestbelegung gilt, im Modus `SEAT` genau so viele Plätze wie Personen. Name und Personenzahl nur in rsvp-app
  änderbar; weicht die gemeldete Personenzahl ab (`rsvpPartySize`), müssen die Plätze angepasst werden (Hinweis).
  Keine Warteliste. Drosselung pro IP und pro Zusage.
* **Synchronisation (Entscheidung 13 Nr. 7):** Push von rsvp-app (Webhook bei jeder Änderung) **und** Abgleich durch
  Seating als Sicherheitsnetz. A: Absage storniert automatisch (Storno-Mail mit `.ics`), sonst Name/Adresse/
  Personenzahl übernehmen; ältere Meldungen (`iat`) werden ignoriert. B: Webhook setzt nur „bitte abgleichen“
  (`Event.rsvpChangedAt`).
* **B – Sitzordnung:** Abgleich mit Vorschau (neu, geändert, nicht mehr zugesagt), übernommen wird nur das
  Ausgewählte, Absagen sind nicht vorausgewählt; beim Übernehmen wird neu geholt und neu verglichen. Gruppen aus
  rsvp-app: `source = RSVP`, ohne Kontaktdaten, Personen mit `externalKey` („guest“, „companion-1“ …), nur über den
  Abgleich änderbar; von Hand ergänzte Personen und Gruppen bleiben unberührt.
* **Rückmeldung (A.4):** immer der vollständige Stand aller Platzierungen eines Events (rsvp-app setzt die
  genannten, löscht die übrigen) – nach jeder Änderung best-effort, dazu manuell; vor dem Löschen eines Events ein
  leerer Stand. Seit 2026-10-11 mit Tisch und Platz pro Person (`persons`, optional) für die Küchenliste pro Tisch
  in rsvp-app.
* **Einstieg bei Events ohne Platzwahl über Zusagen:** rsvp-app kennt den Modus nicht und zeigt „Sitzplatz wählen“
  für jeden verknüpften Termin. Ist der Link gültig (Signatur, Verknüpfung), das Event aber eine Sitzordnung oder
  offen buchbar, zeigt `/rsvp/<eventId>` einen Hinweis statt „ungültig“; gebucht wird darüber nie. Ungültige Links
  bekommen weiter die einheitliche Meldung.
* **Nicht umgesetzt:** Wird die Verknüpfung in Seating geändert oder entfernt (nur ohne aktive Buchungen aus
  Zusagen möglich), bekommt das bisherige rsvp-Event keinen leeren Stand.

---

## 10. Konten und Suite

* Konten gibt es nur für Veranstalter*innen/Admins. Buchende haben kein Konto.
* **Rollen wie im Abstimmungstool** (entschieden, siehe Abschnitt 13 Nr. 9): `ADMIN` (alles), `CREATOR` (eigene Events
  und Raumpläne, Moderator*innen einladen), `MODERATOR` (nur freigegebene Events). Die Freigabe pro Event
  (`EventAccess`, analog `PollAccess`) gibt es seit Phase 2: Besitzer*in oder Admin gibt einem bestehenden Konto frei,
  freigegebene Konten dürfen alles außer löschen und weiter freigeben (`eventLevel` in `app/lib/permissions.ts`).
  Die Kontoverwaltung (`/admin/users`) gibt es seit Phase 0.
* **Föderation nach `suite-kit` (Phase 8, umgesetzt)** – Endpunkte und Env wie im suite-kit-README, Code nach dem
  Abstimmungstool (`app/lib/suite.ts`, `app/lib/suite-flow.ts`, `app/api/suite/*`, `/.well-known/suite-identity`,
  Zwischenseite `/login/continue`). Seating ist Empfänger (`SUITE_IDPS`) und Anbieter (`SUITE_SIGNING_KEY`,
  `SUITE_TRUSTED_APPS`); ohne Konfiguration gibt es weder Buttons noch Endpunkte. Empfehlung für den Betrieb: andere
  Tools als `SUITE_IDPS` mit `autoProvision: false` eintragen (Konten brauchen nur Veranstalter\*innen, sie werden
  eingeladen und verknüpfen unter „Mein Konto“), `mapAdminRole` aus. Identität ist (Anbieter, Konto-ID), kein
  Zusammenführen über die E-Mail, keine Ketten (nur Konten mit Passwort werden für andere bestätigt), die letzte
  Anmeldemöglichkeit eines Kontos ohne Passwort lässt sich nicht entfernen.
  Wie in rsvp-app: Fehler beim Verknüpfen landen auf „Mein Konto“, solange eine Sitzung besteht (die Login-Seite würde
  eine eingeloggte Person sofort weiterleiten und die Meldung verschlucken), sonst auf der Login-Seite (die Konto-Seite
  leitete ohne Sitzung selbst zum Login, der Fehlercode ginge verloren). Die Kontoverwaltung zeigt, über welches Tool
  sich ein Konto anmeldet.
* Mehrere Konten pro Event mit unterschiedlichen Rechten: entschieden (Freigabe pro Event), siehe Abschnitt 13 Nr. 9.

---

## 11. Betrieb und Datenschutz

Zusätzliche Env-Variablen (neben denen der Suite): `DATABASE_URL`, `SMTP_*`, `MAIL_FROM`, `CRON_SECRET`,
`MANAGE_LINK_SECRET`, `MANAGE_LINK_SECRET_PREVIOUS`, `VERIFY_CODE_SECRET`, ggf. `RSVP_SEATING_SECRET` und
`RSVP_APP_BASE_URL` für den Vertrag mit rsvp-app (Phase 7),
optional `TURNSTILE_*`.

* Löschfristen suite-weit: Inhalte 18 Monate nach Eventende (Events seit Phase 2 im Cron), Konten nach 2 Jahren ohne Anmeldung (Admins ausgenommen).
  Abgelaufene/stornierte Buchungen deutlich früher entfernen (Vorschlag: 30 Tage).
* Datensparsamkeit: Telefon nur, wenn pro Event verlangt. Datenschutzhinweis auf der Buchungsseite. Kein Tracking.
* Öffentliche Plan-Ansicht zeigt nur "belegt", **nie Namen** – außer der Admin aktiviert es ausdrücklich
  (z. B. Tischkarten-Ansicht auf einer Hochzeit). Umgesetzt (2026-10-07, Idee L10 in
  `suite-kit/docs/IDEEN.md`) in engerer Form: nicht auf der öffentlichen Ansicht, sondern nur für Gäste mit Zusage über den
  signierten Link aus rsvp-app (`Event.guestSeatingVisible`, nur Modus ASSIGNED, nur Namen und Plätze).

---

## 12. Phasen

| Phase | Inhalt |
| --- | --- |
| 0 | Gerüst nach Vorbild Abstimmungstool: Next.js, DB, Docker, Admin-Login, Sicherheits-Header, `suite-kit` als Abhängigkeit, README |
| 1 | Raumplan: Datenformat, Editor (Tische, Plätze, statische Objekte, Reihen-Generator), Vorlagen, Import/Export |
| 2 | Events: Anlegen mit Plan-Snapshot, Slug-Routing, öffentliche Planansicht mit Belegung (noch ohne Buchung), Freigaben – in der Oberfläche nur Modus `TABLE` + Zugang `OPEN` |
| 3 | Tischbuchung `TABLE`+`OPEN`: Reservierung, Verifizierung, Verfall, Bestätigung, `.ics`, Verwaltungslink (umgesetzt, Buchungsliste für Veranstalter*innen nur zum Lesen) |
| 4 | Admin-Buchungsverwaltung: Verschieben, Ändern, Löschen, Änderungsmails, Rundmail, erneute Verifizierung, Audit, Export (umgesetzt; Ziehen im Plan → Phase 6, siehe Abschnitt 8) |
| 4b | Warteliste mit Nachrück-Angebot (Abschnitt 5) (umgesetzt; „Event absagen“ aus Abschnitt 8 weiterhin offen) |
| 5 | Modus `SEAT` (Kino/Winterball) (umgesetzt mit Zugang `OPEN`; `RSVP` folgt mit Phase 7) |
| 6 | Modus `ASSIGNED` (Hochzeit) mit manueller/CSV-Gästeliste, Drag & Drop im Plan (auch zum Verschieben von Buchungen) (umgesetzt; Namen öffentlich zeigen aus Abschnitt 11 weiterhin offen) |
| 7 | rsvp-app-Anbindung (A und B), Änderungen in rsvp-app (umgesetzt auf beiden Seiten, siehe Abschnitt 9) |
| 8 | Konto-Föderation über `suite-kit`, Eintrag im suite-kit-README (umgesetzt auf der Seite von Seating; der Eintrag im suite-kit-README folgt als eigener Schritt dort) |

Jede Phase endet mit Tests (Unit mit vitest in `tests/unit`, Playwright in `tests/e2e` gegen eine frisch gebaute
Instanz mit eigener Test-Datenbank), README-Update, Commit. Die anderen Tools der Suite haben (Stand Phase 0) kein
Test-Setup im Repo; Seating ist das erste mit automatisierten Tests.

---

## 13. Offene Entscheidungen

1. ~~**Pro E-Mail nur eine Buchung je Event?**~~ **Entschieden:** ja als Voreinstellung, pro Event abschaltbar
   (`oneBookingPerEmail`), siehe Abschnitt 4.
2. ~~**Verlängert "Verifizierung erneut senden" den Verfall?**~~ **Entschieden:** bei Kund*in nein, beim Admin wählbar,
   siehe Abschnitt 5.
3. ~~**Darf der Admin die E-Mail-Adresse ändern?**~~ **Entschieden:** nur bei unbestätigten Buchungen (Korrektur mit
   neuer Verifizierung, keine Mail an die alte Adresse); bestätigte Adressen nie. Siehe Abschnitt 8.
4. ~~**Tische teilen:** Darf in `TABLE` ein großer Tisch an mehrere kleine Gruppen gehen?~~ **Entschieden: nein.** Das
   Gefühl "unser Tisch" geht vor – im Modus `TABLE` gehört ein Tisch immer genau einer Buchung. Wer Plätze einzeln
   vergeben will, nutzt `SEAT`.
5. ~~**Bis wann dürfen Kund*innen selbst ändern/stornieren?**~~ **Entschieden:** Standard Eventbeginn − 24 h, pro
   Event anpassbar (`selfEditHoursBefore`), siehe Abschnitt 4.
6. ~~**Begleitpersonen in rsvp-app:** nur Anzahl oder mit Namen?~~ **Entschieden (Phase 7):** rsvp-app hat eine
   Begleitung mit optionalem Namen; der Vertrag überträgt eine Liste von Namen oder null. Seating kennt damit Namen
   pro Platz, wo es sie gibt (sonst „Begleitung von …“). Siehe Abschnitt 9.
7. ~~**Synchronisation mit rsvp-app bei Absage:** Push oder Abgleich?~~ **Entschieden (Phase 7):** beides – Webhook
   von rsvp-app bei jeder Änderung (Platzwahl: Absage storniert automatisch; Sitzordnung: nur Hinweis) und Abgleich
   durch Seating mit Vorschau. Siehe Abschnitt 9.
8. ~~**Warteliste** für ausgebuchte Events (rsvp-app hat eine) – jetzt, später oder gar nicht?~~ **Entschieden:** ja, als
   eigener Schritt nach Phase 4, mit zeitlich begrenztem Nachrück-Angebot statt automatischer Zuteilung (Abschnitt 5).
9. ~~**Rollen:** reicht "Admin sieht alles", oder braucht es Event-bezogene Admins (z. B. Brautpaar sieht nur die eigene
   Hochzeit)?~~ **Entschieden:** Rollen wie im Abstimmungstool (`ADMIN`/`CREATOR`/`MODERATOR`) plus Freigabe pro Event
   (`EventAccess`) ab Phase 2 – das Brautpaar ist `MODERATOR` mit Freigabe für die eigene Hochzeit. Siehe Abschnitt 10.
10. ~~**Sicherheitsprüfung November 2026:** Wie verhalten sich Warteliste, „eine Buchung pro Adresse“, Schließen und der
    Link aus rsvp-app?~~ **Entschieden (2026-11-21, docs/AUDIT-2026-11.md, Abschnitt „Behebung“):**
    * **Warteliste geht vor (S-01):** Ein frei gewordener Tisch gehört sofort dem am längsten wartenden passenden
      Eintrag (`app/lib/events/waitlist-plan.ts`), nicht erst nach dem nächsten Durchlauf. Reservieren und Tischwechsel
      lehnen ihn ab, die öffentliche Seite zeigt ihn als belegt. Angebote, Prüfung und Anzeige nutzen dieselbe Rechnung.
    * **Nur Bestätigtes sperrt eine Adresse (S-05):** bestätigte Buchungen, Angebote, bestätigte Einträge der Warteliste.
      Unbestätigtes derselben Adresse ersetzt eine neue Anfrage (es verfällt, sein Tisch wird frei) – wie in Wichteln
      nach W-06, damit ein Dritter niemanden mit dessen Adresse vom Buchen abhält.
    * **Dublette statt Schein-id (S-03):** Hat die Adresse schon gebucht, entsteht eine echte Reservierung, die den
      Tisch bis zur Frist hält, aber nie bestätigt werden kann (`Booking.duplicate`); die Adresse bekommt den Hinweis.
      Plan, Code-Eingabe und „erneut senden“ verhalten sich damit wie bei jeder Reservierung. Preis: ein Tisch ist bis
      zu `pendingTtlMinutes` für niemanden reserviert – dieselben Grenzen wie bei jeder unbestätigten Reservierung.
    * **Nach dem Schließen (S-08):** Buchende können nur noch stornieren. Offene Angebote und unbestätigte
      Reservierungen von vor dem Schließen lassen sich nicht mehr annehmen bzw. bestätigen und verfallen mit ihrer
      Frist (keine eigene Mail beim Schließen); wird wieder geöffnet, gelten sie bis dahin weiter. Von der Verwaltung
      angelegte Reservierungen („verify“) dürfen auch nach dem Schließen bestätigt werden.
    * **Link aus rsvp-app (S-04, S-10):** Seating hält je Zusage den letzten gemeldeten Stand fest (`RsvpGuestState`,
      ohne Namen); ein Link, der älter ist, bucht nicht. Ein Link, der nach einer Absage entstand, gilt (rsvp-app stellt
      ihn nur für gültige Zusagen aus). Höchstens 15 Minuten Gültigkeit. Entwurf und Archiv zeigen über den Link nichts
      vom Event. Vor jeder Buchung fragt Seating rsvp-app, ob die Zusage noch zählt und für wie viele
      (`guest-status-request`/`guest-status`); ohne Antwort wird nicht gebucht – lieber „gleich noch einmal“ als ein
      Platz ohne Zusage. rsvp-app schickt eine Adresse nur, wenn sie bewiesen ist (S-09 b).
    * **Modus SEAT:** höchstens viermal so viele unbestätigte Plätze je Anschluss, wie eine Buchung haben darf
      (zusätzlich zur Zahl der Reservierungen).
    * **Grenzen je Anschluss großzügig (2026-11-21):** Hinter einer Adresse kann ein ganzes Uni-WLAN stehen (bei IPv6
      zählt das /64). Deshalb 8 gleichzeitig unbestätigte Reservierungen statt 3, 30 Reservierungsversuche je Stunde
      statt 10, Code 60 je 15 Minuten statt 30, erneut senden 20 je Stunde statt 10. Die Grenzen je Adresse und je
      Buchung bleiben; was ein Anschluss halten kann, begrenzen die unbestätigten Reservierungen bzw. Plätze, und jede
      verfällt nach `pendingTtlMinutes`.
    * **Hintergrundbilder** ohne EXIF/XMP/IPTC (ohne Neukodierung; die Ausrichtung aus EXIF geht mit verloren).
