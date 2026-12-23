// Erzeugt eine einzelne HTML-Datei mit genau einem erfundenen Testbon für die Druckerabnahme am Restaurant-PC.
// Benutzt dieselbe Bonvorlage wie NEBU Control. Keine Netzverbindung, keine echten Bestellungen.
//   node tools/testbon.mjs ZIEL.html
import {readFileSync,writeFileSync} from 'node:fs';
const quelle=readFileSync(new URL('../push-test/index.html',import.meta.url),'utf8');
const teil=(von,bis)=>{const i=quelle.indexOf(von),j=quelle.indexOf(bis,i);if(i<0||j<0||quelle.indexOf(von,i+1)>=0)throw Error('Vorlage nicht eindeutig: '+von);return quelle.slice(i,j)};
const vorlage=teil('function kurzNr(','async function printKitchenTicket(');
const code=[vorlage,teil('function escapeHtml(','function updateCountdownNode('),
 "const uhrzeitVon=v=>new Date(v).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr',abholzeit=o=>uhrzeitVon(o.deliveryDueAt);"].join('\n');
// Ein einziger Bon, der alles Wichtige zeigt: kurze Nummer, große Zeit, Umlaute, Sonderzeichen, langer Name, Sonderwunsch, letzte Zeile.
const bon={id:'TEST01',nr:1,fulfillment:'pickup',customer:'Jörg Größe-Müller',eta:30,notes:'Ohne Wasabi, Soße extra.\nÄÖÜ äöü ß € & < >\nLETZTE ZEILE',
 items:[[2,'Maguro Maki'],[1,'Ebi Tempura Roll mit Süßkartoffel und Gurke'],[1,'Miso Shiru (vegan)']].map(([qty,name])=>({qty,name}))};
writeFileSync(process.argv[2]||'NEBU-Testbon.html',`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEBU Testbon</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px 16px;color:#111;background:#fff}button{display:block;width:100%;min-height:52px;margin:12px 0;font:600 17px system-ui,sans-serif;background:#f6c700;border:0;border-radius:10px}button:disabled{background:#ddd;color:#555}strong{display:block;border:3px solid #111;padding:12px}</style></head><body>
<h1>NEBU Testbon</h1><strong>Erst drucken, wenn der Inhaber den Druckversuch freigegeben hat und an der Kasse gerade nichts gedruckt wird.</strong>
<p>Der Knopf öffnet das Druckfenster von Windows, erst dort wird gedruckt. „Abbrechen“ druckt nichts. Bitte genau einmal drucken.</p><button type="button" id="knopf">Testbon öffnen</button>
<script>
${code}
const bon=${JSON.stringify(bon).replace(/</g,'\\u003c')},knopf=document.getElementById('knopf');
knopf.onclick=()=>{
 const f=window.open('','_blank','width=420,height=760');if(!f){alert('Bitte Pop-ups für diese Datei erlauben.');return}
 knopf.disabled=true;knopf.textContent='Testbon wurde geöffnet';
 const jetzt=Date.now(),o={...bon,createdAt:new Date(jetzt-6e5).toISOString(),acceptedAt:new Date(jetzt).toISOString(),deliveryDueAt:new Date(jetzt+bon.eta*6e4).toISOString()};
 f.document.write(kitchenTicketHtml(o,false));f.document.close();f.document.getElementById('drucken').onclick=()=>f.print();f.document.getElementById('zurueck').onclick=()=>f.close();f.focus();setTimeout(()=>f.print(),300)};
</script></body></html>`);
