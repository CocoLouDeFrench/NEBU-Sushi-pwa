// Läuft als Erstes in Shop, Bestellstatus und NEBU Control. Verbindet sie mit dem Testserver der Hauptseite
// und ersetzt, was im geschützten Rahmen nicht geht: Dialoge, Speicher, Service Worker, Druck- und WhatsApp-Fenster.
(()=>{
const state=(()=>{try{return JSON.parse(window.name)||{}}catch{return {}}})();
state.off=state.off||0;state.ls=state.ls||{};state.ss=state.ss||{};
const save=()=>{window.name=JSON.stringify(state)};save();
window.nebuGanzeKarte=!!state.ganz;
if(state.ganz&&/\/allergene\.html$/.test(location.pathname))location.replace('allergene-ganz.html');

// Testuhr
const RealDate=Date,now=()=>RealDate.now()+state.off;
window.Date=new Proxy(RealDate,{construct:(t,a)=>a.length?new t(...a):new t(now()),apply:()=>new RealDate(now()).toString(),get:(t,k)=>k==='now'?now:Reflect.get(t,k)});

const storage=box=>({getItem:k=>Object.hasOwn(box,k)?box[k]:null,setItem(k,v){box[k]=String(v);save()},removeItem(k){delete box[k];save()},clear(){for(const k of Object.keys(box))delete box[k];save()},key:i=>Object.keys(box)[i]??null,get length(){return Object.keys(box).length}});
const define=(o,k,v)=>{try{Object.defineProperty(o,k,{configurable:true,...v})}catch{}};
define(window,'localStorage',{value:storage(state.ls)});define(window,'sessionStorage',{value:storage(state.ss)});
define(navigator,'serviceWorker',{value:{register:async()=>{throw Error('im Testbereich aus')},get ready(){return Promise.reject(Error('Mitteilungen sind im Testbereich aus'))},addEventListener(){}}});

// Anfragen an den Testserver
const realFetch=window.fetch.bind(window),waiting=new Map();let nr=0,configSeen=false;
window.fetch=async(input,init={})=>{
 const path=String(input);
 if(!/^\/(\.netlify\/functions|api)\//.test(path))return realFetch(path.replace(/^\//,''),init);
 const id=++nr,headers=Object.fromEntries(new Headers(init.headers||{}));
 const r=await new Promise(done=>{waiting.set(id,done);parent.postMessage({nebu:'request',id,path,method:init.method||'GET',headers,body:init.body},'*')});
 if(/"action":"config"/.test(init.body||''))configSeen=true;
 if(r.dropped)throw new TypeError('Failed to fetch');
 return new Response(r.body,{status:r.status,headers:{'content-type':'application/json'}});
};

// Dialoge
const make=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let css=false,last=Promise.resolve();
function show(build){last=last.then(()=>new Promise(done=>{
 if(!css){css=true;document.head.append(make('style',{textContent:'.nebu-ask{width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;border:0;border-radius:16px;padding:20px;background:#fff;color:#141414;font:16px/1.5 system-ui,sans-serif;margin:auto}.nebu-ask::backdrop{background:rgba(0,0,0,.6)}.nebu-ask p{margin:0 0 16px;white-space:pre-line;color:#141414}.nebu-ask input{width:100%;min-height:44px;font-size:16px;padding:8px 12px;border:1px solid #888;border-radius:10px;margin:0 0 16px;background:#fff;color:#141414}.nebu-ask form>div:last-child{display:flex;gap:10px;justify-content:flex-end}.nebu-ask button{min-height:44px;padding:0 18px;border-radius:10px;border:1px solid #888;background:#fff;color:#141414;font:600 16px system-ui,sans-serif;margin:0;width:auto}.nebu-ask button[value=ok]{background:#f6c700;border-color:#f6c700}.nebu-ask button:focus-visible{outline:3px solid #1b62d6;outline-offset:2px}.nebu-bon{font:16px/1.5 ui-monospace,monospace}'}))}
 const d=make('dialog',{className:'nebu-ask'}),{body,cancel,ok='OK',value}=build();
 const buttons=make('div',{},...(cancel?[make('button',{type:'button',value:'cancel',textContent:'Abbrechen',onclick:()=>d.close('cancel')})]:[]),make('button',{type:'submit',value:'ok',textContent:ok}));
 const f=make('form',{method:'dialog'},...body,buttons);f.onsubmit=e=>{e.preventDefault();d.close('ok')};
 d.append(f);d.onclose=()=>{const yes=d.returnValue==='ok';d.remove();done(value(yes))};
 document.body.append(d);d.showModal();(f.querySelector('input')||f.querySelector('[value=ok]')).focus();
}));return last}
const text=t=>make('p',{textContent:t});
window.nebuAsk={
 alert:t=>show(()=>({body:[text(t)],value:()=>undefined})),
 confirm:t=>show(()=>({body:[text(t)],cancel:true,value:yes=>yes})),
 prompt:t=>show(()=>{const i=make('input',{type:/PIN/.test(t)?'password':'text',autocomplete:'off',ariaLabel:t});return {body:[text(t),i],cancel:true,value:yes=>yes?i.value:null}})
};
// Fenster: WhatsApp öffnet nicht, der Küchenbon erscheint nur als Ansicht.
window.open=url=>{
 if(url){nebuAsk.alert('Im Testbereich wird WhatsApp nicht geöffnet. Im echten Shop ginge die Bestellung jetzt als Nachricht an NEBU Sushi.');return null}
 return {focus(){},close(){},document:{close(){},write(html){const doc=new DOMParser().parseFromString(html,'text/html');doc.querySelectorAll('nav,script').forEach(n=>n.remove());
  const bon=make('div'),css=[...doc.querySelectorAll('style')].map(s=>s.textContent).join('').replaceAll('body{',':host{display:block;');
  bon.attachShadow({mode:'open'}).append(make('style',{textContent:css}),...document.importNode(doc.body,true).childNodes);
  show(()=>({body:[text('Küchenbon, nur Ansicht. Im Testbereich wird nichts gedruckt.'),bon],ok:'Schließen',value:()=>undefined}))}}};
};
window.print=()=>nebuAsk.alert('Im Testbereich wird nichts gedruckt.');
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a&&/^(tel|mailto|https?):/.test(a.getAttribute('href'))){e.preventDefault();nebuAsk.alert('Dieser Link ist im Testbereich aus: '+a.getAttribute('href').replace(/^(tel|mailto):/,''))}},true);

