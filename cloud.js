// Gives the booking page its sign-in, shared database and photos, and keeps a copy of both on the phone
// so that the app opens and works with no connection.
{
const $=i=>document.getElementById(i),ls={get:k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const idb=(mode,f)=>new Promise((y,n)=>{const q=indexedDB.open('photo-cache',1);q.onupgradeneeded=()=>q.result.createObjectStore('p');q.onerror=()=>n(q.error);q.onsuccess=()=>{const t=q.result.transaction('p',mode),x=f(t.objectStore('p'));t.oncomplete=()=>{y(x.result);q.result.close()};t.onerror=t.onabort=()=>{n(t.error);q.result.close()}}});
const code=e=>({code:['permission-denied','invalid-argument','not-found'].includes(e?.code)?'invalid_argument':'unavailable',message:e?.message||''});
const wrap=p=>p.catch(e=>{throw code(e)});
let ready;const signedIn=new Promise(r=>ready=r);
let app,auth,fs;
if(window.FB?.apiKey){
  app=firebase.initializeApp(FB);auth=firebase.auth();fs=firebase.firestore();
  if(window.EMU){auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});fs.useEmulator('127.0.0.1',8080)}
  auth.onAuthStateChanged(u=>{$('login').hidden=!!u;$('app').hidden=!u;$('leave').hidden=!u;if(u)ready(u)});
}else $('login').hidden=false;
const WHY={'auth/network-request-failed':'ماكو إنترنت. أول دخول يحتاج إنترنت، وبعدها يفتح بدونه.','auth/too-many-requests':'محاولات هواية. انتظر شوية وجرب.'};
$('login').onsubmit=async e=>{e.preventDefault();const b=$('lgo');b.disabled=true;$('lerr').textContent='';
  try{await auth.signInWithEmailAndPassword($('lmail').value.trim().toLowerCase().replace(/^[^@]+$/,'$&@hojozat.example'),$('lpass').value);$('lpass').value=''}catch(x){$('lerr').textContent=!auth?'التطبيق بعده ما مربوط.':WHY[x.code]||'اسم الدخول أو كلمة السر غلط.'}b.disabled=false};
$('leave').onclick=async()=>{
  const waiting=(ls.get('outbox')||[]).length;
  if(waiting)return window.say('أكو حجوزات بعدها ما مرفوعة. انتظر الإنترنت وبعدها اطلع.');
  if(!await window.sure('تطلع من حسابك؟','تحتاج اسم الدخول وكلمة السر وإنترنت حتى تدخل مرة ثانية.','إي، اطلع'))return;
  await auth.signOut();for(const k of['bookings','owner','outbox'])localStorage.removeItem(k);await idb('readwrite',s=>s.clear()).catch(()=>{});location.reload()};

const snap=d=>({id:d.id,exists:d.exists,data:()=>d.data(),metadata:d.metadata}),server={source:'server'};
const doc=p=>({get:()=>wrap(fs.doc(p).get(server).then(snap)),set:d=>wrap(fs.doc(p).set(d)),update:d=>wrap(fs.doc(p).update(d)),delete:()=>wrap(fs.doc(p).delete())});
const list=(rows,fromCache)=>({docs:Object.entries(rows).map(([id,d])=>({id,exists:true,data:()=>d})),metadata:{fromCache}});
const db={doc,collection:c=>({onSnapshot(next,err){
  const saved=ls.get(c);if(saved)next(list(saved,true));let live=false;
  return fs.collection(c).onSnapshot({includeMetadataChanges:true},s=>{
    if(s.metadata.fromCache&&!live)return;live=true;
    const rows=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));if(!s.metadata.fromCache)ls.set(c,rows);next(list(rows,s.metadata.fromCache))},e=>err?.(code(e)))}})};

// photos: one small document each, copied to the phone the first time they are seen
const urls=new Map(),asked=new Set();
const have=(id,b)=>{urls.set(id,URL.createObjectURL(b));dispatchEvent(new Event('photo'))};
window.photoSrc=id=>{
  if(!/^[\w-]+$/.test(id||''))return'';if(urls.has(id))return urls.get(id);
  if(!asked.has(id)){asked.add(id);(async()=>{
    let b=await idb('readonly',s=>s.get(id)).catch(()=>null);
    if(!b){await signedIn;const x=await fs.doc('photos/'+id).get(server);if(!x.exists)return;b=new Blob([x.data().jpeg.toUint8Array()],{type:'image/jpeg'});idb('readwrite',s=>s.put(b,id)).catch(()=>{})}
    have(id,b)})().catch(()=>setTimeout(()=>{asked.delete(id);if(navigator.onLine)dispatchEvent(new Event('photo'))},15000))}
  return''};
addEventListener('online',()=>dispatchEvent(new Event('photo')));
const smaller=async b=>{for(const[side,q]of[[1200,.75],[1000,.65],[800,.55]]){if(b.size<4e5)break;const u=URL.createObjectURL(b);try{const i=new Image();i.src=u;await i.decode();const k=Math.min(1,side/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=i.naturalWidth*k;c.height=i.naturalHeight*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);b=await new Promise(y=>c.toBlob(y,'image/jpeg',q))}finally{URL.revokeObjectURL(u)}}return b};
const assets={
  async upload(b){b=await smaller(b);const r=fs.collection('photos').doc();await wrap(r.set({jpeg:firebase.firestore.Blob.fromUint8Array(new Uint8Array(await b.arrayBuffer()))}));await idb('readwrite',s=>s.put(b,r.id)).catch(()=>{});asked.add(r.id);have(r.id,b);return{id:r.id}},
  async delete(id){await wrap(fs.doc('photos/'+id).delete());idb('readwrite',s=>s.delete(id)).catch(()=>{});return{deleted:true}}};
// only the owner may read owner/*; the answer is remembered for the times with no connection
const user={async isOwner(){const known=ls.get('owner');const ask=fs.doc('owner/me').get(server).then(()=>true,e=>{if(e.code==='permission-denied')return false;throw e}).then(v=>{ls.set('owner',v);return v});if(known!==null){ask.catch(()=>{});return known}return ask}};
window.claude={use:async n=>{await signedIn;return({db,assets,user})[n]??null}};
navigator.storage?.persist?.().catch(()=>{});
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
