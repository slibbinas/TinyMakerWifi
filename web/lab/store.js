/* ---------- STORE ----------
   The browser (IndexedDB) always has everything; the printer's card gets a copy whenever
   the printer is idle (/api/lab/*, folder /tmlab). One file per resin, one per photo.
   rec: id -> {id, rec, srev, dirty}   srev = the revision last seen on the card
   ph:  name -> {name, blob, up}       up = already on the card
   del: name -> {name}                 files still to be deleted there
   Writing checks the revision on the card first: two devices never overwrite each other
   silently. */
const DB='tmlab-'+location.host;
let db=null,RECS={},DIRTY={},SREV={},SENT={},PH={},DEL={},urls={};
let SET={v:1,id:'settings',rev:0,models:{},prev:'',vat:null,owner:false};   // shared: which card model serves which test, the resin to give back, the one poured in for a test, whose printer it is
let sync={s:'idle',t:''},pushT=null;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const DEV=(()=>{try{let d=localStorage.getItem('tmLabDev');if(!d)localStorage.setItem('tmLabDev',d=uid());return d}catch(e){return uid()}})();

const idb=(store,mode,fn)=>new Promise(res=>{if(!db)return res(null);try{const tx=db.transaction(store,mode),q=fn(tx.objectStore(store));tx.oncomplete=()=>res(q?q.result:null);tx.onerror=tx.onabort=()=>res(null)}catch(e){res(null)}});
const put=(s,v)=>idb(s,'readwrite',o=>o.put(v)),drop=(s,k)=>idb(s,'readwrite',o=>o.delete(k)),all=s=>idb(s,'readonly',o=>o.getAll());
const openDb=()=>new Promise(res=>{let q;try{q=indexedDB.open(DB,1)}catch(e){return res()}
 q.onupgradeneeded=()=>{q.result.createObjectStore('rec',{keyPath:'id'});q.result.createObjectStore('ph',{keyPath:'name'});q.result.createObjectStore('del',{keyPath:'name'})};
 q.onsuccess=()=>{db=q.result;res()};q.onerror=q.onblocked=()=>res()});

/* A resin or the settings as this browser holds them. sent: the copy that went to the card last,
   noted before it goes. If its answer never comes (a reload, WiFi), that copy is known as our own. */
const putRec=(id,rec)=>put('rec',{id,rec,srev:SREV[id]||0,dirty:DIRTY[id]?1:0,sent:SENT[id]||''}),copyOf=r=>r.rev+' '+r.upd+' '+r.dev;

/* A record may come from another browser or a hand-edited file: keep only what we know. */
const numOr=(v,d,lim)=>{v=+v;return isFinite(v)&&v>0?(lim?clamp(v,lim):v):d};
const SLUG=/^[a-z0-9_-]{1,80}$/,BUY=/^https:\/\/tinymakerwifi\.com\/[\w\/.-]{1,80}$/;
const WG=/^[\d.,]{1,8}$/;        // a weight or a density, as it was typed
const RECID=/^r-[a-z0-9]+$/;
const PHN=/^[a-z0-9-]{1,48}\.jpg$/;
function tidyTest(c){c=c||{};const a={};Object.entries(c.a||{}).forEach(([k,v])=>{if(/^[a-z]{1,8}$/.test(k))a[k]=String(v).slice(0,12)});
 return{t:numOr(c.t,14,RULES.limits.time),base:Math.round(numOr(c.base,35,RULES.limits.base)),model:String(c.model||'').slice(0,12),a,ph:(c.ph||[]).filter(p=>p&&PHN.test(p.n)).map(p=>({n:p.n,kb:Math.round(+p.kb||0)})),note:String(c.note||'').slice(0,2000),at:+c.at||0,...(c.w&&WG.test(c.w.b)?{w:{b:c.w.b,a:WG.test(c.w.a)?c.w.a:'',raw:+c.w.raw||0}}:{})}}
