// Kleine Karte beim Bauen. Welche Artikel darauf stehen, rechnet netlify/lib/teilkarte.mjs aus der Allergenliste aus.
import {lookup} from '../netlify/functions/nebu-catalog.mjs';
import {kleineKarte} from '../netlify/lib/teilkarte.mjs';

// NEBU_TEILKARTE: leer = ganze Karte, „geprueft“ = nur vollständig Geprüftes. Ergebnis null = ganze Karte.
export function karteFuerBuild(wert,d){
 const w=String(wert||'').trim();
 if(!['','geprueft'].includes(w))throw Error('NEBU_TEILKARTE: erlaubt ist nur „geprueft“ oder leer, nicht „'+w+'“');
 return w?kleineKarte(d):null;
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
