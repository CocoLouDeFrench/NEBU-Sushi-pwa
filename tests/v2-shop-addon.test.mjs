// Shop-Erweiterung im simulierten Browser (jsdom) + Build-Prüfung. Benötigt: npm i --no-save jsdom@24
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import {ladeBetreiber} from '../scripts/rechtstexte.mjs';
import {ladeAllergene,allergeneScript,allergeneSeite,BEILAGEN} from '../scripts/allergene.mjs';
import {kuerzeShop} from '../scripts/teilkarte.mjs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
let JSDOM;try{({JSDOM}=await import('jsdom'))}catch{}
const skip=!JSDOM&&'jsdom fehlt';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const build=(env,extra={})=>execFileSync(process.execPath,[path.join(ROOT,'scripts/build.mjs')],{env:{...process.env,NEBU_ENV:env,NEBU_ENTWURF:'1',...extra},encoding:'utf8'});

async function boot({config,createResponse,configFails=false,quote={eligible:true,fee:2,minimum:0,km:1,arrival:'2026-12-23T17:42:00Z'},dropFirst=false,karte=null}){
 build('test');
 const html=kuerzeShop(fs.readFileSync(path.join(ROOT,'dist/shop.html'),'utf8'),karte).replace('<script src="/nebu-online.js" defer></script>','');
 const addon=fs.readFileSync(path.join(ROOT,'dist/nebu-online.js'),'utf8');
 const map=fs.readFileSync(path.join(ROOT,'dist/shop-product-map.json'),'utf8');
 const calls=[];
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://shop.nebusushi.com/',beforeParse(w){
  w.Response=globalThis.Response;w.Element.prototype.scrollIntoView=function(){};
  w.fetch=async(url,init={})=>{url=String(url);const body=init.body?JSON.parse(init.body):null;calls.push({url,body});
   const res=(s,o)=>new w.Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
   if(url.includes('shop-api')&&body.action==='config'){if(configFails)throw new TypeError('offline');return res(200,config)}
   if(url.includes('shop-api')&&body.action==='quote')return res(200,quote);
   if(url.includes('shop-api')&&body.action==='create'&&dropFirst){dropFirst=false;throw new TypeError('network')}
   if(url.includes('shop-api')&&body.action==='create')return res(...createResponse);
   if(url.endsWith('shop-product-map.json'))return new w.Response(map,{status:200});
   if(url.includes('menu-state'))return res(200,{statusMode:'open',prepTime:'ca. 35 Minuten',soldOut:[]});
   return res(404,{});
  };
  w.TextEncoder=TextEncoder;Object.defineProperty(w,'crypto',{value:globalThis.crypto,configurable:true});
  w.confirm=m=>{calls.push({url:'CONFIRM',text:m});return true};w.alert=()=>{};w.open=(u)=>calls.push({url:'OPEN '+u});
 }});
 const w=dom.window;
 await new Promise(r=>setTimeout(r,50));
 const s=w.document.createElement('script');s.textContent=addon;w.document.body.append(s);
 await new Promise(r=>setTimeout(r,100));
 opened.push(w);return {w,d:w.document,calls};
}
const opened=[];test.after(()=>{for(const w of opened)try{w.close()}catch{}});
const addFirst=(t,n=2)=>{const btn=t.d.querySelector('.add-button');for(let i=0;i<n;i++)btn.click();t.w.renderCart()};

test('WhatsApp mode: shop unchanged (WhatsApp button stays)',{skip},async()=>{
 const t=await boot({config:{orderingMode:'whatsapp',accepting:false,disabled:[]}});
 addFirst(t);
 assert.ok(t.d.querySelector('#cartContent .whatsapp-button'));
 assert.ok(!t.d.querySelector('#nebuSubmit'));
});

test('Notfall: zurück auf WhatsApp ohne Neuladen, Warenkorb und Eingaben bleiben',{skip},async()=>{
 for(const weg of ['absenden','von selbst']){
  const config={orderingMode:'online',accepting:true,prepTime:'ca. 35 Minuten',disabled:[]},t=await boot({config,createResponse:[409,{error:'aus',orderingMode:'whatsapp'}]});
  addFirst(t);t.d.querySelector('#customerName').value='Anna';t.d.querySelector('#customerPhone').value='01701234567';
  if(weg==='absenden')t.d.querySelector('#nebuSubmit').click();else{config.orderingMode='whatsapp';t.w.openCart()}
  await new Promise(r=>setTimeout(r,150));
  assert.ok(!t.d.querySelector('#nebuSubmit'),weg);assert.match(t.d.querySelector('#cartContent .whatsapp-button').textContent,/WhatsApp/);
  assert.match(t.d.querySelector('#cartContent').textContent,/dein Warenkorb ist noch da/);assert.equal(t.d.querySelector('#customerName').value,'Anna');
  t.d.querySelector('.add-button').click();t.w.renderCart();assert.ok(t.d.querySelector('#cartContent .whatsapp-button'),'Bestellen per WhatsApp geht weiter');
 }
});
test('Hinweis zu Allergien steht über dem Feld Sonderwünsche, in beiden Bestellwegen und auf der Kundentestseite',{skip},async()=>{
 const satz='Bei Allergien oder Unverträglichkeiten kontaktiere uns bitte vor der Bestellung telefonisch unter 0157 30642210. Bitte hier keine Gesundheitsdaten eingeben.';
 const pruefe=(feld,wo)=>{const p=feld.ownerDocument.getElementById(feld.getAttribute('aria-describedby'));assert.equal(p.textContent.replace(/\s+/g,' ').trim(),satz,wo);assert.equal(p.querySelector('a').getAttribute('href'),'tel:+4915730642210',wo);assert.ok(p.compareDocumentPosition(feld)&4,wo+': steht vor dem Feld')};
 for(const orderingMode of ['online','whatsapp']){const t=await boot({config:{orderingMode,accepting:orderingMode==='online',disabled:[]}});addFirst(t);t.w.openCart();pruefe(t.d.querySelector('#orderNote'),orderingMode);assert.equal(t.d.querySelectorAll('#allergyNote').length,1)}
 pruefe(new JSDOM(fs.readFileSync(path.join(ROOT,'push-test/customer.html'),'utf8')).window.document.getElementById('notes'),'Kundentestseite');
});
test('shop opened before opening time unlocks without reload, input is kept',{skip},async()=>{
 const config={orderingMode:'online',accepting:false,reason:'Noch zu',prepTime:'ca. 35 Minuten',disabled:[]},t=await boot({config});
 addFirst(t);assert.equal(t.d.querySelector('#nebuSubmit').disabled,true);t.d.querySelector('#customerName').value='Anna';
 config.accepting=true;t.w.openCart();await new Promise(r=>setTimeout(r,100));
 assert.equal(t.d.querySelector('#nebuSubmit').disabled,false);assert.equal(t.d.querySelector('#customerName').value,'Anna');
 t.d.querySelector('#orderNote').value='ohne Wasabi';addFirst(t,1);t.w.openCart();
 assert.equal(t.d.querySelector('#orderNote').value,'ohne Wasabi');assert.equal(t.d.querySelector('#customerName').value,'Anna');
 t.d.querySelector('#orderNote').value='';t.w.renderCart();assert.equal(t.d.querySelector('#orderNote').value,'','gelöscht bleibt gelöscht');
});

