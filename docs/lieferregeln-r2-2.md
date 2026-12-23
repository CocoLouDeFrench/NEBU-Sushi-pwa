# Lieferregeln R2.2/R2.3 und private Vorschau

Stand 23.12.2026, Branch `claude/nebu-r2-2-vorschau`. Nicht veröffentlicht.

## Was gilt

- Lieferannahme ab 16:00 Uhr, letzte Ankunft 20:45 Uhr. Im Netlify-Test nur mit `NEBU_REAL_HOURS=1`, live immer.
- Bis 3 km Fahrstrecke, nicht in die Altstadt, Bolkerstraße und Rheinuferpromenade.
- Verbindlich seit 23.12.2026: unter 1,5 km 2,00 € ab 25 € Warenwert, ab 1,5 bis 3 km 3,50 € ab 40 €. Genau 1.500 m zählen zur zweiten Stufe (`tierFor()` in `delivery-check.mjs`).
- Ein Fahrer. 2 Min. beladen und 4 Min. Übergabe (vom Inhaber bestätigt), höchstens zwei Bestellungen pro Tour. Vorschlag für die Zusage: berechnete Ankunft plus 10 Min.
- Zahlung beim Fahrer: bar oder PayPal-QR. Nur eine Angabe, es wird nichts abgebucht. Das Personal bestätigt den Eingang.
- Geprüft wird beim Absenden und noch einmal bei der Annahme. Eine Zusage, die eine andere Bestellung verspäten würde, lehnt der Server ab.

## Wo was steht

- `netlify/lib/lieferregeln.mjs`: Regelwerk, unverändert übernommen. Hier nichts anpassen.
- `netlify/lib/delivery.mjs`: macht aus gespeicherten Bestellungen Touren, enthält die Schalter und den Fahrerplan.
- `shop-api.mjs` Aktion `quote`: Gebühr, Ankunft und Endsumme vor dem Bestellen.
- `nebu-orders.mjs` Aktionen `delivery-settings` und `driver-back`.

## Selbstabholung (getrennt von der Lieferung)

- Abholzeit 10–90 Minuten in 5-Minuten-Schritten, gewählt vom Personal bei der Annahme. Der Server prüft die Auswahl (`PICKUP_ETA_CHOICES` in `orders.mjs`).
- Vorausgewählt ist die Zubereitungszeit aus dem Shop-Admin, aufgerundet auf die nächste wählbare Zeit.
- Kundenseite, NEBU Control und Küchenbon zeigen dieselbe gespeicherte Uhrzeit (`deliveryDueAt`) und dieselben Minuten (`eta`).
- Lieferzeiten bleiben eigenständig: 30–120 Minuten, Vorschlag aus dem Fahrerplan.

## Altbestellungen ohne Rückfahrzeit

Bestellungen von vor R2.2 haben keine Rückfahrzeit, meist auch keine Hinfahrzeit. Ohne Wert gilt der Fahrer danach als nie zurück, und jede weitere Lieferung wäre gesperrt.
`driveTimes()` schätzt deshalb vorsichtig: 12 km/h auf der gespeicherten Strecke, ohne Strecke 3 km, Rückfahrt nie kürzer als die Hinfahrt. Der Fahrerplan kennzeichnet das als geschätzt.
Neue Bestellungen ohne Rückfahrzeit werden weiterhin abgelehnt. Es ist keine Datenbankänderung nötig.

## Private Vorschau

`preview/` baut eine Seite, die komplett im Browser läuft: die echten Functions mit einer Postgres-Datenbank im Arbeitsspeicher. Kartendienst, Druck und Mitteilungen sind Attrappen.

    npm i --no-save @electric-sql/pglite@0.6.4 esbuild sharp
    node preview/build.mjs   # Ergebnis in dist-preview/, nicht im Repository

## Prüfen

    npm i --no-save embedded-postgres pg jsdom@24
    node --experimental-test-module-mocks --test tests/*.test.mjs

## Abgleich mit dem Originalpaket

Laut Inhaber hat Codex das Originalpaket R2.2 abgeglichen, die Lieferlogik stimmt überein (23.12.2026). Zum Wiederholen:

    node tests/abgleich-r2-2.mjs <Originaldatei .mjs, .js oder .html>

Verglichen werden Grundwerte, Texte und 4000 Beispielfälle. Die Anbindung in `delivery.mjs` (Altbestellungen, Gebühren, Touren) ist darin nicht enthalten und wird getrennt geprüft.

## R2.3: behobene Fehler

- Ein vor der Öffnung geladener Shop blieb gesperrt, bis man neu lud. Öffnung, Schalter und Zubereitungszeit werden jetzt laufend aktualisiert.
- Name, Telefon und Sonderwünsche gingen verloren, wenn der Warenkorb geschlossen und wieder geöffnet oder geändert wurde. Sie bleiben jetzt erhalten.
- Der Küchenbon zeigte bei Lieferungen die Ankunft beim Kunden als „Fertig“. Jetzt stehen „Küche fertig“ und „Beim Kunden bis“ getrennt darauf. Für den Papierbon muss der Druckdienst am Laden-PC beim Livegang aktualisiert werden.
- Kürzt 20:45 Uhr die Zusage, passen die gespeicherten Minuten jetzt zur Uhrzeit.
- Zubereitungszeiten wie „1 Stunde 15 Minuten“ oder „1,5 Stunden“ werden richtig gelesen.
- Der Hinweis auf Abholung erscheint nur noch, wenn Abholung eingeschaltet ist.
