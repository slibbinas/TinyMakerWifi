/* ===== TinyMaker Community: resin profiles shared by other owners ===============
   The BROWSER talks to community.tinymakerwifi.com (Firmware_Hosting/community-worker);
   the printer never does. Installing goes through the same /api/resin-profile/save a
   library profile uses. No account: a random key made here, kept in this browser
   (localStorage is per printer address), identifies this printer's shares; the server
   stores only its hash. Lives in Settings > Print > Resin (resinModalLib). */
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
let commList=null,commState='',commMine=null,commMeta=null;   // commState: '' | 'load' | 'fail'
const commFetch=async(path,opt)=>{
  const r=await fetch(COMM_URL+path,{cache:'no-cache',...(opt||{}),signal:AbortSignal.timeout(20000)});
  let j=null;try{j=await r.json();}catch(e){}
  if(!r.ok||!j||!j.ok)throw new Error((j&&j.error)||('The community server answered '+r.status+'.'));
  return j;
};
const commPost=(path,body)=>commFetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({key:commKey(),...(body||{})})});
const commLoad=async force=>{
  if(commState==='load'||(commList&&!force))return;
  commState='load';if(resinModalOpen)renderResinModal();
  try{
    const [l,m]=await Promise.all([commFetch('/v1/profiles'),commPost('/v1/mine')]);
    commList=l.profiles;commMine=m;commState='';
  }catch(e){if(!commList)commList=[];commState='fail';}
  if(resinModalOpen)renderResinModal();
};
// The newest share of one of this printer's profiles, for the badge next to it.
const commShareOf=name=>commMine&&commMine.shares.find(s=>s.local_name===name);
const commVoteOf=id=>{const a=commMine&&commMine.acts.find(x=>x.pid===id&&x.kind==='v');return a?a.v:0;};
const commSub=e=>{const v=e.vals;return (v.layer_height?Number(v.layer_height).toFixed(2)+' mm':'')+
  ' · '+v.base_exposure+'s / '+Number(v.regular_exposure).toFixed(1)+'s'+(e.nick?' · by '+e.nick:'');};
const commPhoto=(id,n)=>COMM_URL+'/v1/photo/'+id+'/'+n;

/* ---- hooks called from renderResinModal ---- */
const commRowExtras=(p,row,sub)=>{
  if(!resinModalLib||p.name==='tinymakerlab'||(p.builtin&&!p.edited))return;
  const s=commShareOf(p.name);
  if(s){
    const b=document.createElement('span');
    b.className='rbWho';b.style.marginLeft='6px';
    b.textContent=s.status==='pending'?'In review':s.status==='published'?(s.verified?'Shared · verified':'Shared')
      :s.status==='rejected'?'Not published':'Hidden';
    if(s.reason)b.title=s.reason;
    sub.appendChild(b);
    if(s.status==='rejected'&&s.reason){const r=document.createElement('span');r.className='rbSub';r.style.color='var(--warncol)';
      r.textContent='Reason: '+s.reason;sub.parentNode.appendChild(r);}
  }
  const sh=document.createElement('button');
  sh.type='button';sh.className='rbIcon';sh.textContent='⤴';
  sh.title='Share this profile with other TinyMaker owners';
  sh.addEventListener('click',()=>commShareForm(p));
  row.appendChild(sh);
};
const commSection=wrap=>{
  if(!resinModalLib)return;
  if(commList===null&&commState!=='fail')commLoad(false);
  const head=document.createElement('div');
  head.className='subhead';
  head.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:10px';
  const ht=document.createElement('span');ht.textContent='From the community';head.appendChild(ht);
  const rf=document.createElement('a');
  rf.href='#';rf.style.cssText='color:var(--link);font-size:11px;text-transform:none;letter-spacing:0';
  rf.textContent=commState==='load'?'checking…':'refresh';
  rf.addEventListener('click',e=>{e.preventDefault();commLoad(true);});
  head.appendChild(rf);wrap.appendChild(head);
  const note=document.createElement('div');note.className='hint';note.style.fontSize='12px';
  note.textContent=commState==='fail'?'Could not reach TinyMaker Community - this list comes from the internet, not from the printer.'
    :'Profiles other owners shared, each with a photo of its test print. Published after a quick photo check; only the ones marked verified were printed by TinyMakerWiFi.';
  wrap.appendChild(note);
  const mine=new Set(((commMine&&commMine.shares)||[]).map(s=>s.id));
  const rows=(commList||[]).filter(e=>!mine.has(e.id));
  if(commList&&!rows.length&&commState!=='fail'){
    const none=document.createElement('div');none.className='hint';none.textContent='Nothing shared yet.';wrap.appendChild(none);
  }
  const have=commLs('tmCommunityInstalled')||{};
  rows.forEach(e=>{
    const row=document.createElement('div');row.className='rbRow';
    const img=document.createElement('img');img.className='rbBottle';img.alt='';img.loading='lazy';img.src=commPhoto(e.id,0);
    row.appendChild(img);
    const main=document.createElement('span');main.className='rbMain';main.style.cursor='pointer';
    const name=document.createElement('span');name.textContent=e.display;
    const sub=document.createElement('span');sub.className='rbSub';
    sub.textContent=commSub(e)+(e.up||e.down?'  ·  👍 '+e.up+'  👎 '+e.down:'');
    main.appendChild(name);main.appendChild(sub);
    if(e.verified){const v=document.createElement('span');v.className='rbWho';v.textContent='✓ verified by TinyMakerWiFi';main.appendChild(v);}
    main.addEventListener('click',()=>commDetail(e));
    row.appendChild(main);
    const b=smallBtn(have[e.id]?'Installed':'View');
    b.addEventListener('click',()=>commDetail(e));
    row.appendChild(b);
    wrap.appendChild(row);
  });
};

