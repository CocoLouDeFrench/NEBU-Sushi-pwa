// Was bestellbar ist, ergibt sich allein aus der Allergenliste: Artikel samt Sorten, Beilagen und Sauce geprüft.
// Shopseite (Build) und Server rechnen mit derselben Funktion und derselben Datei. Neu Geprüftes kommt mit dem nächsten Deploy
// von selbst dazu, sind alle Artikel geprüft, gilt wieder die ganze Karte.
import liste from '../../shop-addon/allergene.json' with {type:'json'};
import {catalog,lookup} from '../functions/nebu-catalog.mjs';

export const KEIN_LEBENSMITTEL=['p074']; // Stäbchen, nur auf der ganzen Karte
// Liegen separat bei, bei allem Sushi (Maki, Nigiri und Inside Out vom Inhaber bestätigt am 24.12.2026).
// Muss zu den Hinweisen der Kategorien in index.html passen (Test).
export const BEILAGEN={kategorien:['Sashimi','Maki','Nigiri','Inside Out','Special Rolls','Mixbox Mini','Mix Box'],artikel:['p069','p066','p072']};
export const MIXBOXEN=['Mixbox Mini','Mix Box'];
export const speisen=catalog.filter(c=>!KEIN_LEBENSMITTEL.includes(c.id));
export const pruefstand={daten:liste}; // Tests setzen hier erfundene Angaben ein

export function bestellbar(d){
 const ok=id=>!!d?.gerichte?.[id]&&lookup.has(id),beilagen=BEILAGEN.artikel.every(ok);
 const sorten=c=>{const teile=d.gerichte[c.id].teile;return Array.isArray(teile)&&teile.length>0&&teile.every(ok)}; // „teile“ schreibt tools/allergene-liste.py
 return speisen.filter(c=>ok(c.id)&&(beilagen||!BEILAGEN.kategorien.includes(c.category))&&(!MIXBOXEN.includes(c.category)||sorten(c))&&(!c.saucen||c.saucen.some(ok))).map(c=>c.id);
}
// null = ganze Karte
export function kleineKarte(d){const ids=bestellbar(d);return ids.length===speisen.length?null:ids}
export function nichtAufKarte(d=pruefstand.daten){const karte=kleineKarte(d);return karte?catalog.filter(p=>!karte.includes(p.id)).map(p=>p.id):[]}
