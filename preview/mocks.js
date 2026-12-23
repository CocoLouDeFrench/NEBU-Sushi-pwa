// Attrappen für Netlify Blobs, Netlify Database und Web-Push.
const START={statusMode:'auto',prepTime:'ca. 35 Minuten',soldOut:[]};
let blobs=new Map([['state',START]]);
export const resetBlobs=()=>{blobs=new Map([['state',START]])};
export const getStore=()=>({get:async k=>structuredClone(blobs.get(k)??null),set:async(k,v)=>{blobs.set(k,typeof v==='string'?JSON.parse(v):v)},setJSON:async(k,v)=>{blobs.set(k,v)}});
export const getDatabase=()=>{throw Error('nur Testdatenbank')};
export default {setVapidDetails(){},sendNotification:async()=>{}};