// Testhilfe: Warenkorb und Kundendaten einsetzen. „alt“ legt zusätzlich Artikel hinein, die nicht (mehr) auf der Karte stehen.
function fill({name,phone,address,alt}){
 if(typeof window.renderCart!=='function'){state.fill={name,phone,address,alt};save();location.href='shop.html';return} // vom Bestellstatus zurück in den Shop
 if(!document.getElementById('customerName')){const add=document.querySelectorAll('.add-button');for(let i=0;i<9;i++)add[i%3]?.click();window.renderCart()}
 for(const a of alt||[])if(!cart[a.key])cart[a.key]={name:a.name,price:a.price,quantity:1};
 if(alt)updateCartIndicators();
 if(typeof window.openCart==='function')window.openCart();
 const mode=[...document.querySelectorAll('.pickup-mode-button')].find(b=>b.textContent===(address?'Lieferung':'Abholung'));mode?.click();
 queueMicrotask(()=>{for(const [id,v] of [['customerName',name],['customerPhone',phone],['nebuAddress',address],['nebuBell',address&&name]]){const e=document.getElementById(id);if(e&&v){e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}}
  document.getElementById('customerName')?.scrollIntoView({block:'center'})});
}
if(state.fill&&/shop\.html/.test(location.pathname)){const c=state.fill;delete state.fill;save();
 let n=0;const t=setInterval(()=>{if(configSeen||++n>50){clearInterval(t);setTimeout(()=>fill(c),150)}},100)}
window.addEventListener('message',e=>{
 if(e.source!==parent||!e.data||typeof e.data!=='object')return;const m=e.data;
 if(m.nebu==='response'){const done=waiting.get(m.id);waiting.delete(m.id);done?.(m.response)}
 else if(m.nebu==='time'){state.off=m.off;save();document.dispatchEvent(new Event('visibilitychange'))} // wie ein Gerät, das aus dem Ruhezustand kommt
 else if(m.nebu==='refresh')document.dispatchEvent(new Event('visibilitychange')); // Bestellstatus sofort neu laden
 else if(m.nebu==='fill')fill(m.customer);
});
})();
