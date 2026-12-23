// Erzeugt eine einzelne HTML-Datei mit erfundenen Testbons für die Druckerabnahme am Restaurant-PC.
// Benutzt dieselbe Bonvorlage wie NEBU Control. Keine Netzverbindung, keine echten Bestellungen.
//   node tools/testbon.mjs ZIEL.html
import {readFileSync,writeFileSync} from 'node:fs';
const quelle=readFileSync(new URL('../push-test/index.html',import.meta.url),'utf8');
const teil=(von,bis)=>{const i=quelle.indexOf(von),j=quelle.indexOf(bis,i);if(i<0||j<0||quelle.indexOf(von,i+1)>=0)throw Error('Vorlage nicht eindeutig: '+von);return quelle.slice(i,j)};
const vorlage=teil('function kitchenTicketHtml(','async function printKitchenTicket(');
const code=[vorlage,teil('function escapeHtml(','function updateCountdownNode('),
 "const uhrzeitVon=v=>new Date(v).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+' Uhr',abholzeit=o=>uhrzeitVon(o.deliveryDueAt);"].join('\n');
const artikel=[[2,'Maguro Maki'],[1,'Nebu Spezial Box'],[1,'Miso Shiru (vegan)']].map(([qty,name])=>({qty,name}));
const viele=[...artikel,...['Sake Nigiri','Ebi Tempura Roll mit Süßkartoffel und Gurke','Edamame','Avocado Maki','Kappa Maki','Tamago Nigiri','Wakame Salat','Grüner Tee','Süßsauer-Soße'].map((name,i)=>({qty:i%3+1,name}))];
const bons=[
 {titel:'1. Kurzer Bon (Abholung)',o:{id:'TEST01',fulfillment:'pickup',customer:'Anna Test',items:artikel,notes:'ohne Wasabi',eta:30}},
 {titel:'2. Langer Bon mit Umlauten und langer Notiz (Lieferung)',o:{id:'TEST02',fulfillment:'delivery',customer:'Jörg Größe-Müller',items:viele,notizLang:true,eta:60,
  notes:'Bitte ohne Wasabi und ohne Ingwer.\nSojasauce extra einpacken.\nÄÖÜ äöü ß € & < > prüfen.\nStäbchen für vier Personen.\nBitte die Suppe getrennt einpacken, damit sie auf dem Weg nicht ausläuft.\nLETZTE ZEILE – muss vollständig lesbar sein.'}},
 {titel:'3. Nachdruck von Bon 1',nachdruck:true,o:{id:'TEST01',fulfillment:'pickup',customer:'Anna Test',items:artikel,notes:'ohne Wasabi',eta:30}}];
writeFileSync(process.argv[2]||'NEBU-Testbon.html',`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEBU Testbon</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px 16px;color:#111;background:#fff}button{display:block;width:100%;min-height:52px;margin:12px 0;font:600 17px system-ui,sans-serif;background:#f6c700;border:0;border-radius:10px}strong{display:block;border:3px solid #111;padding:12px}</style></head><body>
<h1>NEBU Testbon</h1><strong>Erst drucken, wenn der Inhaber den Druckversuch freigegeben hat und an der Kasse gerade nichts gedruckt wird.</strong>
<p>Jeder Knopf öffnet das Druckfenster von Windows. Erst dort wird gedruckt. „Abbrechen“ druckt nichts.</p><div id="knoepfe"></div>
<script>
${code}
const bons=${JSON.stringify(bons).replace(/</g,'\\u003c')};
for(const b of bons){const k=document.createElement('button');k.textContent=b.titel;k.onclick=()=>{
 const jetzt=Date.now(),o={...b.o,createdAt:new Date(jetzt-6e5).toISOString(),acceptedAt:new Date(jetzt).toISOString(),deliveryDueAt:new Date(jetzt+b.o.eta*6e4).toISOString()};if(o.fulfillment==='delivery')o.fertigAb=new Date(jetzt+(b.o.eta-15)*6e4).toISOString();
 const f=window.open('','_blank','width=420,height=760');if(!f){alert('Bitte Pop-ups für diese Datei erlauben.');return}
 f.document.write(kitchenTicketHtml(o,!!b.nachdruck));f.document.close();f.document.getElementById('drucken').onclick=()=>f.print();f.document.getElementById('zurueck').onclick=()=>f.close();f.focus();setTimeout(()=>f.print(),300)};
 document.getElementById('knoepfe').append(k)}
</script></body></html>`);
