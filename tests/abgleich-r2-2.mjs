// Vergleicht ein anderes Regelwerk (z. B. das Originalpaket R2.2) mit netlify/lib/lieferregeln.mjs.
// Aufruf: node tests/abgleich-r2-2.mjs <Datei .mjs, .js oder .html>
// Ohne Netz, Datenbank oder Installation (ab Node 20). Die angegebene Datei wird ausgeführt: nur eigene Dateien verwenden.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as eingebaut from '../netlify/lib/lieferregeln.mjs';

const datei=process.argv[2];
if(!datei){console.error('Bitte die Originaldatei angeben: node tests/abgleich-r2-2.mjs <Datei>');process.exit(2)}
let code=fs.readFileSync(datei,'utf8');
if(/\.html?$/i.test(datei)){ // Vorschauseite: nur der Regelteil, ohne Oberfläche
 const a=code.indexOf('// NEBU Sushi – Lieferregeln'),b=code.indexOf('\n{\nconst $ =',a);
 if(a<0||b<0){console.error('In der HTML-Datei wurde kein Regelteil gefunden.');process.exit(2)}
 code=code.slice(a,b);
}
const NAMEN=['STANDARD','TEXT','berechneTouren','pruefeLieferung'];
if(!/^\s*export\b/m.test(code))code+='\nexport {'+NAMEN.filter(n=>new RegExp('(const|let|function)\\s+'+n+'\\b').test(code)).join(',')+'};\n';
const ordner=fs.mkdtempSync(path.join(os.tmpdir(),'r2-2-')),kopie=path.join(ordner,'original.mjs');
fs.writeFileSync(kopie,code);
let original;try{original=await import(pathToFileURL(kopie))}finally{fs.rmSync(ordner,{recursive:true})}
const fehlt=NAMEN.filter(n=>original[n]===undefined);
if(fehlt.length){console.error('Im Original nicht gefunden: '+fehlt.join(', ')+'. Bitte Namen im Issue nennen.');process.exit(2)}

let abweichungen=0;
const text=v=>JSON.stringify(v,(k,x)=>typeof x==='number'&&!Number.isFinite(x)?String(x):x);
const vergleiche=(name,a,b)=>{if(text(a)===text(b))return true;if(++abweichungen<=12)console.log('ABWEICHUNG '+name+'\n  Original:  '+text(a)?.slice(0,400)+'\n  eingebaut: '+text(b)?.slice(0,400));return false};

// 1. Grundwerte und Texte
for(const n of ['STANDARD','TEXT'])for(const k of new Set([...Object.keys(original[n]),...Object.keys(eingebaut[n])]))vergleiche(n+'.'+k,original[n][k],eingebaut[n][k]);

// 2. Gleiche Eingaben, gleiche Ergebnisse: feste Zufallsfolge, dadurch überall wiederholbar
let z=20261223;const zufall=()=>{z=(z*1103515245+12345)%2147483648;return z/2147483648},aus=l=>l[Math.floor(zufall()*l.length)],zahl=(a,b)=>a+Math.floor(zufall()*(b-a+1));
const MIN=60000,codes={};
for(let i=0;i<4000;i++){
 const tag=aus(['2026-12-23T00:00:00+01:00','2026-07-15T00:00:00+02:00']),jetzt=Date.parse(tag)+zahl(950,1240)*MIN,rueck=()=>zufall()<.15?undefined:zahl(2,14);
 const touren=[];if(zufall()<.3)touren.push({id:'weg',status:'unterwegs',rueckkehr:jetzt+zahl(-15,30)*MIN});
 for(let t=0,n=zahl(0,3);t<n;t++)touren.push({id:'t'+t,status:'wartet',stopps:Array.from({length:zahl(1,2)},(_,s)=>({id:'b'+t+s,fertigAb:jetzt+zahl(-10,40)*MIN,fahrzeitMin:zahl(2,14),rueckfahrtMin:rueck(),zugesagtBis:jetzt+zahl(20,110)*MIN}))});
 const eingabe={id:'neu',jetzt,warenwertCent:aus([0,2500,2999,3000,3999,4000,6500]),zahlart:aus(['bar','bar','bar','paypal_qr','paypal_qr','karte']),
  adresse:aus([...Array(8).fill({geprueft:true,strasse:'Nordstraße 12',stadtteil:'Pempelfort'}),{geprueft:true,strasse:'Bolkerstr. 5',stadtteil:'Stadtmitte'},{geprueft:true,strasse:'Rheinuferpromenade',stadtteil:'Unterbilk'},{geprueft:true,strasse:'Ratinger Straße 9',stadtteil:'Altstadt'},{geprueft:false,strasse:'Nordstraße 12',stadtteil:'Pempelfort'},{geprueft:true,strasse:'Nordstraße 12',stadtteil:''}]),
  strecke:{art:zufall()<.05?'luftlinie':'strasse',meter:aus([900,1500,1501,2400,3000,3001]),fahrzeitMin:zahl(2,14),rueckfahrtMin:rueck()},
  zubereitungMin:zahl(10,50),fahrer:{imDienst:zufall()>.05},touren,...(zufall()<.4?{zugesagtBis:jetzt+zahl(20,120)*MIN}:{})};
 const regeln={modus:aus(['betrieb','betrieb','vorschau']),lieferungAktiv:zufall()>.04,abholungAktiv:zufall()>.2,geschlossen:zufall()<.03,maxBestellungenProTour:aus([1,2,2]),mindestbestellwertCent:aus([3000,4000,3000,null]),liefergebuehrCent:aus([200,350,0,null])};
 const lauf=m=>{try{return m.pruefeLieferung(structuredClone(eingabe),{...m.STANDARD,...regeln})}catch(e){return {fehler:e.message}}};
 const a=lauf(original),b=lauf(eingebaut);codes[b.code]=(codes[b.code]||0)+1;vergleiche('Fall '+i,a,b);
}
console.log('4000 Fälle geprüft. Verteilung: '+Object.entries(codes).sort((a,b)=>b[1]-a[1]).map(([k,n])=>k+' '+n).join(', '));
console.log(abweichungen?abweichungen+' Abweichungen. Bitte die Ausgabe ins Issue kopieren.':'Keine Abweichung: Grundwerte, Texte und Ergebnisse stimmen überein.');
process.exit(abweichungen?1:0);
