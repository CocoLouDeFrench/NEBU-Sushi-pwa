// Zugangsschutz der Testseite: ein gemeinsamer Zugangscode vor allen Seiten UND in jeder Function.
// Der Code steht nur in der Netlify-Variable NEBU_TEST_ZUGANG. Fehlt er oder ist er zu kurz, bleibt alles gesperrt.
// Live (NEBU_ENV=live) ist der Shop öffentlich; dort greift dieser Schutz nicht. Nur Web-Standards, läuft in Node und Edge.
const env=name=>{try{return Netlify.env.get(name)||''}catch{return globalThis.process?.env?.[name]||''}};
const TAGE=30,COOKIE='nebu_zugang',enc=new TextEncoder();
export const MIN_LAENGE=16;
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function siegel(code,text){const k=await crypto.subtle.importKey('raw',enc.encode(code),{name:'HMAC',hash:'SHA-256'},false,['sign']);return b64(await crypto.subtle.sign('HMAC',k,enc.encode(text)))}
const gleich=(a,b)=>{let d=a.length^b.length;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^(b.charCodeAt(i)||0);return d===0};
export async function neuesCookie(code){const bis=Date.now()+TAGE*864e5;return COOKIE+'='+bis+'.'+await siegel(code,'zugang:'+bis)+'; Path=/; Max-Age='+TAGE*86400+'; HttpOnly; Secure; SameSite=Lax'}
// 'frei' | 'gesperrt' (kein gültiger Zugang) | 'aus' (Code nicht eingerichtet)
export async function zugang(req){
 if(env('NEBU_ENV')==='live')return 'frei';
 const code=env('NEBU_TEST_ZUGANG');if(code.length<MIN_LAENGE)return 'aus';
 const wert=(req.headers.get('cookie')||'').split(/;\s*/).find(c=>c.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'',[bis,sig='']=wert.split('.');
 return /^\d{13}$/.test(bis)&&Number(bis)>Date.now()&&gleich(await siegel(code,'zugang:'+bis),sig)?'frei':'gesperrt';
}
const KOPF={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const nein=stand=>Response.json({error:stand==='aus'?'Testseite ist nicht freigeschaltet.':'Zugangscode fehlt oder ist abgelaufen. Bitte die Seite neu laden.'},{status:stand==='aus'?503:401,headers:KOPF});
// Zweite Sperre: umschließt jede Function, unabhängig von der Edge-Funktion.
export const mitZugang=fn=>async(req,context)=>{const stand=await zugang(req);return stand==='frei'?fn(req,context):nein(stand)};

const seite=(stand,falsch)=>new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEBU Testseite</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101010;color:#f4f4f4;font:17px/1.5 system-ui,sans-serif}main{width:min(100% - 32px,380px)}h1{font-size:28px;line-height:1.1;margin:0 0 8px}label{display:block;font-weight:600;margin:20px 0 6px}input,button{width:100%;box-sizing:border-box;min-height:50px;border-radius:10px;font:inherit}input{border:1px solid #777;background:#fff;color:#111;padding:0 12px}button{margin-top:12px;border:0;background:#f6c700;color:#111;font-weight:700}.f{color:#ff9d92;font-weight:600}</style></head><body><main><h1>NEBU Testseite</h1>${stand==='aus'?'<p class="f">Noch nicht freigeschaltet.</p>':`<p>Nur für die Geräteabnahme. Hier wird nichts echt bestellt.</p>${falsch?'<p class="f" role="alert">Der Zugangscode stimmt nicht.</p>':''}<form method="post" action="/zugang"><label for="code">Zugangscode</label><input id="code" name="code" type="password" required autocomplete="current-password" autocapitalize="off"><button>Öffnen</button></form>`}</main></body></html>`,
 {status:stand==='aus'?503:falsch?403:401,headers:{...KOPF,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
// Erste Sperre: Edge-Funktion vor allen Pfaden. undefined = durchlassen.
export async function schranke(req){
 const {pathname}=new URL(req.url);
 // Ohne Anmeldedaten vom Browser geladen, enthält nur Name und Symbol der App.
 if(['/manifest.webmanifest','/customer.webmanifest','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png'].includes(pathname)&&req.method==='GET')return;
 const stand=await zugang(req);
 if(pathname==='/zugang'&&req.method==='POST'&&stand!=='aus'){
  if(Number(req.headers.get('content-length')||0)>2000)return seite(stand,true);
  const code=env('NEBU_TEST_ZUGANG'),eingabe=(new URLSearchParams(await req.text()).get('code')||'').trim();
  if(!gleich(await siegel(code,'eingabe'),await siegel(eingabe||' ','eingabe')))return seite(stand,true);
  return new Response(null,{status:303,headers:{...KOPF,location:'/','set-cookie':await neuesCookie(code)}});
 }
 if(stand==='frei')return pathname==='/zugang'?new Response(null,{status:303,headers:{...KOPF,location:'/'}}):undefined;
 return /text\/html/.test(req.headers.get('accept')||'')&&!/^\/(\.netlify|api)\//.test(pathname)?seite(stand):nein(stand);
}