function tidy(r){const o=NEW(),s={...o};
 ['name','dec','step','fig','dev'].forEach(k=>{if(typeof r[k]==='string')s[k]=r[k].slice(0,60)});
 s.id=r.id;s.rev=+r.rev||0;s.upd=+r.upd||0;s.type=TYPES[r.type]?r.type:'std';s.clear=!!r.clear||r.type==='clear';s.ww=!!r.ww;s.thick=!!r.thick;s.wait=+r.wait===1?1:0;   // clear was a type until 0.1.4
 s.saved=!!r.saved;s.state=STATES.includes(r.state)?r.state:'';s.why=String(r.why||'').slice(0,80);s.stAt=+r.stAt||0;s.lh=+r.lh===.1?.1:.05;
 s.center=numOr(r.center,14,RULES.limits.time);s.base=Math.round(numOr(r.base,35,RULES.limits.base));s.bl=Math.round(numOr(r.bl,4,RULES.limits.layers));
 s.t=numOr(r.t,null,RULES.limits.time);s.start=numOr(r.start,s.center,RULES.limits.time);s.found=numOr(r.found,null,RULES.limits.time);
 ORD.forEach(id=>{if(r.sel&&id in r.sel)s.sel[id]=!!r.sel[id];const q=r.res&&r.res[id];if(!q)return;
  s.res[id]=q.st==='wait'&&q.cur?{st:'wait',cur:tidyTest(q.cur)}:{st:'done',...tidyTest(q)}});
 if(r.sel&&'plates' in r.sel&&!('steps' in r.sel))s.sel.steps=!!r.sel.plates;   // four plates until 0.1.5
 /* A test begun before 0.1.7: cubes already printed mean the first layers hold. */
 if(r.sel&&Object.keys(r.sel).length){if(!('base' in r.sel))s.sel.base=!r.known&&!(r.prints||[]).length;if(!('grey' in r.sel))s.sel.grey=s.sel.mini&&!(r.res&&r.res.mini)}
 if(r.sel&&Object.keys(r.sel).length&&!('edges' in r.sel))s.sel.edges=!s.saved&&s.state!=='finished';   // no such test before 0.3.12
 s.bases=(r.bases||[]).map(tidyTest);s.rests=(r.rests||[]).map(tidyTest);s.dens=WG.test(r.dens)?r.dens:'';s.wb=r.wb&&WG.test(r.wb.g)?{g:r.wb.g,k:String(r.wb.k||'').slice(0,80),...(r.wb.full?{full:1}:{})}:null;
 s.prints=(r.prints||[]).map(tidyTest).filter(p=>['cube','edges','town'].includes(p.model));s.figs=(r.figs||[]).map(tidyTest).filter(f=>FIG[f.a.fig]);s.clr=(r.clr||[]).map(tidyTest);
 s.later=(r.later||[]).filter(l=>T[l.id]&&/^\d{4}-\d\d-\d\d$/.test(l.d)).map(l=>({id:l.id,d:l.d}));
 if(!T[s.step])s.step=null;if(!FIG[s.fig])s.fig=null;s.cur=r.cur&&s.step?tidyTest(r.cur):null;
 /* A test judged later and opened again is one and the same, not two copies. */
 const w=s.res[s.step];if(s.cur&&w&&w.st==='wait'&&w.cur.at===s.cur.at)w.cur=s.cur;
 s.run=r.run&&typeof r.run.model==='string'&&s.step?{model:r.run.model.slice(0,64),at:+r.run.at||0,lp:+r.run.lp||0,seen:!!r.run.seen,ended:String(r.run.ended||'')}:null;
 s.tall=numOr(r.tall,null,RULES.limits.time);s.known=numOr(r.known,null,RULES.limits.time);s.from=SLUG.test(r.from)?r.from:'';s.also=SLUG.test(r.also)?r.also:'';s.slug=SLUG.test(r.slug)?r.slug:'';s.buy=BUY.test(r.buy)?r.buy:'';s.own={};Object.keys(REST_OF).forEach(k=>{const v=r.own&&r.own[k];if(typeof v==='number'&&isFinite(v)&&v>=0)s.own[k]=v});
 s.scr=V[r.scr]&&r.scr!=='home'?r.scr:'path';
 if((['eval','printed','run','ended'].includes(s.scr)&&!s.cur)||(s.scr==='advice'&&!(s.step==='base'?s.bases:s.step==='rest'?s.rests:s.prints).length)||(['print','next'].includes(s.scr)&&!s.step))s.scr='path';return s}

const setSync=(s,t)=>{sync={s,t:t||''};const e=root&&$('#sync');if(e)e.textContent=syncText()};
/* Said only when the answers are not on the printer: that they are is how it should be. */
/* Tests changed here and on another device, not decided yet: neither copy is written over the
   other. Asked when the wizard is opened, and again after the next answer given in it. */
const CLASH={};
const settled=()=>setSync(Object.keys(CLASH).length?'clash':'ok');
const syncText=()=>({clash:'Changed on another device too. The answers of this browser are not on the printer yet.',wait:'Saved in this browser only, goes to the printer when it is free.',
 err:'Saved in this browser only: '+sync.t})[sync.s]||'';
