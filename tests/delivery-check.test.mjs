// Adressprüfung mit nachgestelltem Kartendienst: Hin- und Rückfahrt, Staffelung, Sperrgebiet, Zwischenspeicher.
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
mock.module('@netlify/database',{namedExports:{getDatabase:()=>({pool:{query:async()=>({rows:[{count:1}]})}})}});
let calls=[],route={out:[1400,240],back:[1700,300]},road='Teststraße',suburb='Pempelfort';
globalThis.fetch=async url=>{url=decodeURIComponent(String(url));calls.push(url);
 const ok=d=>new Response(JSON.stringify(d));
 if(url.includes('/route/'))return ok({routes:[{legs:[{distance:route.out[0],duration:route.out[1]},{distance:route.back[0],duration:route.back[1]}].slice(0,route.legs??2)}]});
 if(url.includes('polygon'))return ok([{display_name:'Altstadt, Düsseldorf',geojson:{type:'Polygon',coordinates:[[[0,0],[0,1],[1,1],[1,0]]]}}]);
 return ok([{lat:'51.2',lon:'6.7',display_name:road+', Düsseldorf',address:{city:'Düsseldorf',road,suburb}}])};
const {checkAddress,adressquelle}=await import('../netlify/functions/delivery-check.mjs');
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
 road='Teststraße';route.legs=1;await assert.rejects(checkAddress('Teststraße 9, 40479'),/Fahrstrecke/);
});
test('own address source: empty in the shop, answers without the map service when set',async()=>{
 assert.equal(adressquelle.pruefe,null,'im Shop ist nichts eingetragen');
 const n=calls.length;adressquelle.pruefe=a=>a.startsWith('Eigen')?{eligible:true,km:1}:null;
 try{assert.deepEqual(await checkAddress('Eigene Straße 1, 40479'),{eligible:true,km:1});assert.equal(calls.length,n);
  route.legs=2;route.out=[1400,240];assert.equal((await checkAddress('Teststraße 77, 40479')).fee,2);assert.ok(calls.length>n,'sonst Kartendienst')}finally{adressquelle.pruefe=null}
});
