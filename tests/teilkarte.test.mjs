// Kleine Karte und Live-Sperre, mit erfundenen Prüfdaten. Der Live-Build läuft in einer Kopie, echte Angaben bleiben unberührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {catalog,lookup} from '../netlify/functions/nebu-catalog.mjs';
import {bestellbar,kleineKarte,nichtAufKarte,speisen,BEILAGEN,MIXBOXEN} from '../netlify/lib/teilkarte.mjs';
import {karteFuerBuild,kuerzeShop} from '../scripts/teilkarte.mjs';
import {allergeneSeite,ladeAllergene} from '../scripts/allergene.mjs';
import {ladeBetreiber} from '../scripts/rechtstexte.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'nebu-teilkarte-'));test.after(()=>fs.rmSync(TMP,{recursive:true,force:true}));
const box=id=>MIXBOXEN.includes(lookup.get(id).category),daten=(...ids)=>({gerichte:Object.fromEntries(ids.map(i=>[i,{a:[],z:[],...(box(i)&&{teile:['p017']})}]))});
const alle=speisen.map(c=>c.id),BEI=['p066','p069','p072'];

test('Auswahl: Artikel, Sorten einer Mixbox, separat beiliegende Extras und Sauce müssen geprüft sein',()=>{
 assert.deepEqual(bestellbar(daten()),[]);for(const kaputt of [null,{},{gerichte:null}])assert.deepEqual(bestellbar(kaputt),[]);
 // je ein Artikel aus Sashimi, Maki, Nigiri, Inside Out, Special Rolls, Mixbox Mini und Mix Box; Edamame kommt ohne Beilagen
 const sushi=['p012','p017','p032','p047','p049','p056','p060'];assert.deepEqual(new Set(sushi.map(i=>lookup.get(i).category)),new Set(BEILAGEN.kategorien));
 assert.deepEqual(bestellbar(daten('p003',...sushi)),['p003'],'Sushi braucht Wasabi, Ingwer und Sojasauce');
 for(const fehlt of BEI){const da=BEI.filter(x=>x!==fehlt);assert.deepEqual(bestellbar(daten('p003',...sushi,...da)),['p003',...da],lookup.get(fehlt).name+' fehlt noch')}
 assert.deepEqual(bestellbar(daten('p003',...sushi,...BEI)),['p003',...sushi,...BEI]);
 for(const teile of [undefined,[],['p017','p018']]){const d=daten('p017','p056',...BEI);d.gerichte.p056.teile=teile;assert.deepEqual(bestellbar(d),['p017',...BEI],'Mixbox mit offener Sorte')}
 assert.deepEqual(bestellbar(daten('p008')),[],'Bowl ohne geprüfte Sauce');assert.deepEqual(bestellbar(daten('p008','p067')),['p008','p067']);
});
test('Neu Geprüftes kommt von selbst dazu, Zurückgenommenes fällt weg, alles geprüft heißt ganze Karte',()=>{
 let d=daten(...BEI),n=3;assert.equal(kleineKarte(d).length,3);
 for(const id of ['p017','p003','p008','p067']){d=daten(...Object.keys(d.gerichte),id);n++;assert.equal(kleineKarte(d).length,n,id);assert.equal(nichtAufKarte(d).length,catalog.length-n)}
 delete d.gerichte.p069;assert.deepEqual(kleineKarte(d),['p003','p008','p066','p067','p072'],'ohne Wasabi kein Sushi, die Bowl hat noch geprüfte Saucen');
 assert.equal(kleineKarte(daten(...alle)),null);assert.deepEqual(nichtAufKarte(daten(...alle)),[],'auch Stäbchen wieder da');
 assert.equal(nichtAufKarte(daten(...alle.filter(i=>i!=='p001'))).length,2,'ein offener Artikel und Stäbchen');
});
test('Einstellung: nur „geprueft“ oder leer',()=>{
 for(const leer of ['',' ',undefined])assert.equal(karteFuerBuild(leer,daten('p003')),null);
 assert.deepEqual(karteFuerBuild('geprueft',daten('p003')),['p003']);assert.equal(karteFuerBuild('geprueft',daten(...alle)),null);
 for(const falsch of ['1','p003','alle'])assert.throws(()=>karteFuerBuild(falsch,daten('p003')),/erlaubt ist nur/);
});
test('Einlesen: Mixbox ohne vollständig geprüfte Sorten bricht ab',()=>{
 const f=path.join(TMP,'liste.json'),lade=d=>{fs.writeFileSync(f,JSON.stringify(d));return ladeAllergene(f)};
 assert.throws(()=>lade(daten('p056')),/Mixbox ohne vollständig geprüfte Sorten: p056/);assert.throws(()=>lade({gerichte:{p056:{a:[],z:[]}}}),/Mixbox/);assert.ok(lade(daten('p056','p017')));
});
test('Allergenseite zur kleinen Karte: nur deren Artikel, bei Sushi immer mit den drei Beilagen',()=>{
 const seite=(d,karte)=>allergeneSeite(ladeBetreiber(null,{}),d,karte),namen=s=>[...s.matchAll(/<p><strong>([^<]+)<\/strong><br>/g)].map(m=>m[1]);
 const ohne=seite(daten('p003'),['p003']);assert.deepEqual(namen(ohne),['Edamame']);assert.doesNotMatch(ohne,/Wasabi|Noch offen/);
 assert.deepEqual(namen(seite(daten('p017',...BEI),['p017'])),['Maguro Maki','Ingwer','Wasabi','Sojasauce']);
 assert.equal(namen(seite(daten())).length,75);assert.match(seite(daten('p008','p067'),['p008','p067']),/siehe „Extras“: Spicy Mayonnaise\./);
});
test('Live-Build: kleine Karte ersetzt nur die Bedingung „alle Artikel“, jede andere Pflichtangabe sperrt weiter',async()=>{
 const K=path.join(TMP,'kopie');for(const p of ['index.html','scripts','netlify','shop-addon','push-test','robots.txt','sitemap.xml','nebu-logo.png','nebu-logo-web.png'])if(fs.existsSync(path.join(ROOT,p)))fs.cpSync(path.join(ROOT,p),path.join(K,p),{recursive:true});fs.mkdirSync(path.join(K,'images'));
 const bf=path.join(K,'shop-addon/betreiber.json'),original=JSON.parse(fs.readFileSync(bf,'utf8')),felder=Object.keys(original.felder);
 const angaben=offen=>{const b=structuredClone(original);for(const [k,x] of Object.entries(b.felder)){x.status=k===offen?'pruefen':x.status==='entfaellt'?'entfaellt':'ok';if(k==='ustId')x.wert='DE136695976';else x.wert=x.wert||'Beispiel'}fs.writeFileSync(bf,JSON.stringify(b))};
 const liste=(...ids)=>fs.writeFileSync(path.join(K,'shop-addon/allergene.json'),JSON.stringify(daten(...ids)));
 const bau=(NEBU_TEILKARTE='')=>{const env={...process.env,NEBU_ENV:'live',NEBU_TEILKARTE};for(const k of ['NEBU_ENTWURF','NEBU_FREIGABEN','NEBU_INHABER','NEBU_UST_ID'])delete env[k];return spawnSync(process.execPath,[path.join(K,'scripts/build.mjs')],{env,encoding:'utf8'})};
 const teil=['p003','p017','p056',...BEI];angaben();liste(...teil);
 let r=bau();assert.equal(r.status,1,'ohne Einstellung gilt weiter: alle Artikel');assert.match(r.stderr,/Live-Build gestoppt[^]*69 von 75/);
 r=bau('geprueft');assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/nur Selbstabholung, kleine Karte: 6 Artikel/);
 const html=fs.readFileSync(path.join(K,'dist/index.html'),'utf8'),karte=JSON.parse(html.match(/const KARTE=new Set\((\[.*?\])\)/)[1]);assert.deepEqual(karte,teil.map(i=>lookup.get(i)).map(p=>p.category+'||'+p.name));
 const server=await import(path.join(K,'netlify/lib/teilkarte.mjs'));assert.deepEqual(catalog.filter(p=>!server.nichtAufKarte().includes(p.id)).map(p=>p.id),teil,'Server und Shopseite haben dieselbe Karte');
 for(const k of felder){if(original.felder[k].status==='entfaellt')continue;angaben(k);r=bau('geprueft');assert.equal(r.status,1,k);assert.match(r.stderr,/Live-Build gestoppt/);assert.doesNotMatch(r.stderr,/Allergene/)}
 angaben();liste();r=bau('geprueft');assert.equal(r.status,1,'nichts geprüft');assert.match(r.stderr,/75 von 75/);
 liste('p017');assert.equal(bau('geprueft').status,1,'Maki ohne Beilagen: nichts bestellbar');assert.equal(bau('p003').status,1,'unbekannte Einstellung');
 liste(...alle);r=bau();assert.equal(r.status,0,r.stderr);assert.doesNotMatch(r.stdout,/kleine Karte/);
});
test('Shopseite: ohne kleine Karte unverändert, sonst wird vor dem Zeichnen gekürzt',()=>{
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');assert.equal(kuerzeShop(html,null),html);
 const kurz=kuerzeShop(html,['p017']);assert.ok(kurz.indexOf('const KARTE=')>kurz.indexOf('const menu = [')&&kurz.indexOf('const KARTE=')<kurz.indexOf('\nrenderCategoryNavigation();'));
 assert.throws(()=>kuerzeShop('<html>',['p017']),/nicht eindeutig/);
});
