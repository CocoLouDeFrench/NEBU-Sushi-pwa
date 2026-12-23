// Anmeldung per Face ID / Touch ID / Windows Hello (WebAuthn-Passkeys). Die PIN bleibt immer als zweiter Weg.
// Das Gesicht verlässt das Gerät nie: Der Server kennt nur den öffentlichen Schlüssel.
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {json,readJson,clientIp,sha256,tx,pool,rateLimited,audit,logError,config} from '../lib/core.mjs';
import {requireStaff,startSession,issueTokens,cleanDevice} from '../lib/auth.mjs';
import {mitZugang} from '../lib/zugang.mjs';

const FRISCH_MINUTEN=15,MAX_JE_PERSON=10;
const ACTIONS=['login-options','login','register-options','register','list','remove'];
const merke=async(challenge,staffId)=>{
 await pool().query('DELETE FROM nebu_passkey_challenges WHERE expires_at<now()');
 await pool().query("INSERT INTO nebu_passkey_challenges (challenge,staff_id,expires_at) VALUES ($1,$2,now()+interval '5 minutes')",[challenge,staffId]);
};
// Einlösen löscht den Prüfwert, er gilt also genau einmal.
const loeseEin=staffId=>async challenge=>(await pool().query('DELETE FROM nebu_passkey_challenges WHERE challenge=$1 AND staff_id IS NOT DISTINCT FROM $2::uuid AND expires_at>now()',[challenge,staffId])).rowCount===1;
const abgelehnt=()=>json({error:'Anmeldung mit Face ID nicht möglich. Bitte mit PIN anmelden.'},403);

