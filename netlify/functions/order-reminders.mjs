// Erinnerung per Push, wenn eine neue Bestellung 5 Minuten nicht angenommen wurde (einmal pro Bestellung).
import {tx,logError,config as nebuConfig} from '../lib/core.mjs';
import {sendPush,staffSubscriptions,rowToOrder,kurzNr} from '../lib/orders.mjs';
export const config={schedule:'* * * * *'};
const IPHONE_TEST_SITE_ID='ed3132b0-8acf-40ef-a45d-79c12597e622';
export default async(_req,context)=>{
 // Keine Datenbankverbindung im ungenutzten Testprojekt; Push-Tests können Erinnerungen gezielt einschalten.
 if(context?.site?.id===IPHONE_TEST_SITE_ID&&process.env.NEBU_TEST_ORDER_REMINDERS!=='1')return;
 try{
  const due=await tx(async db=>{
   const r=await db.query("UPDATE nebu_orders SET data=jsonb_set(data,'{reminderSentAt}',to_jsonb(now()::text)) WHERE status='new' AND (data->>'reminderSentAt') IS NULL AND created_at <= now() - interval '5 minutes' RETURNING id");
   if(!r.rowCount)return null;
   const pending=(await db.query("SELECT * FROM nebu_orders WHERE status='new' ORDER BY created_at")).rows.map(x=>kurzNr(rowToOrder(x)));
   return pending;
  });
  if(!due)return;
  const subs=await staffSubscriptions();
  await sendPush(subs,{title:'NEBU · '+due.length+' offene '+(due.length===1?'Bestellung':'Bestellungen'),body:due.length===1?'Bestellung '+due[0]+' wartet seit mindestens 5 Minuten auf Annahme.':due.length+' Bestellungen warten auf Annahme. Bitte NEBU Control prüfen.',url:nebuConfig.controlPath,tag:'nebu-reminders-summary'},{ttl:180});
 }catch(e){logError('order-reminders',e)}
};
