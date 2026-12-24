// NEBU Online-Bestellung für shop.nebusushi.com.
// Ergänzt den bestehenden Shop, ohne ihn umzubauen: Nur wenn NEBU Control auf „Online-Bestellung“ steht,
// wird der WhatsApp-Abschnitt im Warenkorb durch das Online-Formular ersetzt.
// Fällt der Server aus oder steht der Schalter auf WhatsApp, bleibt alles wie bisher (WhatsApp-Bestellung).
(()=>{'use strict';
const API='/.netlify/functions/shop-api';
const ORDER_KEY='nebu-order',PENDING_KEY='nebu-pending';
let cfg=null,idMap=null,busy=false,original=null,intro=null,introText='';
const form={fulfillment:'pickup',payment:'bar',email:'',address:'',bell:'',floor:''};
const h=(tag,props={},...kids)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='on')for(const [ev,fn] of Object.entries(v))e.addEventListener(ev,fn);else if(k==='style')e.setAttribute('style',v);else if(k in e)e[k]=v;else e.setAttribute(k,v)}for(const c of kids.flat())if(c!=null)e.append(c instanceof Node?c:document.createTextNode(String(c)));return e};
const PHONE='0157 30642210';
const euroFmt=n=>Number(n).toFixed(2).replace('.',',')+' €';
async function post(body){const r=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});let d={};try{d=await r.json()}catch{}return {ok:r.ok,status:r.status,data:d}}

// Gleiche Bestellung = gleiche Kennung: Nach einem Verbindungsabbruch erzeugt „erneut versuchen“ keine zweite Bestellung.
let pending=null;
async function attemptFor(content){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(content)));
 const key=btoa(String.fromCharCode(...new Uint8Array(digest)));
 try{pending=pending||JSON.parse(sessionStorage.getItem(PENDING_KEY)||'null')}catch{}
 if(!pending||pending.key!==key||Date.now()-pending.at>30*60000){
  const token=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  pending={key,requestId:crypto.randomUUID(),statusToken:token,at:Date.now()};
  try{sessionStorage.setItem(PENDING_KEY,JSON.stringify(pending))}catch{}
 }
 return {requestId:pending.requestId,statusToken:pending.statusToken};
}
const clearAttempt=()=>{pending=null;try{sessionStorage.removeItem(PENDING_KEY)}catch{}};

