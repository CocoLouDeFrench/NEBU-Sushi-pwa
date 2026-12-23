// Ersetzt fetch() in den Server-Functions: nachgestellter Kartendienst. Entfernungen sind erfunden, die Regeln rechnen echt.
import {getStore} from './mocks.js';
const PLACES=[ // Suchwort, Stadtteil, Meter, Hinfahrt, Rückfahrt (Minuten)
 [/nordstra/i,'Pempelfort',1000,3,3],[/münsterstra.* 451/i,'Derendorf',2900,10,11],[/münsterstra|muensterstra/i,'Derendorf',2000,7,8],
 [/benrather/i,'Benrath',14200,28,30],[/bolkerstra/i,'Altstadt',2600,11,12],[/^testgrenze 1\b/i,'Teststadtteil',1499,6,7],[/^testgrenze 2\b/i,'Teststadtteil',1500,6,7]];
// Diese Adressen bleiben auch mit echten Fahrzeiten nachgestellt.
export const istErfunden=text=>/^\s*(benrather schlo|bolkerstra|testgrenze )/i.test(String(text));
export async function mockFetch(url){
 url=decodeURIComponent(String(url));
 if(url.includes('/api/menu-state'))return Response.json(await getStore().get('state'));
 if(url.includes('/route/')){
  const [,lon]=url.split('/driving/')[1].split(';')[1].match(/^([\d.]+),/);const p=PLACES[Math.round(Number(lon))-10]||[0,0,2100,8,9];
  return Response.json({routes:[{legs:[{distance:p[2],duration:p[3]*60},{distance:p[2]+200,duration:p[4]*60}]}]});
 }
 if(url.includes('polygon_geojson'))return Response.json([{display_name:'Altstadt, Düsseldorf',geojson:{type:'Polygon',coordinates:[[[0,0],[0,1],[1,1],[1,0]]]}}]);
 const q=url.split('&q=')[1].replace(/, Deutschland$/,''),road=q.split(/\s+\d/)[0].trim();
 if(!/\d/.test(q))return Response.json([]); // ohne Hausnummer nicht eindeutig
 const i=PLACES.findIndex(p=>p[0].test(q)),suburb=i>=0?PLACES[i][1]:/40213/.test(q)?'Altstadt':'Teststadtteil';
 return Response.json([{lat:'51',lon:String(10+(i<0?99:i)),display_name:q+', Düsseldorf',address:{city:'Düsseldorf',road,suburb,house_number:q.replace(/\b\d{5}\b/g,'').match(/\d+\s?[a-z]?\b/i)?.[0]}}]);
}