test('legal pages: linked from shop and status page, gaps are marked, live build stops while anything is open',()=>{
 build('test');const read=f=>fs.readFileSync(path.join(ROOT,'dist',f),'utf8');
 for(const f of ['shop.html','bestellung.html'])for(const l of ['/impressum.html','/datenschutz.html',...(f==='shop.html'?['/allergene.html']:[]),'tel:+4915730642210'])assert.ok(read(f).includes('href="'+l+'"'),f+' '+l);
 const felder=ladeBetreiber(null,{}),offen=Object.values(felder).some(x=>!['ok','entfaellt'].includes(x.status));
 assert.equal(/<mark>/.test(read('impressum.html')+read('datenschutz.html')),offen);
 assert.equal(felder.inhaber.wert,'','Name des Inhabers steht nicht im öffentlichen Repository');
 build('test',{NEBU_INHABER:' Erika <Muster> '});assert.match(read('impressum.html'),/<p>Erika &lt;Muster&gt;<br>NEBU Sushi &amp; More \(Einzelunternehmen\)<br>/);assert.match(read('datenschutz.html'),/<p>Erika &lt;Muster&gt;, NEBU Sushi &amp; More,/);
 assert.doesNotMatch(read('impressum.html'),/Handelsregister|Register:/,'ohne Eintrag entfällt die Angabe');assert.match(read('impressum.html'),/nicht an Streitbeilegungsverfahren[^<]*<\/p>/);
 assert.equal(felder.ustId.wert,'','Umsatzsteuer-ID kommt aus der privaten Konfiguration');
 for(const [id,ok] of [['DE136695976',true],['de 136 695 976',true],['DE136695967',false],['136695976',false]]){const u=ladeBetreiber(null,{NEBU_UST_ID:id}).ustId;assert.deepEqual([u.status,u.wert],ok?['ok','DE136695976']:['fehlt',''],id)}
 if(offen)assert.throws(()=>build('live',{NEBU_ENTWURF:''}),/Live-Build gestoppt/);else assert.doesNotThrow(()=>build('live',{NEBU_ENTWURF:''}));
});

