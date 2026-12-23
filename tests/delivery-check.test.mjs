// Adressprüfung mit nachgestelltem Kartendienst: Hin- und Rückfahrt, Staffelung, Sperrgebiet, Zwischenspeicher.
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
mock.module('@netlify/database',{namedExports:{getDatabase:()=>({pool:{query:async()=>({rows:[{count:1}]})}})}});
let calls=[],route={out:[1400,240],back:[1700,300]},road='Teststraße',suburb='Pempelfort',hausnummer=q=>q.match(/ (\d+[a-z]?)(?=,)/)?.[1],stoerung=null;
globalThis.fetch=async url=>{url=decodeURIComponent(String(url));calls.push(url);if(stoerung)return stoerung();
 const ok=d=>new Response(JSON.stringify(d));
 if(url.includes('/route/'))return ok({routes:[{legs:[{distance:route.out[0],duration:route.out[1]},{distance:route.back[0],duration:route.back[1]}].slice(0,route.legs??2)}]});
 if(url.includes('polygon'))return ok([{display_name:'Altstadt, Düsseldorf',geojson:{type:'Polygon',coordinates:[[[0,0],[0,1],[1,1],[1,0]]]}}]);
 return ok([{lat:'51.2',lon:'6.7',display_name:road+', Düsseldorf',address:{city:'Düsseldorf',road,suburb,house_number:hausnummer(url)}}])};
const {default:endpunkt,checkAddress,adressquelle}=await import('../netlify/functions/delivery-check.mjs');
test('out and back in one request, fee tiers, cache',async()=>{
 const r=await checkAddress('Teststraße 1, 40479');
 assert.deepEqual([r.eligible,r.fee,r.minimum,r.meter,r.fahrzeitMin,r.rueckfahrtMin,r.strasse,r.stadtteil],[true,2,25,1400,4,5,'Teststraße','Pempelfort']);
 const u=calls.find(c=>c.includes('/route/'));assert.equal(u.split('/driving/')[1].split('?')[0].split(';').length,3);
 const n=calls.length;await checkAddress(' teststraße 1, 40479 ');assert.equal(calls.length,n);
 for(const [m,want] of [[1499,[2,25]],[1500,[3.5,40]],[3000,[3.5,40]]]){route.out=[m,300];assert.deepEqual((({fee,minimum})=>[fee,minimum])(await checkAddress('Teststraße '+m+', 40479')),want,m+' m')}
 route.out=[3001,500];assert.equal((await checkAddress('Teststraße 3, 40479')).reason,'distance');
});
test('blocked street and missing return leg',async()=>{
 road='Bolkerstraße';route.out=[900,200];assert.equal((await checkAddress('Bolkerstraße 1, 40213')).eligible,false);
 road='Teststraße';route.legs=1;await assert.rejects(checkAddress('Teststraße 9, 40479'),/gerade nicht erreichbar/);
});
test('own address source: empty in the shop, answers without the map service when set',async()=>{
 assert.equal(adressquelle.pruefe,null,'im Shop ist nichts eingetragen');
 const n=calls.length;adressquelle.pruefe=a=>a.startsWith('Eigen')?{eligible:true,km:1}:null;
 try{assert.deepEqual(await checkAddress('Eigene Straße 1, 40479'),{eligible:true,km:1});assert.equal(calls.length,n);
  route.legs=2;route.out=[1400,240];assert.equal((await checkAddress('Teststraße 77, 40479')).fee,2);assert.ok(calls.length>n,'sonst Kartendienst')}finally{adressquelle.pruefe=null}
});
test('ohne gefundene Hausnummer keine Lieferung: Strecke und Gebühr werden nie geraten',async()=>{
 road='Teststraße';route={out:[1400,240],back:[1700,300]};const vorher=hausnummer;
 for(const a of ['Teststraße, 40479 Düsseldorf','Teststraße 40479'])await assert.rejects(checkAddress(a),e=>e.eingabe&&/Straße und Hausnummer/.test(e.message),a);
 hausnummer=()=>undefined;await assert.rejects(checkAddress('Teststraße 999, 40479'),e=>e.eingabe&&/Hausnummer haben wir nicht gefunden/.test(e.message));
 hausnummer=()=>'7';await assert.rejects(checkAddress('Teststraße 998, 40479'),/Hausnummer haben wir nicht gefunden/,'andere Hausnummer zählt nicht');
 hausnummer=()=>'10-14';assert.equal((await checkAddress('Teststraße 12, 40479')).eligible,true,'Sammelnummer');
 hausnummer=()=>'12a';assert.equal((await checkAddress('Teststraße 12 a, 40479')).eligible,true);
 hausnummer=vorher;
});
test('Störung des Kartendienstes: deutscher Hinweis, Eingabefehler 422, Sperrzone nur einmal geladen',async()=>{
 const {neuesCookie}=await import('../netlify/lib/zugang.mjs');process.env.NEBU_TEST_ZUGANG='test-zugang-0123456789';
 const cookie=(await neuesCookie(process.env.NEBU_TEST_ZUGANG)).split(';')[0];
 const frage=address=>endpunkt(new Request('https://nebu.test/',{method:'POST',headers:{cookie,'x-nf-client-connection-ip':'10.0.0.1'},body:JSON.stringify({address})})).then(async r=>[r.status,(await r.json()).error]);
 for(const f of [()=>{throw new TypeError('fetch failed')},()=>new Response('busy',{status:503}),()=>new Response('<html>')]){stoerung=f;const [status,text]=await frage('Teststraße 55, 40479');assert.equal(status,503);assert.match(text,/^Die Adressprüfung ist gerade nicht erreichbar/)}
 stoerung=null;assert.equal((await frage('Teststraße, 40479'))[0],422);assert.equal((await frage('Teststraße 55, 40479'))[0],200,'nach der Störung geht es weiter');
 assert.equal(calls.filter(c=>c.includes('polygon')).length,1);
});
