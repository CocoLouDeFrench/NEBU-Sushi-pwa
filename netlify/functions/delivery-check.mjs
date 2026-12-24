import {rateLimited,clientIp,sha256,config} from '../lib/core.mjs';
import {mitZugang} from '../lib/zugang.mjs';
const origin='Derendorfer Straße 9, 40479 Düsseldorf, Deutschland';
// Verbindlich seit 23.12.2026: unter 1,5 km 2,00 € ab 25 €, ab 1,5 bis 3 km 3,50 € ab 40 €.
export const tierFor=meters=>meters<1500?{fee:2,minimum:25}:{fee:3.5,minimum:40};
// Eigene Fahrzeiten statt Kartendienst. Hier trägt nur die private Vorschau eine Quelle ein; im Shop ist sie leer, dort bleibt alles beim Kartendienst.
export const adressquelle={pruefe:null};
const seen=new Map(); // geprüfte Adressen kurz merken: Vorabprüfung und Absenden fragen den Kartendienst nur einmal
let originPoint=null; // Standort des Restaurants nur einmal pro Instanz nachschlagen
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
// Eingabe unklar: Der Kunde kann es selbst beheben (422). Alles andere ist eine Störung des Kartendienstes (503).
const eingabe=text=>Object.assign(Error(text),{eingabe:true});
const STOERUNG='Die Adressprüfung ist gerade nicht erreichbar. Bitte in ein paar Minuten erneut versuchen.';
const fetchJson=async(url)=>{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),6000);try{const r=await fetch(url,{headers:{'user-agent':'NEBU-Sushi-Shop/1.0 (+https://shop.nebusushi.com)','accept':'application/json'},signal:controller.signal});if(!r.ok)throw Error();return await r.json()}catch{throw Error(STOERUNG)}finally{clearTimeout(timer)}};
// Kennt der Kartendienst die Hausnummer nicht, liefert er nur irgendeinen Punkt der Straße. Strecke und Gebühr wären dann geraten.
const zahlen=t=>(String(t||'').match(/\d+/g)||[]).map(Number);
const hausPasst=(gefunden,eingegeben)=>{const g=zahlen(gefunden),e=zahlen(String(eingegeben).replace(/\b\d{5}\b/g,' '));if(!g.length)return false;return e.some(n=>g.includes(n)||(/[-–]/.test(gefunden)&&g.length===2&&n>g[0]&&n<g[1]))};
const geocode=async address=>{
 if(!zahlen(address.replace(/\b\d{5}\b/g,' ')).length)throw eingabe('Bitte Straße und Hausnummer eingeben, zum Beispiel „Nordstraße 11, 40477“.');
 const url='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&addressdetails=1&q='+encodeURIComponent(address);
 const treffer=(await fetchJson(url)).filter(x=>x.address?.city==='Düsseldorf'||x.address?.town==='Düsseldorf'||x.display_name?.includes('Düsseldorf'));
 if(!treffer.length)throw eingabe('Diese Adresse haben wir in Düsseldorf nicht gefunden. Bitte Straße, Hausnummer und Postleitzahl prüfen.');
 const genau=treffer.find(x=>hausPasst(x.address?.house_number,address));
 if(!genau)throw eingabe('Diese Hausnummer haben wir nicht gefunden. Bitte prüfen oder kurz anrufen: 0157 30642210.');
 return genau;
};
const insideRing=(point,ring)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit}return hit};
const inside=(point,geometry)=>{if(geometry.type==='Polygon')return insideRing(point,geometry.coordinates[0])&&!geometry.coordinates.slice(1).some(r=>insideRing(point,r));if(geometry.type==='MultiPolygon')return geometry.coordinates.some(c=>inside(point,{type:'Polygon',coordinates:c}));return false};
let altstadtFlaeche=null; // Sperrzone nur einmal pro Instanz laden
const ladeAltstadt=()=>altstadtFlaeche??=fetchJson('https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&limit=5&q='+encodeURIComponent('Altstadt, Düsseldorf, Deutschland')).then(areas=>{const area=areas.find(x=>x.geojson&&['Polygon','MultiPolygon'].includes(x.geojson.type)&&x.display_name.includes('Düsseldorf'));if(!area)throw Error(STOERUNG);return area.geojson}).catch(e=>{altstadtFlaeche=null;throw e});
const isAltstadt=async target=>inside([Number(target.lon),Number(target.lat)],await ladeAltstadt());
export async function checkAddress(address){
 const key=String(address||'').trim().toLocaleLowerCase('de'),hit=seen.get(key);
 if(hit&&Date.now()-hit.at<10*60000)return hit.result;
 const result=await lookupAddress(address);
 if(seen.size>200)seen.clear();seen.set(key,{at:Date.now(),result});return result;
}
async function lookupAddress(address){if(typeof address!=='string'||address.trim().length<8||address.length>180)throw eingabe('Bitte Straße, Hausnummer und Postleitzahl eingeben.');const local=adressquelle.pruefe?.(address);if(local)return local;originPoint=originPoint||geocode(origin).catch(()=>{originPoint=null;throw Error(STOERUNG)});const [start,end]=await Promise.all([originPoint,geocode(address+', Deutschland')]);const road=String(end.address?.road||'').toLocaleLowerCase('de');const district=String(end.address?.suburb||end.address?.city_district||'').toLocaleLowerCase('de');const blockedStreet=/bolkerstraße|rheinuferpromenade/.test(road);const altstadt=blockedStreet||district==='altstadt'||await isAltstadt(end);if(altstadt)return {eligible:false,reason:'altstadt',message:'In die Düsseldorfer Altstadt liefern wir nicht. Selbstabholung ist möglich.',address:end.display_name};
const routeUrl='https://router.project-osrm.org/route/v1/driving/'+start.lon+','+start.lat+';'+end.lon+','+end.lat+';'+start.lon+','+start.lat+'?overview=false';/* hin und zurück */const route=await fetchJson(routeUrl);const [out,back]=route.routes?.[0]?.legs||[];const meters=out?.distance;if(![meters,out?.duration,back?.duration].every(Number.isFinite))throw Error(STOERUNG);const km=Math.round(meters/100)/10;if(meters>3000)return {eligible:false,reason:'distance',km,message:'Über 3 km Fahrstrecke: Bitte Selbstabholung wählen.',address:end.display_name};return {eligible:true,km,...tierFor(meters),address:end.display_name,meter:Math.max(1,Math.round(meters)),fahrzeitMin:Math.max(1,Math.ceil(out.duration/60)),rueckfahrtMin:Math.max(1,Math.ceil(back.duration/60)),strasse:end.address?.road||'',stadtteil:end.address?.suburb||end.address?.city_district||''}};
export default mitZugang(async req=>{if(!config.frei('lieferung'))return json({error:'Nicht gefunden'},404);if(req.method!=='POST')return json({error:'Methode nicht erlaubt'},405);try{const ip=clientIp(req);if(!ip||await rateLimited('addr:'+await sha256(ip),{limit:15,windowSeconds:900}))return json({error:'Zu viele Adressprüfungen. Bitte kurz warten.'},429)}catch{return json({error:'Adressprüfung derzeit nicht verfügbar'},503)}try{const body=await req.json();return json(await checkAddress(body.address))}catch(e){if(e instanceof SyntaxError)return json({error:'Ungültige Anfrage'},400);return json({error:e.message||STOERUNG},e.eingabe?422:503)}});