const bowl=(t,name)=>[...t.d.querySelectorAll('.product-card')].find(c=>c.querySelector('.product-name').textContent.trim()===name).querySelector('.add-button');
const waehle=(t,name,sauce)=>{bowl(t,name).click();const r=[...t.d.querySelectorAll('#sauceChoice input')].find(i=>i.value===sauce);r.checked=true;r.dispatchEvent(new t.w.Event('change',{bubbles:true}));t.d.querySelector('.modal-add').click()};
test('Scharf: eigenes Chili-Symbol einheitlich auf Karte, im Fenster, bei Sorten, Saucen und im Warenkorb; Bestelltexte bleiben',{skip},async()=>{
 const t=await boot({config:{orderingMode:'whatsapp',disabled:[]}}),chili=e=>e.querySelectorAll('svg.chili').length,name=e=>e.textContent.replace(/\s+/g,' ').trim();
 const menu=t.w.eval('menu'),artikel=[...menu].flatMap(s=>s.items.map(i=>({...i,category:s.category}))),scharf=artikel.filter(i=>i.scharf).map(i=>i.name);
 assert.deepEqual(scharf,['Kimchi','Grill Salmon Bowl (scharf)','Sake Tatar Maki (scharf)','Maguro Tatar Maki (scharf)','Sake Tatar Gunkan (scharf)','Tekka Tatar Gunkan (scharf)','Ebi Roll (scharf)','Hot Spicy Salmon (scharf)','Hot Spicy Tuna (scharf)','Red Dragon','Rainbow','Salmon on Fire','Spicy Mayonnaise']);
 for(const i of artikel.filter(i=>!/^Mix/.test(i.category)))assert.equal(/scharf|sriracha|pikant|chili/i.test(i.name+i.description),Boolean(i.scharf),i.name+': Text und Kennzeichen passen zusammen');
 const karten=[...t.d.querySelectorAll('.product-card')];assert.deepEqual(karten.filter(c=>chili(c)).map(c=>name(c.querySelector('.product-name'))),scharf.map(n=>n.replace(' (scharf)','')));
 for(const c of karten.filter(c=>chili(c))){assert.equal(chili(c),1);assert.equal(c.querySelector('.product-name svg.chili').getAttribute('aria-label'),'scharf')}
 for(const i of artikel){t.w.openProductModal(i.category,i.name);const m=t.d.querySelector('#productModal');assert.equal(m.querySelectorAll('.modal-scharf').length,i.scharf?1:0,i.name);
  assert.equal(chili(m.querySelector('.modal-description')),{'Tuna Box':1,'Nebu Spezial Box':5,'Nigiri Box':2}[i.name]||0,i.name);assert.doesNotMatch(m.textContent,/\(scharf\)/);
  if(i.saucen)assert.deepEqual([...m.querySelectorAll('#sauceChoice label')].filter(chili).map(name),['Spicy Mayonnaise'])}
 t.w.closeProductModal();t.w.renderMenu('scharf');assert.equal(t.d.querySelectorAll('.product-card .product-name svg.chili').length,13,'Suche findet alle');t.w.renderMenu('');
 bowl(t,'Hot Spicy Salmon').click();bowl(t,'Edamame').click();waehle(t,'Sake Bowl','Spicy Mayonnaise');t.w.openCart();
 assert.deepEqual([...t.d.querySelectorAll('.cart-row-name')].map(e=>[name(e),chili(e)]),[['1× Hot Spicy Salmon',1],['1× Edamame',0],['1× Sake Bowl · Sauce: Spicy Mayonnaise',1]]);
 t.d.querySelector('#customerName').value='Anna';t.d.querySelector('#customerPhone').value='01701234567';t.d.querySelector('#cartContent .whatsapp-button').click();await new Promise(r=>setTimeout(r,20));
 const text=decodeURIComponent(t.calls.find(c=>c.url.startsWith('OPEN')).url);assert.match(text,/1× Hot Spicy Salmon \(scharf\) – 12,80/);assert.doesNotMatch(text,/svg/);
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');assert.match(html,/--japanrot:#d83a32/);assert.doesNotMatch(html,/\u{1F336}/u,'kein Emoji');
});

test('Bowl: Sauce ist Pflicht und nie vorausgewählt; Varianten bleiben getrennt, online und per WhatsApp',{skip},async()=>{
 const config={orderingMode:'online',accepting:true,prepTime:'ca. 35 Minuten',disabled:['p070'],delivery:false},t=await boot({config,createResponse:[201,{order:{id:'N1'},token:'t'}]});
 bowl(t,'Sake Bowl').click();const radios=[...t.d.querySelectorAll('#sauceChoice input')];
 assert.deepEqual(radios.map(r=>r.value),['Sesamsauce','Spicy Mayonnaise','Wasabi Citrus','Teriyaki Sauce','Japanische Mayonnaise','Sojasauce']);
 assert.equal(radios.some(r=>r.checked),false,'keine Vorauswahl');assert.deepEqual(radios.filter(r=>r.disabled).map(r=>r.value),['Wasabi Citrus'],'ausverkauft laut NEBU Control');
 t.d.querySelector('.modal-add').click();assert.match(t.d.querySelector('#sauceHint').textContent,/wähle zuerst eine Sauce/);assert.equal(t.w.getCartQuantity(),0);
 radios[0].checked=true;radios[0].dispatchEvent(new t.w.Event('change',{bubbles:true}));assert.equal(t.d.querySelector('#sauceHint').textContent,'','Hinweis verschwindet nach der Auswahl');
 assert.ok(t.d.querySelector('#productModalOverlay').classList.contains('open'));t.w.closeProductModal();
 waehle(t,'Sake Bowl','Sesamsauce');waehle(t,'Sake Bowl','Sesamsauce');waehle(t,'Sake Bowl','Sojasauce');waehle(t,'Yasai Bowl','Teriyaki Sauce');
 bowl(t,'Sake Bowl').click();assert.equal(t.d.querySelector('#sauceChoice input:checked'),null,'auch beim nächsten Mal keine Vorauswahl');t.w.closeProductModal();
 bowl(t,'Grill Salmon Bowl').click();assert.equal(t.d.querySelector('#productModalOverlay').classList.contains('open'),false,'Grill Salmon Bowl geht wie bisher direkt in den Warenkorb');
 t.w.openCart();assert.deepEqual([...t.d.querySelectorAll('.cart-row-name')].map(n=>n.textContent.replace(/\s+/g,' ').trim()),['2× Sake Bowl · Sauce: Sesamsauce','1× Sake Bowl · Sauce: Sojasauce','1× Yasai Bowl · Sauce: Teriyaki Sauce','1× Grill Salmon Bowl']);
 t.w.changeQuantity('Bowls||Sake Bowl||Sojasauce',1);assert.equal(t.w.eval('cart')['Bowls||Sake Bowl||Sesamsauce'].quantity,2);
 t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';
 t.d.querySelector('#nebuSubmit').click();await new Promise(r=>setTimeout(r,50));
 assert.deepEqual(t.calls.find(c=>c.body?.action==='create').body.cart,[{id:'p008',qty:2,sauce:'p065'},{id:'p008',qty:2,sauce:'p072'},{id:'p009',qty:1,sauce:'p071'},{id:'p010',qty:1}]);
 const w=await boot({config:{orderingMode:'whatsapp'}});waehle(w,'Yasai Bowl','Wasabi Citrus');waehle(w,'Yasai Bowl','Japanische Mayonnaise');w.w.openCart();
 w.d.getElementById('customerName').value='Anna';w.d.getElementById('customerPhone').value='0211 1234567';w.d.getElementById('pickupMode').value='later';w.d.getElementById('pickupTimeLater').value='2027-01-05T18:00';w.w.sendWhatsAppOrder();
 const text=decodeURIComponent(w.calls.find(c=>c.url.startsWith('OPEN')).url);assert.match(text,/1× Yasai Bowl · Sauce: Wasabi Citrus – 12,00/);assert.match(text,/1× Yasai Bowl · Sauce: Japanische Mayonnaise – 12,00/);
});
test('Ausverkauft in NEBU Control: Karte und Saucen zeigen es sofort, auch nach dem Nachladen der Shop-Liste',{skip},async()=>{
 const config={orderingMode:'online',accepting:true,disabled:['p001','p065']},t=await boot({config}),da=n=>t.w.eval(`findProduct(${JSON.stringify(n[0])},${JSON.stringify(n[1])}).available`);
 const miso=['Vorspeisen','Miso Shiru (vegan)'],sesam=['Extras','Sesamsauce'];assert.deepEqual([da(miso),da(sesam)],[false,false]);
 t.w.applyMenuState({statusMode:'open',soldOut:[]});assert.deepEqual([da(miso),da(sesam)],[false,false]);
 bowl(t,'Yasai Bowl').click();const r=t.d.querySelector('#sauceChoice input[value="Sesamsauce"]');assert.equal(r.disabled,true);assert.match(r.parentElement.textContent,/ausverkauft/);t.w.closeProductModal();
 config.disabled=['p065'];t.w.openCart();await new Promise(r=>setTimeout(r,60));assert.deepEqual([da(miso),da(sesam)],[true,false]);
});

