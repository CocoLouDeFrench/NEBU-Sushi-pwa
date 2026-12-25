# NEBU Bestellsystem – Weg in den Echtbetrieb

Stand: 2026-12-24. **Start ausschließlich mit Selbstabholung** (Inhaber, 24.12.2026). Lieferung und Druckautomatik bleiben deaktiviert. Ziel: Kunden bestellen auf shop.nebusushi.com, das Team nimmt in NEBU Control (iPhones, Laden-PC) an und druckt den Küchenbon **von Hand**. Die Druckautomatik ist vom Inhaber bis auf Weiteres zurückgestellt.

## Erledigt (TEST-Branch, getestet)
- Sicherheits- und Datenschutzpunkte: siehe `docs/security-blockers.md` (alle Code-Befunde behoben).
- Persönliche Zugänge, Team-Verwaltung, Geräte sperren, Änderungsprotokoll, Ersteinrichtung.
- Datenbankmodell für Echtbetrieb (eine Zeile pro Bestellung), Übernahme der Testdaten.
- Bestellweg-Schalter „Online / WhatsApp“ in NEBU Control: live standardmäßig **WhatsApp** → sofortiger Rückweg ohne Deployment.
- Küchenbon von Hand mit Schutz vor versehentlichem Doppeldruck. Der automatische Druckdienst bleibt im Repository, ist aber ausgeschaltet und zum Start nicht nötig.
- Push-Benachrichtigungen (Team + Kunde), Erinnerung nach 5 Min., automatische Anmeldung pro Schicht.

## Entscheidungen des Inhabers (19.11.2026)
- **Abholzeit:** Das Personal legt sie bei der Annahme fest (seit 23.12.2026: 10–90 Min. in 5-Minuten-Schritten). Keine Vorbestellung über den Online-Weg.
- **Lieferung (geändert am 24.12.2026):** zum Start **aus**, nur Selbstabholung. Der Server sperrt Lieferung und Druckautomatik live, ein Schalter in NEBU Control allein genügt nicht. Shop, Datenschutzerklärung und NEBU Control richten sich danach. Regeln für später (bis 3 km Fahrstrecke, nicht Altstadt; seit 23.12.2026: unter 1,5 km 2,00 €/Mindestwert 25 €, ab 1,5 bis 3 km 3,50 €/40 €).
- **Verwaltung:** Öffnungsstatus, Zubereitungszeit und Ausverkauft bleiben im bisherigen Shop-Admin; NEBU übernimmt sie automatisch. Öffnungszeiten live: 16:00–20:50 Uhr, auch wenn der Status auf „Geöffnet“ steht (wie im bisherigen Shop). „Geschlossen“ sperrt sofort.
- **Umstellung:** Bestehendes Live-Projekt wird erweitert, Online-Bestellung startet **aus**.

## Sauce bei Sake Bowl und Yasai Bowl (24.12.2026)
- Zu jeder Bowl gehört genau eine Sauce, im Preis enthalten: Sesam, Spicy Mayo, Wasabi Citrus, Teriyaki, japanische Mayonnaise oder Sojasauce. Keine Vorauswahl. Jede Sauce ist eine eigene Zeile im Warenkorb. Grill Salmon Bowl bleibt unverändert.
- Der Server verlangt die Auswahl, prüft sie gegen den Katalog (`saucen`) und lehnt ausverkaufte Saucen ab. Die Saucen sind die Artikel aus „Extras“: Ausverkauft dort gilt auch für die Bowl.
- Warenkorb, WhatsApp, Bestellstatus, NEBU Control und Küchenbon nennen die Sauce beim Gericht.
- Allergene: Die Bowl wird **ohne Sauce** ausgefüllt. Der Shop zeigt die Angaben der gewählten Sauce getrennt.
- Was in NEBU Control ausverkauft ist, zeigt der Shop jetzt schon in der Karte und nicht erst beim Absenden.

