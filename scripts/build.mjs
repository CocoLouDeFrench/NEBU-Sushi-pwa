// Baut die zu veröffentlichende Seite nach dist/ – je nach Umgebung (NEBU_ENV=live|test).
//  live: Shop (wie bisher) unter /, Online-Bestellung als Zusatz, Bestellstatus /bestellung.html, NEBU Control unter /control/.
//        Testseiten werden NICHT veröffentlicht.
//  test: NEBU Control unter / (wie bisher), Kunden-Testseite, Shop-Vorschau /shop.html (Bilder vom Live-Shop).
import fs from 'node:fs';
import path from 'node:path';
import {ladeBetreiber,offeneAngaben,impressum,datenschutz,fusszeile} from './rechtstexte.mjs';
import {ladeAllergene,offeneGerichte,speisen,allergeneScript,allergeneSeite} from './allergene.mjs';
import {karteFuerBuild,kuerzeShop} from './teilkarte.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const OUT=path.join(ROOT,'dist');
const ENV=process.env.NEBU_ENV==='live'?'live':'test';
// Wie config.frei() in netlify/lib/core.mjs: live ohne Freigabe nur Selbstabholung.
const LIEFERUNG=ENV==='test'||(process.env.NEBU_FREIGABEN||'').split(',').some(x=>x.trim()==='lieferung');
const r=p=>path.join(ROOT,p);
const copy=(from,to)=>{if(!fs.existsSync(r(from)))return false;fs.mkdirSync(path.dirname(path.join(OUT,to)),{recursive:true});fs.cpSync(r(from),path.join(OUT,to),{recursive:true});return true};
const write=(to,content)=>{fs.mkdirSync(path.dirname(path.join(OUT,to)),{recursive:true});fs.writeFileSync(path.join(OUT,to),content)};
const betreiber=ladeBetreiber(),allergene=ladeAllergene(),ohne=offeneGerichte(allergene).length;
// Kleine Karte (NEBU_TEILKARTE=geprueft): Der Shop enthält nur vollständig Geprüftes, deshalb dürfen die übrigen Artikel offen sein.
// Vom Inhaber freigegeben am 24.12.2026. Alle anderen Pflichtangaben gelten unverändert, ohne diese Einstellung auch alle Artikel.
const karte=karteFuerBuild(process.env.NEBU_TEILKARTE,allergene);
const offen=[...offeneAngaben(betreiber),...(ohne&&!karte?.length?['Allergene und Zusatzstoffe: '+ohne+' von '+speisen.length+' Artikeln (shop-addon/allergene.json)']:[])];
// Schutz: Live geht erst, wenn alle Pflichtangaben bestätigt sind. NEBU_ENTWURF=1 nur für lokale Prüfungen.
if(ENV==='live'&&offen.length&&process.env.NEBU_ENTWURF!=='1'){console.error('Live-Build gestoppt. Noch offen (shop-addon/betreiber.json):\n- '+offen.join('\n- '));process.exit(1)}
fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(OUT);
// Zugangsschutz: nur die Testseite. Ohne ausreichend langen Zugangscode bricht der Build auf Netlify ab, die alte Fassung bleibt stehen.
const EDGE=path.join(ROOT,'dist-edge');fs.rmSync(EDGE,{recursive:true,force:true});fs.mkdirSync(EDGE);
if(ENV==='test'){
 if(process.env.NETLIFY==='true'&&(process.env.NEBU_TEST_ZUGANG||'').length<16){console.error('Test-Build gestoppt: NEBU_TEST_ZUGANG fehlt oder ist kürzer als 16 Zeichen.');process.exit(1)}
 fs.writeFileSync(path.join(EDGE,'zugang.js'),"import {schranke} from '../netlify/lib/zugang.mjs';\nexport default req=>schranke(req);\nexport const config={path:'/*'};\n");
}

const ADDON='<script src="/allergene.js" defer></script><script src="/nebu-online.js" defer></script>';
function shopHtml({imageBase=''}={}){
 let html=kuerzeShop(fs.readFileSync(r('index.html'),'utf8'),karte);
 if(!html.includes('</body>'))throw Error('index.html ohne </body>');
 if(imageBase)html=html.replace(/(["'(])images\//g,'$1'+imageBase+'images/');
 return html.replace('</body>',()=>fusszeile(betreiber)+'\n'+ADDON+'\n</body>');
}
const CSP_BASE="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; upgrade-insecure-requests";
const headers=(img)=>`/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: ${CSP_BASE}; img-src ${img}
/control/*
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
/bestellung.html
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
/print-agent/*
  X-Robots-Tag: noindex, nofollow
`;

write('impressum.html',impressum(betreiber));write('datenschutz.html',datenschutz(betreiber,{lieferung:LIEFERUNG}));write('allergene.html',allergeneSeite(betreiber,allergene,karte));write('allergene.js',allergeneScript(allergene));
if(ENV==='live'){
 write('index.html',shopHtml());
 for(const f of ['images','nebu-logo.png','nebu-logo-web.png','robots.txt','sitemap.xml'])copy(f,f); // nebu-logo.png bleibt für fremde Verweise erreichbar
 copy('shop-addon/nebu-online.js','nebu-online.js');copy('shop-addon/bestellung.html','bestellung.html');
 copy('push-test/shop-product-map.json','shop-product-map.json');
 for(const f of ['index.html','manifest.webmanifest','sw.js','icon.svg','icon-180.png','icon-192.png','icon-512.png'])copy('push-test/'+f,'control/'+f);
 // NEBU Control live: Testhinweise anpassen
 // NEBU_ENV steht fest, daher sind Testbereiche schon vor der ersten Serverantwort ausgeblendet.
 const live=(file,...pairs)=>{let s=fs.readFileSync(path.join(OUT,file),'utf8');for(const [a,b] of pairs){if(!s.includes(a))throw Error(file+': Text für Live nicht gefunden: '+a);s=s.replace(a,()=>b)}write(file,s)};
 live('control/index.html',['Bestellcenter · Testumgebung','Bestellcenter'],['Isolierter iPhone-Test · keine echten Bestellungen','Geräte-Einstellungen'],['<title>NEBU Control (Test)</title>','<title>NEBU Control</title>'],['<body>','<body data-env="live">']);
 live('control/manifest.webmanifest',['"NEBU Control (Test)"','"NEBU Control"'],['"NEBU Test"','"NEBU"']);
 write('_headers',headers("'self' data:"));
}else{
 for(const f of fs.readdirSync(r('push-test')))if(f!=='_headers')copy('push-test/'+f,f);
 write('shop.html',shopHtml({imageBase:'https://shop.nebusushi.com/'}));copy('nebu-logo-web.png','nebu-logo-web.png');
 copy('shop-addon/nebu-online.js','nebu-online.js');copy('shop-addon/bestellung.html','bestellung.html');
 write('_headers',headers("'self' data: https://shop.nebusushi.com")+'/*\n  X-Robots-Tag: noindex, nofollow\n');
}
// Druckdienst-Paket bleibt bewusst nicht öffentlich: es wird als ZIP direkt an den Restaurant-PC gegeben.
console.log('NEBU build ('+ENV+(LIEFERUNG?'':', nur Selbstabholung')+(karte?', kleine Karte: '+karte.length+' Artikel':'')+') → dist/: '+fs.readdirSync(OUT).join(', '));
