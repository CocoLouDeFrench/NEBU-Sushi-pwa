// Mitarbeiter-API für NEBU Control (nur mit persönlicher Anmeldung).
// GET: offene Bestellungen + abgeschlossene der letzten 24 Std. + Fahrerplan · POST update / inventory-update / delivery-settings / driver-back.
import {lookup} from './nebu-catalog.mjs';
import {json,readJson,tx,pool,audit,logError,getSetting,setSetting,config,sha256} from '../lib/core.mjs';
import {requireStaff} from '../lib/auth.mjs';
import {rowToOrder,staffView,langeNotiz,applyStaffUpdate,orderColumns,sendPush,CUSTOMER_MESSAGES,FINAL_STATES,PICKUP_ETA_CHOICES,pickupPreset} from '../lib/orders.mjs';

import {SWITCHES,clock,deliverySituation,planAcceptance,suggestEta,driverPlan} from '../lib/delivery.mjs';
import {mitZugang} from '../lib/zugang.mjs';

const UPDATE_FIELDS=new Set(['action','id','expectedVersion','status','eta','riskReviewed','cancelReason','paymentReceived','paymentReason']);

export default mitZugang(async req=>{
 if(!['GET','POST'].includes(req.method))return json({error:'Methode nicht erlaubt'},405);
 const auth=await requireStaff(req);if(auth.error)return auth.error;
 try{
  if(req.method==='GET'){
   const r=await pool().query("SELECT * FROM nebu_orders WHERE closed_at IS NULL OR closed_at > now() - interval '24 hours' ORDER BY created_at DESC LIMIT 500");
   const lage=await deliverySituation(pool());
   const orders=r.rows.map(rowToOrder).map(staffView);
   for(const o of orders)if(o.status==='new'&&o.fulfillment==='delivery')o.etaVorschlag=suggestEta(lage,o);
   return json({orders,abholung:{auswahl:PICKUP_ETA_CHOICES,vorauswahl:pickupPreset(lage.prepMin),aktuell:lage.prepBekannt},lieferung:{frei:config.frei('lieferung'),schalter:lage.schalter,aufschlag:lage.aufschlag,plan:driverPlan(lage)},kuechendruck:await getSetting('kuechendruck'),printAgent:await getSetting('printAgent').catch(()=>null)||null,me:auth.staff,environment:config.environment});
  }
  const {body,error}=await readJson(req);if(error)return error;
  if(body.action==='inventory-update'){
   const ids=body.disabled;
   if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'||!lookup.has(id)))return json({error:'Ungültige Artikelliste'},422);
   const unique=[...new Set(ids)];
   await tx(async db=>{await setSetting(db,'disabledProducts',unique,auth.staff.name);await audit(db,{staff:auth.staff,action:'inventory',detail:{disabled:unique}})});
   return json({disabled:unique});
  }
  if(body.action==='delivery-settings'){
   const set=body.set;
   if(!set||typeof set!=='object'||!Object.keys(set).length||Object.entries(set).some(([k,v])=>!SWITCHES.includes(k)||typeof v!=='boolean'))return json({error:'Ungültiger Schalter'},422);
   if(set.lieferung&&!config.frei('lieferung'))return json({error:'Lieferung ist noch nicht freigegeben. Der Shop startet nur mit Abholung.'},409);
   return json({schalter:await tx(async db=>{
    await db.query('SELECT pg_advisory_xact_lock(722022)');
    const schalter={...await getSetting('lieferschalter',db),...set};
    await setSetting(db,'lieferschalter',schalter,auth.staff.name);await audit(db,{staff:auth.staff,action:'delivery_settings',detail:set});return schalter;
   })});
  }
  if(body.action==='driver-back')return await tx(async db=>{
   await db.query('SELECT pg_advisory_xact_lock(722022)');
   if((await db.query("SELECT 1 FROM nebu_orders WHERE status='enroute' AND fulfillment='delivery' LIMIT 1")).rows.length)return json({error:'Es sind noch Bestellungen unterwegs. Bitte zuerst als zugestellt oder fehlgeschlagen abschließen.'},409);
   await setSetting(db,'fahrerZurueck',new Date(clock.now()).toISOString(),auth.staff.name);await audit(db,{staff:auth.staff,action:'driver_back'});return json({ok:true});
  });
  // Handdruck: Bon reservieren, BEVOR sich das Druckfenster öffnet. Die Zeilensperre entscheidet bei zwei Geräten;
  // jeder weitere Bon braucht die bestätigte Sichtkontrolle (nachdruck:true). Ob Papier kam, kann der Browser nicht melden.
  if(body.action==='kitchen-print-start'){
   if(Object.keys(body).some(k=>!['action','id','nachdruck','notizGelesen'].includes(k))||typeof body.id!=='string'||body.id.length>40||(body.nachdruck!==undefined&&typeof body.nachdruck!=='boolean')||(body.notizGelesen!==undefined&&typeof body.notizGelesen!=='string'))return json({error:'Ungültige Druckanforderung'},422);
   return await tx(async db=>{
    const row=(await db.query('SELECT * FROM nebu_orders WHERE id=$1 FOR UPDATE',[body.id])).rows[0];
    if(!row)return json({error:'Bestellung nicht gefunden'},404);
    const o=rowToOrder(row),k=o.kitchenPrint||{status:'manual'},am=new Date(clock.now()).toISOString();
    if(!o.acceptedAt)return json({error:'Bestellung ist noch nicht angenommen.'},409);
    if(o.anonymized)return json({error:'Diese Bestellung ist archiviert.'},409);
    const schon=!!k.manualAt||['claimed','printed','unconfirmed'].includes(k.status);
    if(schon&&body.nachdruck!==true)return json({error:'Für diese Bestellung wurde schon ein Küchenbon angefordert. Bitte zuerst in der Küche nachsehen.'},409);
    if(langeNotiz(o.notes)&&body.notizGelesen!==o.notes)return json({error:'Bitte zuerst die vollständigen Sonderwünsche lesen und bestätigen.'},409);
    const neu={...k,manualAt:am,manualBy:auth.staff.name,manualCount:(k.manualCount||0)+1};
    if(k.status==='queued')neu.status='manual'; // wartenden Automatik-Auftrag entziehen, sonst käme der Bon zweimal
    if(langeNotiz(o.notes))neu.notizGelesen={sha256:await sha256(o.notes),von:auth.staff.name,am};
    await db.query('UPDATE nebu_orders SET kitchen_print=$2 WHERE id=$1',[o.id,JSON.stringify(neu)]);
    await audit(db,{staff:auth.staff,action:'kitchen_print',orderId:o.id,detail:{count:neu.manualCount,nachdruck:schon,...(neu.notizGelesen&&{notiz:neu.notizGelesen.sha256})}});
    return json({order:staffView({...o,kitchenPrint:neu}),nachdruck:schon});
   });
  }
  if(body.action!=='update')return json({error:'Ungültige Aktion'},400);
  if(Object.keys(body).some(k=>!UPDATE_FIELDS.has(k)))return json({error:'Nicht erlaubte Bestelländerung'},422);
  if(typeof body.id!=='string'||body.id.length>40||!Number.isInteger(body.expectedVersion)||body.expectedVersion<0)return json({error:'Ungültige Bestellversion'},422);
  if(body.status!==undefined&&typeof body.status!=='string')return json({error:'Ungültiger Bestellstatus'},422);
  if(body.paymentReason!==undefined&&(typeof body.paymentReason!=='string'||body.paymentReason.length>300))return json({error:'Ungültige Begründung'},422);
  const out=await tx(async db=>{
   const lage=body.status==='accepted'?await deliverySituation(db,{lock:true}):null; // Sperre vor der Bestellzeile
   const r=await db.query('SELECT * FROM nebu_orders WHERE id=$1 FOR UPDATE',[body.id]);
   if(!r.rows[0])return {status:404,body:{error:'Bestellung nicht gefunden'}};
   const res=applyStaffUpdate(rowToOrder(r.rows[0]),body,auth.staff,await getSetting('kuechendruck',db));
   if(res.error)return {status:res.status,body:{error:res.error}};
   if(!res.changed)return {status:200,body:{order:staffView(res.order),unchanged:true,alreadyApplied:true}};
   if(res.next==='accepted'&&res.order.fulfillment!=='pickup'){const problem=planAcceptance(lage,res.order);if(problem)return {status:409,body:problem}}
   const c=orderColumns(res.order);
   await db.query('UPDATE nebu_orders SET status=$2, version=$3, data=$4, kitchen_print=$5, updated_at=now(), closed_at=CASE WHEN $6 THEN COALESCE(closed_at,now()) ELSE NULL END WHERE id=$1',[c.id,c.status,c.version,JSON.stringify(c.data),c.kitchenPrint?JSON.stringify(c.kitchenPrint):null,c.closed]);
   const detail={};if(res.next)detail.status=res.next;if(res.next==='accepted')detail.eta=res.order.eta;if(typeof body.paymentReceived==='boolean')detail.paymentReceived=body.paymentReceived;if(res.next==='rejected')detail.reason=res.order.cancelReason;
   await audit(db,{staff:auth.staff,action:res.next?'order_'+res.next:(body.paymentReceived?'payment_confirm':'payment_reverse'),orderId:c.id,detail});
   return {status:200,body:{order:staffView(res.order)},push:res.next?res.order:null};
  });
  if(out.push&&out.push.status){
   const o=out.push;
   try{
    const subs=(await pool().query("SELECT endpoint,subscription FROM nebu_push_subscriptions WHERE kind='customer' AND order_id=$1",[o.id])).rows;
    const m=CUSTOMER_MESSAGES(o)[o.status];
    if(m&&subs.length)await sendPush(subs,{title:'NEBU Sushi · '+m[0],body:m[1],url:'/bestellung.html',tag:'nebu-customer-'+o.id+'-'+o.status},{ttl:180,urgency:'normal'});
    if(FINAL_STATES.includes(o.status))await pool().query("DELETE FROM nebu_push_subscriptions WHERE kind='customer' AND order_id=$1",[o.id]);
   }catch(e){logError('customer push',e)}
  }
  return json(out.body,out.status);
 }catch(e){logError('nebu-orders',e);return json({error:'Serverfehler'},500)}
});
