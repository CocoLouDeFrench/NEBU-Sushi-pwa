// Face ID (Passkeys) und Wiederherstellung des Inhaber-Zugangs. Das „Gerät“ ist hier ein nachgebauter Schlüsselspeicher.
import {test,before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {db,env,migrate,reset,shutdown,request,freshIp} from './pg-harness.mjs';
const admin=(await import('../netlify/functions/staff-admin.mjs')).default,login=(await import('../netlify/functions/staff-login.mjs')).default,passkey=(await import('../netlify/functions/staff-passkey.mjs')).default;
const CODE='wieder-herstellung-0123',setCode=(ms=3600000,code=CODE)=>{env.NEBU_TEST_WIEDERHERSTELLUNG=code+'|'+new Date(Date.now()+ms).toISOString()};
const sha=b=>crypto.createHash('sha256').update(b).digest(),b64=b=>Buffer.from(b).toString('base64url');
const kopf=(typ,n)=>n<24?Buffer.from([typ<<5|n]):n<256?Buffer.from([typ<<5|24,n]):Buffer.from([typ<<5|25,n>>8,n&255]);
const cbor=v=>typeof v==='number'?(v>=0?kopf(0,v):kopf(1,-1-v)):typeof v==='string'?Buffer.concat([kopf(3,Buffer.byteLength(v)),Buffer.from(v)]):Buffer.isBuffer(v)?Buffer.concat([kopf(2,v.length),v]):Buffer.concat([kopf(5,v.size),...[...v].flatMap(([k,w])=>[cbor(k),cbor(w)])]);
function geraet({rpId='nebu.test',origin='https://nebu.test',uv=true}={}){
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'}),j=publicKey.export({format:'jwk'}),id=crypto.randomBytes(20);let n=0;
 const daten=(flags,rest=Buffer.alloc(0))=>{const c=Buffer.alloc(4);c.writeUInt32BE(n);return Buffer.concat([sha(rpId),Buffer.from([flags|1|(uv?4:0)]),c,rest])};
 const client=(type,challenge)=>Buffer.from(JSON.stringify({type,challenge,origin,crossOrigin:false}));
 return {id:b64(id),
  anlegen(o){const cose=cbor(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(j.x,'base64url')],[-3,Buffer.from(j.y,'base64url')]]));
   const auth=daten(64,Buffer.concat([Buffer.alloc(16),Buffer.from([0,id.length]),id,cose]));
   return {id:b64(id),rawId:b64(id),type:'public-key',clientExtensionResults:{},response:{clientDataJSON:b64(client('webauthn.create',o.challenge)),attestationObject:b64(cbor(new Map([['fmt','none'],['attStmt',new Map()],['authData',auth]])))}}},
  anmelden(o){n++;const a=daten(0),c=client('webauthn.get',o.challenge);return {id:b64(id),rawId:b64(id),type:'public-key',clientExtensionResults:{},response:{clientDataJSON:b64(c),authenticatorData:b64(a),signature:b64(crypto.sign('sha256',Buffer.concat([a,sha(c)]),privateKey))}}}};
}
const chef=async(name='Chef',pin='482915')=>{await request(admin,{body:{action:'bootstrap',setupCode:env.NEBU_OWNER_SETUP_CODE,name,pin},ip:freshIp()})};
const pinLogin=(pin,name)=>request(login,{body:{action:'login',pin,...(name?{name}:{codeOnly:true})},ip:freshIp()});
const pk=(body,token)=>request(passkey,{body,token,ip:freshIp()});
async function einrichten(token,g=geraet()){const o=await pk({action:'register-options'},token);assert.equal(o.status,200,JSON.stringify(o));return {g,r:await pk({action:'register',response:g.anlegen(o.options),device:'iPhone'},token)}}
async function gesicht(g){const o=await pk({action:'login-options'});return pk({action:'login',response:g.anmelden(o.options),device:'iPhone'})}
const recover=(body,ip=freshIp())=>request(admin,{body:{action:'recover',...body},ip});
before(migrate);beforeEach(async()=>{await reset();delete env.NEBU_TEST_WIEDERHERSTELLUNG;env.NEBU_ENV='test'});after(shutdown);

