# TODO

## Sicherheitsprüfung November 2026

Bericht: [docs/AUDIT-2026-11.md](docs/AUDIT-2026-11.md). Jeder Punkt hat einen Test mit der Kennung im Titel
(`tests/unit/audit-2026-11.test.ts`, `tests/e2e/audit-2026-11.spec.ts`), der bis zur Behebung rot ist. Reihenfolge wie
im Bericht empfohlen. **Bericht und Tests erst committen, wenn die Funde behoben und eingespielt sind** (das Repo ist
öffentlich). Stand 2026-11-21: alle Funde und Beobachtungen behoben (Abschnitt „Behebung“ im Bericht), offen sind nur
die Vorschläge an rsvp-app.

### Plätze: blockieren und vordrängeln

- [x] **S-06** (mittel) `changeBooking`: Transaktion mit bedingtem Update auf `status: 'CONFIRMED'` beginnen;
      `setAllocations`/`releaseStaleHolds` räumen Belegungen stornierter Buchungen weg. Abfrage in der
      Produktivdatenbank am 2026-11-21: keine solchen Belegungen
- [x] **S-02** (mittel) `clientIp` über `clientIpFrom` aus suite-kit v0.17.0 (IPv6 auf das /64), 2026-11-16 – am
      2026-11-21 eingespielt und gepusht (b5e19c2)
- [x] **S-01** (mittel) Warteliste beim Reservieren, beim Tischwechsel und in der öffentlichen Belegung
      berücksichtigen
- [x] **S-07** (niedrig) `normalizeEmail` aus suite-kit v0.17.0 (`isSingleEmail`), 2026-11-16
- [x] **S-07** vorhandene Adressen mit `<>(),;:` in der Produktivdatenbank suchen – 2026-11-21: keine

### Eine Buchung pro Adresse

- [x] **S-05** (niedrig) unbestätigte Einträge sperren die Adresse nicht; eine neue Reservierung ersetzt sie
- [x] **S-03** (mittel) Dublette hält den Tisch bis zur Frist (nicht bestätigbar); Code-Sperre und „erneut senden“
      verhalten sich wie bei einer echten Reservierung; „erneut senden“ wartet den Versand nicht ab

### Anbindung an rsvp-app

- [x] **S-04** (mittel) Stand je Zusage festhalten (auch ohne Buchung), Link älter als der Stand oder zu einer Absage
      ablehnen; `seat-link` höchstens 15 Minuten annehmen
- [ ] **S-04** **[rsvp-app]** Vorschlag: Endpunkt „Zusage gültig?“, den Seating vor dem Buchen fragt
- [x] **S-10** (niedrig) `/rsvp/<id>`: Entwurf und Archiv zeigen weder Titel noch Plan
- [ ] **S-09 b** **[rsvp-app]** Vorschlag: `guestOf` meldet nur bewiesene Adressen

### Status des Events

- [x] **S-08 a** (niedrig) Tischwechsel über den Verwaltungslink nur bei veröffentlichtem Event (Storno bleibt)
- [x] **S-08 b** (niedrig) entscheiden: offene Angebote und Reservierungen beim Schließen verfallen lassen oder
      bewusst weiter gelten lassen (dann beim Schließen anzeigen); `acceptOffer` und `markConfirmed` prüfen den Status

### Mails, Anzeige, Auskunft

- [x] **S-09 a** (niedrig) kein Name in Mails an unbestätigte Adressen (`verify`, `waitlist-verify`)
- [x] **S-11** (Hinweis) Bestätigungsseite zeigt Telefon und Anmerkung
- [x] **S-12** (Hinweis) `auskunft.js` kennzeichnet Unbestätigtes; alte Adresse bei `email-corrected` nicht speichern

### Aus den Beobachtungen (kein Fund)

- [x] `checkLayoutChange`: Plan lässt sich nicht speichern, solange eine Buchung der Verwaltung auf einem nicht
      buchbaren Tisch liegt
- [x] Verknüpfung mit rsvp-app geändert oder entfernt: vorher einen leeren Stand an den alten Termin melden
- [x] Obergrenze unbestätigter Reservierungen je Anschluss in Plätzen statt in Reservierungen (Modus `SEAT`)
- [x] Hintergrundbild: Metadaten (EXIF) beim Upload entfernen
- [x] `fetchGuestList`: Antwort begrenzt lesen (`readLimitedText`)