async function init(){
 let c;try{const r=await post({action:'config'});if(!r.ok)return;c=r.data}catch{return}
 if(!c||typeof window.renderCart!=='function')return;
 try{const m=await fetch('/shop-product-map.json',{cache:'no-store'}).then(r=>r.json());idMap=new Map(m.products.map(p=>[p.shopKey,p.testId]))}catch{return}
 original=window.renderCart;sperren=c.disabled||[];karteAbgleichen();
 // Der Shop lädt seine eigene Ausverkauft-Liste nach. Danach gilt weiter auch die aus NEBU Control.
 const anwenden=window.applyMenuState;if(typeof anwenden==='function')window.applyMenuState=function(){const out=anwenden.apply(this,arguments);karteAbgleichen();return out};
 // Öffnung, Schalter, Zubereitungszeit und Sperren können sich ändern, während die Seite offen ist.
 const open=window.openCart;if(typeof open==='function')window.openCart=function(){refresh();return open.apply(this,arguments)};
 document.addEventListener('visibilitychange',refresh);
 if(c.orderingMode!=='online')return; // WhatsApp: Shop bleibt wie bisher, nur Gesperrtes fehlt
 cfg=c;
 window.renderCart=function(){remember();const out=original.apply(this,arguments);try{transform();restore()}catch(e){console.warn('NEBU online',e&&e.message)}return out};
 if(cfg.pickup===false&&cfg.delivery!==false)form.fulfillment='delivery';
 intro=document.querySelector('.hero p');introText=intro?.textContent;if(intro&&cfg.delivery!==false)intro.textContent=cfg.pickup===false?'Frisch zubereitet und bequem nach Hause geliefert.':'Frisch zubereitet zur Abholung oder Lieferung.';
 activeOrderBanner();
 try{window.renderCart()}catch{}
 setInterval(()=>{if(cfg)refresh()},60000);
}
// Notfall: Team schaltet auf WhatsApp zurück. Ohne Neuladen, damit Warenkorb und Eingaben erhalten bleiben.
function zurueckZuWhatsApp(){
 remember();cfg=null;window.renderCart=original;if(intro)intro.textContent=introText;
 window.renderCart();restore();
 document.querySelector('#cartContent .whatsapp-button')?.before(h('div',{className:'cart-notice',role:'alert',style:'color:#ffb3b3'},'Online-Bestellung ist gerade nicht aktiv. Bitte bestelle per WhatsApp, dein Warenkorb ist noch da.'));
}
let refreshedAt=0;
async function refresh(){
 if(!idMap||document.visibilityState==='hidden'||busy||Math.abs(Date.now()-refreshedAt)<5000)return;
 refreshedAt=Date.now();
 try{
  const r=await post({action:'config'});
  if(!r.ok||busy)return;
  const neu=JSON.stringify(r.data.disabled||[])!==JSON.stringify(sperren);sperren=r.data.disabled||[];if(neu)karteAbgleichen();
  if(!cfg){if(neu&&document.getElementById('customerName')){remember();window.renderCart();restore()}return}
  if(r.data.orderingMode==='whatsapp')return zurueckZuWhatsApp();
  if(r.data.orderingMode!=='online'||JSON.stringify(r.data)===JSON.stringify(cfg))return;
  cfg=r.data;if(cfg.pickup===false&&cfg.delivery!==false)form.fulfillment='delivery';
  const id=document.activeElement?.id,message=document.getElementById('nebuMsg')?.textContent;
  window.renderCart();setMsg(message);if(id)queueMicrotask(()=>document.getElementById(id)?.focus({preventScroll:true}));
 }catch{}
}
// Ausverkauftes aus NEBU Control schon in der Karte und bei den Saucen zeigen, nicht erst beim Absenden.
// Gilt auch im WhatsApp-Weg, dort prüft kein Server mehr nach.
const gesperrt=new Set();let sperren=[];
function karteAbgleichen(){
 if(typeof menu==='undefined'||typeof window.renderMenu!=='function')return;
 const weg=new Set(sperren);let neu=false;
 for(const s of menu)for(const p of s.items){const id=idMap.get(s.category+'||'+p.name);
  if(weg.has(id)){gesperrt.add(id);if(p.available){p.available=false;neu=true}}
  else if(gesperrt.delete(id)&&!p.available){p.available=true;neu=true}}
 if(neu)window.renderMenu(document.getElementById('searchInput')?.value||'');
}
// Schlüssel im Warenkorb: „Kategorie||Artikel“, bei Bowls mit gewählter Sauce „Kategorie||Artikel||Sauce“.
function zeileFuer(key,menge){const [kategorie,name,sauce]=key.split('||'),z={id:idMap.get(kategorie+'||'+name),qty:menge};if(sauce)z.sauce=idMap.get('Extras||'+sauce)||'';return z}
// Pfand steht im Shop als „zzgl.“ am Artikel und gehört in den Betrag, den der Kunde am Ende zahlt.
const pfandSumme=()=>Object.entries(window.cart||cart).reduce((s,[key,i])=>s+Math.round((cfg.pfand?.[idMap.get(key)]||0)*100)*i.quantity,0)/100;
const closedNow=()=>!cfg.accepting||(cfg.pickup===false&&cfg.delivery===false);

