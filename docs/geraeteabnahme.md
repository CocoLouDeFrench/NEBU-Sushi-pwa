# Geräteabnahme NEBU Bestellsystem

Stand: 2026-12-24. Ersetzt den Abschnitt „Testbetrieb“ der älteren `go-live-checklist.md`. Handdruck ist Standard, die Druckautomatik bleibt aus.
Der Inhaber trägt die Ergebnisse in ein privates Protokoll ein. Nichts gilt als bestanden, bevor es am echten Gerät geprüft ist.

Geräte: zwei iPhones und der Laden-PC.

| Teil | Voraussetzung |
|---|---|
| 1. Private Vorschau | keine |
| 2. Testseite | Zugangsschutz aktiv, keine Zusatzkosten, Freigabe des Inhabers |
| 3. Ein Testbon am Epson | Klärung mit Dot (unten) und gesonderte Druckfreigabe des Inhabers |

## Abnahmeliste für den Start mit Abholung
Diese drei Prüfungen fehlen noch. Sie laufen auf der geschützten Testseite, aktuelle Fassung vom 24.12.2026, 16:37 Uhr (Commit `8b09972`). Ergebnisse von vor dem 23.12.2026, 18:13 Uhr zählen nicht. Die Prüfung „Unterwegs als Fahrer“ gehört zur Lieferung und ist für den Start nicht nötig.

**A. Face ID (iPhone 1 und iPhone 2, je einmal)**
1. Mit Name und PIN anmelden, dann „Einrichten“ antippen und Face ID bestätigen.
2. „Abmelden“, danach „Mit Face ID anmelden“.
3. Richtig, wenn der eigene Name ohne PIN-Eingabe erscheint.
4. Gegenprobe: noch einmal abmelden und mit der PIN anmelden. Der zweite Weg muss weiter funktionieren.

Stand 25.12.2026, 01:57 Uhr: Auf einem iPhone sind Abmelden und Anmelden mit Face ID im Protokoll belegt und vom Inhaber bestätigt. Offen sind das zweite Gerät und die Gegenprobe mit der PIN. B und C sind noch offen, NEBU Control war nur auf einem Gerät geöffnet.

**B. Zwei Geräte nehmen gleichzeitig an (iPhone 1 und iPhone 2)**
1. Über die Bestellseite eine Testbestellung mit Selbstabholung aufgeben.
2. Dieselbe Bestellung auf beiden iPhones öffnen, verschiedene Abholzeiten einstellen (zum Beispiel 20 und 40 Minuten) und möglichst im selben Moment annehmen.
3. Richtig, wenn genau ein iPhone annimmt. Das andere zeigt einen Hinweis.
4. Danach zeigen beide iPhones, der Laden-PC und die Kundenseite dieselbe Uhrzeit. Es gibt nur eine Bestellung und eine Nummer.

**C. Verlorenes Gerät sperren (Laden-PC und iPhone 2)**
1. iPhone 2 ist angemeldet und zeigt eine offene Bestellung.
2. Am Laden-PC als Inhaber unter 👥, „Angemeldete Geräte“ iPhone 2 abmelden. Zusätzlich dort bei „Anmelden mit Face ID“ den Eintrag von iPhone 2 entfernen.
3. Auf iPhone 2 versuchen, die Bestellung anzunehmen.
4. Richtig, wenn iPhone 2 sofort zur Anmeldung zurückgeht, die Bestellung unverändert bleibt und Face ID dort nicht mehr hilft. iPhone 1 und der Laden-PC bleiben angemeldet.
5. Danach iPhone 2 mit PIN neu anmelden und Face ID neu einrichten.

Nachweis: Ergebnis im privaten Protokoll und passende Einträge im Netlify-Protokoll des Testprojekts. Bestanden ist eine Prüfung erst mit beidem.

## Automatisch vorgeprüft (Browser-Simulation, kein Ersatz für echte Geräte)
Breiten 320, 360, 393, 852 (quer), 820 und 1366 px: Shop, Kasse, Statusseite, NEBU Control, Einstellungen ohne Überlauf und ohne Skriptfehler. Safari selbst, Mitteilungen, Ton und Papierausgabe lassen sich so nicht prüfen.

