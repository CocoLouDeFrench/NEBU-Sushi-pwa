# Geräteabnahme NEBU Bestellsystem

Stand: 2026-12-23. Ersetzt den Abschnitt „Testbetrieb“ der älteren `go-live-checklist.md`. Handdruck ist Standard, die Druckautomatik bleibt aus.
Der Inhaber trägt die Ergebnisse in ein privates Protokoll ein. Nichts gilt als bestanden, bevor es am echten Gerät geprüft ist.

| Teil | Voraussetzung | Geräte |
|---|---|---|
| 1. Private Vorschau | keine | iPhone, iPad, Restaurant-PC |
| 2. Testseite | Freigabe des Inhabers, die Testseite zu aktualisieren | wie Teil 1, zusätzlich Fahrer-Handy |
| 3. Testbon am Epson | Klärung mit Dot (unten) und Druckfreigabe des Inhabers | Restaurant-PC, Epson |

## Automatisch vorgeprüft (Browser-Simulation, kein Ersatz für echte Geräte)
Breiten 320, 360, 393, 852 (quer), 820 und 1366 px: Shop, Kasse, Statusseite, NEBU Control, Einstellungen ohne Überlauf und ohne Skriptfehler. Safari selbst, Mitteilungen, Ton und Papierausgabe lassen sich so nicht prüfen.

## Teil 3: Ablauf am Epson
Datei mit drei erfundenen Bons erzeugen: `node tools/testbon.mjs NEBU-Testbon.html`. Sie nutzt die Bonvorlage aus NEBU Control, braucht kein Netz und legt keine Bestellung an.

1. Außerhalb der Öffnungszeit, an der Kasse nichts offen. Einen Kassenbon wie gewohnt drucken.
2. Druckfenster: Epson, 80 mm, Ränder keine, 100 %, Kopf- und Fußzeilen aus. Nur für diesen Druck einstellen, keine Windows-Standardwerte ändern.
3. Bon 1 (kurz), Bon 2 (lang, Umlaute, lange Notiz), Bon 3 (Nachdruck), je genau einmal.
4. Bon 1 öffnen und abbrechen: Es darf kein Papier kommen.
5. Noch einen Kassenbon drucken und mit dem ersten vergleichen.

**Sofort abbrechen,** wenn ein Kassenbon ausbleibt oder anders aussieht, mehr als ein Bon kommt oder der Drucker einen Fehler meldet. Keine Wiederholung ohne Sichtkontrolle.

## Vor Teil 3 mit Dot zu klären
1. Welche Windows-Druckerwarteschlange nutzt das Kassensystem, und ist es dieselbe, die der Browser anbietet?
2. Welche Papiergröße und welcher Schnitt sind im Treiber eingestellt?
3. Läuft ein weiterer Dienst, der den Drucker direkt anspricht?
4. Reicht für den Handdruck die Regel „nur drucken, wenn die Kasse frei ist“?