/* Why the card cannot be used right now; '' = it can. */
const cardBusy=()=>{const s=B.status();return!s||s.busy?'wait':!s.sdReady?'no SD card':''};
const save=()=>{if(S&&S!==draft&&!(blank(S)&&!RECS[S.id]))mark(S);schedule()};
function mark(r){if(seen())delete CLASH[r.id];r.upd=Date.now();if(r.id!=='settings'){r.dev=DEV;RECS[r.id]=r;sayRuns()}DIRTY[r.id]=1;putRec(r.id,r)}
const schedule=()=>{clearTimeout(pushT);pushT=setTimeout(()=>flush().catch(()=>{}),1200)};

/* ---- card access ----
   Reading and writing never overlap: a list read before a write would look as if the
   new file had been deleted on another device. */
let queue=Promise.resolve(),working=0;
const inTurn=fn=>()=>{working++;const p=queue.then(fn);queue=p.catch(()=>{}).then(()=>{working--});return p};
const readCard=async name=>{const r=await fetch('/api/lab/file?name='+name,{cache:'no-store'});if(r.status===404)return null;if(!r.ok)throw Object.assign(new Error('HTTP '+r.status),{busy:r.status===409});
 const j=await r.json();if(!j||typeof j!=='object')throw new Error('bad file');return j};
const writeCard=async(name,blob)=>{const f=new FormData();f.append('file',blob,name);return B.api('/api/lab/file',{method:'POST',body:f},60000)};
const photosOf=r=>{const n=[];const add=c=>c&&(c.ph||[]).forEach(p=>n.push(p.n));r.bases.forEach(add);r.rests.forEach(add);r.prints.forEach(add);r.figs.forEach(add);r.clr.forEach(add);add(r.cur);Object.values(r.res).forEach(q=>{add(q);add(q.cur)});return[...new Set(n)]};

/* Push everything that is dirty. Returns when the card holds it (or throws with .why). */
const flush=inTurn(async()=>{
 const ids=Object.keys(DIRTY).filter(id=>!CLASH[id]);if(!ids.length&&!Object.keys(DEL).length&&!Object.values(PH).some(p=>!p.up))return;
 const why=cardBusy();if(why){setSync(why==='wait'?'wait':'err',why);throw new Error(why)}
 try{setSync('work');
  for(const id of ids){const r=id==='settings'?SET:RECS[id];if(!r){delete DIRTY[id];continue}
   if(id!=='settings')for(const n of photosOf(r)){const p=PH[n];if(p&&!p.up){await writeCard(n,p.blob);p.up=true;put('ph',p)}}
   const there=await readCard(id+'.json');
   if(there&&(+there.rev||0)>(SREV[id]||0)){if(!await settle(id,there))continue}
   const rev=Math.max(SREV[id]||0,there?+there.rev||0:0)+1,cur=id==='settings'?SET:RECS[id],stamp=cur.upd,body=JSON.stringify({ok:true,...cur,rev});
   SENT[id]=copyOf({...cur,rev});await putRec(id,cur);
   await writeCard(id+'.json',new Blob([body],{type:'application/json'}));
   cur.rev=rev;SREV[id]=rev;if(cur.upd===stamp)delete DIRTY[id];putRec(id,cur)}
  for(const n of Object.keys(DEL)){await B.api('/api/lab/delete',{method:'POST',body:new URLSearchParams({name:n})});delete DEL[n];drop('del',n)}
  settled()}
 catch(e){setSync(e.busy||cardBusy()==='wait'?'wait':'err',e.message);throw e}
 if(Object.keys(DIRTY).some(id=>!CLASH[id]))schedule()});

/* The card holds a newer copy than the one we started from. Returns true = write ours,
   false = theirs is taken, or not decided (CLASH). */
async function settle(id,there){
 if(id==='settings'){SET={...SET,models:{...(there.models||{}),...SET.models},prev:SET.prev||String(there.prev||''),vat:there.vat&&RECID.test(there.vat.id)?{id:there.vat.id,sel:String(there.vat.sel||'')}:SET.vat,owner:SET.owner||there.owner===true};SREV[id]=+there.rev||0;return true}
 if(copyOf(there)===SENT[id]){SREV[id]=+there.rev||0;return true}
 const mine=RECS[id],k=await ask('Changed on another device',esc(mine.name||'This resin')+': '+'the printer has newer answers than this browser. Which ones stay?',
  [['The ones on the printer','there'],['The ones in this browser','mine']]);
 if(k===null){CLASH[id]=1;settled();sayRuns();return false}
 delete CLASH[id];
 if(k==='mine'){SREV[id]=+there.rev||0;return true}
 adopt(id,there);if(S&&S.id===id){S=RECS[id];draw()}return false}
