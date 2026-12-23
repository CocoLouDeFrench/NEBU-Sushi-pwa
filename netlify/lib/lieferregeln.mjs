// Lieferregeln R2.3 = R2.2 aus der privaten „NEBU Liefervorschau“ plus drei Korrekturen aus dem Codex-Deltatest vom 23.12.2026 (nur modus 'betrieb'):
//  1. Fahrer überfällig: keine neue Lieferung, bis die offene Fahrt abgeschlossen ist.
//  2. Fahrzeiten unter 1 Minute gelten als unbekannt.
//  3. planeTour nimmt keine neue Bestellung ohne bekannte Rückfahrt.
// Anbindung an Bestellungen, Datenbank und Schalter: delivery.mjs.
// NEBU Sushi – Lieferregeln (reine Berechnung: kein Netz, keine Datenbank, keine Abhängigkeiten)
// Auf dem Server zweimal aufrufen: beim Absenden der Bestellung und bei der Annahme durch das Personal.
// Beträge in Cent, Strecken in Metern, Zeitpunkte in Millisekunden (UTC-Epoche).

const STANDARD = Object.freeze({
  modus: 'vorschau',              // 'vorschau' oder 'betrieb'
  geschlossen: false,             // manuell geschlossen: sperrt Abholung und Lieferung
  abholungAktiv: true,
  lieferungAktiv: true,
  maxStreckeMeter: 3000,          // tatsächliche Fahrstrecke, 3000 ist noch erlaubt
  annahmeAb: '16:00',             // früheste Sofortbestellung zur Lieferung
  spaetesteAnkunft: '20:45',      // späteste Ankunft beim Kunden
  gesperrteStadtteile: ['Altstadt'],
  gesperrteStrassen: ['Bolkerstraße', 'Rheinuferpromenade'],
  zahlarten: ['bar', 'paypal_qr'],
  mindestbestellwertCent: null,   // null = nicht festgelegt, 0 = bewusst kein Mindestwert
  liefergebuehrCent: null,        // null = nicht festgelegt, 0 = bewusst kostenlos
  beladenMin: 2,                  // bestätigt 23.12.2026: je Tour, sobald Fahrer da und alles fertig ist
  uebergabeMin: 4,                // bestätigt 23.12.2026: je Kunde, Übergabe und Zahlung an der Tür
  maxBestellungenProTour: 2,      // 1 = keine Sammelfahrten, 2 = höchstens zwei Bestellungen
  verspaetungPufferMin: 10,       // Vorschlagswert: Fahrer überfällig, Rückkehr unbekannt
});

const MIN = 60_000;
const istZahl = (n) => typeof n === 'number' && Number.isFinite(n);
// Fahrzeit in Minuten: im Betrieb mindestens 1, in der reinen Vorschau wie bisher größer 0
const istFahrzeit = (n, config) => istZahl(n) && (config.modus === 'vorschau' ? n > 0 : n >= 1);
const istGanz = (n) => Number.isSafeInteger(n) && n >= 0;

