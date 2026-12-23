// Fester Adressbestand mit Fahrzeiten (ohne Kartendienst). Ein Bestand gilt nur als Ganzes: ein Fehler sperrt ihn komplett.
// Für den Betrieb muss er ausdrücklich freigegeben und aktuell sein. Planungsdaten lassen sich nur mit zweck:'vorschau' öffnen.
const TAG=86400000;
export const MAX_ALTER_TAGE=90;
const berlinTag=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(ms);
const echterTag=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const strassenKey=s=>String(s??'').trim().toLowerCase().replace(/ß/g,'ss').replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'').replace(/str$/,'strasse');
const hausKey=s=>String(s??'').toLowerCase().replace(/\s/g,'');
const hausOk=s=>/^[1-9]\d{0,3}[a-z]?$/.test(s),plzOk=s=>/^\d{5}$/.test(s);
const key=e=>strassenKey(e.strasse)+'|'+hausKey(e.hausnummer)+'|'+e.plz;
const minuten=n=>Number.isInteger(n)&&n>=1&&n<=120;

// bestand: {stand:'JJJJ-MM-TT', quelle, freigegeben, eintraege:[{strasse,hausnummer,plz,stadtteil,meter,fahrzeitMin,rueckfahrtMin}]}
export function pruefeAdressbestand(bestand,{zweck='betrieb',jetzt=Date.now()}={}){
 const fehler=[],index=new Map(),vorschau=zweck==='vorschau';
 if(!echterTag(bestand?.stand))fehler.push('Stand ist kein gültiges Datum');
 else if(bestand.stand>berlinTag(jetzt))fehler.push('Stand liegt in der Zukunft');
 else if(!vorschau&&jetzt-Date.parse(bestand.stand)>MAX_ALTER_TAGE*TAG)fehler.push('Stand ist älter als '+MAX_ALTER_TAGE+' Tage');
 if(!String(bestand?.quelle||'').trim())fehler.push('Quelle fehlt');
 if(!vorschau&&bestand?.freigegeben!==true)fehler.push('Bestand ist nicht für den Betrieb freigegeben');
 if(!Array.isArray(bestand?.eintraege)||!bestand.eintraege.length)fehler.push('Keine Adressen');
 else bestand.eintraege.forEach((e,i)=>{
  const ok=e&&strassenKey(e.strasse)&&hausOk(hausKey(e.hausnummer))&&plzOk(e.plz)&&(vorschau||String(e.stadtteil||'').trim())&&Number.isInteger(e.meter)&&e.meter>0&&minuten(e.fahrzeitMin)&&minuten(e.rueckfahrtMin);
  if(!ok)fehler.push('Eintrag '+(i+1)+' ist unvollständig oder ungültig');
  else if(index.has(key(e)))fehler.push('Eintrag '+(i+1)+' ist doppelt');
  else index.set(key(e),Object.freeze({...e}));
 });
 const ok=!fehler.length;
 return {betriebsbereit:ok&&!vorschau,vorschaubereit:ok&&vorschau,fehler,anzahl:index.size,index:ok?index:null};
}

// index kommt nur aus einem vollständig gültigen Bestand, sonst ist er null und jede Adresse bleibt ungeprüft.
export function sucheAdresse(index,adresse){
 const e=index instanceof Map?index.get(key(adresse||{})):undefined;
 if(!e)return {adresse:{geprueft:false},strecke:null};
 return {adresse:{geprueft:true,strasse:e.strasse,hausnummer:e.hausnummer,plz:e.plz,stadtteil:e.stadtteil||''},strecke:{art:'strasse',meter:e.meter,fahrzeitMin:e.fahrzeitMin,rueckfahrtMin:e.rueckfahrtMin}};
}

// „Nordstr. 40 a, 40477 Düsseldorf“ → Teile. Ohne Postleitzahl ist plz leer, bei unklarer Eingabe null.
export function zerlegeAdresse(text){
 let s=String(text??'').trim().replace(/\s+/g,' ').replace(/[,\s]+(deutschland|germany)$/i,'').replace(/[,\s]+d(ü|ue)sseldorf$/i,''),plz='';
 const p=s.match(/^(.*?)[,\s]+(\d{5})$/);if(p){s=p[1];plz=p[2]}
 const m=s.replace(/,$/,'').match(/^(.*\p{L}.*?)[,\s]+(\d{1,4}\s?[a-z]?)$/iu);
 return m&&hausOk(hausKey(m[2]))?{strasse:m[1].trim(),hausnummer:hausKey(m[2]),plz}:null;
}