## Beilagen, Farbstoffhinweis und Texte (24.12.2026, noch auf keiner Netlify-Seite)
- Wasabi, Ingwer und Sojasauce liegen separat bei. Das gilt für alles Sushi: Sashimi, Maki, Nigiri, Inside Out, Special Rolls und alle Mixboxen (Maki, Nigiri und Inside Out vom Inhaber bestätigt am 24.12.2026, der Hinweis steht jetzt auch bei diesen Kategorien in der Karte). Dort zeigt das Produktfenster ihre Angaben getrennt vom Gericht (`BEILAGEN` in `scripts/allergene.mjs`, ein Test vergleicht mit den Kategoriehinweisen in `index.html`).
- E102, E104, E110, E122, E124 und E129 brauchen auch bei loser Ware den Hinweis „Kann Aktivität und Aufmerksamkeit bei Kindern beeinträchtigen“. Die Liste hat dafür eine letzte Spalte. Nennt eine Notiz einen dieser Stoffe und die Spalte ist leer, bricht das Einlesen ab. Ältere Listen ohne Spalte lassen sich weiter einlesen.
- Texte: „Tataki“ heißt in den beiden Mixboxen jetzt „Tatar (scharf)“ wie bei den einzelnen Sorten. „Hausgemacht“ ist bei Sesamsauce und Teriyaki entfernt. Sesam steht jetzt in der Beschreibung von Hot Spicy Salmon, Hot Spicy Tuna, Rainbow, Salmon on Fire und Veggie Dream.
- Spicy Mayonnaise ist japanische Mayonnaise mit Sriracha, vom Inhaber bestätigt. Sie steckt in Hot Spicy Salmon, Hot Spicy Tuna, Red Dragon, Rainbow und Salmon on Fire, dort steht „Spicy Mayonnaise (mit Sriracha)“ statt teils „spezial Mayonnaise“. Die normale japanische Mayonnaise bleibt pur. Beim Einlesen der Allergenliste prüft das Werkzeug, dass die Angaben der Zutat bei jedem dieser Gerichte stehen.
- Scharfe Artikel sind in `index.html` mit `scharf:true` gekennzeichnet und zeigen überall dasselbe eigene Chili-Symbol (SVG im Code, Japanrot `#D83A32`, kein Emoji): Karte, Produktfenster, scharfe Sorten in den Mixboxen, Saucenauswahl und Warenkorb. In Bestellung, WhatsApp, Küchenbon und Allergenseite bleibt der Text „(scharf)“. Die Ebi Roll ist mit Sriracha mariniert und enthält keine Mayonnaise.

## Kleine Abholkarte (24.12.2026, vorbereitet, nicht veröffentlicht)
- Welche Artikel bestellbar sind, steht nirgends als eigene Liste. Shopseite und Server rechnen es mit derselben Funktion (`netlify/lib/teilkarte.mjs`) aus derselben Datei `shop-addon/allergene.json` aus.
- Variable `NEBU_TEILKARTE`: `geprueft` = kleine Karte, leer = ganze Karte. Jeder andere Wert bricht den Build ab. Auf beiden Netlify-Projekten ist sie nicht gesetzt.
- Neu Geprüftes ergänzen: Excel-Liste ausfüllen, mit `tools/allergene-liste.py import` übernehmen, deployen. Der Artikel kommt dann von selbst auf die Karte, Mixboxen folgen, sobald alle Sorten geprüft sind. Wird eine Prüfung zurückgenommen, fällt er weg. Sind alle 75 geprüft, gilt wieder die ganze Karte samt Stäbchen.
- Auswahlregel: Der Artikel ist geprüft, bei Kategorien mit Wasabi, Ingwer und Sojasauce auch diese drei, bei Mixboxen jede Sorte, bei Bowls mindestens eine Sauce. Ungeprüfte Saucen stehen nicht zur Wahl.
- Gesperrt wird an vier Stellen: Die Shopseite enthält nur diese Artikel. Der Warenkorb markiert alles andere und lässt sich weder online noch per WhatsApp absenden. Der Server lehnt es bei Prüfung und Bestellung ab (`NICHT_AUF_KARTE`). NEBU Control zeigt es als „zurzeit nicht auf der Karte“, die eigene Ausverkauft-Liste bleibt getrennt.
- Ausverkauftes aus NEBU Control gilt jetzt auch, wenn der Shop auf WhatsApp steht oder zurückgeschaltet wird.
- **Live-Sperre, vom Inhaber freigegeben am 24.12.2026:** Mit `NEBU_TEILKARTE=geprueft` dürfen im Live-Build Artikel offen sein, weil sie nicht auf der Karte stehen. Ohne die Variable verlangt er weiterhin alle 75. Ist nichts bestellbar, stoppt er ebenfalls. Inhaber, Umsatzsteuer-ID, Löschfrist und rechtliche Prüfung sperren unverändert, ebenso Lieferung und Druckautomatik (`NEBU_FREIGABEN`).
- Der Live-Server lehnt Ungeprüftes immer ab, unabhängig von jeder Einstellung. Auf der Testseite gilt die Sperre nur mit `NEBU_TEILKARTE=geprueft`.
- Vor dem Start: Die geprüfte Allergenliste muss in `shop-addon/allergene.json` stehen, also im öffentlichen Repository. Das braucht die Zustimmung des Inhabers, bis dahin bleibt die Datei leer.
- Grenze: Wer die Shopseite vor der Umstellung geöffnet hat, kann daraus noch eine WhatsApp-Nachricht schicken. Das Team vergleicht WhatsApp-Bestellungen am Starttag deshalb mit der Karte.
- Solange die kleine Karte gilt, listen der Admin-Bereich im Shop und die Allergenseite nur deren Artikel. Ausverkauft-Häkchen der übrigen Artikel bleiben erhalten.
- Ohne geprüfte Beilagen ist kein Sushi bestellbar. Wasabi, Ingwer und Sojasauce haben deshalb Vorrang.

