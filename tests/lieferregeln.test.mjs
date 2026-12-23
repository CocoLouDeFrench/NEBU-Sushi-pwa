// Lieferregeln R2.2: Regelwerk, Anbindung an Bestellungen, Altbestellungen ohne Rückfahrzeit, Adressprüfung.
import test,{after,before,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {db,env,migrate,reset,shutdown,request,freshIp,time} from './pg-harness.mjs';
const {default:login}=await import('../netlify/functions/staff-login.mjs');
const {default:admin}=await import('../netlify/functions/staff-admin.mjs');
const {default:staffApi}=await import('../netlify/functions/nebu-orders.mjs');
const {default:shop}=await import('../netlify/functions/shop-api.mjs');
const {STANDARD,pruefeLieferung,planeTour,zeitAmTag}=await import('../netlify/lib/lieferregeln.mjs');
const {toursFromOrders,driveTimes,prepMinutes,clock,uhrzeit}=await import('../netlify/lib/delivery.mjs');
const {pruefeAdressbestand,sucheAdresse,zerlegeAdresse}=await import('../netlify/lib/adressdaten.mjs');
const {ticketFor}=await import('../netlify/functions/kitchen-print.mjs');const {renderTicket}=await import('../print-agent/escpos.mjs');
before(migrate);after(shutdown);beforeEach(reset);
const MIN=60000,T=zeitAmTag(Date.now(),'18:00');
const cfg={...STANDARD,modus:'betrieb',mindestbestellwertCent:3000,liefergebuehrCent:200};
const ask=(over={},c=cfg)=>pruefeLieferung({jetzt:T,warenwertCent:3000,zahlart:'bar',adresse:{geprueft:true,strasse:'Teststr. 1',stadtteil:'Pempelfort'},strecke:{art:'strasse',meter:1200,fahrzeitMin:5,rueckfahrtMin:6},zubereitungMin:30,fahrer:{imDienst:true},touren:[],...over},c);

test('rules: arrival, limits, blocked areas, hours, driver, payment',()=>{
 assert.equal(ask().ankunft,T+37*MIN,'30 Zubereitung + 2 Beladen + 5 Fahrt');assert.equal(ask().summeCent,3200);
 assert.equal(ask({strecke:{art:'strasse',meter:3000,fahrzeitMin:12,rueckfahrtMin:12}}).ok,true);
 assert.equal(ask({strecke:{art:'strasse',meter:3001,fahrzeitMin:12,rueckfahrtMin:12}}).code,'ZU_WEIT');
 assert.equal(ask({strecke:{art:'strasse',meter:900,fahrzeitMin:5}}).code,'STRECKE_UNKLAR','neue Bestellung ohne Rückfahrzeit');
 for(const strasse of ['Bolkerstr. 10a','Rheinuferpromenade 1'])assert.equal(ask({adresse:{geprueft:true,strasse,stadtteil:'Pempelfort'}}).code,'GEBIET_GESPERRT');
 assert.equal(ask({adresse:{geprueft:true,strasse:'X-Weg 1',stadtteil:'Altstadt'}}).code,'GEBIET_GESPERRT');
 assert.equal(ask({warenwertCent:2999}).fehlbetragCent,1);
 assert.equal(ask({jetzt:zeitAmTag(T,'15:59')}).code,'ZU_FRUEH');assert.equal(ask({jetzt:zeitAmTag(T,'16:00')}).ok,true);
 assert.equal(ask({jetzt:zeitAmTag(T,'20:08')}).ankunft,zeitAmTag(T,'20:45'));assert.equal(ask({jetzt:zeitAmTag(T,'20:09')}).code,'ZU_SPAET');
 assert.equal(ask({fahrer:{imDienst:false}}).code,'FAHRER_NICHT_VERFUEGBAR');assert.equal(ask({zahlart:'karte'}).code,'ZAHLART_UNGUELTIG');
 assert.equal(ask({zahlart:'paypal_qr'}).ok,true);
});

// Die fünf Gegenproben aus dem Codex-Deltatest vom 23.12.2026: Was dort durchging, muss jetzt abgelehnt werden.
test('codex 1: overdue driver blocks new deliveries until the trip is closed',()=>{
 const weg=m=>[{id:'weg',status:'unterwegs',rueckkehr:T+m*MIN}];
 for(const m of [-60,-1,0])assert.equal(ask({touren:weg(m)}).code,'FAHRER_NICHT_VERFUEGBAR',m+' Min.');
 assert.equal(ask({touren:weg(1)}).ok,true,'noch planmäßig unterwegs');
});
const EINTRAG={strasse:'Teststraße',hausnummer:'1',plz:'40479',stadtteil:'Testviertel',meter:1300,fahrzeitMin:8,rueckfahrtMin:9};
const bestand=(over={})=>({stand:'2026-12-01',quelle:'Test',freigegeben:true,eintraege:[EINTRAG],...over}),AM=Date.parse('2026-12-23T12:00:00Z');
test('codex 2: impossible, future or stale catalogue dates are not ready for operation',()=>{
 const gut=pruefeAdressbestand(bestand(),{jetzt:AM});assert.equal(gut.betriebsbereit,true);assert.equal(sucheAdresse(gut.index,{strasse:'Teststr.',hausnummer:'1',plz:'40479'}).strecke.rueckfahrtMin,9);
 for(const stand of ['2026-99-99','2026-02-30','2001-01-01','2026-09-01','2026-12-24','',null]){const r=pruefeAdressbestand(bestand({stand}),{jetzt:AM});assert.equal(r.betriebsbereit,false,String(stand));assert.equal(sucheAdresse(r.index,EINTRAG).adresse.geprueft,false)}
});
test('codex 3: one bad entry closes the whole catalogue, no usable partial index',()=>{
 for(const kaputt of [{hausnummer:'2',fahrzeitMin:0},{hausnummer:'2',rueckfahrtMin:undefined},{hausnummer:'2',meter:0},{hausnummer:'2',plz:'4047'},{hausnummer:'2',stadtteil:''},{}]){const r=pruefeAdressbestand(bestand({eintraege:[EINTRAG,{...EINTRAG,...kaputt}]}),{jetzt:AM});assert.deepEqual([r.betriebsbereit,r.index],[false,null],JSON.stringify(kaputt));assert.equal(sucheAdresse(r.index,EINTRAG).adresse.geprueft,false)}
});
test('codex 4: drive times below one minute count as unknown',()=>{
 for(const s of [{fahrzeitMin:.1,rueckfahrtMin:5},{fahrzeitMin:5,rueckfahrtMin:.1}])assert.equal(ask({strecke:{art:'strasse',meter:100,...s}}).code,'STRECKE_UNKLAR');
 assert.equal(ask({strecke:{art:'strasse',meter:3,fahrzeitMin:1,rueckfahrtMin:1}}).ok,true);assert.equal(driveTimes({routeKm:1,strecke:{fahrzeitMin:.1,rueckfahrtMin:.1}}).geschaetzt,true);
});
test('codex 5: planeTour itself refuses a new stop without return time',()=>{
 const neu={id:'A',fertigAb:T+15*MIN,fahrzeitMin:8},p={jetzt:T,fahrer:{imDienst:true},touren:[]};
 assert.equal(planeTour({...p,neu},cfg),null);assert.ok(planeTour({...p,neu:{...neu,rueckfahrtMin:9}},cfg).tour.rueckkehr);
});
test('held planning data opens for the preview only, never for operation',()=>{
 const plan=bestand({freigegeben:false,eintraege:[{...EINTRAG,stadtteil:undefined}]});
 assert.equal(pruefeAdressbestand(plan,{jetzt:AM}).index,null);const v=pruefeAdressbestand(plan,{zweck:'vorschau',jetzt:AM});assert.deepEqual([v.betriebsbereit,v.vorschaubereit],[false,true]);
 assert.deepEqual(zerlegeAdresse('Nordstr. 44 a, 40477 Düsseldorf'),{strasse:'Nordstr.',hausnummer:'44a',plz:'40477'});assert.equal(zerlegeAdresse('Nordstraße 44').plz,'');
 for(const x of ['Nordstraße','40477','44, 40477','Nordstraße 44-46, 40477'])assert.equal(zerlegeAdresse(x),null,x);
});

test('prep time is read from the shop admin text',()=>{
 for(const [t,n] of [['ca. 35 Minuten',35],['30–40 Min.',40],['1 Stunde',60],['1 Stunde 15 Minuten',75],['1,5 Stunden',90],['1–2 Std.',120],['',35],['bald',35]])assert.equal(prepMinutes(t),n,t);
});

test('legacy orders without return time stay plannable, never optimistic',()=>{
 const iso=m=>new Date(T+m*MIN).toISOString(),old=(over={})=>({id:'ALT',status:'accepted',fulfillment:'delivery',acceptedAt:iso(-10),eta:45,deliveryDueAt:iso(35),routeKm:1.2,...over});
 assert.deepEqual(driveTimes(old()),{fahrzeitMin:6,rueckfahrtMin:6,geschaetzt:true});
 assert.deepEqual(driveTimes({}),{fahrzeitMin:15,rueckfahrtMin:15,geschaetzt:true},'ganz ohne Strecke: 3 km angenommen');
 assert.deepEqual(driveTimes({routeKm:1,strecke:{fahrzeitMin:9}}),{fahrzeitMin:9,rueckfahrtMin:9,geschaetzt:true},'Rückfahrt nie kürzer als Hinfahrt');
 assert.equal(driveTimes({strecke:{fahrzeitMin:5,rueckfahrtMin:7}}).geschaetzt,false);
 // Ohne Korrektur: Regelwerk kennt nach der alten Tour keine Rückkehr und sperrt jede weitere Lieferung.
 const neu={id:'NEU',fertigAb:T+35*MIN,fahrzeitMin:5,rueckfahrtMin:6},single={...cfg,maxBestellungenProTour:1},base={jetzt:T,fahrer:{imDienst:true},neu};
 const raw=[{id:'a',status:'wartet',stopps:[{id:'ALT',fertigAb:T+25*MIN,fahrzeitMin:6,zugesagtBis:T+35*MIN}]}];
 assert.equal(planeTour({...base,touren:raw},single),null);
 const touren=toursFromOrders([old()],{jetzt:T,prepMin:35}),plan=planeTour({...base,touren},single);
 // Alt: fertig 25, ab 27, an 33, Übergabe 37, zurück 43; Neu: ab 45, an 50
 assert.equal(plan.ankunft,T+50*MIN);
 // Unterwegs ohne Zeitstempel und ohne Strecke
 const away=toursFromOrders([old({status:'enroute',routeKm:null,updatedAt:iso(-5)})],{jetzt:T,prepMin:35});
 assert.equal(away[0].status,'unterwegs');assert.equal(away[0].rueckkehr,T+(-5+15+4+15)*MIN);
 // Abgeschlossene Altbestellungen ohne Zeitstempel blockieren niemanden
 assert.deepEqual(toursFromOrders([old({status:'delivered'})],{jetzt:T,prepMin:35}),[]);
});

const ITEM='p017';
const body=(over={})=>({action:'create',requestId:crypto.randomUUID(),customer:'Anna Test',phone:'0211 '+Math.floor(2e6+Math.random()*7e6),fulfillment:'delivery',address:'Teststraße '+Math.floor(Math.random()*1e4)+', 40479',cart:[{id:ITEM,qty:4}],...over});
const place=async over=>{const r=await request(shop,{body:body(over),ip:freshIp()});assert.equal(r.status,201,JSON.stringify(r));return r.order};
async function token(){await request(admin,{body:{action:'bootstrap',setupCode:'setup-code-0123456789',name:'Toto',pin:'482915'},ip:freshIp()});return (await request(login,{body:{action:'login',name:'Toto',pin:'482915'},ip:freshIp()})).token}
const post=(t,b)=>request(staffApi,{token:t,body:b}),list=t=>request(staffApi,{method:'GET',token:t});
const upd=async(t,id,extra)=>{const o=(await list(t)).orders.find(o=>o.id===id);return post(t,{action:'update',id,expectedVersion:o.version,...extra})};

test('quote shows fee, total and arrival without storing anything; create follows the same rules',async()=>{
 const q=(over={})=>request(shop,{body:{action:'quote',address:'Teststraße 1, 40479',cart:[{id:ITEM,qty:4}],...over},ip:freshIp()});
 const ok=await q();assert.equal(ok.eligible,true);assert.equal(ok.fee,2.5);assert.ok(Math.abs(Date.parse(ok.arrival)-clock.now()-42*MIN)<5000);
 assert.equal((await db.query('SELECT count(*)::int n FROM nebu_orders')).rows[0].n,0);
 assert.equal((await q({address:'Irgendwo außerhalb 1'})).eligible,false);assert.equal((await q({payment:'karte'})).status,422);
 assert.equal((await q({cart:[{id:ITEM,qty:1}]})).code,'MINDESTWERT');
 env.NEBU_REAL_HOURS='1';
 for(const [t,code] of [['15:30','ZU_FRUEH'],['20:20','ZU_SPAET']]){time.set(t);assert.equal((await q()).code,code)}
 time.set('20:20');const late=await request(shop,{body:body(),ip:freshIp()});assert.equal(late.status,422);assert.equal(late.code,'ZU_SPAET');assert.equal(late.offerPickup,true);
 assert.equal((await request(shop,{body:body({fulfillment:'pickup'}),ip:freshIp()})).status,201,'Abholung läuft unabhängig weiter');
});

test('acceptance: impossible promise refused, two orders share a tour, third follows; plan and return',async()=>{
 const t=await token(),a=await place(),b=await place(),c=await place();
 const first=(await list(t)).orders.find(o=>o.id===a.id);assert.equal(first.etaVorschlag.eta,60,'42 Min. + 10 Min. Reserve');
 const early=await upd(t,a.id,{status:'accepted',eta:30});assert.equal(early.status,409);assert.match(early.error,/Frühestens 18:4\d Uhr, bitte mindestens 45 Minuten/);
 for(const [o,eta] of [[a,60],[b,75]])assert.equal((await upd(t,o.id,{status:'accepted',eta})).status,200);
 let l=(await list(t)).lieferung;assert.equal(l.plan.length,1);assert.equal(l.plan[0].stopps.length,2,'Sammelfahrt');
 assert.equal((await upd(t,c.id,{status:'accepted',eta:45})).status,409,'dritte Bestellung passt nicht in dieselbe Tour');
 assert.equal((await upd(t,c.id,{status:'accepted',eta:90})).status,200);
 l=(await list(t)).lieferung;assert.deepEqual(l.plan.map(x=>x.stopps.length),[2,1]);
 for(const p of l.plan)for(const s of p.stopps)assert.ok(Date.parse(s.ankunft)<=Date.parse(s.zugesagtBis),'Zusage bleibt gewahrt');
 const order=l.plan[0].stopps.map(s=>s.id);
 for(const id of order)for(const status of ['preparing','ready','enroute'])assert.equal((await upd(t,id,{status})).status,200);
 assert.equal((await post(t,{action:'driver-back'})).status,409,'noch unterwegs');
 for(const id of order){await upd(t,id,{paymentReceived:true});assert.equal((await upd(t,id,{status:'delivered'})).status,200)}
 assert.equal((await list(t)).lieferung.plan[0].status,'unterwegs','Fahrer noch auf dem Rückweg');
 assert.equal((await post(t,{action:'driver-back'})).status,200);
 assert.deepEqual((await list(t)).lieferung.plan.map(p=>p.status),['wartet']);
 const view=await request(shop,{body:{action:'status',id:a.id,token:'x'},ip:freshIp()});assert.equal(view.status,403);
});

test('two devices accept different orders at once: no double-booked tour, promises hold',async()=>{
 const t=await token(),orders=[];for(let i=0;i<4;i++)orders.push(await place());
 await Promise.all(orders.map(o=>upd(t,o.id,{status:'accepted',eta:120})));
 const {plan}=(await list(t)).lieferung;assert.equal(plan.flatMap(p=>p.stopps).length,4);assert.ok(plan.every(p=>p.stopps.length<=2));
 assert.ok(plan.flatMap(p=>p.stopps).every(s=>Date.parse(s.ankunft)<=Date.parse(s.zugesagtBis)));
});

test('promise cut at 20:45: minutes match the time; kitchen ticket shows when the kitchen must be done',async()=>{
 env.NEBU_REAL_HOURS='1';time.set('19:50');const t=await token(),o=await place();
 const r=(await upd(t,o.id,{status:'accepted',eta:60})).order;
 assert.equal(uhrzeit(Date.parse(r.deliveryDueAt)),'20:45');assert.ok(r.eta>=54&&r.eta<=55,'eta '+r.eta);
 const bon=renderTicket(ticketFor(r)).toString('latin1');assert.match(bon,/K\x81che fertig 20:2\d Uhr/);assert.ok(bon.includes('Beim Kunden bis 20:45 Uhr ('+r.eta+' Min. ab Annahme)'));
 assert.equal((await list(t)).orders.find(x=>x.id===o.id).eta,r.eta);
});

test('overdue driver: shop and acceptance refuse with a clear hint, closing the trip frees the driver',async()=>{
 const t=await token(),a=await place(),b=await place();assert.equal((await upd(t,a.id,{status:'accepted',eta:75})).status,200);
 for(const status of ['preparing','ready','enroute'])assert.equal((await upd(t,a.id,{status})).status,200);
 const real=clock.now;try{
  const spaeter=real()+45*MIN;clock.now=()=>spaeter;
  const q=await request(shop,{body:{action:'quote',address:'Teststraße 1, 40479',cart:[{id:ITEM,qty:4}]},ip:freshIp()});assert.deepEqual([q.eligible,q.code,q.offerPickup],[false,'FAHRER_NICHT_VERFUEGBAR',true]);
  const l=await list(t);assert.equal(l.lieferung.plan[0].ueberfaellig,true);assert.match(l.orders.find(o=>o.id===b.id).etaVorschlag.grund,/überfällig/);
  const no=await upd(t,b.id,{status:'accepted',eta:90});assert.equal(no.status,409);assert.match(no.error,/zugestellt/);
  await upd(t,a.id,{paymentReceived:true});assert.equal((await upd(t,a.id,{status:'delivered'})).status,200);assert.equal((await post(t,{action:'driver-back'})).status,200);
  assert.equal((await upd(t,b.id,{status:'accepted',eta:75})).status,200);
 }finally{clock.now=real}
});

test('owner surcharge: set separately for out and back, applies to quotes, plan and overdue check',async()=>{
 const t=await token(),set=v=>request(admin,{token:t,body:{action:'settings',set:{fahrzeitAufschlag:v}}}),q=()=>request(shop,{body:{action:'quote',address:'Teststraße 1, 40479',cart:[{id:ITEM,qty:4}]},ip:freshIp()});
 assert.deepEqual((await request(admin,{token:t,body:{action:'settings'}})).fahrzeitAufschlag,{hin:0,rueck:0},'ohne Einstellung kein Aufschlag');
 for(const v of [{hin:-1,rueck:3},{hin:3},{hin:3,rueck:31},{hin:1.5,rueck:3},{hin:'3',rueck:3},{hin:3,rueck:3,x:1},null,[3,3]])assert.equal((await set(v)).status,422,JSON.stringify(v));
 const vor=Date.parse((await q()).arrival),a=await place();assert.equal((await upd(t,a.id,{status:'accepted',eta:60})).status,200);
 const plan=async()=>{const p=(await list(t)).lieferung.plan[0];return [Date.parse(p.abfahrt||0),Date.parse(p.stopps[0].ankunft||0),Date.parse(p.rueckkehr)]},x=await plan(),zusage=(await list(t)).orders[0].deliveryDueAt;
 assert.deepEqual((await set({hin:3,rueck:5})).fahrzeitAufschlag,{hin:3,rueck:5});const y=await plan(),min=n=>Math.round(n/MIN);
 assert.deepEqual([min(y[1]-x[1]),min(y[2]-x[2])],[3,8],'Ankunft +3, Rückkehr +3+5');assert.equal((await list(t)).orders[0].deliveryDueAt,zusage,'Zusage bleibt');
 for(const status of ['preparing','ready','enroute'])await upd(t,a.id,{status});const w=(await list(t)).lieferung.plan[0];await set({hin:0,rueck:0});assert.equal(min(Date.parse(w.rueckkehr)-Date.parse((await list(t)).lieferung.plan[0].rueckkehr)),8);
 await upd(t,a.id,{paymentReceived:true});await upd(t,a.id,{status:'delivered'});await post(t,{action:'driver-back'});await set({hin:3,rueck:3});
 assert.equal(min(Date.parse((await q()).arrival)-vor),3);
 assert.deepEqual(driveTimes({routeKm:1},{hin:3,rueck:3}),{fahrzeitMin:5,rueckfahrtMin:5,geschaetzt:true},'Schätzung ohne Aufschlag');
 const mia=await request(admin,{token:t,body:{action:'create',name:'Mia',role:'staff',pin:'736251'}});assert.ok(mia.status===200||mia.status===201);
 const m=(await request(login,{body:{action:'login',name:'Mia',pin:'736251'},ip:freshIp()})).token;assert.equal((await request(admin,{token:m,body:{action:'settings',set:{fahrzeitAufschlag:{hin:9,rueck:9}}}})).status,403,'nur Inhaber');
});

test('stored legacy orders: new orders and acceptance keep working, plan marks the estimate',async()=>{
 const t=await token(),legacy=await place(),waiting=await place();
 await db.query("UPDATE nebu_orders SET status='accepted', data=(data - 'strecke' - 'routeKm') || $2::jsonb WHERE id=$1",[legacy.id,JSON.stringify({eta:45,acceptedAt:new Date(clock.now()).toISOString(),deliveryDueAt:new Date(clock.now()+45*MIN).toISOString()})]);
 await db.query("UPDATE nebu_orders SET data=data - 'strecke' WHERE id=$1",[waiting.id]);
 await place();
 const l=await list(t);assert.equal(l.status,200);assert.equal(l.lieferung.plan[0].stopps[0].geschaetzt,true);assert.ok(l.lieferung.plan[0].rueckkehr);
 const eta=l.orders.find(o=>o.id===waiting.id).etaVorschlag.eta;assert.ok(eta);
 assert.equal((await upd(t,waiting.id,{status:'accepted',eta})).status,200);
});

test('switches: driver, delivery, pickup; validated, logged, visible to the shop',async()=>{
 const t=await token(),set=s=>post(t,{action:'delivery-settings',set:s}),create=over=>request(shop,{body:body(over),ip:freshIp()});
 assert.equal((await request(staffApi,{body:{action:'delivery-settings',set:{fahrer:false}}})).status,403);
 for(const bad of [{},{x:true},{fahrer:'ja'}])assert.equal((await set(bad)).status,422);
 await set({fahrer:false});assert.equal((await create()).code,'FAHRER_NICHT_VERFUEGBAR');assert.equal((await create({fulfillment:'pickup'})).status,201);
 await set({fahrer:true,lieferung:false});assert.equal((await create()).code,'LIEFERUNG_AUS');
 await set({lieferung:true,abholung:false});assert.equal((await create({fulfillment:'pickup'})).status,409);
 const c=await request(shop,{body:{action:'config'}});assert.equal(c.pickup,false);assert.equal(c.delivery,true);
 assert.equal((await db.query("SELECT count(*)::int n FROM nebu_audit WHERE action='delivery_settings'")).rows[0].n,3);
});

test('PayPal-QR is only a door payment method: open until staff confirms, not for pickup',async()=>{
 const t=await token(),o=await place({payment:'paypal_qr'});assert.equal(o.paymentMethod,'paypal_qr');assert.equal(o.paymentReceived,false);
 for(const k of ['strecke','tour','address','phone'])assert.equal(o[k],undefined,'nicht in der Kundensicht: '+k);
 assert.equal((await request(shop,{body:body({fulfillment:'pickup',payment:'paypal_qr'}),ip:freshIp()})).status,422);
 for(const x of [{status:'accepted',eta:60},{status:'preparing'},{status:'ready'},{status:'enroute'}])assert.equal((await upd(t,o.id,x)).status,200);
 const open=await upd(t,o.id,{status:'delivered'});assert.equal(open.status,409);assert.match(open.error,/PayPal-Zahlung noch offen/);
});
