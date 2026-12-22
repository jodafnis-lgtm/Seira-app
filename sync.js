(()=>{
const metaKey='seira-share-1', info=get('mode'), enc=new TextEncoder();
let state,busy=false,conflict=false,queued=false;
try{state=JSON.parse(localStorage.getItem(metaKey))}catch{}
const hex=a=>Array.from(new Uint8Array(a),v=>v.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const channel=async secret=>crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),v=>parseInt(v,16)),'AES-GCM',false,['encrypt','decrypt']);
async function request(secret,rev='',body){
 const payload={room:await hash(secret),rev};
 if(body){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await channel(secret),enc.encode(body));
  const packed=new Uint8Array(12+ct.byteLength);packed.set(iv);packed.set(new Uint8Array(ct),12);
  payload.data=btoa(Array.from(packed,c=>String.fromCharCode(c)).join(''));
 }
 const res=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error(String(res.status));
 const out=await res.json();
 if(out.same)return out;
 if(!out.rev)throw Error('version');
 if(!body){
  const bytes=Uint8Array.from(atob(out.data),c=>c.charCodeAt(0));
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},await channel(secret),bytes.slice(12));
  out.body=new TextDecoder().decode(raw);
  const x=JSON.parse(out.body);
  if(![x.groups,x.people,x.tasks,x.logs].every(Array.isArray))throw Error('format');
 }
 return out
}
function bar(label){
 info.innerHTML='<small>'+label+'</small><button class="mutedBtn" id="invite">'+(state?'Πρόσκληση':'Κοινή χρήση')+'</button>';
 get('invite').onclick=invite
}
function link(){return location.origin+'/#join='+state.secret}
async function invite(){
 if(busy)return;
 if(!state){
  if(temporary||!confirm('Να μοιραστείς τη διμοιρία με τις ομάδες, το ιστορικό και τις εξαιρέσεις; Όποιος έχει τον ιδιωτικό σύνδεσμο μπορεί να βλέπει και να αλλάζει όλα τα στοιχεία.'))return;
  busy=true;bar('Δημιουργία συνδέσμου…');
  try{
   const secret=hex(crypto.getRandomValues(new Uint8Array(32))),body=JSON.stringify(db);
   const result=await request(secret,'',body);
   remember(secret,result.rev,await hash(body),body);bar('Κοινή λίστα · Συγχρονίστηκε')
  }catch{bar('Αποτυχία σύνδεσης · Δοκίμασε ξανά');return}finally{busy=false}
 }
 const url=link();
 try{
  if(navigator.share){await navigator.share({title:'Σειρά',url});return}
  await navigator.clipboard.writeText(url);bar('Ο ιδιωτικός σύνδεσμος αντιγράφηκε')
 }catch(e){if(e.name!=='AbortError')prompt('Αντιγραφή ιδιωτικού συνδέσμου',url)}
}
function remember(secret,rev,base,snapshot){
 const next={secret,rev,base,snapshot};localStorage.setItem(metaKey,JSON.stringify(next));state=next
}
async function apply(secret,out,expected=JSON.stringify(db)){
 const base=await hash(out.body);
 if(get('modal').open||draft.length||JSON.stringify(db)!==expected)return false;
 localStorage.setItem(key,out.body);
 remember(secret,out.rev,base,out.body);
 for(const k of Object.keys(db))delete db[k];
 Object.assign(db,JSON.parse(out.body));updateOutdoorSlots();render();return true
}
async function join(){
 const match=location.hash.match(/^#join=([a-f0-9]{64})$/);
 if(!match)return;
 const secret=match[1];
 if(state?.secret===secret){history.replaceState(null,'','/');return}
 if(busy||temporary)return;
 busy=true;bar('Έλεγχος πρόσκλησης…');
 try{
  const out=await request(secret);
  const x=JSON.parse(out.body);
  if((db.people.length||db.logs.length||state)&&!confirm('Σύνδεση στην κοινή λίστα ('+x.people.length+' άτομα); Η τρέχουσα λίστα θα μείνει στην «Προηγούμενη λίστα» της συσκευής.')){history.replaceState(null,'','/');bar(state?'Κοινή λίστα':'Τοπική λίστα');return}
  if(db.people.length||db.logs.length||state)localStorage.setItem(key+'-previous',JSON.stringify(db));
  if(!await apply(secret,out))throw Error();
  history.replaceState(null,'','/');bar('Κοινή λίστα · Συνδέθηκε')
 }catch{bar('Η πρόσκληση δεν άνοιξε · Κάνε ανανέωση')}finally{busy=false}
}
function reasonAt(data,d,id){
 return data?.away?.[d]?.includes(id)?data.reasons?.[d]?.[id]||'Άλλο':null
}
function mergeLists(before,local,remote){
 const core=({away,reasons,...other})=>JSON.stringify(other);
 const a=core(local),b=core(remote),c=before&&core(before);
 if(a!==b&&a!==c&&b!==c)return null;
 const merged={...(a===c?remote:local),away:{},reasons:{}};
 const people=new Set(merged.people.map(p=>p.id));
 const days=new Set([...Object.keys(before?.away||{}),...Object.keys(local.away||{}),...Object.keys(remote.away||{})]);
 for(const d of days){
  const ids=new Set([...(before?.away?.[d]||[]),...(remote.away?.[d]||[]),...(local.away?.[d]||[])]);
  for(const id of ids){
   const here=reasonAt(local,d,id),there=reasonAt(remote,d,id),old=reasonAt(before,d,id);
   const value=here===old?there:here;
   if(!value)continue;
   if(!people.has(id)){if(here!==old||there!==old)return null;continue}
   (merged.away[d]??=[]).push(id);
   (merged.reasons[d]??={})[id]=value;
  }
 }
 return merged
}
function replaceMemory(data){
 for(const k of Object.keys(db))delete db[k];
 Object.assign(db,data);render()
}
function pause(out){
 conflict=true;
 bar('Αλλαγές αποθηκευμένες εδώ · Παύση συγχρονισμού');
 get('invite').textContent='Έλεγχος διαφορών';
 get('invite').onclick=()=>{
  const body=JSON.stringify(db);
  if(!confirm('Διαφέρουν και οι ομάδες ή οι αναθέσεις. Να κρατηθεί η λίστα αυτού του κινητού ως κοινή; Οι εξαιρέσεις θα συνδυαστούν. Η άλλη έκδοση θα φυλαχτεί στην Προηγούμενη λίστα. Ακύρωση για να μη γίνει αλλαγή.'))return;
  const remote=JSON.parse(out.body),local=JSON.parse(body);
  const merged=mergeLists(state.snapshot?JSON.parse(state.snapshot):null,local,{...local,away:remote.away,reasons:remote.reasons});
  if(!merged){alert('Υπάρχουν εξαιρέσεις για άτομα που λείπουν από τη λίστα. Οι αλλαγές μένουν εδώ.');return}
  localStorage.setItem(key+'-previous',out.body);
  replaceMemory(merged);persist();state.rev=out.rev;conflict=false;run()
 }
}
async function sync(){
 if(!state||temporary||conflict||location.hash.startsWith('#join='))return;
 if(busy){queued=true;return}
 if(document.hidden||get('modal').open||draft.length)return;
 busy=true;
 try{
  const body=JSON.stringify(db),base=await hash(body);
  const changed=base!==state.base;
  if(!changed&&!state.snapshot)remember(state.secret,state.rev,base,body);
  if(changed)bar('Αποθηκεύτηκε εδώ · Συγχρονισμός…');
  let out;
  try{out=await request(state.secret,state.rev,changed?body:undefined)}
  catch(e){
   if(e.message!=='409')throw e;
   out=await request(state.secret);
   if(get('modal').open||draft.length||JSON.stringify(db)!==body){queued=true;return}
   const remote=JSON.parse(out.body),local=JSON.parse(body);
   upgradeDuties(remote);
   const before=state.snapshot?JSON.parse(state.snapshot):null;
   if(before)upgradeDuties(before);
   const merged=mergeLists(before,local,remote);
   if(!merged){pause(out);return}
   const next=JSON.stringify(merged);
   const remoteHash=await hash(out.body);
   if(get('modal').open||draft.length||JSON.stringify(db)!==body){queued=true;return}
   localStorage.setItem(key,next);
   remember(state.secret,out.rev,remoteHash,out.body);
   replaceMemory(merged);
   if(next!==out.body){
    const result=await request(state.secret,out.rev,next);
    remember(state.secret,result.rev,await hash(next),next)
   }
   bar('Κοινή λίστα · Συγχρονίστηκε');return
  }
  if(changed)remember(state.secret,out.rev,base,body);
  else if(!out.same&&out.rev!==state.rev&&!await apply(state.secret,out,body))return;
  bar('Κοινή λίστα · Συγχρονίστηκε')
 }catch{bar('Τοπική αποθήκευση · Αναμονή συγχρονισμού')}
 finally{busy=false;if(queued){queued=false;queueMicrotask(run)}}
}
const run=()=>{if(!conflict)return sync()};
addEventListener('storage',e=>{
 if(e.key!==key&&e.key!==metaKey)return;
 if(!state||busy||conflict||temporary||get('modal').open||draft.length)return;
 const latest=JSON.parse(localStorage.getItem(metaKey)||'null');
 if(latest?.secret!==state.secret)return;
 if(state.snapshot===JSON.stringify(db)&&latest.snapshot===localStorage.getItem(key)){
  state=latest;replaceMemory(JSON.parse(latest.snapshot));bar('Κοινή λίστα · Συγχρονίστηκε')
 }else run()
});
get('modal').addEventListener?.('close',()=>{if(state&&!busy)run()});
bar(state?'Συγχρονισμός…':'Μόνο στη συσκευή');
addEventListener('hashchange',join);addEventListener('online',run);document.addEventListener('visibilitychange',run);
addEventListener('saved',()=>queueMicrotask(run));setInterval(run,20000);join().then(run)
})();