test('Kleine Karte: nur diese Artikel sind da; alte Warenkörbe gehen weder online noch per WhatsApp hinaus',{skip},async()=>{
 const karte=['p017','p008','p067'],alt=(t,key,name)=>t.w.eval(`cart[${JSON.stringify(key)}]={name:${JSON.stringify(name)},price:5,quantity:1};renderCart()`);
 for(const orderingMode of ['online','whatsapp']){
  const t=await boot({config:{orderingMode,accepting:true,delivery:false,disabled:[]},createResponse:[201,{order:{id:'N1'},token:'t'}],karte}),meldungen=[];t.w.alert=m=>meldungen.push(m);
  assert.deepEqual([...t.d.querySelectorAll('.product-name')].map(n=>n.textContent.trim()),['Sake Bowl','Maguro Maki','Spicy Mayonnaise'],orderingMode);assert.equal(t.d.querySelectorAll('#categoryNav button').length,3);
  t.w.applyMenuState({statusMode:'open',soldOut:[]});assert.equal(t.d.querySelectorAll('.product-name').length,3,'Nachladen bringt nichts zurück');
  bowl(t,'Sake Bowl').click();assert.deepEqual([...t.d.querySelectorAll('#sauceChoice input')].map(i=>i.value),['Spicy Mayonnaise']);t.w.closeProductModal();
  waehle(t,'Sake Bowl','Spicy Mayonnaise');alt(t,'Bowls||Sake Bowl||Sesamsauce','Sake Bowl · Sauce: Sesamsauce');alt(t,'Vorspeisen||Edamame','Edamame');t.w.openCart();
  assert.equal(t.d.querySelectorAll('.cart-row-blocked').length,2);
  t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';
  const senden=async()=>{if(orderingMode==='online'){t.d.querySelector('#nebuSubmit').click();await new Promise(r=>setTimeout(r,50));return t.d.querySelector('#nebuMsg')?.textContent}
   t.d.getElementById('pickupMode').value='later';t.d.getElementById('pickupTimeLater').value='2027-01-05T18:00';t.w.sendWhatsAppOrder();return meldungen.at(-1)};
  const raus=()=>t.calls.filter(c=>c.body?.action==='create'||c.url.startsWith('OPEN'));
  assert.equal(await senden(),'Zurzeit nicht bestellbar: Sake Bowl · Sauce: Sesamsauce, Edamame. Bitte aus dem Warenkorb entfernen.');assert.equal(raus().length,0,orderingMode);assert.equal(t.d.getElementById('customerName').value,'Anna');
  t.w.changeQuantity('Bowls||Sake Bowl||Sesamsauce',-1);t.w.changeQuantity('Vorspeisen||Edamame',-1);t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';
  await senden();assert.equal(raus().length,1,orderingMode+': danach geht die Bestellung hinaus');
 }
});
test('Admin-Bereich im Shop: Ausverkauftes außerhalb der kleinen Karte bleibt beim Speichern erhalten',{skip},async()=>{
 const t=await boot({config:{orderingMode:'whatsapp',disabled:[]},karte:['p003','p017']});t.w.openAdminPanel({statusMode:'open',prepTime:'ca. 35 Minuten',soldOut:['Vorspeisen||Edamame','Mix Box||Maki Box']});
 const felder=[...t.d.querySelectorAll('#adminItemList input')];assert.deepEqual(felder.map(f=>[f.dataset.key,f.checked]),[['Vorspeisen||Edamame',true],['Maki||Maguro Maki',false]]);
 felder[0].checked=false;felder[1].checked=true;await t.w.saveAdminChanges();assert.deepEqual(t.calls.filter(c=>c.url.includes('menu-state')).at(-1).body.soldOut,['Maki||Maguro Maki','Mix Box||Maki Box']);
});
test('Seite schon offen: neue Sperre gilt nach dem Öffnen des Warenkorbs, auch im WhatsApp-Weg und nach dem Notfall-Umschalten',{skip},async()=>{
 for(const start of ['whatsapp','online']){
  const config={orderingMode:start,accepting:true,delivery:false,disabled:[]},t=await boot({config}),meldungen=[];t.w.alert=m=>meldungen.push(m);
  t.w.eval('addProduct("Maki||Maguro Maki","Maguro Maki",6.5)');t.w.renderCart();t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';
  config.disabled=['p017'];config.orderingMode='whatsapp';t.w.openCart();await new Promise(r=>setTimeout(r,80));
  assert.ok(t.d.querySelector('.cart-row-blocked'),start);assert.ok(!t.d.querySelector('#nebuSubmit'));
  t.w.sendWhatsAppOrder();assert.match(meldungen.at(-1),/^Zurzeit nicht bestellbar: Maguro Maki\./,start);assert.ok(!t.calls.some(c=>c.url.startsWith('OPEN')));
 }
});