/* ---- one modal for the share form and for a community profile ---- */
const commModal=()=>{
  let m=$('commModal');
  if(!m){
    m=document.createElement('div');m.id='commModal';m.className='modal hidden';
    m.innerHTML="<div class='modalCard' style='max-width:560px;max-height:92vh;overflow-y:auto'></div>";
    m.addEventListener('click',e=>{if(e.target===m)commClose();});
    document.body.appendChild(m);
  }
  return m.firstChild;
};
const commClose=()=>show('commModal',false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('commModal')&&!$('commModal').classList.contains('hidden'))commClose();});
const commEl=(tag,css,text)=>{const e=document.createElement(tag);if(css)e.style.cssText=css;if(text!=null)e.textContent=text;return e;};
const commBtns=(card,list)=>{
  const r=commEl('div','margin-top:14px');r.className='modalBtns';
  list.forEach(([t,fn,sec])=>{const b=commEl('button',null,t);b.type='button';if(sec)b.className='button secondary';b.addEventListener('click',()=>fn(b));r.appendChild(b);});
  card.appendChild(r);return r;
};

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
  im.onerror=()=>{URL.revokeObjectURL(u);bad(new Error('"'+f.name+'" is not a photo this browser can read.'));};
  im.src=u;
});

const commShareForm=async p=>{
  const card=commModal();card.innerHTML='';show('commModal',true);
  card.appendChild(commEl('h2','margin:0 0 4px','Share to TinyMaker Community'));
  card.appendChild(commEl('div','color:var(--muted);font-size:13px;margin-bottom:12px',
    p.display+' · '+resinSub(p).replace(' · edited','')));
  const wait=commEl('div',null,'Loading…');wait.className='hint';card.appendChild(wait);
  try{if(!commMeta)commMeta=await commFetch('/v1/meta');if(!commList)await commLoad(false);}
  catch(e){wait.textContent='Could not reach TinyMaker Community. '+e.message;commBtns(card,[['Close',commClose,1]]);return;}
  wait.remove();
  const field=(label,input,hint)=>{const w=commEl('label','display:block;margin:0 0 12px');
    w.appendChild(commEl('div','font-size:13px;margin-bottom:4px',label));w.appendChild(input);
    if(hint){const h=commEl('div','font-size:12px;margin-top:4px',hint);h.className='hint';w.appendChild(h);}
    card.appendChild(w);return input;};
  // Tested with
  const own=(commList||[]).filter(e=>e.model&&e.model.kind==='own');
  const kind=document.createElement('select');kind.style.width='100%';
  [['tm','One of the TinyMakerWiFi test models'],['own','My own test model (STL)'],
   ...(own.length?[['community','A test model somebody already shared']]:[]),['none','No test model']]
    .forEach(([v,t])=>kind.add(new Option(t,v)));
  field('Tested with',kind);
  const tm=document.createElement('select');tm.style.width='100%';
  Object.entries(commMeta.tm).forEach(([k,t])=>tm.add(new Option(t+' ('+k+')',k)));
  const tmW=field('Which test model',tm);
  const cm=document.createElement('select');cm.style.width='100%';
  own.forEach(e=>cm.add(new Option(e.model.title+' - '+e.model.checks+' (from '+e.display+')',e.id)));
  const cmW=field('Which shared model',cm);
  const stl=document.createElement('input');stl.type='file';stl.accept='.stl';
  const stlW=field('STL file (up to 20 MB)',stl,'Only a model you made yourself, or one whose license lets you share it.');
  const mt=document.createElement('input');mt.type='text';mt.maxLength=60;mt.placeholder='e.g. Spike test';
  const mtW=field('Model name',mt);
  const mc=document.createElement('input');mc.type='text';mc.maxLength=120;mc.placeholder='e.g. 0.3 mm spikes and 0.5 mm holes';
  const mcW=field('What it checks',mc);
  const lic=document.createElement('select');lic.style.width='100%';
  lic.add(new Option('CC BY 4.0 - others may use it, crediting you','CC-BY-4.0'));
  lic.add(new Option('CC0 - no conditions','CC0-1.0'));
  const licW=field('Model license',lic);
  const sync=()=>{const k=kind.value;
    [tmW,cmW,stlW,mtW,mcW,licW].forEach(w=>w.parentNode.style.display='none');
    if(k==='tm')tmW.parentNode.style.display='';if(k==='community')cmW.parentNode.style.display='';
    if(k==='own')[stlW,mtW,mcW,licW].forEach(w=>w.parentNode.style.display='');};
  kind.addEventListener('change',sync);sync();
  // Photos
  const ph=document.createElement('input');ph.type='file';ph.accept='image/jpeg,image/png';ph.multiple=true;
  field('Photo of the printed test model (1-3)',ph,
    'Only the printed model, whole, on the plate or on a table. No people, text or anything else. '+
    'Photos are made smaller here and lose their location data before they leave this browser.');
  const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=600;notes.style.width='100%';
  notes.placeholder='Washing, curing, what worked and what did not (optional)';
  field('Notes',notes);
  const nick=document.createElement('input');nick.type='text';nick.maxLength=30;nick.placeholder='optional';
  nick.value=commLs('tmCommunityNick')||'';
  field('Nickname shown with the profile',nick);
  const agree=document.createElement('input');agree.type='checkbox';agree.style.cssText='width:auto;margin:0 8px 0 0';
  const al=commEl('label','display:flex;align-items:flex-start;font-size:13px;margin:4px 0 0');al.appendChild(agree);
  al.appendChild(commEl('span',null,'I tuned this profile myself. After review its numbers, notes, nickname and photos are public; '+
    'the numbers are shared under CC0, a model of mine under the license above.'));
  card.appendChild(al);
  const sent=commEl('div','font-size:12px;margin-top:8px','Sent: the profile name and numbers, your choices above and a random '+
    'key this browser made for the printer. Not sent: the printer address, its serial or anything about you.');
  sent.className='hint';card.appendChild(sent);
  const err=commEl('div','color:var(--warncol);font-size:13px;margin-top:8px');card.appendChild(err);
  commBtns(card,[['Cancel',commClose,1],['Share',async b=>{
    err.textContent='';
    try{
      if(!agree.checked)throw new Error('Tick the box above first.');
      const files=Array.from(ph.files||[]);
      if(!files.length)throw new Error('Add a photo of the printed test model.');
      if(files.length>3)throw new Error('At most 3 photos.');
      const fd=new FormData();
      fd.append('key',commKey());fd.append('agree','1');fd.append('display',p.display);fd.append('local_name',p.name);
      fd.append('values',JSON.stringify(commValues(p)));fd.append('notes',notes.value);fd.append('nick',nick.value);
      fd.append('model_kind',kind.value);
      if(kind.value==='tm')fd.append('model_ref',tm.value);
      if(kind.value==='community')fd.append('model_ref',cm.value);
      if(kind.value==='own'){
        const f=stl.files&&stl.files[0];
        if(!f)throw new Error('Pick the STL file.');
        if(f.size>20*1024*1024)throw new Error('The STL is larger than 20 MB.');
        fd.append('model',f,'model.stl');fd.append('model_title',mt.value);fd.append('model_checks',mc.value);fd.append('model_license',lic.value);
      }
      b.disabled=true;b.textContent='Sending…';
      for(const f of files)fd.append('photo',await commShrink(f),'photo.jpg');
      commLs('tmCommunityNick',nick.value);
      await commFetch('/v1/profiles',{method:'POST',body:fd});
      commClose();msg('"'+p.display+'" was sent. It shows up for others once it is reviewed.');
      commLoad(true);
    }catch(e){err.textContent=e.message;b.disabled=false;b.textContent='Share';}
  }]]);
};

