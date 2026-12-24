// Testserver im Browser: die echten Netlify-Functions mit einer Postgres-Datenbank im Arbeitsspeicher (PGlite).
// Kartendienst, Shop-Speicher und Mitteilungen sind Attrappen (mocks.js, services.js). Kein Zugriff nach außen, kein Druck, keine Zahlung.
import {PGlite} from '@electric-sql/pglite';
import {setPoolForTests,tx,setSetting} from '../netlify/lib/core.mjs';
import {clock} from '../netlify/lib/delivery.mjs';
import shopApi from '../netlify/functions/shop-api.mjs';
import nebuOrders from '../netlify/functions/nebu-orders.mjs';
import staffLogin from '../netlify/functions/staff-login.mjs';
import staffAdmin from '../netlify/functions/staff-admin.mjs';
import statePreview from '../netlify/functions/shop-state-preview.mjs';
import demoOrders from '../netlify/functions/demo-orders.mjs';
import deliveryCheck,{adressquelle,tierFor} from '../netlify/functions/delivery-check.mjs';
import {pruefeAdressbestand,sucheAdresse,zerlegeAdresse} from '../netlify/lib/adressdaten.mjs';
import {entpacke} from './entpacke.mjs';
import {istErfunden} from './services.js';
import menuState from '../netlify/functions/menu-state.mjs';
import schema1 from '../netlify/database/migrations/20261118043000_nebu_test_orders.sql';
import schema3 from '../netlify/database/migrations/20261223110000_nebu_tagesnummern.sql';
import schema2 from '../netlify/database/migrations/20261119190000_nebu_orders_v2.sql';
import {resetBlobs} from './mocks.js';
import {bestellbar,pruefstand} from '../netlify/lib/teilkarte.mjs';

const FUNCTIONS={'shop-api':shopApi,'nebu-orders':nebuOrders,'staff-login':staffLogin,'staff-admin':staffAdmin,'shop-state-preview':statePreview,'demo-orders':demoOrders,'delivery-check':deliveryCheck,
 'push-config':async()=>Response.json({publicKey:null,configured:false})};
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const env={NEBU_ENV:'test',NEBU_REAL_HOURS:'1',NEBU_SESSION_SECRET:random(),NEBU_OWNER_SETUP_CODE:random()};
const KLEIN=bestellbar(pruefstand.daten);
globalThis.Netlify={env:{get:k=>env[k]}};
export const LOGINS={owner:{name:'Chef',pin:'482915'},staff:{name:'Mia',pin:'736251'},shopAdmin:'vorschau'};

let pg,ip=0,ownerSession=null,queue=Promise.resolve(),dropNext=false,listener=()=>{};
const query=async(text,params)=>{const r=await pg.query(text,params);return {rows:r.rows,rowCount:/^\s*(select|with)/i.test(text)?r.rows.length:Math.max(r.affectedRows||0,r.rows.length)}};
// Alle Anfragen laufen nacheinander: eine Verbindung, daher keine vermischten Transaktionen.
const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p};

