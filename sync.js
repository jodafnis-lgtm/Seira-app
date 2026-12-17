(()=>{
const metaKey='seira-share-1', info=get('mode'), enc=new TextEncoder();
let state,busy=false,conflict=false;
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
   remember(secret,result.rev,await hash(body));bar('Κοινή λίστα · Συγχρονίστηκε')
  }catch{bar('Αποτυχία σύνδεσης · Δοκίμασε ξανά');return}finally{busy=false}
 }
 const url=link();
 try{
  if(navigator.share){await navigator.share({title:'Σειρά',url});return}
  await navigator.clipboard.writeText(url);bar('Ο ιδιωτικός σύνδεσμος αντιγράφηκε')
 }catch(e){if(e.name!=='AbortError')prompt('Αντιγραφή ιδιωτικού συνδέσμου',url)}
}
function remember(secret,rev,base){
 const next={secret,rev,base};localStorage.setItem(metaKey,JSON.stringify(next));state=next
}
async function apply(secret,out){
 const base=await hash(out.body);
 if(get('modal').open||draft.length)return false;
 localStorage.setItem(key,out.body);
 remember(secret,out.rev,base);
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
async function sync(){
 if(!state||busy||temporary||document.hidden||get('modal').open||draft.length||location.hash.startsWith('#join='))return;
 busy=true;
 try{
  const body=JSON.stringify(db),base=await hash(body);
  const changed=base!==state.base;
  if(changed)bar('Αποστολή αλλαγών…');
  let out;
  try{out=await request(state.secret,state.rev,changed?body:undefined)}
  catch(e){
   if(e.message!=='409')throw e;
   out=await request(state.secret);
   const remote=JSON.parse(out.body);
   reviseOutdoor(remote);moveDecemberPlan(remote);
   if(JSON.stringify(remote)!==body){
    if(get('modal').open||draft.length||JSON.stringify(db)!==body)return;
    if(!confirm('Άλλαξε και η άλλη συσκευή. ΟΚ για φόρτωση της κοινής έκδοσης και διατήρηση της δικής σου στην Προηγούμενη λίστα. Ακύρωση για παύση συγχρονισμού.')){
     conflict=true;bar('Παύση · Διαφορετικές αλλαγές');get('invite').textContent='Επανέλεγχος';get('invite').onclick=()=>{conflict=false;sync()};return
    }
    localStorage.setItem(key+'-previous',body);await apply(state.secret,out)
   }else remember(state.secret,out.rev,base);
   bar('Κοινή λίστα · Συγχρονίστηκε');return
  }
  if(changed)remember(state.secret,out.rev,base);
  else if(!out.same&&out.rev!==state.rev&&JSON.stringify(db)===body)await apply(state.secret,out);
  bar('Κοινή λίστα · Συγχρονίστηκε')
 }catch{bar('Εκκρεμεί συγχρονισμός · Αυτόματη επανάληψη')}
 finally{busy=false}
}
const run=()=>{if(!conflict)sync()};
bar(state?'Συγχρονισμός…':'Μόνο στη συσκευή');
addEventListener('hashchange',join);addEventListener('online',run);document.addEventListener('visibilitychange',run);
addEventListener('saved',run);setInterval(run,20000);join().then(run)
})();