function adopt(id,there){const r=tidy({...there,id});RECS[id]=r;SREV[id]=r.rev;delete DIRTY[id];putRec(id,r)}

/* Read the card: what is new there comes here. */
let cardRead=false;                // until then an empty table may only mean: not read yet
const sayRead=()=>{if(!S&&!Object.keys(RECS).length)draw()};
const pull=inTurn(async()=>{
 if(cardBusy()==='wait'){setSync('wait');sayRead();return false}
 const fail=t=>{setSync('err',t);cardRead=true;sayRead();return false};
 if(cardBusy())return fail(cardBusy());
 let list;try{list=(await B.api('/api/lab/files',null,15000)).files}catch(e){return fail(e.message)}
 if(!Array.isArray(list))return fail('this firmware cannot store the tests');
 const names=list.map(f=>f.name),homeNow=!S;let changed=false;
 for(const n of names){const id=n.replace(/\.json$/,'');if(id!=='settings'&&!RECID.test(id)||DEL[n]||CLASH[id])continue;
  try{const there=await readCard(n);if(!there)continue;const rev=+there.rev||0;
   if(id==='settings'){if(rev>(SREV.settings||0)){await settle(id,there);putRec(id,SET)}continue}
   if(rev<=(SREV[id]||0)&&RECS[id])continue;
   if(RECS[id]&&DIRTY[id]){if(await settle(id,there))schedule()}else{adopt(id,there);if(S&&S.id===id)S=RECS[id]}changed=true}catch(e){if(e.busy)return changed}}
 /* Gone from the card after having been there: deleted on another device. An empty list is
    more likely another or a freshly formatted card, so it deletes nothing here. */
 if(names.length)for(const id of Object.keys(RECS))if(SREV[id]&&!DIRTY[id]&&!names.includes(id+'.json')&&names.length<64){delete RECS[id];delete SREV[id];drop('rec',id);if(S&&S.id===id)S=null;changed=true}
 cardRead=true;sayRuns();if(sync.s!=='err'||!Object.keys(DIRTY).length)settled();if(changed||homeNow&&!S)draw();if(Object.keys(DIRTY).some(id=>!CLASH[id]))schedule();return true});

async function removeRec(id){const r=RECS[id];if(!r)return;photosOf(r).forEach(dropPhoto);delete RECS[id];delete DIRTY[id];delete CLASH[id];drop('rec',id);if(SREV[id]){DEL[id+'.json']=1;put('del',{name:id+'.json'})}delete SREV[id];sayRuns();schedule()}
function dropPhoto(n){const p=PH[n];delete PH[n];drop('ph',n);if(urls[n]){URL.revokeObjectURL(urls[n]);delete urls[n]}if(!p||p.up){DEL[n]=1;put('del',{name:n})}}

/* ---- photos ---- */
async function shrink(f){const b=await createImageBitmap(f,{imageOrientation:'from-image'}),k=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;c.getContext('2d').drawImage(b,0,0,c.width,c.height);
 let q=.82,o;do{o=await new Promise(r=>c.toBlob(r,'image/jpeg',q));q-=.15}while(o&&o.size>880000&&q>.2);if(!o)throw new Error('no image');return o}
function addPhoto(id,blob){const name=id+'-p'+uid()+'.jpg',p={name,blob,up:false};PH[name]=p;put('ph',p);return{n:name,kb:Math.round(blob.size/1024)}}
const photo=p=>`<img data-ph="${p.n}" alt="">`;
const photoBlob=async n=>{if(PH[n])return PH[n].blob;const r=await fetch('/api/lab/file?name='+n);if(!r.ok)throw new Error('HTTP '+r.status);const blob=await r.blob();PH[n]={name:n,blob,up:true};put('ph',PH[n]);return blob};
/* Photos of other devices sit on the card; while it prints they stay blank. */
async function fillPhotos(at=root){for(const i of at.querySelectorAll('img[data-ph]')){const n=i.dataset.ph;try{if(!urls[n])urls[n]=URL.createObjectURL(await photoBlob(n));i.src=urls[n]}catch(e){i.title='The photo is on the printer, readable when it is free'}}}

async function loadStore(){await openDb();
 for(const x of await all('rec')||[]){SREV[x.id]=x.srev;SENT[x.id]=x.sent;if(x.dirty)DIRTY[x.id]=1;if(x.id==='settings')SET={...SET,...x.rec};else RECS[x.id]=tidy(x.rec)}
 for(const p of await all('ph')||[])PH[p.name]=p;for(const d of await all('del')||[])DEL[d.name]=1}
