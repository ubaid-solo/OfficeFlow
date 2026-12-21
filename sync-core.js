/* OfficeFlow V3: conservative field/record-level three-way merge and encrypted device drafts. */
(() => {
 'use strict';
 const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
 const canon = v => v === undefined ? 'undefined' : v===null || typeof v!=='object' ? JSON.stringify(v) : Array.isArray(v) ? '['+v.map(canon).join(',')+']' : '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
 const equal=(a,b)=>canon(a)===canon(b);
 const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const keyed=v=>Array.isArray(v)&&v.every(x=>obj(x)&&typeof x.id==='string')&&new Set(v.map(x=>x.id)).size===v.length;
 function merge(base,local,remote){
   const conflicts=[];
   function walk(b,l,r,path){
     if(equal(l,r))return clone(l);
     if(equal(l,b))return clone(r);
     if(equal(r,b))return clone(l);
     if(keyed(b||[])&&keyed(l)&&keyed(r)){
       const bm=new Map((b||[]).map(x=>[x.id,x])),lm=new Map(l.map(x=>[x.id,x])),rm=new Map(r.map(x=>[x.id,x]));
       const ids=[...new Set([...l.map(x=>x.id),...r.map(x=>x.id)])];
       return ids.map(id=>walk(bm.get(id),lm.get(id),rm.get(id),path+' / '+id)).filter(x=>x!==undefined);
     }
     if(obj(b)&&obj(l)&&obj(r)){
       const out={};
       for(const k of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){
         if(['__proto__','prototype','constructor'].includes(k))continue;
         // Timestamps are metadata, not actual content conflicts.
         if(k==='updatedAt'){out[k]=[l[k],r[k]].filter(Boolean).sort().pop();continue;}
         if(k==='activeProjectId'){out[k]=null;continue;}
         const v=walk(b[k],l[k],r[k],path+' / '+k);if(v!==undefined)out[k]=v;
       }
       return out;
     }
     conflicts.push(path);return clone(l);
   }
   return {value:walk(base,local,remote,'Workspace'),conflicts};
 }
 function allFileIds(workspace){
   const result=new Set();
   function record(r){for(const a of r?.attachments||[])if(a&&typeof a.id==='string')result.add(a.id);}
   function project(p){for(const k of ['tasks','articles','research','audits','strategies'])for(const r of p?.[k]||[])record(r);}
   for(const p of workspace?.projects||[])project(p);
   for(const e of workspace?.trash||[]){if(e.collection==='projects')project(e.item);else record(e.item);}
   return result;
 }
 // The non-exportable device key is stored in IndexedDB. This protects against
 // casual plaintext disclosure; it is not encryption from someone controlling
 // this browser profile. Drafts are read only after verified account login.
 let dbPromise;
 function db(){if(!globalThis.indexedDB||!crypto.subtle)return Promise.reject(Error('Encrypted draft storage unavailable'));
   if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open('officeflow_v3_private_drafts',1);req.onupgradeneeded=()=>req.result.createObjectStore('records');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});return dbPromise;
 }
 async function read(key){const d=await db();return new Promise((res,rej)=>{const r=d.transaction('records').objectStore('records').get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
 async function write(key,value){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction('records','readwrite');if(value===undefined)tx.objectStore('records').delete(key);else tx.objectStore('records').put(value,key);tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error);});}
 let queue=Promise.resolve();
 const serial=f=>{const p=queue.then(f);queue=p.catch(()=>{});return p;};
 const vault={
   save:(uid,payload)=>serial(async()=>{let key=await read('key:'+uid);if(!key){key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await write('key:'+uid,key);}
      const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=new TextEncoder().encode(JSON.stringify(payload));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(uid)},key,bytes);
      await write('draft:'+uid,{iv,data});}),
   load:uid=>serial(async()=>{const key=await read('key:'+uid),r=await read('draft:'+uid);if(!key||!r)return null;return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:r.iv,additionalData:new TextEncoder().encode(uid)},key,r.data)));}),
   clear:uid=>serial(()=>write('draft:'+uid,undefined))
 };
 globalThis.OfficeSync={merge,allFileIds,vault,clone,equal};
})();
