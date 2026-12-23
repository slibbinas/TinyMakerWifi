/* ===== TinyMaker Community: resin profiles shared by other owners ===============
   The BROWSER talks to community.tinymakerwifi.com (Firmware_Hosting/community-worker);
   the printer never does. Installing goes through the same /api/resin-profile/save a
   library profile uses. No account: a random key made here identifies this printer's shares;
   the server stores only its hash. The key, what was installed from whom and which answers
   were seen live on the printer's card (commSync), with a copy in every browser. This part gives the data and the share form; the lists are
   drawn by the Resins page (parts/resins.js, resinsDraw). */
const COMM_URL=(()=>{try{return localStorage.getItem('tmCommunityUrl')||'';}catch(e){return '';}})()   // dev: a local worker
  ||'https://community.tinymakerwifi.com';
const commKey=()=>{
  let k='';try{k=localStorage.getItem('tmCommunityKey')||'';}catch(e){}
  if(!/^[0-9a-f]{32}$/.test(k)){
    k=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    try{localStorage.setItem('tmCommunityKey',k);}catch(e){}
  }
  return k;
};
const commLs=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');localStorage.setItem(k,JSON.stringify(v));}catch(e){}return null;};
/* ---- on the card: /tmlab/community.json, so that every phone and computer knows the same ----
   {key, old:[keys], from:{name:{id,by,name,at,m}}, wait:[ids], seen:[ids]}. Copies are merged, never replaced: of two
   entries of a resin the later one (m) stays, one without an id = uninstalled. The key on the card wins;
   a browser puts its own there only once it has shared or liked something with it. A second key used
   that way goes to old: its shares are asked for as well. */
const COMM_CARD='community.json';
const commIsKey=k=>typeof k==='string'&&/^[0-9a-f]{32}$/.test(k);
const commNorm=c=>{
  const ids=l=>(Array.isArray(l)?l:[]).filter(x=>typeof x==='string'&&/^\w{1,40}$/.test(x)),from={};
  Object.entries(c&&c.from&&typeof c.from==='object'?c.from:{}).forEach(([n,f])=>{
    if(f&&typeof f.id==='string'&&/^((lib:)?[\w-]{1,60})?$/.test(f.id))from[n]={id:f.id,by:String(f.by||''),name:String(f.name||''),at:+f.at||0,m:+f.m||+f.at||0};});
  return {key:c&&commIsKey(c.key)?c.key:'',old:(c&&Array.isArray(c.old)?c.old:[]).filter(commIsKey),from,wait:ids(c&&c.wait),seen:ids(c&&c.seen)};
};
const commHere=()=>commNorm({key:commLs('tmCommunityUsed')||commLs('tmCommunityWait')?commKey():'',
  old:commLs('tmCommunityOld'),from:commLs('tmResinFrom'),wait:commLs('tmCommunityWait'),seen:commLs('tmCommunitySeen')});
