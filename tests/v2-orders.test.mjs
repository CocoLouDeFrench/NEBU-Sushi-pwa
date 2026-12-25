import test,{after,before,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {db,env,migrate,reset,shutdown,request,freshIp,pushes,shopAdmin,geprueft} from './pg-harness.mjs';
const {default:login}=await import('../netlify/functions/staff-login.mjs');
const {default:admin}=await import('../netlify/functions/staff-admin.mjs');
const {default:staffApi}=await import('../netlify/functions/nebu-orders.mjs');
const {default:shop}=await import('../netlify/functions/shop-api.mjs');
const {default:compat}=await import('../netlify/functions/demo-orders.mjs');
const {ticketFor}=await import('../netlify/functions/kitchen-print.mjs');
const {renderTicket}=await import('../print-agent/escpos.mjs');
const {DELIVERY_ETA_CHOICES}=await import('../netlify/lib/delivery.mjs');
before(migrate);after(shutdown);beforeEach(reset);

const ITEM='p017';
async function staff(){
 await request(admin,{body:{action:'bootstrap',setupCode:'setup-code-0123456789',name:'Toto',pin:'482915'},ip:freshIp()});
 return (await request(login,{body:{action:'login',name:'Toto',pin:'482915'},ip:freshIp()})).token;
}
const order=(over={})=>({action:'create',requestId:crypto.randomUUID(),customer:'Anna Test',phone:'0211 1234567',email:'',fulfillment:'pickup',cart:[{id:ITEM,qty:2}],notes:'ohne Wasabi',...over});
async function place(over,ip=freshIp()){const r=await request(shop,{body:order(over),ip});assert.equal(r.status,201,JSON.stringify(r));return r}
const get=async(token)=>(await request(staffApi,{method:'GET',token})).orders;
const upd=(token,id,version,extra)=>request(staffApi,{token,body:{action:'update',id,expectedVersion:version,...extra}});

test('catalog id used in tests exists',async()=>{
 const {lookup}=await import('../netlify/functions/nebu-catalog.mjs');
 assert.ok(lookup.has(ITEM),'Artikel-ID '+ITEM+' fehlt: '+[...lookup.keys()].slice(0,5).join(', '));
});

test('no 100-order cap: every order is kept',async()=>{
 const t=await staff();
 for(let i=0;i<120;i++)await place({},freshIp());
 assert.equal((await db.query('SELECT count(*)::int n FROM nebu_orders')).rows[0].n,120);
 assert.equal((await get(t)).length,120);
});

test('prices, status and payment cannot be injected; server computes totals',async()=>{
 for(const f of ['total','status','paymentReceived','fee','kitchenPrint'])assert.equal((await request(shop,{body:order({[f]:0}),ip:freshIp()})).status,422,f);
 const r=await place();
 const row=(await db.query('SELECT data,token_hash FROM nebu_orders WHERE id=$1',[r.order.id])).rows[0];
 assert.ok(row.data.total>0);assert.equal(row.data.paymentReceived,false);
 assert.ok(row.token_hash&&row.token_hash!==r.token,'Kunden-Token nur als Hash gespeichert');
 assert.equal(r.order.phone,undefined,'Antwort an Kunden ohne Kontaktdaten');
});

test('same requestId twice creates exactly one order (also in parallel)',async()=>{
 const body=order();
 const res=await Promise.all([1,2,3].map(()=>request(shop,{body,ip:freshIp()})));
 assert.equal(res.filter(r=>r.status===201).length,1);
 assert.equal((await db.query('SELECT count(*)::int n FROM nebu_orders')).rows[0].n,1);
});

test('retry after connection loss returns the same order only to the holder of its status token',async()=>{
 const statusToken='A'.repeat(43),body=order({statusToken}),ip=freshIp();
 const first=await request(shop,{body,ip});assert.equal(first.status,201);assert.equal(first.token,statusToken);
 const again=await request(shop,{body,ip});
 assert.equal(again.status,200,JSON.stringify(again));assert.equal(again.alreadyReceived,true);assert.equal(again.order.id,first.order.id);assert.equal(again.token,statusToken);
 const parallel=order({statusToken:'C'.repeat(43)}),both=await Promise.all([1,2].map(()=>request(shop,{body:parallel,ip})));
 assert.equal(both[0].order.id,both[1].order.id,'gleichzeitige Wiederholung = dieselbe Bestellung');
 for(const other of ['B'.repeat(43),undefined,'kurz']){const r=await request(shop,{body:{...body,statusToken:other},ip});assert.equal(r.status,409);assert.equal(r.order,undefined);assert.equal(r.token,undefined)}
 assert.equal((await db.query('SELECT count(*)::int n FROM nebu_orders')).rows[0].n,2);
});
test('public order throttle is atomic per IP',async()=>{
 const ip=freshIp();
 const res=await Promise.all(Array.from({length:25},()=>request(shop,{body:order(),ip})));
 assert.equal(res.filter(r=>r.status===201).length,20);assert.equal(res.filter(r=>r.status===429).length,5);
});

test('status only with own token; token expires; wrong token reveals nothing',async()=>{
 const a=await place(),b=await place();
 assert.equal((await request(shop,{body:{action:'status',id:a.order.id,token:a.token}})).order.status,'new');
 const wrong=await request(shop,{body:{action:'status',id:a.order.id,token:b.token}});
 assert.equal(wrong.status,403);assert.equal(wrong.order,undefined);
 await db.query("UPDATE nebu_orders SET token_expires_at=now()-interval '1 minute' WHERE id=$1",[a.order.id]);
 assert.equal((await request(shop,{body:{action:'status',id:a.order.id,token:a.token}})).status,403);
});

test('staff API requires personal login; customer cannot update',async()=>{
 const a=await place();
 assert.equal((await request(staffApi,{method:'GET'})).status,403);
 assert.equal((await request(compat,{body:{action:'update',id:a.order.id,expectedVersion:0,status:'accepted',eta:45}})).status,403);
});

test('accept: kitchen job queued, audit names the staff member, customer push sent',async()=>{
 const t=await staff();const a=await place();
 await request(shop,{body:{action:'push-register',orderId:a.order.id,token:a.token,subscription:{endpoint:'https://push.example/kunde',keys:{p256dh:'x',auth:'y'}}}});
 const r=await upd(t,a.order.id,0,{status:'accepted',eta:45});
 assert.equal(r.status,200);assert.equal(r.order.acceptedBy,'Toto');assert.equal(r.order.kitchenPrint.status,'manual');
 const audit=(await db.query("SELECT staff_name,action,order_id,detail FROM nebu_audit WHERE action='order_accepted'")).rows[0];
 assert.equal(audit.staff_name,'Toto');assert.equal(audit.order_id,a.order.id);
 assert.ok(!JSON.stringify(audit.detail).includes('Anna'),'keine Kundendaten im Protokoll');
 assert.ok(pushes.some(p=>p.endpoint==='https://push.example/kunde'&&/angenommen/.test(p.payload.title)));
});

test('pickup time: 10–90 in steps of 5, current prep time preselected, same time for customer, kitchen ticket and push; delivery separate',async()=>{
 const t=await staff(),pre=async p=>{shopAdmin.state={statusMode:'open',prepTime:p,soldOut:[]};return (await request(staffApi,{method:'GET',token:t})).abholung};
 const wahl=[10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90];
 for(const [text,min] of [['ca. 15 Minuten',15],['ca. 35 Minuten',35],['ca. 90 Minuten',90],['30–37 Min.',40],['5 Min.',10],['120 Minuten',90]])assert.deepEqual(await pre(text),{auswahl:wahl,vorauswahl:min,aktuell:true},text);
 const a=await place();
 for(const eta of [5,12,95,120,undefined])assert.equal((await upd(t,a.order.id,0,{status:'accepted',eta})).status,400,String(eta));
 await request(shop,{body:{action:'push-register',orderId:a.order.id,token:a.token,subscription:{endpoint:'https://push.example/abholung',keys:{p256dh:'x',auth:'y'}}}});
 const o=(await upd(t,a.order.id,0,{status:'accepted',eta:25})).order;
 assert.equal(Date.parse(o.deliveryDueAt)-Date.parse(o.acceptedAt),25*60000);
 const kunde=(await request(shop,{body:{action:'status',id:a.order.id,token:a.token}})).order,bon=ticketFor(o);
 for(const k of ['eta','deliveryDueAt','acceptedAt'])assert.equal(kunde[k],bon[k],k);
 const uhr=new Date(kunde.deliveryDueAt).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'}),druck=renderTicket(bon).toString('latin1');
 assert.ok(druck.includes('Abholung '+uhr+' Uhr')&&druck.includes('(25 Min. ab Annahme)'));
 assert.ok(pushes.some(p=>p.endpoint==='https://push.example/abholung'&&p.payload.body.includes('Abholbereit ca. '+uhr+' Uhr')));
 for(const eta of wahl){const b=await place();assert.equal((await upd(t,b.order.id,0,{status:'accepted',eta,riskReviewed:true})).status,200,String(eta))}
 assert.deepEqual(DELIVERY_ETA_CHOICES,[30,45,60,75,90,105,120],'Lieferzeiten unverändert');
});

test('two devices accept at the same time: one wins, no double kitchen job',async()=>{
 const t=await staff();const a=await place();
 const [x,y]=await Promise.all([upd(t,a.order.id,0,{status:'accepted',eta:45}),upd(t,a.order.id,0,{status:'accepted',eta:60})]);
 assert.deepEqual([x.status,y.status].sort(),[200,200]);
 assert.ok(x.alreadyApplied||y.alreadyApplied,'zweiter Klick ändert nichts');
 const row=(await db.query('SELECT version,kitchen_print FROM nebu_orders WHERE id=$1',[a.order.id])).rows[0];
 assert.equal(row.version,1);
 assert.equal((await db.query("SELECT count(*)::int n FROM nebu_audit WHERE action='order_accepted'")).rows[0].n,1);
});

test('payment rules: confirm only after acceptance, reversal with reason, separate from status, cap, cash close',async()=>{
 const t=await staff();const a=await place();const id=a.order.id;
 assert.equal((await upd(t,id,0,{paymentReceived:true})).status,409,'vor Annahme');
 let r=await upd(t,id,0,{status:'accepted',eta:30});
 assert.equal((await upd(t,id,1,{status:'preparing',paymentReceived:true})).status,422,'zusammen mit Status');
 r=await upd(t,id,1,{paymentReceived:true});assert.equal(r.order.paymentHistory[0].actor,'Toto');
 assert.equal((await upd(t,id,2,{paymentReceived:false})).status,422,'Rücknahme ohne Grund');
 r=await upd(t,id,2,{paymentReceived:false,paymentReason:'Falsch gebucht'});assert.equal(r.order.paymentReversed,true);
 for(const s of ['preparing','ready'])r=await upd(t,id,r.order.version,{status:s});
 assert.equal((await upd(t,id,r.order.version,{status:'picked_up'})).status,409,'Barzahlung offen');
 r=await upd(t,id,r.order.version,{paymentReceived:true});
 r=await upd(t,id,r.order.version,{status:'picked_up'});assert.equal(r.status,200);
 assert.ok((await db.query('SELECT closed_at FROM nebu_orders WHERE id=$1',[id])).rows[0].closed_at,'abgeschlossen');
 assert.equal((await upd(t,id,r.order.version,{paymentReceived:false,paymentReason:'Test Test'})).status,409,'nach Abschluss gesperrt');
 const view=(await request(shop,{body:{action:'status',id,token:a.token}})).order;
 assert.equal(view.paymentHistory,undefined);assert.equal(view.customer,undefined);
});

test('reject needs reason; risk orders need explicit review',async()=>{
 const t=await staff();
 const phone='0211 7654321';
 const o1=await place({phone}),o2=await place({phone}),o3=await place({phone});
 const risky=(await get(t)).find(o=>o.id===o3.order.id);assert.equal(risky.riskFlag.level,'review');
 assert.equal((await upd(t,o3.order.id,0,{status:'accepted',eta:45})).status,409);
 assert.equal((await upd(t,o3.order.id,0,{status:'accepted',eta:45,riskReviewed:true})).status,200);
 assert.equal((await upd(t,o1.order.id,0,{status:'rejected'})).status,422);
 assert.equal((await upd(t,o1.order.id,0,{status:'rejected',cancelReason:'Küche geschlossen'})).status,200);
});

test('delivery orders: address check, delivery fee, invalid area offers pickup',async()=>{
 const out=await request(shop,{body:order({fulfillment:'delivery',address:'Irgendwo außerhalb 1'}),ip:freshIp()});
 assert.equal(out.status,422);assert.equal(out.offerPickup,true);
 const ok=await place({fulfillment:'delivery',address:'Derendorfer Str. 9',bell:'Müller',floor:'2',cart:[{id:ITEM,qty:3}]});
 assert.equal(ok.order.fee,2.5);
});

test('Pfand: eigene Zeile, im Endbetrag, nicht im Mindestbestellwert, nicht vom Kunden setzbar',async()=>{
 const cola=[{id:'p075',qty:2}];assert.equal((await request(shop,{body:order({cart:cola,pfand:0}),ip:freshIp()})).status,422);
 assert.deepEqual((await request(shop,{body:{action:'config'}})).pfand,{p075:0.15,p076:0.15});
 const ab=(await place({cart:cola})).order;assert.deepEqual([ab.subtotal,ab.pfand,ab.fee,ab.total],[7.6,0.3,0,7.9]);
 const li=(await place({cart:[{id:'p075',qty:4}],fulfillment:'delivery',address:'Teststraße 1, 40479'})).order;assert.deepEqual([li.subtotal,li.pfand,li.fee,li.total],[15.2,0.6,2.5,18.3]);
 const knapp=[{id:'p075',qty:3},{id:'p074',qty:11}],wege={address:'Teststraße 1, 40479',cart:knapp}; // 14,70 € Ware + 0,45 € Pfand
 assert.equal((await request(shop,{body:order({...wege,fulfillment:'delivery'}),ip:freshIp()})).status,422);
 assert.equal((await request(shop,{body:{action:'quote',...wege},ip:freshIp()})).code,'MINDESTWERT');
 const q=await request(shop,{body:{action:'quote',address:wege.address,cart:[{id:'p075',qty:4}]},ip:freshIp()});assert.deepEqual([q.pfand,q.total],[0.6,18.3]);
});

test('Bowl mit Sauce: genau eine Pflichtauswahl, Varianten getrennt, ausverkaufte Sauce abgelehnt, überall sichtbar',async()=>{
 const t=await staff(),mit=cart=>request(shop,{body:order({cart}),ip:freshIp()});
 for(const id of ['p008','p009']){const r=await mit([{id,qty:1}]);assert.equal(r.status,422);assert.equal(r.code,'SAUCE_FEHLT');assert.match(r.error,/genau eine Sauce/)}
 for(const sauce of ['','p066','p017','Sesamsauce',null,['p065'],['p065','p067'],{}])assert.equal((await mit([{id:'p008',qty:1,sauce}])).status,422,JSON.stringify(sauce));
 for(const id of ['p010',ITEM])assert.equal((await mit([{id,qty:1,sauce:'p065'}])).status,422,'keine Sauce bei '+id);
 assert.equal((await mit([{id:'p008',qty:1,sauce:'p065'},{id:'p008',qty:2,sauce:'p065'}])).status,422,'gleiche Variante nur einmal');
 assert.equal((await mit([{id:'p010',qty:1}])).status,201,'Grill Salmon Bowl unverändert');
 const saucen=['p065','p067','p070','p071','p068','p072'];
 const alle=await place({cart:['p008','p009'].flatMap(id=>saucen.map(sauce=>({id,qty:1,sauce})))});assert.equal(alle.order.items.length,12);assert.equal(alle.order.total,6*15+6*12,'Sauce kostet nichts extra');
 const r=await place({cart:[{id:'p008',qty:2,sauce:'p065'},{id:'p008',qty:1,sauce:'p068'},{id:'p065',qty:1}]});
 assert.deepEqual(r.order.items.map(i=>[i.qty,i.name,i.price]),[[2,'Sake Bowl · Sauce: Sesamsauce',15],[1,'Sake Bowl · Sauce: Japanische Mayonnaise',15],[1,'Sesamsauce',.7]]);
 const o=(await get(t)).find(x=>x.id===r.order.id);assert.equal(o.items[1].name,'Sake Bowl · Sauce: Japanische Mayonnaise');
 const bon=renderTicket(ticketFor(o)).toString('latin1');
 for(const x of ['2x  Sake Bowl','Sauce: Sesamsauce','1x  Sake Bowl','Sauce: Japanische Mayonnaise'])assert.ok(bon.includes(x),x);
 // Ausverkauft über NEBU Control oder den Shop-Admin: gilt für die Sauce als Extra und in der Bowl
 await request(staffApi,{token:t,body:{action:'inventory-update',disabled:['p065']}});
 const weg=await mit([{id:'p008',qty:1,sauce:'p065'}]);assert.equal(weg.status,409);assert.match(weg.error,/Sauce „Sesamsauce“ ist inzwischen ausverkauft.*„Sake Bowl“/);
 assert.equal((await mit([{id:'p008',qty:1,sauce:'p067'}])).status,201);
 shopAdmin.state={statusMode:'open',soldOut:['Extras||Spicy Mayonnaise']};
 assert.equal((await mit([{id:'p009',qty:1,sauce:'p067'}])).status,409);shopAdmin.state={statusMode:'open',soldOut:[]};
 await request(staffApi,{token:t,body:{action:'inventory-update',disabled:['p009']}});assert.match((await mit([{id:'p009',qty:1,sauce:'p067'}])).error,/^„Yasai Bowl“ ist inzwischen ausverkauft/);
});

test('Kleine Karte: Server nimmt nur vollständig Geprüftes an, live immer und im Test auf Wunsch',async()=>{
 const t=await staff(),mit=(cart,action='create')=>request(shop,{body:{...order({cart}),action,...(action==='quote'&&{address:'Nordstraße 44, 40477'})},ip:freshIp()}),n=async()=>(await db.query('SELECT count(*)::int n FROM nebu_orders')).rows[0].n;
 const BEI=['p066','p069','p072'],cfg=()=>request(shop,{body:{action:'config'}});
 geprueft('p017','p008','p067',...BEI);assert.equal((await cfg()).disabled.length,0,'Testseite ohne Einstellung: ganze Karte');
 for(const umgebung of ['test','live']){
  env.NEBU_ENV=umgebung;env.NEBU_TEILKARTE=umgebung==='test'?'geprueft':'';geprueft('p017','p008','p067',...BEI);const vorher=await n();
  try{
   if(umgebung==='live'){await request(admin,{token:t,body:{action:'settings',set:{orderingMode:'online'}}});env.NEBU_FREIGABEN='lieferung'}
   assert.equal((await mit([{id:'p017',qty:2}])).status,201);assert.equal((await mit([{id:'p008',qty:1,sauce:'p067'},{id:'p067',qty:1}])).status,201);
   for(const cart of [[{id:'p017',qty:1},{id:'p056',qty:1}],[{id:'p003',qty:1}],[{id:'p074',qty:1}]])for(const action of ['create','quote']){const r=await mit(cart,action);assert.deepEqual([r.status,r.code],[409,'NICHT_AUF_KARTE'],umgebung+' '+action);assert.match(r.error,/ist zurzeit nicht bestellbar\. Bitte aus dem Warenkorb entfernen\.$/)}
   const sauce=await mit([{id:'p008',qty:1,sauce:'p065'}]);assert.equal(sauce.status,409);assert.match(sauce.error,/^Die Sauce „Sesamsauce“ ist zurzeit nicht bestellbar/);
   assert.equal(await n(),vorher+2,'Abgelehntes wird nicht gespeichert');assert.equal((await cfg()).disabled.length,70);
   geprueft('p017','p003','p008','p067','p066','p069');assert.match((await mit([{id:'p017',qty:1}])).error,/„Maguro Maki“ ist zurzeit nicht/,'eine Beilage fehlt');assert.equal((await mit([{id:'p003',qty:1}])).status,201,'neu Geprüftes ist sofort dabei');
   geprueft('p017',...BEI);await request(staffApi,{token:t,body:{action:'inventory-update',disabled:['p017']}});const inv=await request(shop,{body:{action:'inventory'}});
   assert.deepEqual([inv.disabled,inv.nichtAufKarte.length],[['p017'],72],'NEBU Control behält die Ausverkauft-Liste getrennt');assert.match((await mit([{id:'p017',qty:1}])).error,/ausverkauft/);
   await request(staffApi,{token:t,body:{action:'inventory-update',disabled:[]}});
   if(umgebung==='live')for(const wert of ['','alle','p003']){env.NEBU_TEILKARTE=wert;geprueft('p017');assert.equal((await mit([{id:'p017',qty:1}])).status,409,'live hebt keine Einstellung die Sperre auf')}
  }finally{env.NEBU_ENV='test';delete env.NEBU_TEILKARTE;delete env.NEBU_FREIGABEN}
 }
});

test('sold-out items: staff sets, public reads, order with sold-out item refused',async()=>{
 const t=await staff();
 assert.equal((await request(staffApi,{token:t,body:{action:'inventory-update',disabled:[ITEM]}})).status,200);
 assert.deepEqual((await request(shop,{body:{action:'inventory'}})).disabled,[ITEM]);
 assert.equal((await request(shop,{body:order(),ip:freshIp()})).status,409);
});

test('live environment: ordering closed until owner switches to online (WhatsApp fallback)',async()=>{
 env.NEBU_ENV='live';
 try{
  const t=await staff();
  const r=await request(shop,{body:order(),ip:freshIp()});
  assert.equal(r.status,409);assert.equal(r.orderingMode,'whatsapp');
  assert.equal((await request(shop,{body:{action:'config'}})).orderingMode,'whatsapp');
  assert.equal((await request(admin,{token:t,body:{action:'settings',set:{orderingMode:'online'}}})).orderingMode,'online');
  const ok=await place();assert.match(ok.order.id,/^N/,'Live-Bestellnummern beginnen mit N');
  await request(admin,{token:t,body:{action:'settings',set:{orderingMode:'whatsapp'}}});
  assert.equal((await request(shop,{body:order(),ip:freshIp()})).status,409,'Rückweg wirkt sofort');
 }finally{env.NEBU_ENV='test'}
});

test('Live-Start nur mit Selbstabholung: Lieferung und Druckautomatik bleiben gesperrt, bis der Inhaber sie freigibt',async()=>{
 env.NEBU_ENV='live';
 try{
  const t=await staff(),set=s=>request(admin,{token:t,body:{action:'settings',set:s}}),schalter=s=>request(staffApi,{token:t,body:{action:'delivery-settings',set:s}});
  await set({orderingMode:'online'});const cfg=()=>request(shop,{body:{action:'config'}});
  assert.deepEqual([(await cfg()).pickup,(await cfg()).delivery],[true,false],'frische Datenbank');
  const ein=await schalter({lieferung:true});assert.equal(ein.status,409);assert.match(ein.error,/nicht freigegeben/);
  assert.equal((await set({kuechendruck:'automatisch'})).status,409);
  // Auch ein alter gespeicherter Wert hebt die Sperre nicht auf.
  await db.query(`INSERT INTO nebu_settings (key,value,updated_by) VALUES ('lieferschalter','{"lieferung":true,"abholung":true,"fahrer":true,"sammelfahrten":true}','alt'),('kuechendruck','"automatisch"','alt') ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`);
  assert.equal((await cfg()).delivery,false);
  // „außerhalb“ würde bei der Adressprüfung anders antworten: Die Adresse verlässt den Server nicht.
  const lieferung={fulfillment:'delivery',address:'außerhalb 1, 40477'};
  const r=await request(shop,{body:order(lieferung),ip:freshIp()});assert.equal(r.status,422);assert.equal(r.code,'LIEFERUNG_AUS');assert.equal(r.offerPickup,true);
  assert.equal((await request(shop,{body:{action:'quote',cart:[{id:ITEM,qty:2}],address:lieferung.address},ip:freshIp()})).code,'LIEFERUNG_AUS');
  const o=await place(),lage=await request(staffApi,{method:'GET',token:t});assert.equal(lage.lieferung.frei,false);assert.equal(lage.kuechendruck,'manuell');
  const an=await upd(t,o.order.id,lage.orders[0].version,{status:'accepted',eta:30});assert.equal(an.order.kitchenPrint.status,'manual','kein Auftrag für den Druckdienst');
  assert.deepEqual((await set({kuechendruck:'manuell'})).frei,{lieferung:false,druckautomatik:false});
  env.NEBU_FREIGABEN='lieferung';assert.equal((await cfg()).delivery,true);assert.equal((await schalter({lieferung:false})).schalter.lieferung,false);
  assert.equal((await set({kuechendruck:'automatisch'})).status,409,'jede Freigabe einzeln');
 }finally{env.NEBU_ENV='test';delete env.NEBU_FREIGABEN}
});

test('live environment ignores the test customer key and old test secrets',async()=>{
 const {config}=await import('../netlify/lib/core.mjs');
 env.NEBU_ENV='live';env.NEBU_TEST_CUSTOMER_KEY='k';env.NEBU_TEST_SESSION_SECRET='x'.repeat(40);const s=env.NEBU_SESSION_SECRET;delete env.NEBU_SESSION_SECRET;
 try{assert.equal(config.testCustomerKey,'');assert.equal(config.sessionSecret,'')}
 finally{env.NEBU_ENV='test';env.NEBU_SESSION_SECRET=s;delete env.NEBU_TEST_CUSTOMER_KEY;delete env.NEBU_TEST_SESSION_SECRET}
});

test('staff list shows open orders and only the last 24 h of closed ones',async()=>{
 const t=await staff();const a=await place(),b=await place();
 await db.query("UPDATE nebu_orders SET status='rejected', closed_at=now()-interval '2 days' WHERE id=$1",[a.order.id]);
 const ids=(await get(t)).map(o=>o.id);
 assert.ok(ids.includes(b.order.id));assert.ok(!ids.includes(a.order.id));
});

test('new staff push device receives new-order notifications; stale endpoints are removed',async()=>{
 const t=await staff();
 const {default:reg}=await import('../netlify/functions/push-register.mjs');
 await request(reg,{token:t,body:{endpoint:'https://push.example/kasse',keys:{p256dh:'a',auth:'b'}}});
 await request(reg,{token:t,body:{endpoint:'https://push.example/gone',keys:{p256dh:'a',auth:'b'}}});
 await place();
 assert.ok(pushes.some(p=>p.endpoint==='https://push.example/kasse'&&/^#\d{3} · Neue Test-Bestellung$/.test(p.payload.title)));
 assert.equal((await db.query("SELECT count(*)::int n FROM nebu_push_subscriptions WHERE endpoint LIKE '%gone'")).rows[0].n,0);
});

test('old shop admin stays in charge: closed status and sold-out keys are respected',async()=>{
 const stored=order({statusToken:'D'.repeat(43)}),before=await request(shop,{body:stored,ip:freshIp()});assert.equal(before.status,201);
 shopAdmin.state={statusMode:'closed',prepTime:'ca. 50 Minuten',soldOut:[]};
 let r=await request(shop,{body:order(),ip:freshIp()});assert.equal(r.status,409);assert.match(r.error,/keine Bestellungen/);
 r=await request(shop,{body:stored,ip:freshIp()});assert.equal(r.status,200,'gespeicherte Bestellung bleibt auch nach Ladenschluss auffindbar');assert.equal(r.order.id,before.order.id);
 const cfg=await request(shop,{body:{action:'config'}});assert.equal(cfg.accepting,false);assert.equal(cfg.prepTime,'ca. 50 Minuten');
 shopAdmin.state={statusMode:'open',soldOut:['Maki||Maguro Maki']};
 const {lookup}=await import('../netlify/functions/nebu-catalog.mjs');
 const key=lookup.get(ITEM).category+'||'+lookup.get(ITEM).name;shopAdmin.state.soldOut=[key];
 assert.ok((await request(shop,{body:{action:'inventory'}})).disabled.includes(ITEM));
 assert.equal((await request(shop,{body:order(),ip:freshIp()})).status,409,'im Shop-Admin ausverkauft');
});

test('opening hours apply live in auto mode (16:00–20:50 Berlin), not in test',async()=>{
 const {acceptingNow}=await import('../netlify/lib/shop-state.mjs');
 const at=t=>new Date(t);
 assert.equal(acceptingNow({statusMode:'auto'},true,at('2026-11-19T14:59:00Z')).ok,false,'15:59 Berlin');
 assert.equal(acceptingNow({statusMode:'auto'},true,at('2026-11-19T15:00:00Z')).ok,true,'16:00');
 assert.equal(acceptingNow({statusMode:'auto'},true,at('2026-11-19T19:49:00Z')).ok,true,'20:49');
 assert.equal(acceptingNow({statusMode:'auto'},true,at('2026-11-19T19:50:00Z')).ok,false,'20:50');
 assert.equal(acceptingNow({statusMode:'auto'},true,at('2026-07-01T18:30:00Z')).ok,true,'Sommerzeit 20:30');
 for(const [z,ok] of [['08:00',false],['02:00',false],['17:00',true],['20:30',false]])assert.equal(acceptingNow({statusMode:'open'},true,at('2026-11-19T'+z+':00Z')).ok,ok,'Admin „Geöffnet“ hält die Zeiten ein: '+z+' UTC');
 assert.equal(acceptingNow({statusMode:'closed'},false).ok,false);
 assert.equal(acceptingNow({statusMode:'auto'},false,at('2026-11-19T08:00:00Z')).ok,true);
});

test('Tagesnummern: je Tag ab #001, gleichzeitig eindeutig, ohne Lücke bei Wiederholung, überall gleich',async()=>{
 const t=await staff(),heute=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Berlin'});
 const viele=await Promise.all(Array.from({length:12},(_,i)=>place({phone:'0211 77001'+String(i).padStart(2,'0')})));
 assert.deepEqual(viele.map(r=>r.order.nr).sort((a,b)=>a-b),[1,2,3,4,5,6,7,8,9,10,11,12]);
 const doppelt=order({statusToken:'w'.repeat(43)}),paar=await Promise.all([request(shop,{body:doppelt,ip:freshIp()}),request(shop,{body:doppelt,ip:freshIp()})]);
 assert.equal(paar[0].order.id,paar[1].order.id);assert.equal(paar[0].order.nr,13);
 assert.equal((await request(shop,{body:order({cart:[]}),ip:freshIp()})).status>=400,true);
 const a=await place();assert.equal(a.order.nr,14,'keine Lücke');assert.equal(a.order.nrTag,heute);
 const o=(await upd(t,a.order.id,0,{status:'accepted',eta:25,riskReviewed:true})).order,bon=ticketFor(o);
 assert.equal(o.nr,14);assert.equal((await request(shop,{body:{action:'status',id:a.order.id,token:a.token}})).order.nr,14);
 assert.ok(renderTicket(bon).toString('latin1').includes('#014'));assert.ok(!renderTicket(bon).toString('latin1').includes(a.order.id));
 await db.query("UPDATE nebu_day_counters SET day=day-1");assert.equal((await place()).order.nr,1,'neuer Tag beginnt bei 1');
 await db.query("UPDATE nebu_day_counters SET n=999 WHERE day=$1",[heute]);assert.equal((await place()).order.nr,1000);
});
test('Tagesnummer richtet sich nach Düsseldorfer Kalendertag, alte Bestellungen behalten die lange Nummer',async()=>{
 const {berlinTag,kurzNr}=await import('../netlify/lib/orders.mjs');
 assert.equal(berlinTag('2026-12-23T22:59:00Z'),'2026-12-23');assert.equal(berlinTag('2026-12-23T23:01:00Z'),'2026-12-24');assert.equal(berlinTag('2026-07-01T22:01:00Z'),'2026-07-02');
 assert.equal(kurzNr({nr:7,id:'X'}),'#007');assert.equal(kurzNr({id:'TALT12345'}),'#TALT12345');
});
