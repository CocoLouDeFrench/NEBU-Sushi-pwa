// Verbindet die Lieferregeln R2.3 (lieferregeln.mjs) mit gespeicherten Bestellungen, Schaltern und Shop-Status.
// Geprüft wird zweimal: beim Absenden (shop-api) und bei der Annahme (nebu-orders).
import {config,getSetting} from './core.mjs';
import {shopState} from './shop-state.mjs';
import {STANDARD,TEXT,zeitAmTag,berechneTouren,pruefeLieferung} from './lieferregeln.mjs';

export const clock={now:()=>Date.now()}; // nur in Tests ersetzt
const MIN=60000;
export const RESERVE_MIN=10;              // Zusage = berechnete Ankunft + 10 Minuten
export const DELIVERY_ETA_CHOICES=[30,45,60,75,90,105,120];
export const PAYMENTS={bar:'cash',paypal_qr:'paypal_qr'};
export const SWITCHES=['lieferung','abholung','fahrer','sammelfahrten'];
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const ms=v=>{const n=Date.parse(v||'');return Number.isFinite(n)?n:null};
export const uhrzeit=t=>new Date(t).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});

// „ca. 35 Minuten“, „30–40 Min.“ (der höhere Wert zählt), „1 Stunde 15 Minuten“, „1,5 Std.“
export function prepMinutes(text){
 const s=String(text||'').replace(/(\d),(\d)/g,'$1.$2'),h=s.match(/(\d+(?:\.\d+)?)\s*(?:stunde|std|h\b)/i);
 const numbers=((h?s.slice(h.index+h[0].length):s).match(/\d+/g)||[]).map(Number);
 const n=(h?Number(h[1])*60:0)+(numbers.length?Math.max(...numbers):h?0:NaN);
 return n>=5&&n<=180?n:35;
}

// Altbestellungen (vor R2.2) kennen keine Rückfahrzeit, oft auch keine Fahrzeit. Ohne Wert wäre der Fahrer danach
// nicht planbar und jede weitere Lieferung gesperrt; mit 0 Minuten kämen zu frühe Zusagen heraus.
// Deshalb vorsichtig schätzen (12 km/h, ohne Strecke 3 km) und als geschätzt kennzeichnen.
// Der Aufschlag des Inhabers gilt für berechnete Fahrzeiten, nicht zusätzlich für die ohnehin großzügige Schätzung.
export const OHNE_AUFSCHLAG={hin:0,rueck:0};
export function driveTimes(o,auf=OHNE_AUFSCHLAG){
 const s=o.strecke||{},guess=Math.ceil((positive(o.routeKm)?o.routeKm:3)/12*60);
 const known=n=>positive(n)&&n>=1,fahrzeitMin=known(s.fahrzeitMin)?s.fahrzeitMin+auf.hin:guess;
 return {fahrzeitMin,rueckfahrtMin:known(s.rueckfahrtMin)?s.rueckfahrtMin+auf.rueck:Math.max(fahrzeitMin,guess),geschaetzt:!known(s.fahrzeitMin)||!known(s.rueckfahrtMin)};
}

const fahrzeiten=driveTimes;
const tourId=o=>o.tour?.id||'alt-'+o.id;
const tourNr=o=>o.tour?.nr??ms(o.acceptedAt)??ms(o.createdAt)??0;
const byPos=(a,b)=>(a.tour?.pos??0)-(b.tour?.pos??0);

// Bestellungen → Touren im Format der Lieferregeln. Ein Fahrer; was unterwegs ist, zählt als eine Tour.
export function toursFromOrders(orders,{jetzt,prepMin,backAt=null,aufschlag=OHNE_AUFSCHLAG}){
 const driveTimes=o=>fahrzeiten(o,aufschlag);
 const groups=new Map(),away=new Map();
 for(const o of orders){
  if(o.fulfillment==='pickup')continue;
  const waiting=['accepted','preparing','ready'].includes(o.status),out=o.status==='enroute'||(['delivered','delivery_failed'].includes(o.status)&&ms(o.enrouteAt)!==null);
  const target=waiting?groups:out?away:null;if(!target)continue;
  if(!target.has(tourId(o)))target.set(tourId(o),[]);
  target.get(tourId(o)).push(o);
 }
 const touren=[...groups].map(([id,list])=>({id,status:'wartet',nr:Math.min(...list.map(tourNr)),stopps:list.sort(byPos).map(o=>{
  const {fahrzeitMin,rueckfahrtMin}=driveTimes(o),accepted=ms(o.acceptedAt)??jetzt;
  return {id:o.id,fahrzeitMin,rueckfahrtMin,fertigAb:o.status==='ready'?jetzt:ms(o.fertigAb)??accepted+prepMin*MIN,zugesagtBis:ms(o.deliveryDueAt)??accepted+(positive(o.eta)?o.eta:60)*MIN};
 })})).sort((a,b)=>a.nr-b.nr);
 let rueckkehr=null;const unterwegs=[];
 for(const list of away.values()){
  list.sort(byPos);
  const done=list.filter(o=>o.status!=='enroute'),open=list.filter(o=>o.status==='enroute');
  const last=done.sort((a,b)=>(ms(a.tourEndeAt)??0)-(ms(b.tourEndeAt)??0)).at(-1);
  let t=last?ms(last.tourEndeAt)??jetzt:Math.max(...open.map(o=>ms(o.enrouteAt)??ms(o.updatedAt)??jetzt)),prev=last||null;
  for(const o of open){t+=((prev?driveTimes(prev).rueckfahrtMin:0)+driveTimes(o).fahrzeitMin+STANDARD.uebergabeMin)*MIN;prev=o}
  t+=driveTimes(prev).rueckfahrtMin*MIN;
  if(!open.length&&(t<=jetzt||(backAt!==null&&backAt>=(ms(last.tourEndeAt)??0))))continue; // Fahrer ist zurück
  rueckkehr=Math.max(rueckkehr??0,t);unterwegs.push(...open);
 }
 if(rueckkehr!==null)touren.unshift({id:'unterwegs',status:'unterwegs',rueckkehr,offen:unterwegs.map(o=>o.id)});
 return touren;
}