const commMerge=(c,h)=>{
  const from={...c.from},seen=[...new Set([...c.seen,...h.seen])].slice(-200);
  Object.entries(h.from).forEach(([n,f])=>{if(!from[n]||f.m>from[n].m)from[n]=f;});
  const key=c.key||h.key;
  return {key,old:[...new Set([...c.old,...h.old,h.key])].filter(k=>k&&k!==key),from,wait:[...new Set([...c.wait,...h.wait])].filter(x=>!seen.includes(x)),seen};
};
let commTurn=Promise.resolve(),commStale=false;      // commStale: the lists were read before something here changed
// Brings this browser and the card together. Not while printing: the next time will do.
const commSync=()=>commTurn=commTurn.then(async()=>{
  if(!statusData||statusData.busy)return;
  const r=await fetch('/api/lab/file?name='+COMM_CARD,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!r.ok&&r.status!==404)return;
  const t=r.ok?await r.text():'';let c=null;try{c=JSON.parse(t);}catch(e){}
  c=commNorm(c);const h=commHere(),n=commMerge(c,h),is=x=>JSON.stringify([x.old,x.from]);
  if(n.key&&n.key!==commKey()||is(n)!==is(h))commStale=true;
  if(n.key)try{localStorage.setItem('tmCommunityKey',n.key);}catch(e){}
  commLs('tmCommunityOld',n.old);commLs('tmResinFrom',n.from);commLs('tmCommunitySeen',n.seen);
  if(n.wait.length||commLs('tmCommunityWait'))commLs('tmCommunityWait',n.wait);
  if(JSON.stringify(n)!==JSON.stringify(c)&&statusData.webControl!==false){
    const f=new FormData();f.append('file',new Blob([JSON.stringify(n)],{type:'application/json'}),COMM_CARD);
    await api('/api/lab/file',{method:'POST',body:f},15000);}
}).catch(()=>{});
let commList=null,commState='',commMine=null,commNews=[];   // commState: '' | 'load' | 'fail'
let commLibUp={};                      // likes of the TinyMakerWiFi profiles, by their name
const commFetch=async(path,opt)=>{
  const r=await fetch(COMM_URL+path,{cache:'no-cache',...(opt||{}),signal:AbortSignal.timeout(20000)});
  let j=null;try{j=await r.json();}catch(e){}
  if(!r.ok||!j||!j.ok)throw Object.assign(new Error((j&&j.error)||('The community server answered '+r.status+'.')),{status:r.status});
  return j;
};
const commPost=(path,body)=>commFetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({key:commKey(),...(body||{})})});
// This printer's shares and likes, of every key it has used; k = the key a like was given with.
const commAsk=async()=>{
  const keys=[commKey(),...(commLs('tmCommunityOld')||[])],l=await Promise.all(keys.map(key=>commPost('/v1/mine',{key})));
  return {shares:l.flatMap(x=>x.shares).sort((a,b)=>b.created-a.created),acts:l.flatMap((x,i)=>x.acts.map(a=>({...a,k:keys[i]})))};
};
let commMore=false;                    // asked anew while a load was under way: once more after it
const commLoad=async force=>{
  if(commState==='load'){commMore=commMore||!!force;return;}
  const have=commList&&!force;
  if(!have){commState='load';resinsDraw();}
  await commSync();
  if(have){if(!commStale||commState==='load')return;commState='load';}
  commStale=false;
  try{
    const [l,m]=await Promise.all([commFetch('/v1/profiles'),commAsk()]);
    commList=l.profiles;commLibUp=l.library||{};commMine=m;commState='';
  }catch(e){if(!commList)commList=[];commState='fail';commStale=true;}
  resinsDraw();
  if(commMore){commMore=false;await commLoad(true);}
};
// The newest share of one of this printer's profiles, for the badge next to it.
const commShareOf=name=>commMine&&commMine.shares.find(s=>s.local_name===name);
const commVoteOf=id=>{const a=commMine&&commMine.acts.find(x=>x.pid===id&&x.kind==='v');return a?a.v:0;};
const commPhoto=(id,n)=>COMM_URL+'/v1/photo/'+id+'/'+n;

// A share's state in a few words, next to the resin.
const commShareLabel=sh=>({pending:'In review',published:'Shared',rejected:'Not published'})[sh.status]||'Hidden';
// This printer's own shares stay out of the list while the resin itself is on it.
const commOthers=()=>{const mine=new Set(((commMine&&commMine.shares)||[]).filter(s=>resinById(s.local_name)).map(s=>s.id));
  return (commList||[]).filter(e=>!mine.has(e.id));};
/* Which profile a resin on the printer was installed from: {name:{id,by,name,at}}, id = a share or
   'lib:<library name>'; by and name of a share, for when it is no longer published. */
const commFrom=()=>Object.fromEntries(Object.entries(commLs('tmResinFrom')||{}).filter(([,f])=>f&&f.id));
const commPut=o=>{commLs('tmResinFrom',{...(commLs('tmResinFrom')||{}),...o});return commSync();};
const commSetFrom=(name,id,src)=>{const t=Date.now();return commPut({[name]:{...src,id,at:t,m:t}});};
const commRenamed=(was,now)=>{const f=commFrom()[was],m=Date.now();if(f)commPut({[now]:{...f,m},[was]:{id:'',m}});};
// One like per printer, taken back by pressing again.
const commVote=async(id,v)=>{
  const was=commMine&&commMine.acts.find(x=>x.pid===id&&x.kind==='v'&&x.v);
  await commPost(id.startsWith('lib:')?'/v1/library/'+id.slice(4)+'/vote':'/v1/profiles/'+id+'/vote',{v,...(was?{key:was.k}:{})});commLs('tmCommunityUsed',1);await commLoad(true);};

