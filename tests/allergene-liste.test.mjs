// Allergenliste (tools/allergene-liste.py): ausfüllen mit Beispieldaten, einlesen, Mixboxen gegen ihre Beschreibung in der Karte prüfen.
// Benötigt python3 mit openpyxl, sonst wird übersprungen. Echte Angaben werden hier nie verändert.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {execFileSync,spawnSync} from 'node:child_process';
import {catalog,lookup} from '../netlify/functions/nebu-catalog.mjs';
import {ladeAllergene,speisen} from '../scripts/allergene.mjs';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const skip=spawnSync('python3',['-c','import openpyxl']).status!==0&&'python3 mit openpyxl fehlt';
const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'nebu-allergene-'));test.after(()=>fs.rmSync(TMP,{recursive:true,force:true}));
const LISTE=path.join(TMP,'liste.xlsx'),ZIEL=path.join(TMP,'ziel.json'),werkzeug=(...a)=>spawnSync('python3',[path.join(ROOT,'tools/allergene-liste.py'),...a],{encoding:'utf8'});
// Zusammensetzung laut Shop-Karte, unabhängig von der Liste im Werkzeug
const BOXEN=['p056','p057','p058','p059','p060','p061','p062','p063','p064'];
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),i=html.indexOf('const menu = ['),e=html.indexOf('\n];',i)+3;
const menu=vm.runInNewContext(html.slice(i,e).replace('const menu','var menu')+';menu');
const karte=new Map(menu.flatMap(c=>c.items.map(x=>[c.category+'||'+x.name,x.description])));
const kurz=n=>n.replace(/\s*\((scharf|6 Stück)\)/g,'').trim(),einzeln=new Map(catalog.filter(c=>['Sashimi','Maki','Nigiri','Inside Out','Special Rolls'].includes(c.category)).map(c=>[kurz(c.name),c.id]));
const sorten=id=>{const c=lookup.get(id),t=karte.get(c.category+'||'+c.name);
 return [...t.matchAll(/(\d+) ([^,.:]+)/g)].map(m=>{const n=kurz(m[2]).replace(/^Lachs/,'Sake').replace(/^Thunfisch/,'Maguro').replace(/^Gurken? Maki/,'Kappa Maki').replace('Kürbis Maki','Kampyo Maki').replace(/^Tuna/,'Maguro').replace('California Inside-out','California Roll');const s=einzeln.get(n);assert.ok(s,c.name+': Sorte „'+m[2]+'“ nicht in der Karte');return s})};
