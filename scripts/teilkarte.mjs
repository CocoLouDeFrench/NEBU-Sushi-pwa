// Kleine Karte beim Bauen: nur Artikel, deren Angaben samt Beilagen geprüft sind. Die Liste kommt aus NEBU_TEILKARTE,
// die Prüfdaten aus der Allergenliste. Der Live-Build verlangt davon unabhängig weiterhin alle Artikel (scripts/build.mjs).
import {lookup} from '../netlify/functions/nebu-catalog.mjs';
import {leseTeilkarte} from '../netlify/lib/teilkarte.mjs';
import {speisen,BEILAGEN} from './allergene.mjs';

// Mixboxen haben nur Angaben, wenn alle Sorten geprüft sind (tools/allergene-liste.py). Eine Bowl braucht mindestens eine geprüfte Sauce.
export function moeglich(d,karte=null){
 const ok=id=>!!d.gerichte[id],beilagen=BEILAGEN.artikel.every(ok);
 return speisen.filter(c=>ok(c.id)&&(beilagen||!BEILAGEN.kategorien.includes(c.category))&&(!c.saucen||c.saucen.some(s=>ok(s)&&(!karte||karte.has(s))))).map(c=>c.id);
}
// null = ganze Karte. Bricht ab, sobald ein Artikel nicht vollständig geprüft ist.
export function pruefeTeilkarte(text,d){
 const karte=leseTeilkarte(text);if(!karte)return null;
 const genannt=String(text).split(',').map(x=>x.trim()),frei=moeglich(d,karte),falsch=genannt.filter(id=>!frei.includes(id));
 if(falsch.length)throw Error('Kleine Karte: nicht vollständig geprüft: '+falsch.map(id=>lookup.get(id)?.name||id||'leere Angabe').join(', '));
 return [...karte];
}
// Kürzt die Karte in der Shopseite selbst, noch bevor sie gezeichnet wird: Alles andere kommt gar nicht erst in den Warenkorb.
export function kuerzeShop(html,ids,bedingung=''){
 if(!ids)return html;
 const stelle='let cart = {};';if(html.split(stelle).length!==2)throw Error('index.html: Stelle für die kleine Karte nicht eindeutig');
 const keys=ids.map(id=>lookup.get(id)).map(p=>p.category+'||'+p.name);
 return html.replace(stelle,()=>`// Kleine Karte, erzeugt von scripts/teilkarte.mjs
${bedingung}{const KARTE=new Set(${JSON.stringify(keys)});
for(const s of menu){s.items=s.items.filter(p=>KARTE.has(s.category+"||"+p.name));for(const p of s.items)if(p.saucen)p.saucen=p.saucen.filter(n=>KARTE.has("Extras||"+n))}
for(let i=menu.length-1;i>=0;i--)if(!menu[i].items.length)menu.splice(i,1)}
${stelle}`);
}