function transform(){
 const box=document.querySelector('#cartContent .order-form');if(!box)return;
 // WhatsApp-spezifische Teile entfernen (Abholzeit-Auswahl, WhatsApp-Button, WhatsApp-Hinweis, Öffnungs-Banner des Shops).
 box.querySelectorAll('.pickup-mode-toggle,#pickupMode,#pickupTimeNow,#pickupTimeLater,.whatsapp-button,.cart-notice').forEach(n=>n.remove());
 document.querySelectorAll('#cartContent > .cart-notice').forEach(n=>n.remove());
 const prev=box.previousElementSibling;if(prev&&!prev.classList.contains('cart-total')&&prev.tagName==='DIV')prev.remove();
 const pfand=pfandSumme();if(pfand)document.querySelector('#cartContent .cart-total')?.after(h('div',{id:'nebuPfand',style:'display:flex;justify-content:space-between;gap:12px;margin:-6px 0 14px;font-size:15px'},h('span',{},'zzgl. Pfand '+euroFmt(pfand)),h('strong',{},'zusammen '+euroFmt(Object.values(window.cart||cart).reduce((s,i)=>s+i.price*i.quantity,0)+pfand))));
 const phone=box.querySelector('#customerPhone'),note=box.querySelector('#orderNote');
 if(note)note.placeholder='Sonderwünsche (z. B. ohne Wasabi)';
 if(cfg.delivery===false)form.fulfillment='pickup';
 const payBtn=(value,label)=>h('button',{type:'button',className:'pickup-mode-button'+(form.payment===value?' active':''),'aria-pressed':String(form.payment===value),on:{click:()=>{form.payment=value;window.renderCart()}}},label);
 const delivery=h('div',{id:'nebuDelivery',style:form.fulfillment==='delivery'?'':'display:none'},
  h('input',{id:'nebuAddress',type:'text',placeholder:'Straße, Hausnummer, PLZ *','aria-label':'Lieferadresse: Straße, Hausnummer, Postleitzahl',autocomplete:'street-address',maxLength:150,value:form.address,on:{input:e=>form.address=e.target.value}}),
  h('input',{id:'nebuBell',type:'text',placeholder:'Name an der Klingel','aria-label':'Name an der Klingel',maxLength:80,value:form.bell,on:{input:e=>form.bell=e.target.value}}),
  h('input',{id:'nebuFloor',type:'text',placeholder:'Etage','aria-label':'Etage',maxLength:30,value:form.floor,on:{input:e=>form.floor=e.target.value}}),
  h('div',{className:'cart-notice'},'Lieferung bis 3 km Fahrstrecke (nicht in die Altstadt). Unter 1,5 km: 2,00 € Liefergebühr, Mindestbestellwert 25 €. Ab 1,5 bis 3 km: 3,50 €, Mindestbestellwert 40 €. Lieferbestellungen ab 16:00 Uhr, letzte Ankunft 20:45 Uhr.'),
  h('div',{className:'cart-notice'},'Zahlung beim Fahrer:'),
  h('div',{className:'pickup-mode-toggle',id:'nebuPayment'},payBtn('bar','Bar'),payBtn('paypal_qr','PayPal-QR')));
 const modeBtn=(mode,label)=>h('button',{type:'button',className:'pickup-mode-button'+(form.fulfillment===mode?' active':''),on:{click:()=>{form.fulfillment=mode;window.renderCart()}}},label);
 // Eine Auswahl nur, wenn es etwas auszuwählen gibt.
 const toggle=cfg.delivery===false?h('div',{className:'cart-notice',id:'nebuAbholort'},'Selbstabholung bei NEBU Sushi, Derendorfer Straße 9, 40479 Düsseldorf'):h('div',{className:'pickup-mode-toggle'},cfg.pickup===false?null:modeBtn('pickup','Abholung'),modeBtn('delivery','Lieferung'));
 const nothing=cfg.pickup===false&&cfg.delivery===false;
 const email=h('input',{id:'nebuEmail',type:'email',placeholder:'E-Mail (optional)','aria-label':'E-Mail, freiwillig',autocomplete:'email',maxLength:254,value:form.email,on:{input:e=>form.email=e.target.value}});
 const honeypot=h('input',{id:'nebuWebsite',type:'text',tabIndex:-1,autocomplete:'off',style:'position:absolute;left:-9999px;width:1px;height:1px;opacity:0','aria-hidden':'true'});
 const msg=h('div',{id:'nebuMsg',className:'cart-notice',role:'alert',style:'color:#ffb3b3'});
 const closed=closedNow();
 const button=h('button',{type:'button',className:'whatsapp-button',id:'nebuSubmit',style:'background:var(--gold);color:black'+(closed?';opacity:.45':''),disabled:closed,on:{click:submit}},'Zahlungspflichtig bestellen');
 const info=h('div',{className:'cart-notice'},
  (form.fulfillment==='delivery'?'Bezahlung: '+(form.payment==='bar'?'bar':'per PayPal-QR')+' beim Fahrer.':'Bezahlung: bar bei Abholung.')+' Deine '+(cfg.delivery===false?'Abholzeit':'Abhol- bzw. Lieferzeit')+' bestätigen wir direkt nach Annahme'+(cfg.prepTime?' (Zubereitung aktuell '+cfg.prepTime+')':'')+'. Den Status siehst du nach dem Absenden. Preise inkl. MwSt. Für frisch zubereitete Speisen besteht kein Widerrufsrecht (§ 312g Abs. 2 BGB). ',h('a',{href:'/datenschutz.html',style:'color:var(--gold)'},'Datenschutz'),' · ',h('a',{href:'/allergene.html',style:'color:var(--gold)'},'Allergene und Zusatzstoffe'),' · Fragen? ',h('a',{href:'tel:+4915730642210',style:'color:var(--gold)'},PHONE));
 const anchor=phone||box.firstChild;
 anchor.after(toggle,delivery,email);
 if(note)note.after(honeypot);else box.append(honeypot);
 box.append(...(closed?[h('div',{className:'cart-notice',style:'color:#ffb3b3'},cfg.reason||(nothing?'Online-Bestellungen sind gerade nicht möglich.':'')||'Wir nehmen gerade keine Bestellungen an.')]:[]),button,msg,info);
}

