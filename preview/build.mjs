// Baut die private Shop-Vorschau nach dist-preview/ (läuft komplett im Browser, siehe preview/README.md).
// Mit Fahrzeiten: NEBU_FAHRZEITEN=<Pfad zu PLANNING-ONLY.json> node preview/build.mjs (ohne Angabe rechnet die Vorschau mit erfundenen Entfernungen)
// Einmalig: npm i --no-save @electric-sql/pglite@0.6.4 esbuild sharp
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import esbuild from 'esbuild';
import sharp from 'sharp';
import {ladeBetreiber,impressum,datenschutz,fusszeile} from '../scripts/rechtstexte.mjs';
import {ladeAllergene,speisen,allergeneScript,allergeneSeite} from '../scripts/allergene.mjs';
import {kuerzeShop} from '../scripts/teilkarte.mjs';
import {bestellbar} from '../netlify/lib/teilkarte.mjs';
import {ladePlanung} from './fahrzeiten.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..'),OUT=path.join(ROOT,'dist-preview');
const r=p=>path.join(ROOT,p),read=p=>fs.readFileSync(r(p),'utf8'),write=(p,c)=>{fs.mkdirSync(path.dirname(path.join(OUT,p)),{recursive:true});fs.writeFileSync(path.join(OUT,p),c)};
fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(OUT);
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Stelle nicht eindeutig: '+a);return s.replace(a,()=>b)};