function normalisiere(text) {
  return String(text ?? '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/str$/, 'strasse');
}

// Entfernt eine angehängte Hausnummer: "Bolkerstr. 12a" -> "Bolkerstr"
function ohneHausnummer(strasse) {
  return String(strasse ?? '').trim().replace(/[\s,.]*\d+\s*[a-z]?(\s*[-–/]\s*\d+\s*[a-z]?)?$/i, '');
}

const teile = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function berlin(ms) {
  return Object.fromEntries(teile.formatToParts(ms).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
}

// Zeitpunkt von "HH:MM" Berliner Zeit am Kalendertag von `jetzt`, richtig bei Sommer- und Winterzeit.
function zeitAmTag(jetzt, hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) throw new TypeError(`Ungültige Uhrzeit: ${hhmm}`);
  const t = berlin(jetzt);
  const wunsch = Date.UTC(t.year, t.month - 1, t.day, Number(m[1]), Number(m[2]));
  let ms = wunsch;
  for (let i = 0; i < 2; i++) {
    const b = berlin(ms);
    ms += wunsch - Date.UTC(b.year, b.month - 1, b.day, b.hour, b.minute, b.second);
  }
  return ms;
}

// Tourenformat (ein Fahrer, Touren in Fahrreihenfolge):
//   { id, status:'unterwegs', rueckkehr }
//   { id, status:'wartet', stopps:[{ id, fertigAb, fahrzeitMin, zugesagtBis }] }   ein oder zwei Stopps
// zugesagtBis = Ankunft, die dem Kunden zugesagt wurde. Fahrzeit = Restaurant bis Kunde.
const stoppGueltig = (s, config) => s && s.id != null && istZahl(s.fertigAb) && istFahrzeit(s.fahrzeitMin, config) && (s.rueckfahrtMin === undefined || istFahrzeit(s.rueckfahrtMin, config)) && istZahl(s.zugesagtBis);

// Gerichtete Fahrzeit. Ein Umweg braucht eine bekannte Rückfahrt.
function zwischenMin(a, b, zwischenfahrt, config) {
  const n = zwischenfahrt?.(a, b);
  if (n != null) return istFahrzeit(n, config) ? n : Infinity;
  return (a.rueckfahrtMin ?? Infinity) + b.fahrzeitMin;
}

function grundplan({ jetzt, fahrer, touren }, config) {
  if (!istZahl(jetzt) || fahrer?.imDienst !== true || !Array.isArray(touren)) return null;
  if ([config.beladenMin, config.uebergabeMin, config.verspaetungPufferMin].some(n => !istZahl(n) || n < 0)) return null;
  let frei = jetzt, unterwegs = false;
  const wartend = [], ids = new Set();
  for (const t of touren) {
    if (t?.status === 'unterwegs') {
      if (unterwegs || !istZahl(t.rueckkehr)) return null;
      unterwegs = true;
      // Überfällig heißt: Rückkehr unbekannt. Im Betrieb nichts mehr zusagen, bis die Fahrt abgeschlossen ist.
      if (config.modus !== 'vorschau' && t.rueckkehr <= jetzt) return null;
      frei = Math.max(frei, t.rueckkehr > jetzt ? t.rueckkehr : jetzt + config.verspaetungPufferMin * MIN);
    } else if (t?.status === 'wartet' && Array.isArray(t.stopps) && [1, 2].includes(t.stopps.length) && t.stopps.every((s) => stoppGueltig(s, config))) {
      for (const s of t.stopps) { if (ids.has(s.id)) return null; ids.add(s.id); }
      wartend.push(t);
    } else return null;
  }
  return { frei, wartend, ids };
}

// Fährt die wartenden Touren der Reihe nach durch und berechnet alle Zeiten.
function berechneTouren(frei, wartend, config = STANDARD, zwischenfahrt) {
  return wartend.map((t) => {
    const abfahrt = Math.max(frei, ...t.stopps.map((s) => s.fertigAb)) + config.beladenMin * MIN;
    let zeit = abfahrt, vorher = null;
    const stopps = t.stopps.map((s) => {
      zeit += (vorher ? zwischenMin(vorher, s, zwischenfahrt, config) : s.fahrzeitMin) * MIN;
      const ankunft = zeit;
      zeit += config.uebergabeMin * MIN; vorher = s;
      return { ...s, ankunft };
    });
    frei = zeit + (vorher.rueckfahrtMin ?? (config.modus === "vorschau" ? vorher.fahrzeitMin : Infinity)) * MIN;
    return { ...t, stopps, abfahrt, rueckkehr: Number.isFinite(frei) ? frei : null };
  });
}

// Sucht die früheste zulässige Lieferung: eigene Tour am Ende oder Mitfahrt in einer wartenden Einzeltour.
// Bestehende Zusagen bleiben gewahrt. Ist eine andere Tour schon verspätet, darf sie nicht noch später werden.
function planeTour({ jetzt, fahrer, touren, neu, zwischenfahrt }, config = STANDARD) {
  const basis = grundplan({ jetzt, fahrer, touren }, config);
  const ende = zeitAmTag(jetzt, config.spaetesteAnkunft);
  const stopp = { ...neu, zugesagtBis: Math.min(neu.zugesagtBis ?? ende, ende) };
  if (!basis || !stoppGueltig(stopp, config) || (config.modus !== 'vorschau' && stopp.rueckfahrtMin === undefined) || basis.ids.has(stopp.id)) return null;
  const { frei, wartend } = basis;
  const bisher = new Map(berechneTouren(frei, wartend, config, zwischenfahrt).flatMap((t) => t.stopps.map((s) => [s.id, s.ankunft])));

  const varianten = [{ i: wartend.length, liste: [...wartend, { id: null, status: 'wartet', stopps: [stopp] }] }];
  if (config.maxBestellungenProTour === 2) wartend.forEach((t, i) => {
    if (t.stopps.length !== 1) return;
    for (const stopps of [[t.stopps[0], stopp], [stopp, t.stopps[0]]]) varianten.push({ i, liste: wartend.with(i, { ...t, stopps }) });
  });

  let beste = null;
  for (const { i, liste } of varianten) {
    const plan = berechneTouren(frei, liste, config, zwischenfahrt);
    const passt = plan.every((t, k) => t.stopps.every((s) => {
      const grenze = Math.min(s.zugesagtBis, ende);
      return Number.isFinite(s.ankunft) && s.ankunft <= (k === i ? grenze : Math.max(grenze, bisher.get(s.id)));
    }));
    if (!passt) continue;
    const ankunft = plan[i].stopps.find((s) => s.id === stopp.id).ankunft;
    const fertig = plan.at(-1).rueckkehr ?? Infinity;
    if (!beste || ankunft < beste.ankunft || (ankunft === beste.ankunft && fertig < beste.fertig)) {
      beste = { ankunft, fertig, tour: plan[i], sammelfahrt: plan[i].stopps.length === 2, touren: plan };
    }
  }
  return beste;
}

// Letzter Bestellzeitpunkt beim jetzigen Tourenstand. Ändert sich mit jeder Tour, daher nur zur Anzeige:
// verbindlich ist die Prüfung beim Absenden und bei der Annahme. null = keine Lieferung mehr möglich.
function bestellschluss({ id = Symbol("neu"), rueckfahrtMin, zugesagtBis, jetzt, zubereitungMin, fahrzeitMin, fahrer, touren, zwischenfahrt }, config = STANDARD) {
  const geht = (t) => planeTour({ jetzt, fahrer, touren, zwischenfahrt, neu: { id, rueckfahrtMin, zugesagtBis, fertigAb: t + zubereitungMin * MIN, fahrzeitMin } }, config) !== null;
  if (!istZahl(jetzt) || !geht(jetzt)) return null;
  let ja = jetzt, nein = zeitAmTag(jetzt, config.spaetesteAnkunft) + 1;
  while (nein - ja > 1) { const m = Math.floor((ja + nein) / 2); geht(m) ? ja = m : nein = m; }
  return ja;
}

const TEXT = {
  GESCHLOSSEN: 'Wir nehmen gerade keine Bestellungen an.',
  LIEFERUNG_AUS: 'Lieferung ist gerade nicht verfügbar.',
  NICHT_KONFIGURIERT: 'Lieferung ist noch nicht freigeschaltet.',
  ANGABEN_UNGUELTIG: 'Die Bestellung konnte nicht geprüft werden.',
  ZAHLART_UNGUELTIG: 'Diese Zahlart ist bei Lieferung nicht möglich.',
  ADRESSE_UNKLAR: 'Wir konnten die Adresse nicht eindeutig zuordnen.',
  GEBIET_GESPERRT: 'In dieses Gebiet liefern wir nicht.',
  STRECKE_UNKLAR: 'Wir konnten die Fahrstrecke nicht ermitteln.',
  ZU_WEIT: 'Die Adresse liegt außerhalb unseres Liefergebiets.',
  MINDESTWERT: 'Der Mindestbestellwert ist noch nicht erreicht.',
  ZU_FRUEH: 'Lieferbestellungen sind noch nicht möglich.',
  FAHRER_NICHT_VERFUEGBAR: 'Im Moment ist kein Fahrer verfügbar.',
  ZUSAGE_ZU_FRUEH: 'Diese Lieferzeit ist nicht zu schaffen.',
  ZU_SPAET: 'Eine Lieferung ist heute nicht mehr rechtzeitig möglich.',
};

// adresse:  { geprueft:true, strasse, stadtteil } aus den Adressdaten, nicht aus dem Freitext des Kunden
// zugesagtBis: bei der Annahme die vom Personal zugesagte Ankunft, beim Absenden weglassen
// strecke:  { art:'strasse', meter, fahrzeitMin }; Luftlinie wird abgelehnt
function pruefeLieferung({ jetzt, warenwertCent, zahlart, adresse, strecke, zubereitungMin, fahrer, touren, id = 'neu', zugesagtBis, zwischenfahrt }, config = STANDARD) {
  const nein = (code, extra = {}) => ({
    ok: false, code, text: TEXT[code],
    abholungAnbieten: config.abholungAktiv === true && config.geschlossen === false, ...extra,
  });

  if (config.geschlossen !== false) return nein('GESCHLOSSEN');
  if (config.lieferungAktiv !== true) return nein('LIEFERUNG_AUS');

  const { mindestbestellwertCent: minCent, liefergebuehrCent: gebuehr } = config;
  if ([minCent, gebuehr].some((w) => w !== null && !istGanz(w))) return nein('NICHT_KONFIGURIERT');
  const offen = minCent === null || gebuehr === null;
  if (offen && config.modus !== 'vorschau') return nein('NICHT_KONFIGURIERT');

  if (!istZahl(jetzt) || !istGanz(warenwertCent) || warenwertCent === 0 || !istZahl(zubereitungMin) || zubereitungMin < 0) return nein('ANGABEN_UNGUELTIG');
  if (!istGanz(config.maxStreckeMeter) || config.maxStreckeMeter > 3000 || ![1, 2].includes(config.maxBestellungenProTour)) return nein('NICHT_KONFIGURIERT');
  if (!config.zahlarten.includes(zahlart)) return nein('ZAHLART_UNGUELTIG');

  if (adresse?.geprueft !== true || !normalisiere(ohneHausnummer(adresse.strasse))) return nein('ADRESSE_UNKLAR');
  const gesperrt = (liste, wert) => liste.some((x) => normalisiere(x) === normalisiere(wert));
  if (gesperrt(config.gesperrteStrassen, ohneHausnummer(adresse.strasse))) return nein('GEBIET_GESPERRT');
  if (!normalisiere(adresse.stadtteil)) return nein('ADRESSE_UNKLAR');
  if (gesperrt(config.gesperrteStadtteile, adresse.stadtteil)) return nein('GEBIET_GESPERRT');

  if (strecke?.art !== 'strasse' || !istZahl(strecke.meter) || strecke.meter <= 0 || !istFahrzeit(strecke.fahrzeitMin, config) || (strecke.rueckfahrtMin !== undefined && !istFahrzeit(strecke.rueckfahrtMin, config))) return nein('STRECKE_UNKLAR');
  if (strecke.meter > config.maxStreckeMeter) return nein('ZU_WEIT');
  // Ohne bekannte Rückfahrt wäre der Fahrer danach nicht mehr planbar und jede weitere Lieferung gesperrt.
  if (config.modus !== 'vorschau' && strecke.rueckfahrtMin === undefined) return nein('STRECKE_UNKLAR', { fehlt: 'rueckfahrtMin' });

  if (minCent !== null && warenwertCent < minCent) return nein('MINDESTWERT', { fehlbetragCent: minCent - warenwertCent });

  if (jetzt < zeitAmTag(jetzt, config.annahmeAb)) return nein('ZU_FRUEH');
  const basis = grundplan({ jetzt, fahrer, touren }, config);
  if (basis === null) return nein('FAHRER_NICHT_VERFUEGBAR');
  if (id == null || basis.ids.has(id)) return nein('ANGABEN_UNGUELTIG');
  if (zugesagtBis !== undefined && !istZahl(zugesagtBis)) return nein('ANGABEN_UNGUELTIG');

  const fertigAb = jetzt + zubereitungMin * MIN;
  const { fahrzeitMin, rueckfahrtMin } = strecke;
  const suche = { jetzt, fahrer, touren, zwischenfahrt };
  const plan = planeTour({ ...suche, neu: { id, rueckfahrtMin, fertigAb, fahrzeitMin, zugesagtBis } }, config);
  if (plan === null) {
    const ohneZusage = zugesagtBis !== undefined && planeTour({ ...suche, neu: { id, rueckfahrtMin, fertigAb, fahrzeitMin } }, config);
    return ohneZusage ? nein('ZUSAGE_ZU_FRUEH', { fruehesteAnkunft: ohneZusage.ankunft }) : nein('ZU_SPAET');
  }
  return {
    ok: true, code: 'LIEFERBAR', fertigAb, ankunft: plan.ankunft,
    bestellschluss: bestellschluss({ ...suche, id, rueckfahrtMin, zugesagtBis, zubereitungMin, fahrzeitMin }, config),
    sammelfahrt: plan.sammelfahrt, tour: plan.tour, touren: plan.touren,
    liefergebuehrCent: gebuehr, summeCent: warenwertCent + (gebuehr ?? 0),
    zahlstatus: 'offen',
    hinweis: offen ? 'VORSCHAU: Mindestbestellwert oder Liefergebühr noch nicht festgelegt' : null,
  };
}

export {STANDARD, TEXT, zeitAmTag, grundplan, berechneTouren, planeTour, bestellschluss, pruefeLieferung};
