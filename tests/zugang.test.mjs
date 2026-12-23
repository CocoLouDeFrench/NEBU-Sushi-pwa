// Zugangsschutz der Testseite: Seiten (Edge) und jede einzelne Function (zweite Sperre), jeweils im Zweifel gesperrt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {schranke,zugang,neuesCookie} from '../netlify/lib/zugang.mjs';
const CODE='zugangscode-zum-testen-1';let env={NEBU_TEST_ZUGANG:CODE};
globalThis.Netlify={env:{get:k=>env[k]}};
const ruf=(p,{cookie,accept='text/html',method='GET',body}={})=>schranke(new Request('https://nebu.test'+p,{method,body,headers:{accept,...(cookie&&{cookie}),...(body&&{'content-type':'application/x-www-form-urlencoded'})}}));
const PFADE=['/','/index.html','/shop.html','/customer.html','/security-test.html','/sw.js','/shop-product-map.json','/.netlify/functions/shop-api','/.netlify/functions/nebu-orders','/api/menu-state','/manifest.webmanifest/../shop.html','//shop.html','/%2e/shop.html'];
test('ohne, mit falschem und mit abgelaufenem Zugang ist jeder Pfad gesperrt',async()=>{
 env={NEBU_TEST_ZUGANG:CODE};const gut=(await neuesCookie(CODE)).split(';')[0],fremd=(await neuesCookie('ein-anderer-code-123456')).split(';')[0];
 const [bis,sig]=gut.split('=')[1].split('.');
 for(const p of PFADE)for(const cookie of [undefined,fremd,'nebu_zugang=','nebu_zugang='+(Number(bis)+1)+'.'+sig,'nebu_zugang=1000000000000.'+sig,'x=1; nebu_zugang='+bis])assert.equal((await ruf(p,{cookie}))?.status,401,p+' '+cookie);
 for(const p of PFADE)assert.equal(await ruf(p,{cookie:'a=b; '+gut}),undefined,p);
 assert.match((await ruf('/')).headers.get('content-type'),/html/);assert.match((await ruf('/.netlify/functions/shop-api')).headers.get('content-type'),/json/);
});
test('fehlender oder kurzer Code sperrt alles, live bleibt offen',async()=>{
 const gut=(await neuesCookie(CODE)).split(';')[0];
 for(const code of [undefined,'','zu-kurz']){env={NEBU_TEST_ZUGANG:code};for(const p of PFADE)assert.equal((await ruf(p,{cookie:gut})).status,503);assert.equal((await ruf('/zugang',{method:'POST',body:'code='+(code||'')})).status,503)}
 env={NEBU_ENV:'live'};assert.equal(await zugang(new Request('https://nebu.test/')),'frei');
});
test('Anmeldung setzt ein geschütztes Cookie, falscher Code nicht; ein neuer Code meldet alle ab',async()=>{
 env={NEBU_TEST_ZUGANG:CODE};
 for(const body of ['code=falsch','code=','x=1']){const r=await ruf('/zugang',{method:'POST',body});assert.equal(r.status,403);assert.equal(r.headers.get('set-cookie'),null)}
 const r=await ruf('/zugang',{method:'POST',body:'code='+CODE}),c=r.headers.get('set-cookie');
 assert.equal(r.status,303);assert.match(c,/HttpOnly; Secure; SameSite=Lax/);assert.ok(!c.includes(CODE));
 assert.equal(await ruf('/',{cookie:c.split(';')[0]}),undefined);
 env={NEBU_TEST_ZUGANG:CODE+'-neu'};assert.equal((await ruf('/',{cookie:c.split(';')[0]})).status,401);
});
test('jede aufrufbare Function trägt die zweite Sperre, nur Zeitpläne nicht',()=>{
 for(const f of fs.readdirSync(new URL('../netlify/functions/',import.meta.url))){
  const s=fs.readFileSync(new URL('../netlify/functions/'+f,import.meta.url),'utf8');if(!/^export default/m.test(s))continue;
  assert.ok(/^export default mitZugang\(/m.test(s)||/^export const config=\{schedule:/m.test(s),f);
 }
});
