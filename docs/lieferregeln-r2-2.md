# Lieferregeln R2.2 und private Vorschau

Stand 23.12.2026, Branch `claude/nebu-r2-2-vorschau`. Nicht veröffentlicht.

## Was gilt

- Lieferannahme ab 16:00 Uhr, letzte Ankunft 20:45 Uhr. Im Netlify-Test nur mit `NEBU_REAL_HOURS=1`, live immer.
- Bis 3 km Fahrstrecke, nicht in die Altstadt, Bolkerstraße und Rheinuferpromenade.
- Gebühr und Mindestwert wie bisher nach Entfernung: bis 1,5 km 2,00 € ab 30 €, bis 3 km 3,50 € ab 40 €.
- Ein Fahrer. 2 Min. beladen, 4 Min. Übergabe, höchstens zwei Bestellungen pro Tour. Vorschlag für die Zusage: berechnete Ankunft plus 10 Min.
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

Offen: Das Originalpaket R2.2 lag beim Einbau nicht vor. Die Regeln stammen aus der NEBU Liefervorschau vom 23.12.2026 und stimmen mit ihr überein.
Sobald das Original vorliegt:

    node tests/abgleich-r2-2.mjs <Originaldatei .mjs, .js oder .html>

Verglichen werden Grundwerte, Texte und 4000 Beispielfälle. Die Anbindung in `delivery.mjs` (Altbestellungen, Gebühren, Touren) ist darin nicht enthalten und wird getrennt geprüft.
