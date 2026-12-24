// Gibt Speisekarte und Kürzel als JSON für tools/allergene-liste.py aus.
import fs from 'node:fs';
import vm from 'node:vm';
import {ALLERGENE,ZUSATZSTOFFE,KINDERHINWEIS,speisen} from './allergene.mjs';
const s=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8'),i=s.indexOf('const menu = ['),e=s.indexOf('\n];',i)+3;
const menu=vm.runInNewContext(s.slice(i,e).replace('const menu','var menu')+';menu'),text=new Map(menu.flatMap(c=>c.items.map(x=>[c.category+'||'+x.name,x.description||''])));
console.log(JSON.stringify({allergene:Object.entries(ALLERGENE),zusatzstoffe:Object.entries(ZUSATZSTOFFE),kinderhinweis:KINDERHINWEIS,speisen:speisen.map(c=>{const t=text.get(c.category+'||'+c.name);if(t===undefined)throw Error('Nicht in der Karte: '+c.name);return {id:c.id,kategorie:c.category,name:c.name,text:t,sauce:!!c.saucen}})}));