const lookupKey=k=>catalog.find(c=>c.category+'||'+c.name===k).id;
const fuellen=(code)=>execFileSync('python3',['-c',`import sys\nfrom openpyxl import load_workbook\nwb=load_workbook(sys.argv[1]);w=wb['Liste']\nkopf={str(w.cell(4,c).value).split()[0]:c for c in range(1,w.max_column+1)}\nzeile={w.cell(r,1).value:r for r in range(5,w.max_row+1)}\n${code}\nwb.save(sys.argv[2])`,LISTE,path.join(TMP,'voll.xlsx')],{encoding:'utf8'});
// Beispiel: Jeder Artikel bekommt genau ein Allergen und einen Zusatzstoff nach seiner Nummer
const BEISPIEL=`for i,r in zeile.items():
    if str(w.cell(r,kopf['A']).value or '').startswith('='): continue
    n=int(i[1:]);a='ABCDEFGHIJKLMN'[n%14];z=str(n%12+1)
    w.cell(r,kopf[a],'x');w.cell(r,kopf[z],'x');w.cell(r,kopf['Geprüft'],'Ja')
    if a=='A': w.cell(r,kopf['Welches'],'Weizen' if n%4 else 'Gerste')
    if a=='H': w.cell(r,kopf['Welches']+1,'Mandel')
for i in ('p067','p049','p050','p052','p053','p054'):
    for q in ('p068','p067'):
        for k in 'ABCDEFGHIJKLMN':
            if w.cell(zeile[q],kopf[k]).value=='x': w.cell(zeile[i],kopf[k],'x')
        for k in range(1,13):
            if w.cell(zeile[q],kopf[str(k)]).value=='x': w.cell(zeile[i],kopf[str(k)],'x')
`;
test('leere Liste: 75 Zeilen, nichts vorausgefüllt, nichts übernommen; Bowls ohne Sauce gekennzeichnet',{skip},()=>{
 const r=werkzeug('export',LISTE);assert.equal(r.status,0,r.stderr);
 assert.match(werkzeug('import',LISTE,ZIEL).stdout,/^0 von 75 übernommen/);
 const hinweise=JSON.parse(execFileSync('python3',['-c',"import sys,json\nfrom openpyxl import load_workbook\nw=load_workbook(sys.argv[1])['Liste']\nprint(json.dumps({w.cell(r,1).value:[w.cell(r,6).value,w.cell(r,36).value] for r in range(5,w.max_row+1)}))",LISTE],{encoding:'utf8'}));
 assert.deepEqual(Object.keys(hinweise).filter(k=>/OHNE Sauce/.test(hinweise[k][0])),['p008','p009']);
 assert.deepEqual(Object.keys(hinweise).filter(k=>hinweise[k][1]),BOXEN,'„Geprüft“ rechnet nur bei den Mixboxen');
});
test('Beispieldaten: alle neun Mixboxen enthalten genau die Angaben ihrer Sorten laut Karte',{skip},()=>{
 werkzeug('export',LISTE);fuellen(BEISPIEL);const r=werkzeug('import',path.join(TMP,'voll.xlsx'),ZIEL);assert.match(r.stdout,/^75 von 75/,r.stderr);
 const g=ladeAllergene(ZIEL).gerichte;assert.equal(Object.keys(g).length,speisen.length);
 for(const id of BOXEN){const s=sorten(id);assert.ok(s.length>=3,id);assert.deepEqual([...new Set(g[id].teile)].sort(),[...new Set(s)].sort(),lookup.get(id).name+' Sorten');
  for(const f of ['a','z'])assert.deepEqual([...g[id][f]].sort(),[...new Set(s.flatMap(x=>g[x][f]))].sort(),lookup.get(id).name+' '+f);
  if(g[id].a.includes('A'))assert.deepEqual(g[id].getreide.split(', ').sort(),[...new Set(s.map(x=>g[x].getreide).filter(Boolean))].sort())}
 assert.deepEqual(g.p008.a,['I'],'Bowl ohne Sauce');assert.deepEqual(g.p065.a,['J'],'Sauce eigene Zeile');
});
test('nur „Geprüft: Ja“ zählt: eine offene Sorte hält ihre Mixboxen offen, unvollständige Angaben werden nicht übernommen',{skip},()=>{
 werkzeug('export',LISTE);fuellen(BEISPIEL+"w.cell(zeile['p026'],kopf['Geprüft']).value=None\n");
 assert.equal(werkzeug('import',path.join(TMP,'voll.xlsx'),ZIEL).status,0);const g=ladeAllergene(ZIEL).gerichte;
 assert.equal(g.p026,undefined);assert.deepEqual(BOXEN.filter(b=>!g[b]),BOXEN.filter(b=>sorten(b).includes('p026')));
 fs.rmSync(ZIEL);fuellen(BEISPIEL+"w.cell(zeile['p014'],kopf['Welches']).value=None\n");
 const r=werkzeug('import',path.join(TMP,'voll.xlsx'),ZIEL);assert.equal(r.status,1);assert.match(r.stderr,/Sake Avocado Maki: Getreideart fehlt/);assert.equal(fs.existsSync(ZIEL),false);
});
test('Farbstoffe mit Kinderhinweis: Spalte, Mixbox, falsche Angaben und Notizen',{skip},()=>{
 const rot="w.cell(zeile['p052'],kopf['1'],'x');w.cell(zeile['p052'],kopf['Farbstoff'],'E129, E 110')\n",lies=()=>werkzeug('import',path.join(TMP,'voll.xlsx'),ZIEL);
 werkzeug('export',LISTE);fuellen(BEISPIEL+rot);assert.equal(lies().status,0);const g=ladeAllergene(ZIEL).gerichte;
 assert.deepEqual(g.p052.farbstoffe,['E110','E129']);assert.deepEqual(g.p059.farbstoffe,['E110','E129']);assert.equal(g.p060.farbstoffe,undefined);
 fuellen(BEISPIEL+"w.cell(zeile['p052'],kopf['Farbstoff'],'E133')\n");assert.match(lies().stderr,/Red Dragon: „E133“/);
 fuellen(BEISPIEL+"w.cell(zeile['p052'],kopf['1']).value=None;w.cell(zeile['p052'],kopf['Farbstoff'],'E110')\n");assert.match(lies().stderr,/Red Dragon: Farbstoff E110 ohne x bei 1/);
 const notiz="from openpyxl.comments import Comment\nw.cell(zeile['p052'],3).comment=Comment('Beispiel: E110 laut Lieferant, E1101 nicht','T')\n";
 fuellen(notiz+BEISPIEL);assert.match(lies().stderr,/Red Dragon: Notiz nennt E110, die Spalte/);
 fuellen(notiz+BEISPIEL+"w.cell(zeile['p052'],kopf['Farbstoff'],'keine')\n");assert.equal(lies().status,0);
 fuellen(notiz+BEISPIEL+"w.cell(4,kopf['Farbstoff']).value=None\n");assert.match(lies().stderr,/Notiz nennt E110/,'ältere Liste ohne Spalte');
});
test('Spicy Mayonnaise: Rezeptur in der Karte und Angaben bei allen fünf Gerichten',{skip},()=>{
 assert.equal(karte.get('Extras||Spicy Mayonnaise'),'Japanische Mayonnaise mit scharfer Sriracha-Chilisauce.');assert.equal(karte.get('Extras||Japanische Mayonnaise'),'Milde japanische Mayonnaise.');
 const mit=[...karte].filter(([k,t])=>k!=='Extras||Spicy Mayonnaise'&&/Spicy Mayonnaise/.test(t)).map(([k])=>lookupKey(k)).sort();assert.deepEqual(mit,['p049','p050','p052','p053','p054']);
 assert.match(karte.get('Inside Out||Ebi Roll (scharf)'),/, mit scharfer Sriracha-Chilisauce\.$/);assert.doesNotMatch(karte.get('Inside Out||Ebi Roll (scharf)'),/Mayonnaise/,'Ebi Roll ohne Mayonnaise');
 for(const [k,t] of karte)assert.equal(/Spicy Mayonnaise(?! \(mit Sriracha\))|spezial Mayonnaise/.test(t),false,k);
 werkzeug('export',LISTE);const lies=(weg)=>{fuellen(BEISPIEL+weg);return werkzeug('import',path.join(TMP,'voll.xlsx'),ZIEL)};
 for(const id of mit){const r=lies(`w.cell(zeile['${id}'],kopf['L']).value=None\n`);assert.equal(r.status,1,id);assert.ok(r.stderr.includes(lookup.get(id).name+': enthält Spicy Mayonnaise, dort steht zusätzlich L'),r.stderr)}
 assert.match(lies("w.cell(zeile['p067'],kopf['M']).value=None\n").stderr,/Spicy Mayonnaise: enthält Japanische Mayonnaise, dort steht zusätzlich M/);
});
test('Mixboxen und Saucen heißen in der Karte wie die einzelnen Sorten',()=>{assert.doesNotMatch(html,/tataki|hausgemacht/i)});
test('im Repository steht nur, was der Inhaber geprüft hat',()=>{const d=JSON.parse(fs.readFileSync(path.join(ROOT,'shop-addon/allergene.json'),'utf8'));if(!d.stand)assert.deepEqual(d.gerichte,{})});