test('Start nur mit Selbstabholung: Shop, Datenschutz und Live-Build nennen keine Lieferung',{skip},async()=>{
 const t=await boot({config:{orderingMode:'online',accepting:true,prepTime:'ca. 35 Minuten',disabled:[],pickup:true,delivery:false}});addFirst(t);
 const text=t.d.querySelector('#cartContent').textContent+t.d.querySelector('.hero').textContent;
 assert.match(text,/Selbstabholung bei NEBU Sushi, Derendorfer Straße 9/);assert.match(text,/Deine Abholzeit bestätigen/);
 assert.equal([...t.d.querySelectorAll('#cartContent button')].some(b=>/Lieferung/.test(b.textContent)),false);
 assert.equal(t.d.querySelector('#nebuDelivery').style.display,'none');
 const lesen=()=>fs.readFileSync(path.join(ROOT,'dist/datenschutz.html'),'utf8');
 assert.match(build('live'),/nur Selbstabholung/);assert.doesNotMatch(lesen(),/Liefer|Nominatim|OSRM|Klingel|Adresse in kurzer/);
 assert.match(lesen(),/<p>Name, Telefonnummer, E-Mail und Sonderwünsche entfernen wir/);
 build('live',{NEBU_FREIGABEN:'lieferung'});assert.match(lesen(),/Nominatim/);
});

test('allergens: unchecked dishes never look allergen-free, checked data is shown in product window and overview',async()=>{
 const datei=path.join(os.tmpdir(),'nebu-allergene-'+process.pid+'.json'),lade=g=>{fs.writeFileSync(datei,JSON.stringify({gerichte:g}));return ladeAllergene(datei)};
 const d=lade({p015:{a:['A','D'],z:['1'],getreide:'Weizen',spuren:'Sesam'},p012:{a:[],z:[]}});
 assert.throws(()=>lade({p015:{a:['A'],z:[]}}),/Getreideart fehlt/);assert.throws(()=>lade({p015:{a:['Q'],z:[]}}),/Kürzel/);assert.throws(()=>lade({p999:{a:[],z:[]}}),/unbekannt/);fs.unlinkSync(datei);
 const dom=new JSDOM('<div id="productModal"></div>',{runScripts:'outside-only'});dom.window.openProductModal=(c,n)=>{dom.window.document.getElementById('productModal').innerHTML='<p class="modal-description">'+n+'</p>'};
 dom.window.eval(allergeneScript(d));const text=(c,n)=>{dom.window.openProductModal(c,n);return dom.window.document.getElementById('nebuAllergene')?.textContent||''};
 assert.equal(text('Maki','Sake Maki'),'Allergene: Glutenhaltiges Getreide (Weizen), FischZusatzstoffe: mit FarbstoffKann Spuren enthalten von: Sesam');
 assert.match(text('Sashimi','Sake Sashimi (6 Stück)'),/^Allergene: keine kennzeichnungspflichtigen/);
 assert.match(text('Maki','Kappa Maki'),/folgen.*vor der Bestellung nach/);assert.equal(text('Extras','Stäbchen'),'');
 const s=allergeneSeite(ladeBetreiber(null,{}),d);assert.match(s,/73 von 75/);
 for(const b of ['Sake Bowl','Yasai Bowl'])assert.match(s,new RegExp(b+'</strong><br>[^\\n]*Angaben ohne Sauce[^\\n]*Sesamsauce, Spicy Mayonnaise, Wasabi Citrus, Teriyaki Sauce, Japanische Mayonnaise, Sojasauce'));
 assert.equal(s.split('Angaben ohne Sauce').length,3,'Grill Salmon Bowl nicht');assert.match(s,/Kappa Maki<\/strong><br>Angaben folgen/);
});