/* The answer to a share is shown once, above the page. The server is asked only while this
   printer waits for one: tmCommunityWait holds the ids sent, tmCommunitySeen those done with. */
const commDrop=ids=>{if(!ids.length)return;
  commLs('tmCommunityWait',(commLs('tmCommunityWait')||[]).filter(id=>!ids.includes(id)));
  commLs('tmCommunitySeen',[...(commLs('tmCommunitySeen')||[]),...ids]);commSync();};
const commAnswers=async()=>{
  await commSync();
  const w=commLs('tmCommunityWait')||[];if(!w.length)return;
  try{commMine=await commAsk();}catch(e){return;}
  commNews=commMine.shares.filter(s=>w.includes(s.id)&&(s.status==='published'||s.status==='rejected'));
  // Withdrawn, hidden or deleted there: nothing to wait for.
  commDrop(w.filter(id=>!commMine.shares.some(s=>s.id===id&&s.status!=='hidden')));
  resinsDraw();
};
const commSeen=name=>{                 // one of them, or all
  const gone=commNews.filter(s=>!name||s.local_name===name).map(s=>s.id);
  commDrop(gone);
  commNews=commNews.filter(s=>!gone.includes(s.id));
};

const commModal=()=>{
  let m=$('commModal');
  if(!m){
    m=document.createElement('div');m.id='commModal';m.className='modal hidden';
    m.innerHTML="<div class='modalCard rz' role='dialog' aria-modal='true'></div>";
    m.addEventListener('click',e=>{if(e.target===m)commClose();});
    document.body.appendChild(m);
  }
  return m.firstChild;
};
const commClose=()=>show('commModal',false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('commModal')&&!$('commModal').classList.contains('hidden'))commClose();});
/* The numbers of a profile as /api/resin-profile lists them, in the names the
   save route (and the server) use. */
const commValues=p=>({layer_height:p.layerHeight,base_exposure:p.baseExposure,regular_exposure:p.regularExposure,
  base_layers:p.baseLayers,transition_layers:p.transitionLayers,slow_lift_distance:p.slowLiftDistance,
  fast_lift_distance:p.fastLiftDistance,slow_lift_feedrate:p.slowLiftFeedrate,fast_lift_feedrate:p.fastLiftFeedrate,
  drop_back_feedrate:p.dropBackFeedrate,grey_threshold:p.greyThreshold,pre_exposure_wait:p.preExposureWait,
  density:p.density,cal_factor:p.calFactor,cal_fixed_ml:p.calFixedMl});

// A photo goes through a canvas: at most 1200 px, JPEG - which also leaves the
// phone's location and camera data behind.
const commShrink=f=>new Promise((ok,bad)=>{
  const u=URL.createObjectURL(f),im=new Image();
  im.onload=()=>{
    const s=Math.min(1,1200/Math.max(im.naturalWidth,im.naturalHeight));
    const c=document.createElement('canvas');c.width=Math.round(im.naturalWidth*s);c.height=Math.round(im.naturalHeight*s);
    c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
    const go=q=>c.toBlob(b=>{if(!b)return bad(new Error('The photo could not be read.'));
      if(b.size>1024*1024&&q>.5)return go(q-.15);ok(b);},'image/jpeg',q);
    go(.85);
  };
  im.onerror=()=>{URL.revokeObjectURL(u);bad(new Error('"'+(f.name||'The test photo')+'" is not a photo this browser can read.'));};
  im.src=u;
});

/* The share form: only for a resin tested in Resin labs, whose photos, notes and results come along.
   Tested at both layer heights, both go together - a profile each, as the server keeps them. */