## Offene Freigaben für den Start mit Abholung
| Punkt | Wer | Sperrt den Start |
|---|---|---|
| Allergene und Zusatzstoffe: alle 75 Artikel mit „Geprüft: Ja“, bei der kleinen Karte nur deren Artikel samt Beilagen | Inhaber | ja, der Live-Build bricht sonst ab |
| Löschfrist (Entwurf 30 Tage) | Steuerberatung, dann Inhaber | ja, der Live-Build bricht sonst ab |
| Datenschutztext und Hinweis zum Widerruf | rechtliche Prüfung, dann Inhaber | ja, der Live-Build bricht sonst ab |
| Drei Geräteprüfungen (Face ID, gleichzeitige Annahme, Gerätesperre) | Inhaber | ja, siehe `docs/geraeteabnahme.md` |
| Gemeinsame Aktualisierung der Testseite | erledigt am 24.12.2026, 16:37 Uhr, Commit `8b09972` | nein |
| Ein Testbon am Epson | Inhaber, gesonderte Druckfreigabe | dringend empfohlen, sonst ist der Küchenbon nie auf Papier geprüft |
| Live-Werte und Datenbank im Live-Projekt, dann Veröffentlichung | Inhaber, ausdrückliche Freigabe | ja, letzter Schritt |

**Generalprobe der Live-Fassung (25.12.2026, nur lokal, erfundene Bestellungen, kein Druck):** Live-Build, Ersteinrichtung, PIN, Face ID, Umschalten auf Online, Bestellung, Annahme, Küchenbon als Ansicht, Abholung, Rückschalten auf WhatsApp und alle Sperren (Lieferung, Druckautomatik, ungeprüfte Artikel, Uhrzeit, Geschlossen) laufen durch. Ohne Inhaber, USt-ID, Löschfrist und rechtliche Prüfung bricht der Live-Build wie vorgesehen ab. Noch ohne Foto: Vegan Box S, Coca-Cola, Coca-Cola Zero Sugar.

Nicht nötig für den Start: Liefergebiet, Fahrzeiten, Fahrerprüfung, Druckautomatik.

## Ebenfalls fertig (seit den Entscheidungen)
- Shop-Erweiterung `shop-addon/nebu-online.js`: ersetzt im Warenkorb den WhatsApp-Teil durch das Online-Formular (Abholung/Lieferung, „Zahlungspflichtig bestellen“), nur wenn der Schalter auf Online steht; bei Serverausfall bleibt WhatsApp. Schaltet das Team während einer Bestellung zurück, wechselt der Shop ohne Neuladen auf WhatsApp, Warenkorb und Eingaben bleiben.
- Bestellstatus-Seite `/bestellung.html` (aktualisiert sich automatisch, keine Kontaktdaten).
- Build-Skript `scripts/build.mjs` + `netlify.toml`: live Shop unter `/`, NEBU Control unter `/control/`, Testseiten nicht veröffentlicht, Sicherheits-Header.
- Pfand (0,15 € je Mehrwegflasche) steht als eigene Zeile in Warenkorb, Rückfrage, Bestellstatus und NEBU Control und gehört zum Endbetrag, zählt aber nicht zum Mindestbestellwert. Literpreis steht am Getränk.
- Werkzeug `tools/nebu-live-schluessel.html`: erzeugt die Live-Schlüssel im Browser.
- Druckdienst 1.3.0: `3-LIVE-UMSTELLEN.cmd`.
- Automatischer Abgleich: alle 76 Shop-Artikel und Preise stimmen mit dem Server-Katalog überein (Test schlägt fehl, falls im Shop ein Preis geändert wird, ohne den Katalog anzupassen).

