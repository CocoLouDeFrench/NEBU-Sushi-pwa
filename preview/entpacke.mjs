// Kompakte Fahrzeiten-Datei → Adressbestand im Format von adressdaten.mjs
export const entpacke=k=>({stand:k.stand,quelle:k.quelle,freigegeben:false,eintraege:Object.entries(k.strassen).flatMap(([strasse,plzen])=>Object.entries(plzen).flatMap(([plz,l])=>l.map(([hausnummer,meter,fahrzeitMin,rueckfahrtMin])=>({strasse,hausnummer,plz,meter,fahrzeitMin,rueckfahrtMin}))))});