test('Beilagen und Farbstoffhinweis: getrennt vom Gericht, nur wo die Karte Beilagen nennt',{skip},async()=>{
 const t=await boot({config:{orderingMode:'whatsapp'}}),datei=path.join(os.tmpdir(),'nebu-beilagen-'+process.pid+'.json'),lade=g=>{fs.writeFileSync(datei,JSON.stringify({gerichte:g}));try{return ladeAllergene(datei)}finally{fs.unlinkSync(datei)}};
 const h=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),i=h.indexOf('const menu = ['),mit=vm.runInNewContext(h.slice(i,h.indexOf('\n];',i)+3).replace('const menu','var menu')+';menu').filter(c=>/Wasabi, Ingwer(,| und) Sojasauce/.test(c.note||'')).map(c=>c.category);assert.deepEqual(BEILAGEN.kategorien,[...mit]);
 for(const f of [['E133'],[]])assert.throws(()=>lade({p069:{a:['J'],z:['1'],farbstoffe:f}}),/Farbstoffhinweis/);assert.throws(()=>lade({p069:{a:['J'],z:[],farbstoffe:['E102']}}),/Farbstoffhinweis/);
 const d=lade({p012:{a:['D'],z:[]},p069:{a:['J'],z:['1'],farbstoffe:['E102']}}),s=t.d.createElement('script');s.textContent=allergeneScript(d);t.d.body.append(s);
 const auf=(c,n)=>{t.w.closeProductModal();t.w.openProductModal(c,n);return [t.d.querySelector('#nebuAllergene').textContent,t.d.querySelector('#nebuAllergeneBeilagen')?.textContent]};
 const [gericht,bei]=auf('Sashimi','Sake Sashimi (6 Stück)');assert.equal(gericht,'Allergene: FischZusatzstoffe: keine kennzeichnungspflichtigen');
 assert.match(bei,/^Separat dabei: Wasabi, Ingwer und Sojasauce\. Nicht in den Angaben oben enthalten\.Ingwer, Sojasauce: Angaben.*folgen/);assert.match(bei,/Allergene Wasabi: SenfZusatzstoffe Wasabi: mit FarbstoffFarbstoffhinweis Wasabi: E102: Kann Aktivität und Aufmerksamkeit bei Kindern beeinträchtigen$/);
 assert.ok(auf('Mix Box','Nigiri Box')[1]);for(const [c,n] of [['Maki','Sake Maki'],['Nigiri','Sake Nigiri'],['Inside Out','Vegan Roll']])assert.match(auf(c,n)[1],/^Separat dabei: Wasabi, Ingwer und Sojasauce/);assert.equal(auf('Vorspeisen','Edamame')[1],undefined);assert.match(auf('Extras','Wasabi')[0],/Farbstoffhinweis: E102: Kann Aktivität/);
 const seite=allergeneSeite(ladeBetreiber(null,{}),d);assert.equal(seite.split('liegen separat bei').length,8);assert.match(seite,/Farbstoffhinweis: E102: Kann Aktivität/);
});

test('Bowl im Produktfenster: Allergene der gewählten Sauce stehen getrennt, offene Angaben bleiben offen',{skip},async()=>{
 const t=await boot({config:{orderingMode:'whatsapp'}}),datei=path.join(os.tmpdir(),'nebu-sauce-'+process.pid+'.json');
 fs.writeFileSync(datei,JSON.stringify({gerichte:{p008:{a:['D'],z:[]},p065:{a:['A','K'],z:['2'],getreide:'Weizen'}}}));const s=t.d.createElement('script');s.textContent=allergeneScript(ladeAllergene(datei));fs.unlinkSync(datei);t.d.body.append(s);
 bowl(t,'Sake Bowl').click();const oben=()=>t.d.querySelector('#nebuAllergene').textContent,sauce=()=>t.d.querySelector('#nebuAllergeneSauce').textContent;
 const wahl=n=>{const r=[...t.d.querySelectorAll('#sauceChoice input')].find(i=>i.value===n);r.checked=true;r.dispatchEvent(new t.w.Event('change',{bubbles:true}))};
 assert.match(oben(),/^Angaben für die Bowl ohne Sauce:Allergene: Fisch/);assert.match(sauce(),/nach der Auswahl/);
 wahl('Sesamsauce');assert.match(sauce(),/^Allergene Sesamsauce: Glutenhaltiges Getreide \(Weizen\), SesamZusatzstoffe Sesamsauce: mit Konservierungsstoff/);assert.match(oben(),/Allergene: Fisch/);assert.doesNotMatch(oben(),/Sesam/);
 wahl('Sojasauce');assert.match(sauce(),/^Sojasauce: Angaben zu Allergenen.*folgen/);
 t.w.closeProductModal();t.w.openProductModal('Bowls','Grill Salmon Bowl (scharf)');assert.equal(t.d.querySelector('#nebuAllergeneSauce'),null);assert.doesNotMatch(oben(),/ohne Sauce/);
});