export function rulesFor(schalter,{minimum=0,fee=0}={}){
 return {...STANDARD,modus:'betrieb',lieferungAktiv:schalter.lieferung===true,abholungAktiv:schalter.abholung===true,maxBestellungenProTour:schalter.sammelfahrten===true?2:1,
  mindestbestellwertCent:Math.round(minimum*100),liefergebuehrCent:Math.round(fee*100),
  // Wie bei den Öffnungszeiten: das Testsystem bleibt rund um die Uhr testbar.
  ...(config.realHours?{}:{annahmeAb:'00:00',spaetesteAnkunft:'23:59'})};
}

// Aktuelle Lage. Für Zusagen innerhalb einer Transaktion mit lock:true, damit zwei Geräte nicht dieselbe Tour vergeben.
export async function deliverySituation(db,{lock=false}={}){
 if(lock)await db.query('SELECT pg_advisory_xact_lock(722022)');
 const rows=(await db.query("SELECT * FROM nebu_orders WHERE fulfillment='delivery' AND status IN ('accepted','preparing','ready','enroute','delivered','delivery_failed') AND created_at > now() - interval '18 hours' ORDER BY created_at")).rows;
 const orders=rows.map(r=>({...r.data,id:r.id,status:r.status,fulfillment:r.fulfillment,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()}));
 const [aufschlag,schalter,back,state]=[await getSetting('fahrzeitAufschlag',db),await getSetting('lieferschalter',db),await getSetting('fahrerZurueck',db),await shopState()];
 const jetzt=clock.now(),prepMin=prepMinutes(state.prepTime);
 return {jetzt,prepMin,prepBekannt:!state.unavailable,schalter,aufschlag,orders,touren:toursFromOrders(orders,{jetzt,prepMin,aufschlag,backAt:ms(back)})};
}

function check(lage,{id='neu',warenwertCent,zahlart,adresse,strecke,zugesagtBis,rules}){
 return pruefeLieferung({id,jetzt:lage.jetzt,warenwertCent,zahlart,adresse,strecke,zubereitungMin:lage.prepMin,fahrer:{imDienst:lage.schalter.fahrer===true},touren:lage.touren,zugesagtBis},rules);
}

// Beim Absenden: quote kommt aus checkAddress().
export function checkNewDelivery(lage,{quote,warenwertCent,payment}){
 const r=check(lage,{warenwertCent,zahlart:payment,rules:rulesFor(lage.schalter,quote),
  adresse:{geprueft:true,strasse:quote.strasse,stadtteil:quote.stadtteil},
  strecke:{art:'strasse',meter:quote.meter,...(({fahrzeitMin,rueckfahrtMin})=>({fahrzeitMin:fahrzeitMin+lage.aufschlag.hin,rueckfahrtMin:rueckfahrtMin+lage.aufschlag.rueck}))(quote)}});
 if(r.ok&&r.ankunft-lage.jetzt>DELIVERY_ETA_CHOICES.at(-1)*MIN)return {ok:false,code:'AUSGELASTET',text:'Gerade sind zu viele Lieferungen offen.',abholungAnbieten:lage.schalter.abholung===true};
 return r;
}