export default mitZugang(async req=>{
 if(req.method!=='POST')return json({error:'Methode nicht erlaubt'},405);
 const {body,error}=await readJson(req,16384);if(error)return error;
 if(!ACTIONS.includes(body.action))return json({error:'Ungültige Aktion'},400);
 const rpID=config.siteHost,origin='https://'+rpID;
 if(!rpID||!config.sessionSecret||config.sessionSecret.length<32)return json({error:'Anmeldung mit Face ID ist hier nicht eingerichtet.'},503);
 try{
  if(body.action==='login-options'||body.action==='login'){
   const ip=clientIp(req);if(!ip)return json({error:'Anmeldung derzeit nicht verfügbar'},503);
   if(await rateLimited('passkey-ip:'+await sha256(ip),{limit:40,windowSeconds:900}))return json({error:'Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.'},429);
   if(body.action==='login-options'){
    const options=await generateAuthenticationOptions({rpID,userVerification:'required'});
    await merke(options.challenge,null);return json({options});
   }
   const id=String(body.response?.id||'');if(!id||id.length>1400)return abgelehnt();
   const k=(await pool().query('SELECT p.id,p.public_key,p.counter,st.id AS staff_id,st.name,st.role,st.active FROM nebu_passkeys p JOIN nebu_staff st ON st.id=p.staff_id WHERE p.id=$1',[id])).rows[0];
   if(!k||!k.active)return abgelehnt();
   let r;try{r=await verifyAuthenticationResponse({response:body.response,expectedChallenge:loeseEin(null),expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,
    credential:{id:k.id,publicKey:new Uint8Array(Buffer.from(k.public_key,'base64url')),counter:Number(k.counter)}})}catch{return abgelehnt()}
   if(!r.verified)return abgelehnt();
   const staff={id:k.staff_id,name:k.name,role:k.role};
   const session=await tx(async db=>{
    // Sperre auf der Person: Wird der Zugang gleichzeitig geändert oder das Gerät entfernt, gibt es keine Sitzung.
    const a=await db.query('SELECT 1 FROM nebu_staff WHERE id=$1 AND active FOR UPDATE',[staff.id]);
    const u=await db.query('UPDATE nebu_passkeys SET counter=$2,last_used_at=now() WHERE id=$1',[k.id,r.authenticationInfo.newCounter]);
    return a.rowCount&&u.rowCount?await startSession(db,staff,body.device,{art:'passkey'}):null;
   });
   return session?json(await issueTokens(session,staff)):abgelehnt();
  }

  const auth=await requireStaff(req);if(auth.error)return auth.error;
  const me=auth.staff;
  if(body.action==='register-options'||body.action==='register'){
   // Ein offen liegendes Gerät darf keinen dauerhaften Zugang bekommen: nur kurz nach einer echten Anmeldung.
   const frisch=(await pool().query("SELECT 1 FROM nebu_staff_sessions WHERE id=$1 AND created_at>now()-($2||' minutes')::interval",[auth.session.id,String(FRISCH_MINUTEN)])).rowCount;
   if(!frisch)return json({error:'Zur Sicherheit bitte abmelden, neu anmelden und Face ID dann gleich einrichten.',neuAnmelden:true},409);
   const vorhanden=(await pool().query('SELECT id FROM nebu_passkeys WHERE staff_id=$1',[me.id])).rows;
   if(vorhanden.length>=MAX_JE_PERSON)return json({error:'Es sind schon '+MAX_JE_PERSON+' Geräte eingerichtet. Bitte zuerst eines entfernen.'},409);
   if(body.action==='register-options'){
    const options=await generateRegistrationOptions({rpName:'NEBU Control',rpID,userID:new TextEncoder().encode(me.id),userName:me.name,userDisplayName:me.name,attestationType:'none',
     supportedAlgorithmIDs:[-7,-257],excludeCredentials:vorhanden.map(v=>({id:v.id})),authenticatorSelection:{residentKey:'required',userVerification:'required',authenticatorAttachment:'platform'}});
    await merke(options.challenge,me.id);return json({options});
   }
   let r;try{r=await verifyRegistrationResponse({response:body.response,expectedChallenge:loeseEin(me.id),expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,supportedAlgorithmIDs:[-7,-257]})}
   catch{return json({error:'Face ID konnte nicht eingerichtet werden. Bitte noch einmal versuchen.'},422)}
   if(!r.verified)return json({error:'Face ID konnte nicht eingerichtet werden. Bitte noch einmal versuchen.'},422);
   const c=r.registrationInfo.credential;
   const neu=await tx(async db=>{
    const i=await db.query('INSERT INTO nebu_passkeys (id,staff_id,public_key,counter,device) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING',[c.id,me.id,Buffer.from(c.publicKey).toString('base64url'),c.counter,cleanDevice(body.device)]);
    if(i.rowCount)await audit(db,{staff:me,action:'passkey_add',detail:{device:cleanDevice(body.device)}});
    return i.rowCount;
   });
   return neu?json({ok:true},201):json({error:'Dieses Gerät ist bereits eingerichtet.'},409);
  }
  // Eigene Geräte; der Inhaber sieht und entfernt alle.
  const alle=me.role==='owner';
  if(body.action==='list')return json({passkeys:(await pool().query('SELECT p.id,st.name,p.device,p.created_at,p.last_used_at FROM nebu_passkeys p JOIN nebu_staff st ON st.id=p.staff_id WHERE $1 OR p.staff_id=$2 ORDER BY st.name,p.created_at',[alle,me.id])).rows});
  return await tx(async db=>{
   const d=(await db.query('DELETE FROM nebu_passkeys p USING nebu_staff st WHERE st.id=p.staff_id AND p.id=$1 AND ($2 OR p.staff_id=$3) RETURNING st.name,p.device',[String(body.id||''),alle,me.id])).rows[0];
   if(!d)return json({error:'Gerät nicht gefunden'},404);
   await audit(db,{staff:me,action:'passkey_remove',detail:{name:d.name,device:d.device}});return json({ok:true});
  });
 }catch(e){logError('staff-passkey '+body.action,e);return json({error:'Anmeldung vorübergehend nicht verfügbar'},503)}
});
