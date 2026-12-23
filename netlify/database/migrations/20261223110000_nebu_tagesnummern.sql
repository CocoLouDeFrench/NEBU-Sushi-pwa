-- Kurze Tagesnummern (#001, #002 …): ein Zähler je Kalendertag in Düsseldorf.
-- Die lange Bestellnummer bleibt der eindeutige Schlüssel (Statusseite, Protokoll, Aufbewahrung).
CREATE TABLE IF NOT EXISTS nebu_day_counters (
  day date PRIMARY KEY,
  n integer NOT NULL
);