// Dialoge laufen im Rahmen asynchron, sonst bleibt der Quelltext der Seiten unverändert.
const dialogs=s=>s.replace(/(?<![\w.])(?:window\.)?(confirm|prompt)\(/g,'await nebuAsk.$1(').replace(/(?<![\w.])(?:window\.)?alert\(/g,'nebuAsk.alert(');
const paths=s=>s.replace(/(['"])\/(bestellung|impressum|datenschutz|allergene)\.html/g,'$1$2.html').replace(/href(=|:)(["'])\/\2/g,'href$1$2shop.html$2');
const frame='<script src="frame.js"></script>';
function page(name,html){
 html=paths(html).replace(/<link[^>]+rel="manifest"[^>]*>/g,'').replace(/<head>/i,'<head>'+frame);
 if(!html.includes(frame))throw Error(name+': kein <head>');
 for(const m of html.matchAll(/<script(?![^>]*(?:src=|ld\+json))[^>]*>([\s\S]*?)<\/script>/g))esbuild.transformSync(m[1],{loader:'js'}); // bricht ab, falls ein Dialog in einer nicht umgestellten Funktion steht
 write(name,html.replace(/^<!doctype html>/i,'<!DOCTYPE html>'));
}
// NEBU_ALLERGENE: private Allergenliste (JSON aus tools/allergene-liste.py), gilt für Seiten und Testserver
const LISTE=path.resolve(process.env.NEBU_ALLERGENE||r('shop-addon/allergene.json')),allergene=ladeAllergene(LISTE);
// Kleine Abholkarte: alles, was laut Allergenliste samt Beilagen geprüft ist. In der Testhilfe lässt sich auf die ganze Karte umschalten.
const klein=bestellbar(allergene);console.log('Kleine Abholkarte: '+klein.length+' Artikel');
// Für den Test „alter Warenkorb“: ein ungeprüfter Artikel und einer, dem nur die Beilagen fehlen
const weg=speisen.filter(c=>!klein.includes(c.id)&&!c.saucen),alt=[weg.find(c=>!allergene.gerichte[c.id]),weg.find(c=>allergene.gerichte[c.id])].filter(Boolean).map(c=>({key:c.category+'||'+c.name,name:c.name,price:c.cents/100}));
const shop=once(once(kuerzeShop(read('index.html'),klein.length?klein:null,'if(!window.nebuGanzeKarte)'),'function sendWhatsAppOrder(){','async function sendWhatsAppOrder(){'),'function imageCandidates(product){','function imageCandidates(product){const hit=imagePaths(product).find(p=>nebuImages[p]);return [hit?nebuImages[hit]:"nebu-logo.png"]}\nfunction imagePaths(product){').replace('</title>','</title><script src="images.js"></script>');
const betreiber=ladeBetreiber(process.env.NEBU_BETREIBER);page('impressum.html',impressum(betreiber));page('datenschutz.html',datenschutz(betreiber));
page('allergene.html',allergeneSeite(betreiber,allergene,klein.length?klein:null));page('allergene-ganz.html',allergeneSeite(betreiber,allergene));write('allergene.js',allergeneScript(allergene));
page('shop.html',dialogs(shop).replace('</body>',()=>fusszeile(betreiber)+'<script src="allergene.js"></script><script src="nebu-online.js"></script>\n</body>'));
page('bestellung.html',once(read('shop-addon/bestellung.html'),' href="https://wa.me/4915730642210" target="_blank" rel="noopener"',' title="In der Vorschau ohne Funktion"'));
page('control.html',once(dialogs(read('push-test/index.html')).replace(/click:\(\)=>\{/g,'click:async()=>{').replace(/submit:e=>\{/g,'submit:async e=>{'),"el('sessionButton').onclick=()=>{","el('sessionButton').onclick=async()=>{").replace(/<p><a[^>]+customer\.html[^>]*>[^<]*<\/a><\/p>/,''));
const addon=paths(dialogs(read('shop-addon/nebu-online.js')));esbuild.transformSync(addon);write('nebu-online.js',addon);
write('shop-product-map.json',read('push-test/shop-product-map.json'));write('frame.js',read('preview/frame.js'));

// Testserver
const pglite=path.dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite'));
await esbuild.build({entryPoints:[r('preview/server.js')],outfile:path.join(OUT,'server.bundle.js'),bundle:true,format:'iife',globalName:'NebuServer',platform:'browser',target:'es2022',charset:'utf8',legalComments:'none',loader:{'.sql':'text'},external:['node:*','fs','path','fs/promises','crypto','url','util'],logLevel:'error',
 define:{'process.env.ADMIN_PASSWORD':'"vorschau"','import.meta.url':'"https://nebu.test/"'},
 plugins:[{name:'attrappen',setup(b){
  b.onLoad({filter:/netlify\/lib\/zugang\.mjs$/},()=>({contents:'export const mitZugang=fn=>fn;',loader:'js'})); // Zugang regelt hier claude.ai
  b.onLoad({filter:/shop-addon\/allergene\.json$/},()=>({contents:fs.readFileSync(LISTE,'utf8'),loader:'json'}));
  b.onResolve({filter:/^(@netlify\/(blobs|database)|web-push)$/},()=>({path:r('preview/mocks.js')}));
  b.onLoad({filter:/netlify\/functions\/(delivery-check|shop-state-preview)\.mjs$/},a=>({contents:"import {mockFetch as fetch} from '../../preview/services.js';\n"+fs.readFileSync(a.path,'utf8'),loader:'js',resolveDir:path.dirname(a.path)}));
 }}]});
const db=['pglite.wasm','initdb.wasm','pglite.data'],sizes={};
for(const f of db){fs.mkdirSync(path.join(OUT,'db'),{recursive:true});fs.copyFileSync(path.join(pglite,f),path.join(OUT,'db',f));sizes['db/'+f]=fs.statSync(path.join(OUT,'db',f)).size}
const planung=process.env.NEBU_FAHRZEITEN?ladePlanung(process.env.NEBU_FAHRZEITEN):null;
if(planung){write('fahrzeiten.json',JSON.stringify(planung.kompakt));console.log(planung.anzahl+' Fahrzeiten übernommen (gesperrter Planungsstand)')}
write('index.html',read('preview/index.html').replace('/*FAHRZEITEN*/false',String(!!planung)).replace('/*KLEIN*/0',String(klein.length)).replace('/*ALT*/[]',()=>JSON.stringify(alt)).replace(/const SIZES=.*\/\*SIZES\*\//,'const SIZES='+JSON.stringify(sizes)+';'));

// Bilder verkleinern und in eine Datei packen (keine Einzelabrufe, keine Umlaute in Dateinamen)
const pictures={};
await Promise.all(fs.readdirSync(r('images')).filter(f=>/\.jpe?g$/i.test(f)).map(async f=>{pictures['images/'+f]=(await sharp(r('images/'+f)).rotate().resize({width:560,withoutEnlargement:true}).jpeg({quality:70,mozjpeg:true}).toBuffer()).toString('base64')}));
write('images.js','window.nebuImages={};\nfor(const [name,data] of Object.entries('+JSON.stringify(pictures,null,0).replace(/","/g,'",\n"')+'))nebuImages[name]=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"image/jpeg"}));\n');
fs.copyFileSync(r('nebu-logo-web.png'),path.join(OUT,'nebu-logo-web.png'));
write('nebu-logo.png',await sharp(r('nebu-logo.png')).resize({width:480}).png({palette:true}).toBuffer());
const size=d=>fs.readdirSync(d,{withFileTypes:true}).reduce((s,e)=>s+(e.isDirectory()?size(path.join(d,e.name)):fs.statSync(path.join(d,e.name)).size),0);
console.log('Vorschau → dist-preview/ ('+(size(OUT)/1e6).toFixed(1)+' MB)');
