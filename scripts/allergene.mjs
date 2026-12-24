// Allergene und Zusatzstoffe: Daten aus shop-addon/allergene.json für Produktfenster und Übersichtsseite.
// Ungeprüfte Gerichte zeigen nie „keine Allergene“, sondern den Hinweis, vor der Bestellung nachzufragen.
import fs from 'node:fs';
import path from 'node:path';
import {catalog,lookup} from '../netlify/functions/nebu-catalog.mjs';
import {seite} from './rechtstexte.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export const KEIN_LEBENSMITTEL=['p074']; // Stäbchen
export const ALLERGENE={A:'Glutenhaltiges Getreide',B:'Krebstiere',C:'Eier',D:'Fisch',E:'Erdnüsse',F:'Soja',G:'Milch (einschließlich Laktose)',H:'Schalenfrüchte',I:'Sellerie',J:'Senf',K:'Sesam',L:'Schwefeldioxid und Sulfite',M:'Lupinen',N:'Weichtiere'};
export const ZUSATZSTOFFE={1:'mit Farbstoff',2:'mit Konservierungsstoff',3:'mit Antioxidationsmittel',4:'mit Geschmacksverstärker',5:'geschwefelt',6:'geschwärzt',7:'gewachst',8:'mit Phosphat',9:'mit Süßungsmittel',10:'enthält eine Phenylalaninquelle',11:'koffeinhaltig',12:'chininhaltig'};
// Azofarbstoffe und E104: Pflichthinweis nach Anhang V der Verordnung (EG) Nr. 1333/2008, auch bei loser Ware
export const KINDERHINWEIS=['E102','E104','E110','E122','E124','E129'];
const KINDERTEXT='Kann Aktivität und Aufmerksamkeit bei Kindern beeinträchtigen';
// Liegen separat bei, bei allem Sushi (Maki, Nigiri und Inside Out vom Inhaber bestätigt am 24.12.2026).
// Muss zu den Hinweisen der Kategorien in index.html passen (Test).
export const BEILAGEN={kategorien:['Sashimi','Maki','Nigiri','Inside Out','Special Rolls','Mixbox Mini','Mix Box'],artikel:['p069','p066','p072']};
export const OFFEN='Angaben zu Allergenen und Zusatzstoffen folgen. Bitte frag vor der Bestellung nach: 0157 30642210.';
export const speisen=catalog.filter(c=>!KEIN_LEBENSMITTEL.includes(c.id));
export function ladeAllergene(datei=path.join(ROOT,'shop-addon/allergene.json')){
 const d=JSON.parse(fs.readFileSync(datei,'utf8')),ids=new Set(speisen.map(c=>c.id));
 for(const [id,g] of Object.entries(d.gerichte)){
  if(!ids.has(id))throw Error('Allergene: unbekannter Artikel '+id);
  if(!Array.isArray(g.a)||!Array.isArray(g.z)||g.a.some(k=>!ALLERGENE[k])||g.z.some(k=>!ZUSATZSTOFFE[k]))throw Error('Allergene: ungültiges Kürzel bei '+id);
  if(g.a.includes('A')&&!g.getreide)throw Error('Allergene: Getreideart fehlt bei '+id);
  if(g.a.includes('H')&&!g.nuesse)throw Error('Allergene: Nussart fehlt bei '+id);
  if(g.farbstoffe&&(!Array.isArray(g.farbstoffe)||!g.farbstoffe.length||g.farbstoffe.some(e=>!KINDERHINWEIS.includes(e))||!g.z.includes('1')))throw Error('Allergene: Farbstoffhinweis ungültig bei '+id);
 }
 return d;
}
export const offeneGerichte=d=>speisen.filter(c=>!d.gerichte[c.id]);
export function angaben(g){
 if(!g)return null;
 const a=g.a.map(k=>ALLERGENE[k]+(k==='A'?' ('+g.getreide+')':k==='H'?' ('+g.nuesse+')':'')),z=g.z.map(k=>ZUSATZSTOFFE[k]);
 return {a:a.length?a.join(', '):'keine kennzeichnungspflichtigen',z:z.length?z.join(', '):'keine kennzeichnungspflichtigen',s:g.spuren||'',...(g.farbstoffe?{f:g.farbstoffe.join(', ')+': '+KINDERTEXT}:{})};
}
// Kleines Skript für das Produktfenster des Shops
export const allergeneScript=d=>`// Erzeugt von scripts/allergene.mjs
(()=>{const DATEN=${JSON.stringify(Object.fromEntries(speisen.map(c=>[c.category+'||'+c.name,angaben(d.gerichte[c.id])]).filter(x=>x[1])))},KEINE=${JSON.stringify(catalog.filter(c=>KEIN_LEBENSMITTEL.includes(c.id)).map(c=>c.category+'||'+c.name))},OFFEN=${JSON.stringify(OFFEN)},BEILAGEN=${JSON.stringify({kategorien:BEILAGEN.kategorien,namen:BEILAGEN.artikel.map(i=>lookup.get(i).name)})};
const zeileIn=(box,titel,wert)=>{const p=document.createElement('p'),b=document.createElement('strong');p.style.margin='4px 0';b.textContent=titel+': ';p.append(b,wert);box.append(p)};
// Wasabi, Ingwer und Sojasauce liegen separat bei: Angaben getrennt vom Gericht zeigen
const beilagen=(gericht,category)=>{
 if(!BEILAGEN.kategorien.includes(category))return;
 const box=document.createElement('div'),kopf=document.createElement('p');box.id='nebuAllergeneBeilagen';box.style.cssText=gericht.style.cssText;kopf.style.margin='4px 0';kopf.textContent='Separat dabei: '+BEILAGEN.namen.slice(0,-1).join(', ')+' und '+BEILAGEN.namen.at(-1)+'. Nicht in den Angaben oben enthalten.';box.append(kopf);
 const offen=BEILAGEN.namen.filter(n=>!DATEN['Extras||'+n]);if(offen.length)zeileIn(box,offen.join(', '),OFFEN);
 for(const n of BEILAGEN.namen){const x=DATEN['Extras||'+n];if(!x)continue;zeileIn(box,'Allergene '+n,x.a);zeileIn(box,'Zusatzstoffe '+n,x.z);if(x.f)zeileIn(box,'Farbstoffhinweis '+n,x.f);if(x.s)zeileIn(box,n+' kann Spuren enthalten von',x.s)}
 gericht.after(box);
};
// Bowl mit Saucenauswahl: Angaben der gewählten Sauce getrennt zeigen, die Angaben oben gelten ohne Sauce.
const saucen=bowl=>{
 const wahl=document.getElementById('sauceChoice');if(!wahl)return;
 const kopf=document.createElement('p');kopf.style.margin='4px 0';kopf.textContent='Angaben für die Bowl ohne Sauce:';bowl.prepend(kopf);
 const box=document.createElement('div');box.id='nebuAllergeneSauce';box.setAttribute('aria-live','polite');box.style.cssText=bowl.style.cssText;box.textContent='Die Allergene der Sauce siehst du nach der Auswahl.';wahl.after(box);
 wahl.addEventListener('change',()=>{const name=wahl.querySelector('input:checked')?.value,x=DATEN['Extras||'+name];if(!name)return;box.replaceChildren();
  const zeile=(t,w)=>zeileIn(box,t,w);
  if(x){zeile('Allergene '+name,x.a);zeile('Zusatzstoffe '+name,x.z);if(x.f)zeile('Farbstoffhinweis '+name,x.f);if(x.s)zeile(name+' kann Spuren enthalten von',x.s)}else zeile(name,OFFEN)});
};
const oeffnen=window.openProductModal;if(typeof oeffnen!=='function')return;
window.openProductModal=function(category,name){
 oeffnen(category,name);
 const text=document.querySelector('#productModal .modal-description'),key=category+'||'+name;if(!text||KEINE.includes(key))return;
 const box=document.createElement('div'),x=DATEN[key];box.id='nebuAllergene';box.style.cssText='margin-top:14px;font-size:14px;line-height:1.5;color:var(--muted)';
 const zeile=(t,w)=>zeileIn(box,t,w);
 if(x){zeile('Allergene',x.a);zeile('Zusatzstoffe',x.z);if(x.f)zeile('Farbstoffhinweis',x.f);if(x.s)zeile('Kann Spuren enthalten von',x.s)}else{const p=document.createElement('p');p.textContent=OFFEN;box.append(p)}
 text.after(box);
 saucen(box);
 beilagen(box,category);
};})();
`;
// karte: Kennungen der kleinen Karte (scripts/teilkarte.mjs), ohne Angabe die ganze Karte
export function allergeneSeite(betreiber,d,karte=null){
 const auf=c=>!karte||karte.includes(c.id),bei=speisen.some(c=>auf(c)&&BEILAGEN.kategorien.includes(c.category)),liste=speisen.filter(c=>auf(c)||bei&&BEILAGEN.artikel.includes(c.id)),offen=offeneGerichte(d).filter(c=>liste.includes(c)).length,gruppen=[...new Set(liste.map(c=>c.category))];
 return seite(betreiber,'Allergene und Zusatzstoffe',`${offen?'<p><mark>Noch offen: '+offen+' von '+liste.length+' Gerichten und Getränken</mark></p>\n':''}<p>Bei Allergien frag bitte vor der Bestellung nach: <a href="tel:+4915730642210">0157 30642210</a>. In unserer Küche werden alle Zutaten verarbeitet, Spuren lassen sich nicht ausschließen.</p>
${bei?'<p>Beilagen wie Sojasauce, Wasabi und Ingwer stehen unter „Extras“.</p>\n':''}${gruppen.map(g=>'<h2>'+esc(g)+'</h2>\n'+(BEILAGEN.kategorien.includes(g)?'<p>Wasabi, Ingwer und Sojasauce liegen separat bei. Deren Angaben stehen unter „Extras“.</p>\n':'')+liste.filter(c=>c.category===g).map(c=>{const x=angaben(d.gerichte[c.id]);return '<p><strong>'+esc(c.name)+'</strong><br>'+(x?'Allergene: '+esc(x.a)+'<br>Zusatzstoffe: '+esc(x.z)+(x.f?'<br>Farbstoffhinweis: '+esc(x.f):'')+(x.s?'<br>Kann Spuren enthalten von: '+esc(x.s):''):'Angaben folgen')+(c.saucen?'<br>Angaben ohne Sauce. Dazu kommt die gewählte Sauce, siehe „Extras“: '+esc(c.saucen.filter(s=>!karte||karte.includes(s)).map(s=>lookup.get(s).name).join(', '))+'.':'')+'</p>'}).join('\n')).join('\n')}`,offen);
}