## Pflichtpunkte vor der Freischaltung (deine Entscheidung / Zuarbeit)
1. **Impressum, Datenschutz, Kontakt:** Seiten und Fußzeile sind eingebaut, der bisherige Shop enthielt selbst keine Texte. Firma, Anschrift, Telefon und E-Mail stammen aus dem Impressum von www.nebusushi.com (23.12.2026). Die Datenschutzerklärung dort nennt weder Online-Bestellung noch Netlify, Adressprüfung oder WhatsApp, deshalb hat der Shop einen eigenen Entwurf. Alle Angaben stehen in `shop-addon/betreiber.json`. Kein Handelsregistereintrag bekannt (Inhaber, 23.12.2026), die Angabe entfällt. Umsatzsteuer-ID kommt wie der Name aus der privaten Konfiguration. Offene Angaben erscheinen gelb markiert, und der Live-Build bricht ab, solange nicht jede Angabe auf `ok` steht. Den Datenschutztext vor dem Start rechtlich prüfen lassen.
2. **Löschfrist:** Entwurf 30 Tage nach Abschluss, noch ausgeschaltet. Einschalten in NEBU Control → 👥 → „Datenschutz: Löschfrist“, sobald die Steuerberatung zugestimmt hat. Entfernt werden nur Kontaktdaten, Sonderwünsche und Strecke. Artikel, Beträge, Zeiten und Zahlungsangaben bleiben. Mit der Steuerberatung klären: Buchungsbelege acht Jahre, Geschäftsbriefe sechs Jahre (§ 147 AO). Muss eine Bestellung mit Namen aufbewahrt werden (Rechnung auf Namen, offene Reklamation), stellt der Inhaber sie dort über die Bestellnummer zurück.
3. **AVV mit Netlify: erledigt** (Inhaber, 23.12.2026). Das [Netlify Data Processing Agreement](https://www.netlify.com/pdf/netlify-dpa.pdf) ist Bestandteil des Self-Service-Vertrags, Abschnitt 6.5 des [Self-Serve Subscription Agreement](https://www.netlify.com/pdf/self-serve-subscription-agreement.pdf) bindet es ein. Geprüft am 23.12.2026:
   - Fassungen: DPA vom 04.12.2026 (SHA-256 `0c84cf2b…08ac97d`), Self-Service-Vertrag vom 11.12.2026 (SHA-256 `00490ebe…f94267c`).
   - Übermittlung in die USA: EU-US Data Privacy Framework (14.2), ersatzweise EU-Standardvertragsklauseln (14.3).
   - Unterauftragnehmer: Liste im Trust Center von Netlify, neue werden 30 Tage vorher angekündigt (6.2), Widerspruch innerhalb von 30 Tagen (6.3).
   - Meldung einer Datenpanne innerhalb von 48 Stunden (10.1), Löschung bis 90 Tage nach Vertragsende (12).
   - Netlify kann die Fassung ändern. Vor dem Start noch einmal das Datum vergleichen.
   - Offen für die rechtliche Prüfung: Laut Anlage I Nr. 4 dürfen keine besonderen Kategorien personenbezogener Daten eingegeben werden. Allergien im Feld „Sonderwünsche“ können Gesundheitsdaten sein. Deshalb steht am Feld seit 23.12.2026 der vom Inhaber freigegebene Hinweis, Allergien vor der Bestellung telefonisch zu klären und dort keine Gesundheitsdaten einzugeben.
4. **Adressprüfung für Lieferung** (erst mit der Lieferung nötig): nutzt die öffentlichen Dienste OpenStreetMap-Nominatim und OSRM-Demo-Server. Für geringe Mengen geeignet, aber ohne Verfügbarkeitszusage. Kennt der Kartendienst die Hausnummer nicht, wird keine Lieferung angenommen (seit 23.12.2026; vorher wurde die Strecke bis zu einem beliebigen Punkt der Straße gerechnet). Der Kunde kann abholen oder anrufen. Ein eigener Adressbestand mit Fahrzeiten ist in Arbeit. Alternative später: eigener Kartendienst-Schlüssel.
5. **Zeitaufschlag für Fahrten** (erst mit der Lieferung nötig) in NEBU Control → 👥 → „Lieferung: Zeitaufschlag“ einstellen. Voreinstellung im Betrieb: 0 Minuten. In der privaten Vorschau gelten 3 Minuten hin und 3 zurück.
6. **Allergene und Zusatzstoffe:** Leere Liste mit `python3 tools/allergene-liste.py export LISTE.xlsx` erzeugen, ausgefüllt mit `import LISTE.xlsx` übernehmen. Sake Bowl und Yasai Bowl ohne Sauce ausfüllen, die Saucen haben eigene Zeilen unter „Extras“. Die neun Mixboxen rechnet die Liste aus ihren Sorten (Test: `tests/allergene-liste.test.mjs`). Ungeprüfte Gerichte zeigen „Angaben folgen“, und der Live-Build bleibt gesperrt, bis alle 75 Artikel geprüft sind. Bezeichnungen der Zusatzstoffe vorher mit der Lebensmittelüberwachung abgleichen.
7. Live-Werte in Netlify eintragen, Datenbank im Live-Projekt aktivieren (Anleitung unten).

## Live-Konfiguration (getrennt von Test)
Im Live-Netlify-Projekt (shop.nebusushi.com) eigene Werte – **nie** die Testwerte wiederverwenden:

| Variable | Zweck |
|---|---|
| `NEBU_ENV=live` | schaltet Live-Verhalten (keine Test-Schlüssel, Bestellnummern „N…“) |
| `NEBU_INHABER` | Vor- und Nachname für Impressum und Datenschutz, steht bewusst nicht im Repository. Wird beim Build gelesen |
| `NEBU_UST_ID` | Umsatzsteuer-ID für das Impressum, steht ebenfalls nicht im Repository. Form und Prüfziffer prüft der Build |
| `NEBU_FREIGABEN` | zum Start **nicht setzen**. Später nach ausdrücklicher Freigabe `lieferung`, `druckautomatik` oder beides mit Komma. Wirkt nach dem nächsten Deploy, danach noch den Schalter in NEBU Control einstellen |
| `NEBU_TEILKARTE` | `geprueft` für einen Start mit der kleinen Karte, siehe oben. Leer = ganze Karte. Wirkt live nur beim Build, der Server sperrt dort immer |
| `NEBU_SESSION_SECRET` | signiert Mitarbeiter-Sitzungen (≥ 32 Zeichen, zufällig) |
| `NEBU_OWNER_SETUP_CODE` | einmalige Ersteinrichtung des Inhaber-Zugangs; danach löschen |
| `NEBU_PRINT_AGENT_TOKEN` | eigener Token für den Live-Druckdienst, zum Start nicht nötig |
| `NEBU_VAPID_PUBLIC` / `NEBU_VAPID_PRIVATE` | eigenes Schlüsselpaar für Push |
| `NEBU_VAPID_CONTACT` | z. B. `mailto:info@nebusushi.com` |
Datenbank: Netlify Database im Live-Projekt aktivieren (eigene Datenbank, Migrationen laufen beim Deploy).

**Testprojekt:** zusätzlich `NEBU_OWNER_SETUP_CODE` setzen, damit nach dem nächsten Test-Deploy der Inhaber-Zugang angelegt werden kann (alter gemeinsamer Code gilt nicht mehr).

## Rückweg (Rollback)
**Rückgabepunkt Live:** Netlify-Deploy `6b0387622c6990ddec1edfee` (Stand `main` a3bea3a, veröffentlicht am 23.11.2026, geprüft am 23.12.2026: noch das aktuelle Live-Deploy). Release-Kandidat ist der Arbeitszweig `claude/nebu-r2-2-vorschau`. `main` ist darin seit 23.12.2026 enthalten, die Umstellung läuft deshalb ohne Konflikt. Der ältere Zweig `release/nebu-bestellsystem` ist überholt. Direkt vor der Umstellung noch einmal prüfen.

1. Sofort: NEBU Control → 👥 → „Auf WhatsApp zurückschalten“ (Shop bestellt wieder per WhatsApp, kein Deploy nötig).
2. Vollständig: in Netlify das vorherige Live-Deploy wieder veröffentlichen („Publish deploy“) – Rollback-Punkt = aktuelles Live-Deploy vor der Umstellung.
3. Der Live-Druckdienst kann installiert bleiben; ohne Online-Bestellungen druckt er nichts.