## Teil 2: Testseite aktualisieren
Zugangsschutz: ein gemeinsamer Code vor allen Seiten (Edge-Funktion) und zusätzlich in jeder Function (`netlify/lib/zugang.mjs`). Ohne gültigen Code bleibt alles gesperrt, auch wenn die Variable fehlt. Die persönliche Anmeldung mit PIN kommt danach. Ein neuer Code meldet alle Geräte ab.

1. Der Inhaber prüft im Netlify-Konto: genug Guthaben im laufenden Monat, automatisches Nachladen aus. Eine Aktualisierung kostet laut Netlify 15 Credits aus dem Guthaben.
2. Variable `NEBU_TEST_ZUGANG` (mindestens 16 Zeichen) nur im Testprojekt setzen, als geheim markiert, für Build und Functions. Fehlt sie, bricht der Build ab und die alte Fassung bleibt stehen.
3. Testzweig auf den geprüften Stand bringen. Die Tabelle für die Tagesnummern legt Netlify dabei an.
4. Sofort `node tools/zugang-pruefen.mjs ADRESSE` ausführen. Nur bei „OK“ geht es weiter. Sonst gibt es keine Abnahme und der Inhaber schaltet das Testprojekt in Netlify ab, bis der Fehler behoben ist.
5. Erst dann bekommt der Inhaber den Code und die Abnahme beginnt.

Der Druckdienst erreicht die geschützte Testseite nicht. Das ist gewollt, solange die Automatik aus ist.

## Inhaber-PIN vergessen, Face ID
- **Wiederherstellung (nur Testprojekt):** Variable `NEBU_TEST_WIEDERHERSTELLUNG` im Format `CODE|ABLAUFZEIT` setzen (Code mindestens 16 Zeichen, Zeit als ISO-Angabe) und die Testseite neu bereitstellen. Unter „Anmelden“, „PIN vergessen (Inhaber)“ legt der Inhaber selbst eine neue PIN fest. Der Code gilt einmal. Geändert werden nur PIN, Sitzungen und Face-ID-Geräte dieses Inhabers.
- **Face ID:** nach der Anmeldung mit PIN „Einrichten“ antippen, je Gerät einmal. Die PIN bleibt als zweiter Weg. Auf dem Server liegt nur ein öffentlicher Schlüssel.
- **Verlorenes Gerät:** unter „Team“ das Gerät abmelden und zusätzlich bei „Anmelden mit Face ID“ entfernen.

## Teil 3: Ablauf am Epson
Datei mit genau einem erfundenen Bon erzeugen: `node tools/testbon.mjs NEBU-Testbon.html`. Sie nutzt die Bonvorlage aus NEBU Control, braucht kein Netz und legt keine Bestellung an.

1. Außerhalb der Öffnungszeit, an der Kasse nichts offen. Einen Kassenbon wie gewohnt drucken.
2. Druckfenster: Epson, 80 mm, Ränder keine, 100 %, Kopf- und Fußzeilen aus. Nur für diesen Druck einstellen, keine Windows-Standardwerte ändern.
3. Den Testbon genau einmal drucken.
4. Noch einen Kassenbon drucken und mit dem ersten vergleichen.

**Sofort abbrechen,** wenn ein Kassenbon ausbleibt oder anders aussieht, mehr als ein Bon kommt oder der Drucker einen Fehler meldet. Keine Wiederholung, auch wenn nichts herauskommt. Langer Bon, Nachdruck und Abbruch folgen erst später mit eigener Freigabe.

## Vor Teil 3 mit Dot zu klären
1. Welche Windows-Druckerwarteschlange nutzt das Kassensystem, und ist es dieselbe, die der Browser anbietet?
2. Welche Papiergröße und welcher Schnitt sind im Treiber eingestellt?
3. Läuft ein weiterer Dienst, der den Drucker direkt anspricht?
4. Reicht für den Handdruck die Regel „nur drucken, wenn die Kasse frei ist“?