test('Face ID: einrichten, anmelden, danach normale Sitzung',async()=>{
 await chef();const s=await pinLogin('482915');const {g,r}=await einrichten(s.token);assert.equal(r.status,201,JSON.stringify(r));
 const a=await gesicht(g);assert.equal(a.status,200,JSON.stringify(a));assert.equal(a.staff.role,'owner');
 assert.equal((await request(admin,{body:{action:'list'},token:a.token})).status,200);
 const l=await pk({action:'list'},a.token);assert.equal(l.passkeys.length,1);assert.equal(l.passkeys[0].device,'iPhone');assert.equal(l.passkeys[0].public_key,undefined);
});
test('Face ID: Wiederholung, fremde Adresse, ohne Gesichtsprüfung, falscher Schlüssel werden abgewiesen',async()=>{
 await chef();const s=await pinLogin('482915');const {g}=await einrichten(s.token);
 const o=await pk({action:'login-options'}),antwort=g.anmelden(o.options);
 assert.equal((await pk({action:'login',response:antwort})).status,200);assert.equal((await pk({action:'login',response:antwort})).status,403,'gleiche Antwort zweimal');
 for(const falsch of [{origin:'https://boese.test'},{rpId:'boese.test'},{uv:false}]){const f=geraet(falsch);const op=await pk({action:'register-options'},s.token);assert.equal((await pk({action:'register',response:f.anlegen(op.options)},s.token)).status,422,JSON.stringify(falsch))}
 const fremd=geraet(),o2=await pk({action:'login-options'}),x=fremd.anmelden(o2.options);x.id=x.rawId=g.id;assert.equal((await pk({action:'login',response:x})).status,403);
 assert.equal((await pk({action:'login',response:g.anmelden({challenge:b64(crypto.randomBytes(32))})})).status,403,'selbst gewählter Prüfwert');
 assert.equal((await pk({action:'login'})).status,403);
});
test('Face ID: Einrichten nur angemeldet und kurz nach der Anmeldung; Prüfwert gehört zur Person',async()=>{
 await chef();const s=await pinLogin('482915');assert.equal((await pk({action:'register-options'})).status,403);
 await request(admin,{body:{action:'create',name:'Mia',pin:'736251',role:'staff'},token:s.token});const m=await pinLogin('736251','Mia');
 const o=await pk({action:'register-options'},s.token);assert.equal((await pk({action:'register',response:geraet().anlegen(o.options)},m.token)).status,422);
 await db.query("UPDATE nebu_staff_sessions SET created_at=now()-interval '20 minutes'");assert.equal((await pk({action:'register-options'},s.token)).status,409);
});
test('Face ID: entfernen, deaktivieren und neue PIN sperren das Gerät',async()=>{
 await chef();const s=await pinLogin('482915');await request(admin,{body:{action:'create',name:'Mia',pin:'736251',role:'staff'},token:s.token});
 const m=await pinLogin('736251','Mia'),{g}=await einrichten(m.token),{g:gc}=await einrichten(s.token);
 assert.equal((await pk({action:'list'},m.token)).passkeys.length,1);assert.equal((await pk({action:'list'},s.token)).passkeys.length,2);
 assert.equal((await pk({action:'remove',id:gc.id},m.token)).status,404,'fremdes Gerät');
 const id=(await db.query("SELECT id FROM nebu_staff WHERE name='Mia'")).rows[0].id;
 await request(admin,{body:{action:'update',id,active:false},token:s.token});assert.equal((await gesicht(g)).status,403);
 await request(admin,{body:{action:'update',id,active:true},token:s.token});assert.equal((await gesicht(g)).status,200);
 await request(admin,{body:{action:'update',id,pin:'918273'},token:s.token});assert.equal((await gesicht(g)).status,403);
 assert.equal((await gesicht(gc)).status,200);assert.equal((await pk({action:'remove',id:gc.id},s.token)).status,200);assert.equal((await gesicht(gc)).status,403);
});
test('Wiederherstellung: neue PIN, alles andere bleibt, Code gilt einmal',async()=>{
 await chef();const alt=await pinLogin('482915');await request(admin,{body:{action:'create',name:'Mia',pin:'736251',role:'staff'},token:alt.token});const mia=await pinLogin('736251','Mia'),{g}=await einrichten(alt.token);
 await db.query("INSERT INTO nebu_orders (id,request_id,status,fulfillment,data) VALUES ('T1','r1','new','pickup','{}')");
 for(let i=0;i<5;i++)await pinLogin('111222');assert.equal((await pinLogin('482915')).status,429,'gesperrt');
 const vorher=(await db.query("SELECT * FROM nebu_staff WHERE name='Mia'")).rows,best=(await db.query('SELECT * FROM nebu_orders')).rows;
 setCode();assert.equal((await recover({code:'falsch-falsch-falsch',pin:'573948'})).status,403);assert.equal((await recover({code:CODE,pin:'123456'})).status,422,'zu einfach, Code bleibt gültig');
 const r=await recover({code:CODE,pin:'573948',device:'iPhone'});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.staff.name,'Chef');assert.equal((await request(admin,{body:{action:'list'},token:r.token})).status,200);
 assert.equal((await pinLogin('573948')).status,200);assert.equal((await pinLogin('482915')).status,403);
 assert.equal((await request(admin,{body:{action:'list'},token:alt.token})).status,403,'alte Sitzung');assert.equal((await gesicht(g)).status,403,'altes Face-ID-Gerät');
 assert.equal((await recover({code:CODE,pin:'684937'})).status,403,'zweites Mal');
 assert.deepEqual((await db.query("SELECT * FROM nebu_staff WHERE name='Mia'")).rows,vorher);assert.deepEqual((await db.query('SELECT * FROM nebu_orders')).rows,best);assert.equal((await pk({action:'list'},mia.token)).status,200,'Mitarbeiter bleibt angemeldet');
 assert.ok((await db.query("SELECT 1 FROM nebu_audit WHERE action='owner_recovery'")).rowCount);
});
test('Wiederherstellung: aus ohne Code, bei zu kurzem Code, nach Ablauf und live',async()=>{
 await chef();assert.equal((await recover({code:'',pin:'573948'})).status,403);
 setCode(3600000,'kurz');assert.equal((await recover({code:'kurz',pin:'573948'})).status,403);
 setCode(-1000);assert.equal((await recover({code:CODE,pin:'573948'})).status,403);
 env.NEBU_TEST_WIEDERHERSTELLUNG=CODE;assert.equal((await recover({code:CODE,pin:'573948'})).status,403,'ohne Ablaufzeit');
 setCode();env.NEBU_ENV='live';assert.equal((await recover({code:CODE,pin:'573948'})).status,403,'live');env.NEBU_ENV='test';
 const ip=freshIp();for(let i=0;i<10;i++)await recover({code:'x'.repeat(20),pin:'573948'},ip);assert.equal((await recover({code:CODE,pin:'573948'},ip)).status,429);
 assert.equal((await pinLogin('482915')).status,200);
});
test('Mehrere Inhaber: Auswahl bei Wiederherstellung, Hinweis bei Anmeldung nur mit PIN',async()=>{
 await chef();const s=await pinLogin('482915');await request(admin,{body:{action:'create',name:'Zweit',pin:'736251',role:'owner'},token:s.token});
 const n=await pinLogin('482915');assert.equal(n.status,409);assert.equal(n.nameNoetig,true);
 setCode();const w=await recover({code:CODE,pin:'573948'});assert.equal(w.status,409);assert.deepEqual(w.inhaber.map(x=>x.name),['Chef','Zweit']);
 const r=await recover({code:CODE,pin:'573948',staffId:w.inhaber[1].id});assert.equal(r.status,200);assert.equal(r.staff.name,'Zweit');assert.equal(r.nameNoetig,true);
 assert.equal((await pinLogin('482915','Chef')).status,200);assert.equal((await pinLogin('573948','Zweit')).status,200);
});
