// Erzeugt Impressum, Datenschutz und Fußzeile aus shop-addon/betreiber.json. Offene Angaben werden sichtbar markiert.
import fs from 'node:fs';
import path from 'node:path';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ustIdGueltig=id=>{if(!/^DE\d{9}$/.test(id))return false;let p=10;for(const c of id.slice(2,10)){const s=(Number(c)+p)%10||10;p=2*s%11}return (11-p)%10===Number(id[10])};
// zusatz: private Datei mit weiteren Vorschlägen (nur für die Vorschau, nicht im Repository)
export function ladeBetreiber(zusatz,umgebung=process.env){
 const felder=JSON.parse(fs.readFileSync(path.join(ROOT,'shop-addon/betreiber.json'),'utf8')).felder;
 if(zusatz)for(const [k,v] of Object.entries(JSON.parse(fs.readFileSync(zusatz,'utf8'))))felder[k]={...felder[k],...v};
 // Private Angaben (z. B. Name des Inhabers) aus der Netlify-Konfiguration, damit sie nicht im öffentlichen Repository stehen.
 for(const x of Object.values(felder)){const v=x.umgebung&&String(umgebung[x.umgebung]||'').trim();if(v){x.wert=v;x.status='ok'}}
 // Tippfehler in der Umsatzsteuer-ID fallen über Form und Prüfziffer auf und gelten als offene Angabe.
 const u=felder.ustId;if(u?.status==='ok'&&!ustIdGueltig(u.wert=u.wert.replace(/\s/g,'').toUpperCase())){u.status='fehlt';u.wert=''}
 return felder;
}
export const offeneAngaben=f=>Object.values(f).filter(x=>!['ok','entfaellt'].includes(x.status)).map(x=>x.name+(x.status==='pruefen'?' (bestätigen)':x.umgebung?' (Umgebungsvariable '+x.umgebung+' setzen)':''));
const feld=(f,k)=>{const x=f[k];return x.status==='ok'?esc(x.wert):x.wert?esc(x.wert)+' <mark>bitte bestätigen'+(x.quelle?' · Quelle: '+esc(x.quelle):'')+'</mark>':'<mark>fehlt: '+esc(x.name)+'</mark>'};
export const telHref=t=>'tel:'+t.replace(/[^\d+]/g,'').replace(/^0/,'+49');
export const seite=(f,titel,inhalt,n=offeneAngaben(f).length)=>{return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titel} · NEBU Sushi</title>
<style>
body{margin:0;background:#0f0f0f;color:#f2f2f2;font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:24px 16px 48px;overflow-wrap:break-word}a{color:#f6c700}
h1{font-size:26px;line-height:1.2}h2{font-size:19px;margin:28px 0 6px}p,ul{margin:6px 0}ul{padding-left:22px}
mark{background:#f6c700;color:#111;border-radius:4px;padding:1px 6px;font-size:14px}.entwurf{border:1px solid #f6c700;border-radius:12px;padding:12px 16px}
</style>
</head>
<body><main>
<a href="/">← Zurück zum Shop</a>
<h1>${titel}</h1>
${n?'<p class="entwurf"><strong>Entwurf, nicht veröffentlicht.</strong> Gelb markierte Angaben fehlen oder müssen bestätigt werden.</p>\n':''}${inhalt}
</main></body></html>
`};
export const impressum=f=>seite(f,'Impressum',`<h2>Angaben nach § 5 DDG</h2>
<p>${feld(f,'inhaber')}<br>${feld(f,'firma')} (${feld(f,'rechtsform')})<br>${feld(f,'strasse')}<br>${feld(f,'ort')}</p>
<h2>Kontakt</h2>
<p>Telefon: ${feld(f,'telefon')}<br>E-Mail: ${feld(f,'email')}</p>
${f.register.status==='entfaellt'?'':`<h2>Handelsregister</h2>
<p>${feld(f,'register')}</p>
`}<h2>Umsatzsteuer</h2>
<p>Umsatzsteuer-ID nach § 27a UStG: ${feld(f,'ustId')}</p>
<h2>Inhaltlich verantwortlich</h2>
<p>${feld(f,'inhaber')}, Anschrift wie oben</p>
<h2>Verbraucherstreitbeilegung</h2>
<p>${feld(f,'schlichtung')}</p>
<h2>Haftung für Links</h2>
<p>Trotz sorgfältiger inhaltlicher Kontrolle übernehmen wir keine Haftung für die Inhalte externer Links. Für den Inhalt der verlinkten Seiten sind ausschließlich deren Betreiber verantwortlich.</p>`);
// lieferung:false = Start nur mit Selbstabholung, dann ohne Lieferadresse und Kartendienst
export const datenschutz=(f,{lieferung=true}={})=>seite(f,'Datenschutz',`${f.rechtspruefung.status==='ok'?'':'<p><mark>Text vor der Veröffentlichung rechtlich prüfen lassen</mark></p>\n'}<h2>Verantwortlich</h2>
<p>${feld(f,'inhaber')}, ${feld(f,'firma')}, ${feld(f,'strasse')}, ${feld(f,'ort')}<br>E-Mail: ${feld(f,'email')}, Telefon: ${feld(f,'telefon')}</p>
<h2>Aufruf der Seite</h2>
<p>Der Shop liegt bei Netlify, Inc. (USA). Beim Aufruf verarbeitet Netlify technisch nötige Daten wie IP-Adresse, Zeitpunkt und aufgerufene Seite, damit die Seite ausgeliefert wird und sicher bleibt (Art. 6 Abs. 1 lit. f DSGVO). Vertrag zur Auftragsverarbeitung und Grundlage der Übermittlung in die USA: ${feld(f,'hoster')}</p>
<h2>Online-Bestellung</h2>
<p>Für deine Bestellung verarbeiten wir Name, Telefonnummer, bestellte Artikel, Beträge, Zahlart und Zeiten. E-Mail-Adresse und Sonderwünsche sind freiwillig. ${lieferung?'Bei Lieferung kommen Adresse, Klingelname, Etage und Fahrstrecke dazu. ':''}Rechtsgrundlage ist die Erfüllung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO). Zugriff haben nur angemeldete Mitarbeitende. Auf dem Küchenbon stehen Name, Bestellnummer, Artikel, Sonderwünsche und Zeiten.</p>${lieferung?`
<h2>Adressprüfung bei Lieferung</h2>
<p>Damit wir Entfernung und Lieferzeit berechnen können, sendet unser Server die eingegebene Adresse an den Kartendienst Nominatim der OpenStreetMap Foundation und die Koordinaten an den Routendienst OSRM. Name, Telefonnummer und IP-Adresse werden dabei nicht übermittelt (Art. 6 Abs. 1 lit. b DSGVO).</p>`:''}
<h2>Schutz vor Missbrauch</h2>
<p>Um massenhafte Anfragen zu verhindern, zählen wir Anfragen anhand einer verschlüsselten Kennung deiner IP-Adresse. Diese Zähler werden nach zwei Tagen gelöscht. Mehrere Bestellungen mit derselben Telefonnummer${lieferung?' oder Adresse':''} in kurzer Zeit werden zur Prüfung durch das Personal markiert (Art. 6 Abs. 1 lit. f DSGVO).</p>
<h2>Speicher in deinem Browser</h2>
<p>Nach dem Bestellen speichert dein Browser Bestellnummer und einen zufälligen Schlüssel, damit du den Status sehen kannst. Der Schlüssel gilt 48 Stunden. Beim Absenden merkt sich der Browser bis zum Schließen des Fensters eine Vorgangsnummer, damit keine doppelte Bestellung entsteht. Das ist für die Funktion nötig (§ 25 Abs. 2 TDDDG). Der Shop setzt keine Cookies zu Werbe- oder Analysezwecken.</p>
<h2>Bestellung oder Kontakt über WhatsApp</h2>
<p>Wenn du WhatsApp nutzt, verarbeitet WhatsApp Ireland Limited deine Telefonnummer und Nachrichten nach den eigenen Datenschutzregeln. Du kannst stattdessen online oder telefonisch bestellen.</p>
<h2>Wie lange wir Daten speichern</h2>
<p>${lieferung?'Name, Telefonnummer, E-Mail, Adresse, Klingelname, Etage, Sonderwünsche und Fahrstrecke':'Name, Telefonnummer, E-Mail und Sonderwünsche'} entfernen wir automatisch nach Abschluss der Bestellung. Frist: ${feld(f,'loeschfrist')}.</p>
<p>Länger speichern wir sie nur in diesen Fällen:</p>
<ul><li>Sie gehören zu Unterlagen, die wir gesetzlich aufbewahren müssen, zum Beispiel zu einer Rechnung auf deinen Namen. Buchungsbelege bewahren wir acht Jahre auf, Geschäftsbriefe sechs Jahre, jeweils ab Ende des Kalenderjahres (§ 147 AO, Art. 6 Abs. 1 lit. c DSGVO).</li><li>Eine Reklamation oder Forderung ist noch nicht geklärt (Art. 6 Abs. 1 lit. f DSGVO).</li></ul>
<p>Artikel, Beträge, Zeiten und Zahlungsangaben bleiben ohne deinen Namen und deine Kontaktdaten für die Buchhaltung gespeichert.</p>
<h2>Deine Rechte</h2>
<ul><li>Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung</li><li>Datenübertragbarkeit</li><li>Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen</li></ul>
<p>Schreib uns dafür an die oben genannte Adresse. Du kannst dich außerdem bei der Landesbeauftragten für Datenschutz und Informationsfreiheit Nordrhein-Westfalen beschweren.</p>`);
export const fusszeile=f=>`<footer id="nebuFooter" style="max-width:720px;margin:32px auto 0;padding:20px 16px;border-top:1px solid #292929;color:#b9b9b9;font-size:14px;line-height:1.7;text-align:center">NEBU Sushi · ${esc(f.strasse.wert)}, ${esc(f.ort.wert)}<br>Telefon <a href="${telHref(f.telefon.wert)}" style="color:#f6c700">${esc(f.telefon.wert)}</a><br><a href="/impressum.html" style="color:#f6c700;display:inline-block;padding:8px">Impressum</a> <a href="/allergene.html" style="color:#f6c700;display:inline-block;padding:8px">Allergene</a> <a href="/datenschutz.html" style="color:#f6c700;display:inline-block;padding:8px">Datenschutz</a></footer>`;