// Der Shop baut den Warenkorb bei jeder Änderung neu auf. Name, Telefon und Sonderwünsche bleiben dabei erhalten.
const typed={customerName:'',customerPhone:'',orderNote:''};
function remember(){for(const id of Object.keys(typed)){const e=document.getElementById(id);if(e)typed[id]=e.value}}
function restore(){for(const [id,value] of Object.entries(typed)){const e=document.getElementById(id);if(e&&!e.value&&value){e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}))}}}
function setMsg(text){const m=document.getElementById('nebuMsg');if(m)m.textContent=text||''}
async function submit(){
 if(busy)return;
 const val=id=>(document.getElementById(id)?.value||'').trim();
 const customer=val('customerName'),phone=val('customerPhone'),notes=val('orderNote');
 const problem=typeof window.cartProblem==='function'?window.cartProblem():'';if(problem)return setMsg(problem);
 if(!customer)return setMsg('Bitte deinen Namen eintragen.');
 if(!phone)return setMsg('Bitte deine Telefonnummer eintragen.');
 if(form.fulfillment==='delivery'&&form.address.trim().length<8)return setMsg('Bitte die vollständige Lieferadresse eintragen.');
 const entries=Object.entries(window.cart||cart);
 if(!entries.length)return setMsg('Dein Warenkorb ist leer.');
 const lines=entries.map(([key,item])=>zeileFuer(key,item.quantity));
 if(lines.some(l=>!l.id||l.sauce===''))return setMsg('Ein Artikel konnte nicht zugeordnet werden. Bitte Seite neu laden oder telefonisch bestellen.');
 const total=entries.reduce((s,[,i])=>s+i.price*i.quantity,0);
 busy=true;const btn=document.getElementById('nebuSubmit');if(btn)btn.disabled=true;setMsg('');
 const release=()=>{busy=false;const b=document.getElementById('nebuSubmit');if(b){b.disabled=closedNow();b.textContent='Zahlungspflichtig bestellen'}};
 let fee=0,arrival='';const pfand=pfandSumme();
 if(form.fulfillment==='delivery'){
  // Liefergebühr und Endpreis stehen fest, bevor zahlungspflichtig bestellt wird.
  if(btn)btn.textContent='Adresse wird geprüft …';
  let q;try{q=await post({action:'quote',address:form.address.trim(),cart:lines,payment:form.payment})}catch{release();return setMsg('Keine Verbindung. Bitte erneut versuchen oder telefonisch bestellen.')}
  const problem=!q.ok||typeof q.data.eligible!=='boolean'?(q.data.error||'Die Lieferadresse konnte gerade nicht geprüft werden.'):!q.data.eligible?q.data.message:'';
  if(problem){release();return setMsg(problem+(q.data.offerPickup===false||cfg.pickup===false||/abholung/i.test(problem)?'':' Du kannst stattdessen „Abholung“ wählen.'))}
  fee=q.data.fee;arrival=new Date(q.data.arrival).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
 }
 if(!window.confirm('Bitte kurz prüfen:\n\n'+(form.fulfillment==='delivery'?'Lieferung an: '+form.address.trim():'Abholung im Restaurant')+'\nName: '+customer+'\nTelefon: '+phone+'\nWarenwert: '+euroFmt(total)+(form.fulfillment==='delivery'?'\nLiefergebühr: '+euroFmt(fee):'')+(pfand?'\nPfand: '+euroFmt(pfand):'')+'\nGesamt: '+euroFmt(total+pfand+fee)+(form.fulfillment==='delivery'?'\nZahlung: '+(form.payment==='bar'?'bar':'PayPal-QR')+' beim Fahrer\nAnkunft voraussichtlich ab '+arrival+' Uhr (genaue Zeit nach Annahme)':'')+'\n\nJetzt zahlungspflichtig bestellen?')){release();return}
 if(btn)btn.textContent='Wird gesendet …';
 try{
  const body={action:'create',customer,phone,email:form.email.trim(),notes,fulfillment:form.fulfillment,cart:lines};
  if(form.fulfillment==='delivery')Object.assign(body,{payment:form.payment,address:form.address.trim(),bell:form.bell.trim(),floor:form.floor.trim()});
  const hp=val('nebuWebsite');if(hp)body.website=hp;
  Object.assign(body,await attemptFor(body));
  const r=await post(body);
  if(r.ok&&r.data.order&&r.data.token){
   clearAttempt();
   try{localStorage.setItem(ORDER_KEY,JSON.stringify({id:r.data.order.id,nr:r.data.order.nr,token:r.data.token,at:Date.now()}))}catch{}
   try{for(const k of Object.keys(cart))delete cart[k];if(typeof updateCartIndicators==='function')updateCartIndicators()}catch{}
   location.href='/bestellung.html';return;
  }
  if(r.status===409&&r.data.orderingMode==='whatsapp')return zurueckZuWhatsApp();
  setMsg((r.data.error||'Bestellung fehlgeschlagen.')+(r.data.offerPickup&&cfg.pickup!==false&&!/abholung/i.test(r.data.error||'')?' Du kannst stattdessen „Abholung“ wählen.':''));
 }catch{setMsg('Verbindung unterbrochen. Bitte erneut auf „Zahlungspflichtig bestellen“ tippen – die Bestellung wird dabei nicht doppelt angelegt.')}
 finally{release()}
}

function activeOrderBanner(){
 let o=null;try{o=JSON.parse(localStorage.getItem(ORDER_KEY)||'null')}catch{}
 if(!o||!o.id||Date.now()-o.at>24*3600000)return;
 document.body.append(h('a',{href:'/bestellung.html',style:'position:fixed;left:12px;right:12px;bottom:12px;z-index:999;background:var(--gold);color:black;font-weight:800;text-align:center;padding:12px;border-radius:12px;text-decoration:none'},'Deine Bestellung #'+(o.nr?String(o.nr).padStart(3,'0'):o.id)+' – Status ansehen'));
}

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
