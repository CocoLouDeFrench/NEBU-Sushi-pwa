// Wandelt Dots Planungsstand (PLANNING-ONLY.json) in die kompakte Datei der privaten Vorschau um.
// Die Adressdaten selbst liegen nicht im Repository. Alle Einträge bleiben gesperrt (HOLD), es wird nichts freigegeben.
import fs from 'node:fs';
import {entpacke} from './entpacke.mjs';
import {pruefeAdressbestand} from '../netlify/lib/adressdaten.mjs';
export function ladePlanung(datei){
 const d=JSON.parse(fs.readFileSync(datei,'utf8'));
 if(d.planningOnly!==true||d.verifiedAt!==null||d.allEntriesHeld!==true||d.entries.some(e=>e.state!=='HOLD'))throw Error('Das ist kein gesperrter Planungsstand. Die Vorschau nimmt nur Planungsdaten.');
 const mit=d.entries.filter(e=>'driveMinutes' in e),stand=mit.map(e=>e.officialPointSourceDate.slice(0,10)).sort()[0];
 const strassen={};
 for(const e of mit)((strassen[e.street]??={})[e.postalHistorical]??=[]).push([e.house,e.roadMeters,e.driveMinutes,e.returnMinutes]);
 const kompakt={stand,quelle:'Geobasis NRW, Landeshauptstadt Düsseldorf, OpenStreetMap',zurueckgestellt:d.entries.length-mit.length,strassen};
 const r=pruefeAdressbestand(entpacke(kompakt),{zweck:'vorschau'});
 if(!r.vorschaubereit||r.anzahl!==d.counts['planning-directed-result'])throw Error('Planungsstand ist nicht vollständig: '+r.fehler.slice(0,3).join('; '));
 return {kompakt,anzahl:r.anzahl};
}