async function call(path,{method='POST',headers={},body}={}){
 const name=path==='/api/menu-state'?null:(path.match(/^\/\.netlify\/functions\/([\w-]+)/)||[])[1];
 const fn=path==='/api/menu-state'?menuState:Object.hasOwn(FUNCTIONS,name)?FUNCTIONS[name]:null;
 if(!fn)return {status:404,body:'{"error":"Im Testbereich nicht verfügbar"}'};
 const h=new Headers(headers);h.set('x-nf-client-connection-ip','10.0.'+(ip>>8&255)+'.'+(ip++&255)); // jede Anfrage wie ein anderes Gerät: Testen ohne Drosselung
 const r=await fn(new Request('https://nebu.test'+path,{method,headers:h,body:['GET','HEAD'].includes(method)?undefined:body}),{});
 return {status:r.status,body:await r.text()};
}
const api=async(path,body,token)=>{const r=await call('/.netlify/functions/'+path,{headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const d=JSON.parse(r.body);if(r.status>=400)throw Error(path+': '+d.error);return d};

export function handle(request){return serial(async()=>{
 const isCreate=request.path.includes('shop-api')&&String(request.body).includes('"action":"create"');
 const r=await call(request.path,request);
 if(request.method==='POST')listener((await query("SELECT count(*)::int AS n FROM nebu_orders WHERE status='new'")).rows[0].n);
 if(isCreate&&dropNext){dropNext=false;return {dropped:true}} // gespeichert, aber die Antwort geht verloren
 return r;
})}
export const dropNextOrder=()=>{dropNext=true};
export const onNewOrders=fn=>{listener=fn};

const sample=(over)=>({action:'create',requestId:crypto.randomUUID(),customer:'Lena Beispiel',phone:'0211 5550101',fulfillment:'delivery',address:'Nordstraße 44, 40477',bell:'Beispiel',floor:'2',cart:[{id:'p060',qty:1},{id:'p017',qty:1}],...over});
async function place(over){return (await api('shop-api',sample(over))).order.id}
// Bestellung im Format vor R2.2: angenommen, ohne Fahr- und Rückfahrzeit.
async function placeLegacy(){
 const at=Date.now(),id='ALT'+String(Math.floor(at/1000)%100000).padStart(5,'0');
 const items=[{id:'p017',name:'Maguro Maki',qty:5,price:6.5}];
 const data={customer:'Altbestellung',phone:'0211 5550199',address:'Münsterstraße 325, 40470',items,subtotal:32.5,fee:3.5,total:36,routeKm:2,paymentMethod:'cash',paymentReceived:false,eta:60,acceptedAt:new Date(at-10*60000).toISOString(),deliveryDueAt:new Date(at+50*60000).toISOString()};
 const cols=(await query("SELECT column_name,is_nullable,column_default FROM information_schema.columns WHERE table_name='nebu_orders'")).rows;
 const known={id,request_id:crypto.randomUUID(),status:'accepted',fulfillment:'delivery',data:JSON.stringify(data),version:1,total_cents:3600,source:'web',created_at:new Date(at-12*60000),updated_at:new Date(at-10*60000)};
 const missing=cols.filter(c=>c.is_nullable==='NO'&&c.column_default===null&&!(c.column_name in known));if(missing.length)throw Error('Altbestellung: Spalte '+missing[0].column_name);
 const use=cols.map(c=>c.column_name).filter(c=>c in known);
 await query('INSERT INTO nebu_orders ('+use.join(',')+') VALUES ('+use.map((_,i)=>'$'+(i+1)).join(',')+')',use.map(c=>known[c]));
 return id;
}
export const addLegacy=()=>serial(placeLegacy);

// Leert alles und legt Zugänge und eine Beispielbestellung an.
// klein: Startumfang nur mit Selbstabholung und den geprüften Artikeln, sonst ganze Karte mit Lieferung.
export const reset=(klein=KLEIN.length>0)=>serial(async()=>{
 dropNext=false;resetBlobs();env.NEBU_TEILKARTE=klein?'geprueft':'';
 await query('TRUNCATE nebu_audit, nebu_rate_limits, nebu_push_subscriptions, nebu_settings, nebu_staff_sessions, nebu_staff, nebu_orders, nebu_day_counters CASCADE');
 await api('staff-admin',{action:'bootstrap',setupCode:env.NEBU_OWNER_SETUP_CODE,...LOGINS.owner});
 const s=await api('staff-login',{action:'login',codeOnly:true,pin:LOGINS.owner.pin,device:'Testbereich'});
 await api('staff-admin',{action:'create',...LOGINS.staff,role:'staff'},s.token);
 await tx(async db=>{await setSetting(db,'orderingMode','online','Testbereich');await setSetting(db,'fahrzeitAufschlag',{hin:3,rueck:3},'Testbereich');if(klein)await setSetting(db,'lieferschalter',{lieferung:false,abholung:true,fahrer:true,sammelfahrten:true},'Testbereich')}); // 3 + 3 Min.: vom Inhaber für die Vorschau freigegeben
 try{await place(klein?{fulfillment:'pickup',address:'',bell:'',floor:'',cart:KLEIN.slice(0,2).map(id=>({id,qty:1}))}:{})}catch{} // vor Öffnung oder nach der letzten Ankunft bleibt die Liste leer
 listener((await query("SELECT count(*)::int AS n FROM nebu_orders WHERE status='new'")).rows[0].n);
 ownerSession={r:s.refreshToken,s:Date.parse(s.sessionEndsAt),n:LOGINS.owner.name,o:'owner'};
 return ownerSession;
});
// Dots Planungsstand: echte Adressen und Modellfahrzeiten, nur hier in der Vorschau. Alles bleibt gesperrt.
function nutzeFahrzeiten(kompakt){
 const {index,vorschaubereit,fehler}=pruefeAdressbestand(entpacke(kompakt),{zweck:'vorschau'});
 if(!vorschaubereit)throw Error('Fahrzeiten ungültig: '+fehler[0]);
 adressquelle.pruefe=text=>{
  if(istErfunden(text))return null; // Testkunden für Sperrgebiet, Entfernung und Preisgrenze
  const a=zerlegeAdresse(text);if(!a)throw Error('Bitte Straße, Hausnummer und Postleitzahl eingeben.');
  if(!a.plz)throw Error('Bitte die Postleitzahl ergänzen.');
  const {adresse,strecke}=sucheAdresse(index,a);
  if(!adresse.geprueft)return {eligible:false,reason:'unbekannt',message:'Für diese Adresse liegt noch keine Fahrzeit vor.'};
  return {eligible:true,km:Math.round(strecke.meter/100)/10,...tierFor(strecke.meter),address:adresse.strasse+' '+adresse.hausnummer+', '+adresse.plz+' Düsseldorf',meter:strecke.meter,fahrzeitMin:strecke.fahrzeitMin,rueckfahrtMin:strecke.rueckfahrtMin,strasse:adresse.strasse,stadtteil:'PLZ '+adresse.plz};
 };
}
export async function start({wasm,initdb,data,fahrzeiten}){
 if(fahrzeiten)nutzeFahrzeiten(fahrzeiten);
 pg=await PGlite.create({pgliteWasmModule:wasm,initdbWasmModule:initdb,fsBundle:data});
 setPoolForTests({query,connect:async()=>({query,release(){}})});clock.now=()=>Date.now();
 await pg.exec("SET TIME ZONE 'UTC'");await pg.exec(schema1);await pg.exec(schema2);await pg.exec(schema3);
 return reset();
}