test('live build: NEBU Control shows no test wording, status page links the shop WhatsApp number',{skip},()=>{
 build('live');const read=f=>fs.readFileSync(path.join(ROOT,'dist',f),'utf8'),d=new JSDOM(read('control/index.html')).window.document;
 assert.equal(d.title,'NEBU Control');assert.equal(d.body.dataset.env,'live');assert.deepEqual((({name,short_name})=>[name,short_name])(JSON.parse(read('control/manifest.webmanifest'))),['NEBU Control','NEBU']);
 d.querySelectorAll('script,style,.test-only,#legacydemo,#legacyremote,#logSection').forEach(n=>n.remove());
 assert.doesNotMatch(d.body.textContent,/Testbestell|Testumgebung|Live-Test|nur Test/i);assert.doesNotMatch(read('control/sw.js'),/Testbestell/);
 // NEBU Control liegt live unter /control/: Alles, was die Seite lädt, muss es dort auch geben (customer.html steht nur im ausgeblendeten Testbereich).
 const quellen=[...read('control/index.html').matchAll(/fetch\('([^']+\.json)'|(?:href|src)="([^"#]+\.\w+)"/g)].map(m=>m[1]||m[2]).filter(q=>q!=='./customer.html');assert.ok(quellen.length>3);
 for(const q of quellen){const f=new URL(q,'https://x/control/').pathname;assert.ok(fs.existsSync(path.join(ROOT,'dist',f)),f+' fehlt im Live-Build')}
 const nr=read('index.html').match(/"(49\d{9,12})"/)[1];assert.ok(read('bestellung.html').includes('https://wa.me/'+nr+'"'));
});

test('server unreachable: automatic fallback to WhatsApp',{skip},async()=>{
 const t=await boot({configFails:true});
 addFirst(t);
 assert.match(t.d.querySelector('#cartContent .whatsapp-button').textContent,/WhatsApp/);
 assert.ok(!t.d.querySelector('#nebuSubmit'));
});

test('online mode: pickup order sent with catalog IDs, cart cleared, status page opened',{skip},async()=>{
 const t=await boot({config:{orderingMode:'online',accepting:true,prepTime:'ca. 35 Minuten',disabled:[]},createResponse:[201,{order:{id:'N123ABC'},token:'tok-1'}]});
 addFirst(t,2);
 assert.ok(!t.d.querySelector('#cartContent .whatsapp-button:not(#nebuSubmit)'),'WhatsApp-Button ersetzt');
 assert.ok(!t.d.querySelector('#pickupTimeNow'),'keine Abholzeit-Auswahl (Personal legt Zeit fest)');
 const btn=t.d.querySelector('#nebuSubmit');assert.equal(btn.textContent,'Zahlungspflichtig bestellen');
 t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';t.d.getElementById('orderNote').value='ohne Wasabi';
 btn.click();await new Promise(r=>setTimeout(r,50));
 const create=t.calls.find(c=>c.body?.action==='create');
 assert.ok(create,'Bestellung gesendet');
 assert.equal(create.body.fulfillment,'pickup');assert.equal(create.body.notes,'ohne Wasabi');
 assert.deepEqual(create.body.cart,[{id:'p001',qty:2}]);
 for(const f of ['total','price','status'])assert.equal(create.body[f],undefined,'keine Preise vom Browser: '+f);
 assert.deepEqual(JSON.parse(t.w.localStorage.getItem('nebu-order')),{...JSON.parse(t.w.localStorage.getItem('nebu-order')),id:'N123ABC',token:'tok-1'});
});

test('online mode: delivery needs address; server error shown; closed shop disables button',{skip},async()=>{
 const t=await boot({config:{orderingMode:'online',accepting:true,disabled:[]},createResponse:[422,{error:'Über 3 km Fahrstrecke: Bitte Selbstabholung wählen.',offerPickup:true}]});
 addFirst(t,1);
 [...t.d.querySelectorAll('.pickup-mode-button')].find(b=>b.textContent==='Lieferung').click();
 assert.notEqual(t.d.getElementById('nebuDelivery').style.display,'none');
 t.d.getElementById('customerName').value='Ben';t.d.getElementById('customerPhone').value='0211 7654321';
 t.d.getElementById('nebuSubmit').click();await new Promise(r=>setTimeout(r,20));
 assert.match(t.d.getElementById('nebuMsg').textContent,/Lieferadresse/);
 const addr=t.d.getElementById('nebuAddress');addr.value='Weit weg 1, 40000';addr.dispatchEvent(new t.w.Event('input'));
 t.d.getElementById('nebuSubmit').click();await new Promise(r=>setTimeout(r,50));
 assert.match(t.d.getElementById('nebuMsg').textContent,/^Über 3 km.*Selbstabholung wählen\.$/,'kein doppelter Hinweis auf Abholung');
 assert.equal(t.calls.find(c=>c.body?.action==='create').body.address,'Weit weg 1, 40000');

 const c=await boot({config:{orderingMode:'online',accepting:false,reason:'Online-Bestellungen sind täglich 16:00–21:00 Uhr möglich.',disabled:[]}});
 addFirst(c,1);
 assert.equal(c.d.getElementById('nebuSubmit').disabled,true);
 assert.match(c.d.getElementById('cartContent').textContent,/16:00–21:00/);
});

test('Pfand: Warenkorb und Rückfrage nennen es getrennt, Endbetrag stimmt; Literpreis am Getränk',{skip},async()=>{
 const t=await boot({config:{orderingMode:'online',accepting:true,disabled:[],pfand:{p075:0.15}},createResponse:[422,{error:'x'}]});
 addFirst(t,1);assert.ok(!t.d.querySelector('#nebuPfand'),'ohne Getränk kein Pfand');
 const karte=[...t.d.querySelectorAll('.product-card')].find(c=>/Coca-Cola 0,33l/.test(c.textContent));assert.match(karte.textContent,/11,52 €\/l · zzgl\. 0,15 € Pfand/);
 karte.querySelector('.add-button').click();karte.querySelector('.add-button').click();t.w.renderCart();
 assert.match(t.d.querySelector('#nebuPfand').textContent,/zzgl\. Pfand 0,30 €zusammen 12,70 €/);
 t.d.getElementById('customerName').value='Ben';t.d.getElementById('customerPhone').value='0211 7654321';t.d.getElementById('nebuSubmit').click();await new Promise(r=>setTimeout(r,60));
 assert.match(t.calls.find(c=>c.url==='CONFIRM').text,/Warenwert: 12,40 €\nPfand: 0,30 €\nGesamt: 12,70 €/);
});
test('delivery: fee and final total are shown before ordering; below minimum nothing is sent',{skip},async()=>{
 const start=async quote=>{const t=await boot({config:{orderingMode:'online',accepting:true,disabled:[]},createResponse:[422,{error:'x'}],quote});addFirst(t,2);
  [...t.d.querySelectorAll('.pickup-mode-button')].find(b=>b.textContent==='Lieferung').click();
  t.d.getElementById('customerName').value='Ben';t.d.getElementById('customerPhone').value='0211 7654321';
  const a=t.d.getElementById('nebuAddress');a.value='Teststraße 1, 40479';a.dispatchEvent(new t.w.Event('input'));
  t.d.getElementById('nebuSubmit').click();await new Promise(r=>setTimeout(r,60));return t};
 const ok=await start({eligible:true,fee:3.5,minimum:0,km:2,arrival:'2026-12-23T17:42:00Z'});
 assert.match(ok.calls.find(c=>c.url==='CONFIRM').text,/Liefergebühr: 3,50 €\nGesamt: 13,10 €\nZahlung: bar beim Fahrer\nAnkunft voraussichtlich ab 18:42 Uhr/);
 assert.deepEqual(ok.calls.find(c=>c.body?.action==='quote').body,{action:'quote',address:'Teststraße 1, 40479',cart:[{id:'p001',qty:2}],payment:'bar'});
 const low=await start({eligible:false,code:'MINDESTWERT',message:'Mindestbestellwert für diese Adresse: 30,00 €.',offerPickup:true});
 assert.match(low.d.getElementById('nebuMsg').textContent,/Mindestbestellwert.*30,00/);
 assert.ok(!low.calls.some(c=>c.url==='CONFIRM'||c.body?.action==='create'));assert.equal(low.d.getElementById('nebuSubmit').disabled,false);
});

test('connection lost while sending: retry reuses the same request ID and status token',{skip},async()=>{
 const t=await boot({config:{orderingMode:'online',accepting:true,disabled:[]},createResponse:[422,{error:'x'}],dropFirst:true});addFirst(t,1);
 t.d.getElementById('customerName').value='Anna';t.d.getElementById('customerPhone').value='0211 1234567';
 const send=async()=>{t.d.getElementById('nebuSubmit').click();await new Promise(r=>setTimeout(r,60))};
 await send();assert.match(t.d.getElementById('nebuMsg').textContent,/nicht doppelt/);await send();
 t.d.getElementById('orderNote').value='andere Bestellung';await send();
 const c=t.calls.filter(c=>c.body?.action==='create').map(c=>c.body);assert.equal(c.length,3);
 assert.equal(c[0].requestId,c[1].requestId);assert.equal(c[0].statusToken,c[1].statusToken);assert.match(c[0].statusToken,/^[A-Za-z0-9_-]{43}$/);
 assert.notEqual(c[2].requestId,c[0].requestId,'geänderte Bestellung = neue Kennung');
});

test('live build: shop at /, control under /control/, no test pages, noindex for internal pages',()=>{
 build('live');
 const dist=path.join(ROOT,'dist');
 assert.ok(fs.existsSync(path.join(dist,'control/index.html')));
 for(const f of ['security-check.html','security-test.html','customer.html','shop.html'])assert.ok(!fs.existsSync(path.join(dist,f)),f+' darf nicht live sein');
 const shop=fs.readFileSync(path.join(dist,'index.html'),'utf8');
 assert.match(shop,/<script src="\/nebu-online.js" defer><\/script>\s*<\/body>/);
 assert.match(shop,/sendWhatsAppOrder/,'WhatsApp-Weg bleibt im Shop enthalten (Rückweg)');
 const headers=fs.readFileSync(path.join(dist,'_headers'),'utf8');
 assert.match(headers,/\/control\/\*\n\s+X-Robots-Tag: noindex/);
 assert.doesNotMatch(fs.readFileSync(path.join(dist,'control/index.html'),'utf8'),/Testumgebung/);
 build('test');
});

test('shop menu (index.html) matches the server catalog: names, categories, prices',async()=>{
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
 const start=html.indexOf('const menu = [');let i=html.indexOf('[',start),depth=0,end=i;
 for(;end<html.length;end++){const ch=html[end];if(ch==='[')depth++;else if(ch===']'){depth--;if(!depth)break}}
 const menu=Function('return '+html.slice(i,end+1))();
 const {catalog}=await import('../netlify/functions/nebu-catalog.mjs');
 const byKey=new Map(catalog.map(p=>[p.category+'||'+p.name,p]));
 let n=0;
 for(const g of menu)for(const it of g.items){n++;const p=byKey.get(g.category+'||'+it.name);assert.ok(p,'Im Server-Katalog fehlt: '+g.category+' / '+it.name);assert.equal(p.cents,Math.round(it.price*100),'Preis weicht ab: '+it.name);assert.deepEqual(it.saucen,p.saucen?.map(s=>catalog.find(c=>c.id===s).name),'Saucen: '+it.name)}
 assert.equal(n,catalog.length,'Anzahl Artikel Shop = Katalog');
});

test('Produktbilder: eingetragener Dateiname liegt genau so in images/ und wird zuerst geladen',()=>{
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),da=new Set(fs.readdirSync(path.join(ROOT,'images')));
 const i=html.indexOf('const menu = ['),menu=Function(html.slice(i,html.indexOf('\n];',i)+3)+';return menu')();
 const ohneFoto=menu.flatMap(g=>g.items).filter(x=>!da.has(x.image.replace(/^images\//,''))).map(x=>x.name);
 assert.deepEqual(ohneFoto,['Vegan Box S','Coca-Cola 0,33l (Mehrweg)','Coca-Cola Zero Sugar 0,33l (Mehrweg)'],'Für diese Artikel gibt es noch kein Foto');
 assert.match(html,/return product\.image \? \[product\.image, /);
});