// A test model into the slicer, the way Resin lab hands over its own.
const commPrintModel=async(e,b)=>{
  const m=e.model;b.disabled=true;b.textContent='Loading…';
  try{
    let buf;
    if(m.kind==='tm'){
      const r=await fetch(GHP+'lab/models/'+m.ref+'.stl.gz');if(!r.ok)throw new Error('HTTP '+r.status);
      buf=await new Response(new Blob([await r.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }else{
      const r=await fetch(COMM_URL+'/v1/model/'+(m.kind==='own'?e.id:m.ref));if(!r.ok)throw new Error('HTTP '+r.status);
      buf=await r.arrayBuffer();
    }
    const nm=(m.title||'test').replace(/[^A-Za-z0-9_-]+/g,'-').slice(0,30)+'.stl';
    commClose();closeResinModal();openView('home');slicerOpen(true);
    await slicerLoadMod();
    const inp=$('slicerFile');const d=new DataTransfer();d.items.add(new File([buf],nm));
    inp.files=d.files;inp.dispatchEvent(new Event('change'));
  }catch(err){msg('Could not download the test model. '+err.message,true);b.disabled=false;b.textContent='Print the test model';}
};

const commDetail=e=>{
  const card=commModal();card.innerHTML='';show('commModal',true);
  card.appendChild(commEl('h2','margin:0 0 2px',e.display));
  card.appendChild(commEl('div','color:var(--muted);font-size:13px;margin-bottom:10px',commSub(e)+
    ' · shared '+new Date(e.published||e.created).toISOString().slice(0,10)));
  if(e.verified){const v=commEl('span',null,'✓ verified by TinyMakerWiFi');v.className='rbWho';card.appendChild(v);}
  const ph=commEl('div','display:flex;gap:8px;overflow-x:auto;margin:10px 0');
  for(let i=0;i<e.photos;i++){const im=commEl('img','height:200px;max-width:100%;border-radius:8px;object-fit:contain;background:var(--tile)');
    im.alt='Test print '+(i+1);im.src=commPhoto(e.id,i);ph.appendChild(im);}
  card.appendChild(ph);
  const m=e.model;
  card.appendChild(commEl('div','font-size:13px;margin:0 0 6px','Tested with: '+(!m?'no test model':
    m.title+(m.checks?' - '+m.checks:'')+(m.kind==='tm'?' (TinyMakerWiFi test model)':' ('+m.license.replace('-1.0','').replace('-4.0',' 4.0').replace('CC-BY','CC BY')+')'))));
  if(e.notes)card.appendChild(commEl('div','white-space:pre-wrap;font-size:13px;background:var(--tile);border-radius:8px;padding:8px 10px;margin:6px 0',e.notes));
  const v=e.vals;
  card.appendChild(commEl('div','font-size:12.5px;color:var(--muted);margin:6px 0;font-variant-numeric:tabular-nums',
    'Bottom '+v.base_layers+' × '+v.base_exposure+'s, transition '+v.transition_layers+', lift '+v.slow_lift_distance+'+'+v.fast_lift_distance+
    ' mm at '+v.slow_lift_feedrate+'/'+v.fast_lift_feedrate+', back '+v.drop_back_feedrate+(v.density?', density '+v.density:'')));
  if(!e.verified)card.appendChild(commEl('div','font-size:12.5px;color:var(--warncol);margin:8px 0 0',
    'Published after a quick look at its photo, but not tested by TinyMakerWiFi. Check the first print.'));
  const have=commLs('tmCommunityInstalled')||{};
  const rows=[['Close',commClose,1]];
  if(m)rows.push(['Print the test model',b=>commPrintModel(e,b),1]);
  rows.push([have[e.id]?'Install again':'Install',async b=>{
    b.disabled=true;b.textContent='Installing…';
    try{
      let slug=resinSlug(e.display)||'community',n=2;
      const base=slug.slice(0,36);while(resinById(slug))slug=base+'-'+(n++);
      const body=new URLSearchParams({name:slug,mode:'new',display:e.display});
      Object.entries(e.vals).forEach(([k,val])=>body.append(k,val));
      await api('/api/resin-profile/save',{method:'POST',body});
      const h=commLs('tmCommunityInstalled')||{};h[e.id]=slug;commLs('tmCommunityInstalled',h);
      commPost('/v1/profiles/'+e.id+'/installed').catch(()=>{});
      commClose();msg('Installed "'+e.display+'". Pick it in the list to use it.');
      loadResinProfiles();
    }catch(err){msg(err.message,true);b.disabled=false;b.textContent='Install';}
  }]);
  commBtns(card,rows);
  // After a print: one vote per printer, changeable.
  if(have[e.id]){
    const cur=commVoteOf(e.id);
    const vr=commEl('div','display:flex;gap:8px;align-items:center;margin-top:12px;font-size:13px');
    vr.appendChild(commEl('span','flex:1','Printed with it?'));
    [[1,'👍 Worked for me'],[-1,'👎 Did not work']].forEach(([val,t])=>{
      const b=smallBtn(t);if(cur===val)b.style.borderColor='var(--accent)';
      b.addEventListener('click',async()=>{
        try{await commPost('/v1/profiles/'+e.id+'/vote',{v:cur===val?0:val});await commLoad(true);
          const f=(commList||[]).find(x=>x.id===e.id);if(f)commDetail(f);}catch(err){msg(err.message,true);}
      });
      vr.appendChild(b);
    });
    card.appendChild(vr);
  }
};
