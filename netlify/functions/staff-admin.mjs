// Inhaber-Verwaltung: Erst-Einrichtung, Team (Name/PIN/Rolle/aktiv), Geräte-Sitzungen sperren,
// Änderungsprotokoll, Einstellungen (Bestellweg online/WhatsApp, Löschfristen).
import {json,readJson,clientIp,sha256,tx,pool,rateLimited,audit,logError,config,getSetting,setSetting} from '../lib/core.mjs';
import {requireStaff,hashPin,validatePin,validateName,nameKey,startSession,issueTokens} from '../lib/auth.mjs';

const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0};
const UUID=/^[0-9a-f-]{36}$/i;
import {FAELLIG} from './order-retention.mjs';
import {mitZugang} from '../lib/zugang.mjs';
const ACTIONS=['bootstrap','recover','list','create','update','revoke','audit','settings','retention-preview','retention-hold'];

export default mitZugang(async req=>{
 if(req.method!=='POST')return json({error:'Methode nicht erlaubt'},405);
 const {body,error}=await readJson(req,8192);if(error)return error;
 if(!ACTIONS.includes(body.action))return json({error:'Ungültige Aktion'},400);
 try{
  if(body.action==='bootstrap')return await bootstrap(req,body);
  if(body.action==='recover')return await recover(req,body);
  const auth=await requireStaff(req,{role:'owner'});if(auth.error)return auth.error;
  const me=auth.staff;
  switch(body.action){
   case 'list':{
    const staff=(await pool().query("SELECT id,name,role,active,(locked_until>now()) AS locked,created_at FROM nebu_staff ORDER BY active DESC, role, name")).rows;
    const sessions=(await pool().query("SELECT s.id,s.staff_id,st.name,s.device,s.created_at,s.last_seen_at,s.expires_at FROM nebu_staff_sessions s JOIN nebu_staff st ON st.id=s.staff_id WHERE s.revoked_at IS NULL AND s.expires_at>now() ORDER BY s.last_seen_at DESC NULLS LAST")).rows;
    return json({staff,sessions,currentSession:auth.session.id});
   }
   case 'create':{
    const nameError=validateName(body.name);if(nameError)return json({error:nameError},422);
    const pinError=validatePin(body.pin);if(pinError)return json({error:pinError},422);
    if(!['owner','staff'].includes(body.role))return json({error:'Ungültige Rolle'},422);
    const pin=await hashPin(body.pin);
    const created=await tx(async db=>{
     const r=await db.query('INSERT INTO nebu_staff (name,name_key,role,pin_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (name_key) DO NOTHING RETURNING id,name,role',[body.name.trim(),nameKey(body.name),body.role,pin]);
     if(r.rows[0])await audit(db,{staff:me,action:'staff_create',detail:{name:r.rows[0].name,role:body.role}});
     return r.rows[0];
    });
    return created?json({staff:created},201):json({error:'Dieser Name ist bereits vergeben.'},409);
   }
   case 'update':{
    if(!UUID.test(String(body.id||'')))return json({error:'Ungültiger Mitarbeiter'},422);
    let pinHash=null;if(body.pin!==undefined){const e=validatePin(body.pin);if(e)return json({error:e},422);pinHash=await hashPin(body.pin)}
    if(body.role!==undefined&&!['owner','staff'].includes(body.role))return json({error:'Ungültige Rolle'},422);
    if(body.active!==undefined&&typeof body.active!=='boolean')return json({error:'Ungültiger Status'},422);
    return await tx(async db=>{
     const cur=(await db.query('SELECT id,name,role,active FROM nebu_staff WHERE id=$1 FOR UPDATE',[body.id])).rows[0];
     if(!cur)return json({error:'Mitarbeiter nicht gefunden'},404);
     const role=body.role??cur.role,active=body.active??cur.active;
     if(cur.role==='owner'&&cur.active&&(role!=='owner'||!active)){
      const owners=(await db.query("SELECT count(*)::int AS n FROM nebu_staff WHERE role='owner' AND active AND id<>$1",[cur.id])).rows[0].n;
      if(!owners)return json({error:'Es muss mindestens ein aktiver Inhaber-Zugang bestehen bleiben.'},409);
     }
     await db.query('UPDATE nebu_staff SET role=$2, active=$3, pin_hash=COALESCE($4,pin_hash), failed_attempts=CASE WHEN $4::text IS NULL THEN failed_attempts ELSE 0 END, locked_until=CASE WHEN $4::text IS NULL THEN locked_until ELSE NULL END, updated_at=now() WHERE id=$1',[cur.id,role,active,pinHash]);
     // Neue PIN, Deaktivierung oder Rollenwechsel: alle Geräte dieses Mitarbeiters abmelden.
     if(pinHash||!active||role!==cur.role)await db.query("UPDATE nebu_staff_sessions SET revoked_at=now(), revoked_reason='Zugang geändert' WHERE staff_id=$1 AND revoked_at IS NULL",[cur.id]);
     // Neue PIN heißt oft: Handy verloren. Face ID muss danach neu eingerichtet werden.
     if(pinHash)await db.query('DELETE FROM nebu_passkeys WHERE staff_id=$1',[cur.id]);
     await audit(db,{staff:me,action:'staff_update',detail:{name:cur.name,role,active,pinChanged:!!pinHash}});
     return json({ok:true});
    });
   }
   case 'revoke':{
    return await tx(async db=>{
     let r;
     if(body.all===true)r=await db.query("UPDATE nebu_staff_sessions SET revoked_at=now(), revoked_reason='Alle Geräte abgemeldet' WHERE revoked_at IS NULL AND id<>$1",[auth.session.id]);
     else if(UUID.test(String(body.sessionId||'')))r=await db.query("UPDATE nebu_staff_sessions SET revoked_at=now(), revoked_reason='Gerät gesperrt' WHERE id=$1 AND revoked_at IS NULL",[body.sessionId]);
     else if(UUID.test(String(body.staffId||'')))r=await db.query("UPDATE nebu_staff_sessions SET revoked_at=now(), revoked_reason='Mitarbeiter abgemeldet' WHERE staff_id=$1 AND revoked_at IS NULL",[body.staffId]);
     else return json({error:'Ungültige Angabe'},422);
     await audit(db,{staff:me,action:'session_revoke',detail:{all:body.all===true,sessionId:body.sessionId||null,staffId:body.staffId||null,count:r.rowCount}});
     return json({revoked:r.rowCount});
    });
   }
   case 'audit':{
    const limit=Math.min(500,Math.max(1,Number(body.limit)||100));
    const rows=(await pool().query(`SELECT a.at,a.staff_name,a.action,a.order_id,a.detail,(o.data->>'nr')::int AS nr,o.data->>'nrTag' AS "nrTag" FROM nebu_audit a LEFT JOIN nebu_orders o ON o.id=a.order_id ORDER BY a.at DESC LIMIT $1`,[limit])).rows;
    return json({entries:rows});
   }
   case 'settings':{
    if(body.set){
     const s=body.set;
     if(s.orderingMode!==undefined&&!['online','whatsapp'].includes(s.orderingMode))return json({error:'Ungültiger Bestellweg'},422);
     if(s.retention!==undefined&&(typeof s.retention!=='object'||typeof s.retention.enabled!=='boolean'||!Number.isInteger(s.retention.personalDataDays)||s.retention.personalDataDays<7||s.retention.personalDataDays>365))return json({error:'Löschfrist: 7 bis 365 Tage'},422);
     if(s.fahrzeitAufschlag!==undefined&&!(s.fahrzeitAufschlag&&Object.keys(s.fahrzeitAufschlag).sort().join()==='hin,rueck'&&Object.values(s.fahrzeitAufschlag).every(n=>Number.isInteger(n)&&n>=0&&n<=30)))return json({error:'Zeitaufschlag: ganze Minuten von 0 bis 30, je für Hin- und Rückfahrt'},422);
     if(s.kuechendruck!==undefined&&!['manuell','automatisch'].includes(s.kuechendruck))return json({error:'Ungültige Druckart'},422);
     if(s.kuechendruck==='automatisch'&&!config.frei('druckautomatik'))return json({error:'Die Druckautomatik ist noch nicht freigegeben.'},409);
     await tx(async db=>{
      // Zurück auf Handdruck: wartende Aufträge dem Druckdienst entziehen, sonst druckt er sie später doppelt.
      if(s.kuechendruck==='manuell')await db.query("UPDATE nebu_orders SET kitchen_print=kitchen_print||'{\"status\":\"manual\"}'::jsonb WHERE kitchen_print->>'status'='queued'");
      for(const key of ['orderingMode','retention','fahrzeitAufschlag','kuechendruck'])if(s[key]!==undefined){await setSetting(db,key,s[key],me.name);await audit(db,{staff:me,action:'setting_'+key,detail:{value:s[key]}})}
     });
    }
    return json({orderingMode:await getSetting('orderingMode'),retention:await getSetting('retention'),fahrzeitAufschlag:await getSetting('fahrzeitAufschlag'),kuechendruck:await getSetting('kuechendruck'),frei:{lieferung:config.frei('lieferung'),druckautomatik:config.frei('druckautomatik')},environment:config.environment});
   }
   case 'retention-preview':{
    const ret=await getSetting('retention');
    const r=await pool().query('SELECT count(*)::int AS n FROM nebu_orders WHERE '+FAELLIG,[String(ret.personalDataDays)]);
    const held=await pool().query(`SELECT id, data->'aufbewahrung' AS a, (data->>'nr')::int AS nr, data->>'nrTag' AS "nrTag" FROM nebu_orders WHERE data ? 'aufbewahrung' AND anonymized_at IS NULL ORDER BY created_at DESC LIMIT 200`);
    return json({due:r.rows[0].n,retention:ret,zurueckgestellt:held.rows.map(x=>({id:x.id,nr:x.nr,nrTag:x.nrTag,grund:x.a.grund,bis:x.a.bis}))});
   }
   // Kundendaten einer Bestellung länger behalten: 'rechnung' (Buchungsbeleg, 8 Jahre ab Jahresende) oder 'reklamation' (bis zur Aufhebung). grund null hebt auf.
   case 'retention-hold':{
    let id=String(body.id||'').trim().replace(/^#/,'').toUpperCase();const grund=body.grund,kurz=id.match(/^(\d{1,5})\s+(?:VOM\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4})$/); // „001 23.12.2026“ oder lange Nummer
    if(!id||id.length>40||!(grund===null||['rechnung','reklamation'].includes(grund)))return json({error:'Bitte Bestellnummer und Grund angeben.'},422);
    return await tx(async db=>{
     if(kurz)id=(await db.query("SELECT id FROM nebu_orders WHERE data->>'nr'=$1 AND data->>'nrTag'=$2",[String(Number(kurz[1])),kurz[4]+'-'+kurz[3].padStart(2,'0')+'-'+kurz[2].padStart(2,'0')])).rows[0]?.id??'';
     const o=(await db.query('SELECT created_at,anonymized_at FROM nebu_orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(!o)return json({error:'Bestellung nicht gefunden'},404);
     if(o.anonymized_at)return json({error:'Die Kundendaten dieser Bestellung sind bereits entfernt.'},409);
     const jahr=Number(new Date(o.created_at).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',year:'numeric'}).replace(/\D/g,''));
     const wert=grund&&{grund,bis:grund==='rechnung'?(jahr+9)+'-01-01T00:00:00+01:00':null};
     if(wert)await db.query("UPDATE nebu_orders SET data=data || jsonb_build_object('aufbewahrung',$2::jsonb) WHERE id=$1",[id,JSON.stringify(wert)]);
     else await db.query("UPDATE nebu_orders SET data=data - 'aufbewahrung' WHERE id=$1",[id]);
     await audit(db,{staff:me,action:wert?'retention_hold':'retention_release',orderId:id,detail:wert||null});
     return json({id,aufbewahrung:wert||null});
    });
   }
  }
 }catch(e){logError('staff-admin '+body.action,e);return json({error:'Serverfehler'},500)}
});

// Erst-Einrichtung: nur solange es keinen Inhaber gibt, nur mit dem einmaligen Einrichtungscode
// (Umgebungsvariable NEBU_OWNER_SETUP_CODE, mind. 16 Zeichen).
async function bootstrap(req,body){
 const code=config.ownerSetupCode;
 if(!code||code.length<16)return json({error:'Erst-Einrichtung nicht freigeschaltet'},403);
 const ip=clientIp(req);if(!ip)return json({error:'Nicht verfügbar'},503);
 if(await rateLimited('bootstrap:'+await sha256(ip),{limit:5,windowSeconds:3600}))return json({error:'Zu viele Versuche'},429);
 if(!equal(String(body.setupCode||''),code))return json({error:'Einrichtungscode falsch'},403);
 const nameError=validateName(body.name);if(nameError)return json({error:nameError},422);
 const pinError=validatePin(body.pin);if(pinError)return json({error:pinError},422);
 const pin=await hashPin(body.pin);
 return await tx(async db=>{
  await db.query('LOCK TABLE nebu_staff IN EXCLUSIVE MODE');
  const owners=(await db.query("SELECT count(*)::int AS n FROM nebu_staff WHERE role='owner'")).rows[0].n;
  if(owners)return json({error:'Bereits eingerichtet. Weitere Zugänge legt der Inhaber in NEBU Control an.'},409);
  const r=await db.query("INSERT INTO nebu_staff (name,name_key,role,pin_hash) VALUES ($1,$2,'owner',$3) RETURNING id,name,role",[body.name.trim(),nameKey(body.name),pin]);
  await audit(db,{staff:r.rows[0],action:'owner_bootstrap'});
  return json({staff:r.rows[0]},201);
 });
}

// Wiederherstellung des Inhaber-Zugangs, nur im Testprojekt: Der Code steht befristet in der Netlify-Variable
// NEBU_TEST_WIEDERHERSTELLUNG und gilt genau einmal. Geändert werden nur PIN, Sitzungen und Face-ID-Geräte dieses
// einen Inhabers. Bestellungen, Einstellungen und andere Zugänge bleiben, wie sie sind.
async function recover(req,body){
 const code=config.recoveryCode;
 if(!code)return json({error:'Wiederherstellung ist nicht freigeschaltet oder abgelaufen.'},403);
 const ip=clientIp(req);if(!ip)return json({error:'Nicht verfügbar'},503);
 if(await rateLimited('recover:'+await sha256(ip),{limit:10,windowSeconds:3600})||await rateLimited('recover:alle',{limit:50,windowSeconds:3600}))return json({error:'Zu viele Versuche. Bitte in einer Stunde erneut versuchen.'},429);
 const hash=await sha256('wiederherstellung:'+code);
 if(!equal(await sha256('wiederherstellung:'+String(body.code||'').trim()),hash))return json({error:'Wiederherstellungscode falsch.'},403);
 const pinError=validatePin(body.pin);if(pinError)return json({error:pinError},422);
 const pin=await hashPin(body.pin);
 return await tx(async db=>{
  await db.query('LOCK TABLE nebu_staff IN EXCLUSIVE MODE');
  if((await db.query("SELECT 1 FROM nebu_settings WHERE key='wiederherstellung' AND value->>'benutzt'=$1",[hash])).rowCount)return json({error:'Dieser Code wurde bereits benutzt.'},403);
  const inhaber=(await db.query("SELECT id,name,role FROM nebu_staff WHERE role='owner' AND active ORDER BY created_at")).rows;
  if(!inhaber.length)return json({error:'Es gibt keinen aktiven Inhaber-Zugang.'},409);
  const st=inhaber.length===1?inhaber[0]:inhaber.find(x=>x.id===body.staffId);
  if(!st)return json({error:'Es gibt mehrere Inhaber-Zugänge. Bitte deinen Namen auswählen.',inhaber:inhaber.map(({id,name})=>({id,name}))},409);
  await db.query('UPDATE nebu_staff SET pin_hash=$2, updated_at=now() WHERE id=$1',[st.id,pin]);
  await db.query("UPDATE nebu_staff_sessions SET revoked_at=now(), revoked_reason='Zugang wiederhergestellt' WHERE staff_id=$1 AND revoked_at IS NULL",[st.id]);
  await db.query('DELETE FROM nebu_passkeys WHERE staff_id=$1',[st.id]);
  await setSetting(db,'wiederherstellung',{benutzt:hash},st.name);
  await audit(db,{staff:st,action:'owner_recovery'});
  return json({...await issueTokens(await startSession(db,st,body.device),st),nameNoetig:inhaber.length>1});
 });
}