const commDone=(s,t)=>!!s&&(s.status==='pending'||s.status==='published'&&!!t&&t.last<=s.created);
let commFormNo=0;
const commShareForm=async p=>{
  const no=++commFormNo,gone=()=>no!==commFormNo||$('commModal').classList.contains('hidden'),card=commModal();
  const B=(id,t,sec)=>`<button type='button' id='${id}'${sec?" class='button secondary'":''}>${t}</button>`;
  const head=`<h2>Share ${rzEsc(p.display)}</h2>`;
  const other=((rzAll().find(g=>g.on.includes(p))||{}).on||[]).filter(q=>rzMm(q.layerHeight)!==rzMm(p.layerHeight)&&rzTested(q.name));
  const both=((rzAll().find(g=>g.on.includes(p))||{}).on||[]).some(q=>rzMm(q.layerHeight)!==rzMm(p.layerHeight));
  const q=other.find(q=>!commDone(commShareOf(q.name),rzTested(q.name))),was2=q?null:other[0];   // was2: the other height, shared before
  card.innerHTML=head+`<p class='hint'>Loading…</p>`;show('commModal',true);
  let l=[],models={};
  await commSync();
  try{await labEnsure();}catch(e){}
  for(const x of [p,q])if(x&&labUi)try{const t=await labUi.share(rzTested(x.name).id,x.name);if(t)l.push({p:x,t,on:true,pics:(t.photos||[]).slice(0,3)});}catch(e){}
  try{models=(await commFetch('/v1/meta')).tm;}catch(e){}
  if(gone())return;                             // closed, or opened for another resin meanwhile
  if(!l.some(x=>x.p===p)){card.innerHTML=head+`<p>The numbers of this resin were changed after the test, or the test could not be read from the card. Test it again, then share it.</p><div class='modalBtns'>${B('csNo','Close',1)}</div>`;$('csNo').onclick=commClose;return;}
  l.sort((a,b)=>a.p.layerHeight-b.p.layerHeight);
  const two=l.length>1,mm=x=>rzMm(x.p.layerHeight),miss=rzMm(p.layerHeight>.075?.05:.1),notes=commLs('tmCommunityNotes')||{};
  const kept=l.map(x=>notes[x.p.name]).find(n=>n!=null),was=kept!=null?kept:String((l.find(x=>x.t.notes)||{t:{}}).t.notes||'').slice(0,600);
  const line=p=>`<b>${rzMm(p.layerHeight)}</b> · ${rzF1(p.regularExposure)} s · tested ${rzCnt(rzTested(p.name))}`;
  const sent=(p,t)=>`${line(p)} · <span class='rzYes'>${t}</span>`;
  const before=was2?`<div class='csH'>${sent(was2,commShareOf(was2.name).status==='published'?'shared already':'in review already')}</div>`:'';
  card.innerHTML=head+(was2&&was2.layerHeight<p.layerHeight?before:'')+l.map((x,i)=>{const t=line(x.p);
    return `<div class='csH' id='csH${i}'>${two?`<label class='rzCk'><input type='checkbox' id='csOn${i}' checked><span>${t}</span></label>`:`<div>${t}</div>`}<div class='rzPh' id='csPh${i}'></div><input type='file' id='csFile${i}' accept='image/jpeg,image/png' multiple hidden></div>`;}).join('')+(was2&&was2.layerHeight>p.layerHeight?before:'')+
    (other.length?'':`<p class='csH csM'><b>${miss}</b> is not ${both?'tested yet':'on the printer'}. You can share ${mm(l[0])} now and add ${miss} later to make it complete.</p>`)+
    `<small>1 to 3 photos of the print${two?' for each layer height':''}. Only the print: no people, text or anything else.</small>
    <label>Notes<textarea id='csNotes' rows='3' maxlength='600' placeholder='e.g. washed 3 min, cured 5 min'>${rzEsc(was)}</textarea></label>
    <label>Your name (optional)<input type='text' id='csNick' maxlength='30' value='${rzEsc(commLs('tmCommunityNick')||'')}'></label>
    ${l.some(x=>x.t.lab)?`<label class='rzCk'><input type='checkbox' id='csLab' checked> Also the test results</label>`:''}
    <small>Others see it after TinyMakerWiFi publishes it. Then the numbers, photos, notes and name are public and free to use (CC0). Not sent: the printer's address, its serial or anything else about you.</small>
    <div class='rzNo' id='csErr'></div><div class='modalBtns'>${B('csNo','Cancel',1)}${B('csGo','Share')}</div>`;
  const ready=()=>{const on=l.filter(x=>x.on&&!x.sent);$('csGo').disabled=!on.length||on.some(x=>!x.pics.length);$('csGo').textContent=on.length>1?'Share both':on[0]&&on[0].failed?'Try '+mm(on[0])+' again':'Share '+(on[0]?mm(on[0]):'');};
  const draw=(x,i)=>{const h=$('csPh'+i),pics=x.pics;h.innerHTML='';
    pics.forEach((b,k)=>{const d=document.createElement('button'),im=document.createElement('img');d.type='button';d.title='Take this photo out';d.setAttribute('aria-label','Take photo '+(k+1)+' out');
      im.alt='Photo '+(k+1);im.src=URL.createObjectURL(b);im.onload=()=>URL.revokeObjectURL(im.src);d.appendChild(im);d.onclick=()=>{pics.splice(k,1);draw(x,i);};h.appendChild(d);});
    if(pics.length<3){const d=document.createElement('button');d.type='button';d.textContent='+';d.title='Add a photo';d.setAttribute('aria-label','Add a photo');d.onclick=()=>$('csFile'+i).click();h.appendChild(d);}
    ready();};
  l.forEach((x,i)=>{draw(x,i);
    $('csFile'+i).onchange=()=>{x.pics.push(...[...$('csFile'+i).files].slice(0,3-x.pics.length));$('csFile'+i).value='';draw(x,i);};
    if(two)$('csOn'+i).onchange=()=>{x.on=$('csOn'+i).checked;ready();};});
  $('csNo').onclick=commClose;
  $('csGo').onclick=async()=>{
    const go=$('csGo'),notes=$('csNotes').value,nick=$('csNick').value,lab=$('csLab')&&$('csLab').checked;
    go.disabled=true;go.textContent='Sending…';$('csErr').textContent='';
    let x=null;
    try{
      for(x of l.filter(x=>x.on&&!x.sent)){
        const fd=new FormData(),p=x.p,t=x.t;
        Object.entries({key:commKey(),agree:'1',display:p.display,local_name:p.name,values:JSON.stringify(commValues(p)),notes,nick}).forEach(([k,v])=>fd.append(k,v));
        if(t.lab&&lab)fd.append('lab',JSON.stringify(t.lab));
        if(t.model&&models[t.model]){fd.append('model_kind','tm');fd.append('model_ref',t.model);}else fd.append('model_kind','none');
        for(const f of x.pics)fd.append('photo',await commShrink(f),'photo.jpg');
        const r=await commFetch('/v1/profiles',{method:'POST',body:fd});
        x.sent=true;
        commLs('tmCommunityNick',nick);commLs('tmCommunityNotes',{...(commLs('tmCommunityNotes')||{}),[p.name]:notes});
        commLs('tmCommunityWait',[...(commLs('tmCommunityWait')||[]),r.id]);commSync();
      }
      card.innerHTML=`<h2>Thank you, we got it</h2><p>We will look at your ${rzEsc(p.display)}. The answer will show up here, in the dashboard.</p><small>Until then it says “In review” next to the resin.</small><div class='modalBtns'>${B('csNo','OK')}</div>`;
      $('csNo').onclick=commClose;
      commLoad(true);
    }catch(e){                                  // what has gone out is not sent again
      const done=l.filter(x=>x.sent),left=l.filter(x=>x.on&&!x.sent),names=a=>a.map(mm).join(' and ');
      if(done.length)commLoad(true);
      if(e.status===429){                      // the day's shares are used up: nothing more to do here
        card.innerHTML=`<h2>${done.length?names(done)+' is sent, '+names(left)+' is not':'Not sent'}</h2>`+
          (done.length?`<p><b>${names(done)}</b>: we will look at it, the answer will show up here, in the dashboard.</p>`:'')+
          `<p>${two?`<b>${names(left)}</b>: `:''}${rzEsc(e.message)}</p><div class='modalBtns'>${B('csNo','OK')}</div>`;
        $('csNo').onclick=commClose;return;}
      l.forEach((x,i)=>{if(x.sent)$('csH'+i).innerHTML=sent(x.p,'sent');});
      x.failed=true;$('csErr').textContent=(two?mm(x)+' was not sent: ':'')+e.message;
      ready();}
  };
};
