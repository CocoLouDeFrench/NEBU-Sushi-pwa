-- Anmeldung per Face ID / Touch ID / Windows Hello (Passkeys). Gespeichert wird nur der öffentliche Schlüssel.
-- Bestehende Zugänge, Sitzungen und Bestellungen bleiben unverändert.
CREATE TABLE IF NOT EXISTS nebu_passkeys (
  id text PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES nebu_staff(id) ON DELETE CASCADE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  device text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS nebu_passkeys_staff ON nebu_passkeys (staff_id);

-- Einmalige Prüfwerte, höchstens 5 Minuten gültig, werden beim Einlösen gelöscht.
CREATE TABLE IF NOT EXISTS nebu_passkey_challenges (
  challenge text PRIMARY KEY,
  staff_id uuid REFERENCES nebu_staff(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
