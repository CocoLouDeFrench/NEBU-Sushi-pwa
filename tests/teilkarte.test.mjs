// Kleine Karte: Auswahl aus erfundenen Prüfdaten und Kürzen der Shopseite
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {catalog,lookup} from '../netlify/functions/nebu-catalog.mjs';
import {leseTeilkarte,nichtAufKarte} from '../netlify/lib/teilkarte.mjs';
import {moeglich,pruefeTeilkarte,kuerzeShop} from '../scripts/teilkarte.mjs';
import {allergeneSeite,BEILAGEN} from '../scripts/allergene.mjs';
import {ladeBetreiber} from '../scripts/rechtstexte.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const daten=(...ids)=>({gerichte:Object.fromEntries(ids.map(i=>[i,{a:[],z:[]}]))});

test('Auswahl: Artikel, separat beiliegende Extras und Sauce müssen geprüft sein',()=>{
 assert.deepEqual(moeglich(daten()),[]);
 // je ein Artikel aus Sashimi, Maki, Nigiri, Inside Out, Special Rolls, Mixbox Mini und Mix Box; Edamame kommt ohne Beilagen
 const sushi=['p012','p017','p032','p047','p049','p056','p060'];assert.deepEqual(new Set(sushi.map(i=>lookup.get(i).category)),new Set(BEILAGEN.kategorien));
 assert.deepEqual(moeglich(daten('p003',...sushi)),['p003'],'Sushi braucht Wasabi, Ingwer und Sojasauce');
 assert.deepEqual(moeglich(daten('p003',...sushi,'p066','p069')),['p003','p066','p069'],'eine Beilage fehlt noch');
 assert.deepEqual(moeglich(daten('p003',...sushi,'p066','p069','p072')),['p003',...sushi,'p066','p069','p072']);
 assert.deepEqual(moeglich(daten('p008')),[],'Bowl ohne geprüfte Sauce');assert.deepEqual(moeglich(daten('p008','p067')),['p008','p067']);
});
test('Vorgabe: leer heißt ganze Karte, Fehler sperren oder brechen den Build ab',()=>{
 for(const leer of ['',' ',undefined])assert.equal(leseTeilkarte(leer),null);assert.deepEqual(nichtAufKarte(''),[]);
 assert.equal(nichtAufKarte('p017, p018').length,catalog.length-2);assert.equal(nichtAufKarte('quatsch').length,catalog.length,'unlesbar sperrt alles');
 assert.equal(pruefeTeilkarte('',daten()),null);assert.deepEqual(pruefeTeilkarte('p003',daten('p003')),['p003']);
 assert.throws(()=>pruefeTeilkarte('p003,p004',daten('p003')),/nicht vollständig geprüft: Kimchi$/);assert.throws(()=>pruefeTeilkarte('p017',daten('p017')),/Maguro Maki/,'Maki ohne geprüfte Beilagen');
 assert.throws(()=>pruefeTeilkarte('p008',daten('p008','p067')),/Sake Bowl/,'Sauce geprüft, aber nicht auf der Karte');assert.throws(()=>pruefeTeilkarte('p999',daten()),/p999/);
});
test('Allergenseite zur kleinen Karte: nur deren Artikel, bei Sushi immer mit den drei Beilagen',()=>{
 const seite=(d,karte)=>allergeneSeite(ladeBetreiber(null,{}),d,karte),namen=s=>[...s.matchAll(/<p><strong>([^<]+)<\/strong><br>/g)].map(m=>m[1]);
 const ohne=seite(daten('p003'),['p003']);assert.deepEqual(namen(ohne),['Edamame']);assert.doesNotMatch(ohne,/Wasabi|Noch offen/);
 assert.deepEqual(namen(seite(daten('p017','p066','p069','p072'),['p017'])),['Maguro Maki','Ingwer','Wasabi','Sojasauce']);
 assert.equal(namen(seite(daten())).length,75);assert.match(seite(daten('p008','p067'),['p008','p067']),/siehe „Extras“: Spicy Mayonnaise\./);
});
test('Live-Build verlangt trotz kleiner Karte weiterhin alle Angaben; Test-Build nimmt nichts Ungeprüftes',()=>{
 const build=env=>{try{execFileSync(process.execPath,[path.join(ROOT,'scripts/build.mjs')],{env:{...process.env,NEBU_TEILKARTE:'p017',NEBU_ENTWURF:'',...env},stdio:'pipe'});return ''}catch(e){return String(e.stderr)}};
 assert.match(build({NEBU_ENV:'live'}),/Live-Build gestoppt[^]*Allergene und Zusatzstoffe/);
 const geprueft=JSON.parse(fs.readFileSync(path.join(ROOT,'shop-addon/allergene.json'),'utf8')).gerichte;if(!geprueft.p017)assert.match(build({NEBU_ENV:'test'}),/nicht vollständig geprüft/);
});
test('Shopseite: ohne kleine Karte unverändert, sonst wird vor dem Zeichnen gekürzt',()=>{
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');assert.equal(kuerzeShop(html,null),html);
 const kurz=kuerzeShop(html,['p017']);assert.ok(kurz.indexOf('const KARTE=')>kurz.indexOf('const menu = [')&&kurz.indexOf('const KARTE=')<kurz.indexOf('\nrenderCategoryNavigation();'));
 assert.throws(()=>kuerzeShop('<html>',['p017']),/nicht eindeutig/);
});
