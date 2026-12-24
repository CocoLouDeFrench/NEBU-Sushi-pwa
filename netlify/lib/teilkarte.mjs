// Kleine Karte: NEBU_TEILKARTE nennt die einzigen bestellbaren Artikel (Kennungen mit Komma). Leer = ganze Karte.
// Unbekannte Kennungen fallen weg; eine fehlerhafte Angabe sperrt also zu viel, nie zu wenig.
import {catalog,lookup} from '../functions/nebu-catalog.mjs';
export function leseTeilkarte(text){
 const t=String(text||'').trim();
 return t?new Set(t.split(',').map(x=>x.trim()).filter(id=>lookup.has(id))):null;
}
export function nichtAufKarte(text){const karte=leseTeilkarte(text);return karte?catalog.filter(p=>!karte.has(p.id)).map(p=>p.id):[]}
