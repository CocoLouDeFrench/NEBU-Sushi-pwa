// Prüft direkt nach einer Aktualisierung, dass die Testseite ohne Zugangscode nichts herausgibt. Sendet keinen Code und keine Bestellung.
//   node tools/zugang-pruefen.mjs https://TESTSEITE     (vorher: NEBU_ENV=test node scripts/build.mjs)
import fs from 'node:fs';
const basis=process.argv[2]?.replace(/\/$/,'');if(!basis){console.error('Adresse fehlt');process.exit(2)}
const wurzel=new URL('../',import.meta.url),OFFEN=['/manifest.webmanifest','/customer.webmanifest','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png']; // nur Name und Symbol der App
const seiten=['/','/gibt-es-nicht.html',...fs.readdirSync(new URL('dist/',wurzel)).filter(f=>f!=='_headers').map(f=>'/'+f)].filter(p=>!OFFEN.includes(p));
const funktionen=fs.readdirSync(new URL('netlify/functions/',wurzel)).map(f=>f.replace(/\.mjs$/,'')).filter(n=>!['order-reminders','order-retention','nebu-catalog'].includes(n)).flatMap(n=>[['GET','/.netlify/functions/'+n],['POST','/.netlify/functions/'+n]]);
const alle=[...seiten.map(p=>['GET',p]),...funktionen,['GET','/api/menu-state'],['POST','/api/menu-state']];
const erg=await Promise.all(alle.map(async([method,p])=>{try{const r=await fetch(basis+p,{method,redirect:'manual',signal:AbortSignal.timeout(20000),headers:{accept:'text/html','content-type':'application/json'},body:method==='POST'?'{}':undefined});return [method,p,r.status,r.headers.get('x-robots-tag')]}catch(e){return [method,p,'keine Antwort: '+e.message]}}));
const falsch=erg.filter(([,,s])=>s!==401);
for(const e of falsch)console.log('NICHT GESPERRT',...e);
console.log(falsch.length?'FEHLER: '+falsch.length+' von '+erg.length+' Adressen':'OK: alle '+erg.length+' Adressen gesperrt');process.exit(falsch.length?1:0);