// Bei der Annahme: Adresse und Mindestwert wurden beim Absenden geprüft, jetzt zählen Fahrer, Touren und Zusage.
export function checkAcceptance(lage,o,zugesagtBis){
 const t=driveTimes(o,lage.aufschlag),s=o.strecke||{};
 return check(lage,{id:o.id,warenwertCent:Math.round(Number(o.subtotal??o.total)*100),zahlart:o.paymentMethod==='paypal_qr'?'paypal_qr':'bar',zugesagtBis,rules:rulesFor(lage.schalter,{fee:Number(o.fee)||0}),
  adresse:{geprueft:true,strasse:s.strasse||String(o.address||'').split(',')[0],stadtteil:s.stadtteil||'nicht gespeichert'},
  strecke:{art:'strasse',meter:positive(s.meter)?s.meter:Math.min(3000,Math.round((positive(o.routeKm)?o.routeKm:3)*1000)),fahrzeitMin:t.fahrzeitMin,rueckfahrtMin:t.rueckfahrtMin}});
}
export const lastArrival=(lage)=>zeitAmTag(lage.jetzt,rulesFor(lage.schalter).spaetesteAnkunft);
// Überfällig: Rückkehrzeit ist vorbei, aber es sind noch Bestellungen als „unterwegs“ gemeldet.
export const driverOverdue=lage=>lage.touren.some(t=>t.status==='unterwegs'&&t.rueckkehr<=lage.jetzt);
const staffText=(lage,r)=>r.code==='FAHRER_NICHT_VERFUEGBAR'&&driverOverdue(lage)?'Der Fahrer ist überfällig. Bitte zuerst die Bestellungen unter „Fahrer unterwegs“ als zugestellt oder fehlgeschlagen abschließen.':r.text;
export function suggestEta(lage,o){
 const r=checkAcceptance(lage,o);if(!r.ok)return {eta:null,grund:staffText(lage,r)};
 const need=(Math.min(r.ankunft+RESERVE_MIN*MIN,lastArrival(lage))-lage.jetzt)/MIN;
 return {eta:DELIVERY_ETA_CHOICES.find(n=>n>=need)??DELIVERY_ETA_CHOICES.at(-1),ankunft:new Date(r.ankunft).toISOString(),sammelfahrt:r.sammelfahrt};
}

// Schreibt Zusage und Tour in die (noch nicht gespeicherte) angenommene Bestellung. Liefert einen Fehlertext oder null.
export function planAcceptance(lage,o){
 const due=Math.min(lage.jetzt+o.eta*MIN,lastArrival(lage)),r=checkAcceptance(lage,o,due);
 if(!r.ok){
  if(!r.fruehesteAnkunft)return {error:staffText(lage,r),code:r.code};
  const eta=DELIVERY_ETA_CHOICES.find(n=>lage.jetzt+n*MIN>=r.fruehesteAnkunft);
  return {error:r.text+' Frühestens '+uhrzeit(r.fruehesteAnkunft)+' Uhr'+(eta?', bitte mindestens '+eta+' Minuten wählen.':'.'),code:r.code};
 }
 const mate=r.tour.stopps.find(s=>s.id!==o.id),mateOrder=mate&&lage.orders.find(x=>x.id===mate.id);
 const before=mate&&r.tour.stopps[0].id===o.id;
 o.tour=mateOrder?{id:r.tour.id,nr:tourNr(mateOrder),pos:(mateOrder.tour?.pos??0)+(before?-1:1)}:{id:'t'+lage.jetzt.toString(36)+'-'+o.id,nr:lage.jetzt,pos:0};
 o.eta=Math.round((due-lage.jetzt)/MIN);/* 20:45 kann die Zusage kürzen: Minuten und Uhrzeit bleiben gleich */o.deliveryDueAt=new Date(due).toISOString();o.fertigAb=new Date(r.fertigAb).toISOString();
 return null;
}

// Fahrerplan für NEBU Control.
export function driverPlan(lage){
 const iso=t=>Number.isFinite(t)&&t!==null?new Date(t).toISOString():null,find=id=>lage.orders.find(o=>o.id===id);
 const stop=(o,ankunft)=>({id:o.id,nr:o.nr,nrTag:o.nrTag,kunde:o.customer,adresse:o.address,ankunft:iso(ankunft),zugesagtBis:o.deliveryDueAt||null,geschaetzt:driveTimes(o).geschaetzt});
 const away=lage.touren.find(t=>t.status==='unterwegs'),wait=lage.touren.filter(t=>t.status==='wartet'),rules=rulesFor(lage.schalter);
 const frei=away?(away.rueckkehr>lage.jetzt?away.rueckkehr:lage.jetzt+rules.verspaetungPufferMin*MIN):lage.jetzt;
 return [...(away?[{id:away.id,status:'unterwegs',rueckkehr:iso(away.rueckkehr),ueberfaellig:away.rueckkehr<=lage.jetzt,stopps:away.offen.map(id=>stop(find(id),null))}]:[]),
  ...berechneTouren(frei,wait,rules).map(t=>({id:t.id,status:'wartet',abfahrt:iso(t.abfahrt),rueckkehr:iso(t.rueckkehr),stopps:t.stopps.map(s=>stop(find(s.id),s.ankunft))}))];
}
export {TEXT as RULE_TEXT};
