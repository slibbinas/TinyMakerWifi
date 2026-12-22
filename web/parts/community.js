/* ===== TinyMaker Community: resin profiles shared by other owners ===============
   The BROWSER talks to community.tinymakerwifi.com (Firmware_Hosting/community-worker);
   the printer never does. Installing goes through the same /api/resin-profile/save a
   library profile uses. No account: a random key made here, kept in this browser
   (localStorage is per printer address), identifies this printer's shares; the server
   stores only its hash. This part gives data and two windows (share, profile
   details); the list itself is the Resins page (parts/resins.js), which gets
   resinsDraw() after the data changes. */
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
// The Resins page draws the lists (parts/resins.js); it may not be loaded in an older dashboard.
const commRedraw=()=>{if(typeof resinsDraw==='function')resinsDraw();};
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
  commState='load';commRedraw();
  try{
    const [l,m]=await Promise.all([commFetch('/v1/profiles'),commPost('/v1/mine')]);
    commList=l.profiles;commMine=m;commState='';
  }catch(e){if(!commList)commList=[];commState='fail';}
  commRedraw();
};
// The newest share of one of this printer's profiles, for the badge next to it.
const commShareOf=name=>commMine&&commMine.shares.find(s=>s.local_name===name);
const commVoteOf=id=>{const a=commMine&&commMine.acts.find(x=>x.pid===id&&x.kind==='v');return a?a.v:0;};
const commSub=e=>{const v=e.vals;return (v.layer_height?Number(v.layer_height).toFixed(2)+' mm':'')+
  ' · '+v.base_exposure+'s / '+Number(v.regular_exposure).toFixed(1)+'s'+(e.nick?' · by '+e.nick:'');};
const commPhoto=(id,n)=>COMM_URL+'/v1/photo/'+id+'/'+n;

// A share's state in a few words, for the badge next to the profile.
const commShareLabel=sh=>sh.status==='pending'?'In review':sh.status==='published'?(sh.verified?'Shared · verified':'Shared')
  :sh.status==='rejected'?'Not published':'Hidden';
// The shares of other owners: this printer's own ones stay out of the list.
const commOthers=()=>{const mine=new Set(((commMine&&commMine.shares)||[]).map(s=>s.id));
  return (commList||[]).filter(e=>!mine.has(e.id));};
// The share profile `name` of this printer was installed from, or null.
// The profile got another file name: what was installed from here is still the same.
const commRenamed=(from,to)=>{const h=commLs('tmCommunityInstalled')||{};
  Object.keys(h).forEach(k=>{if(h[k]===from)h[k]=to;});commLs('tmCommunityInstalled',h);};
const commInstalledFrom=name=>{const h=commLs('tmCommunityInstalled')||{};
  const id=Object.keys(h).find(k=>h[k]===name);
  return id&&(commList||[]).find(e=>e.id===id)||null;};
// Saves a shared profile on the printer: a new one, or over `replace` (an
// existing profile's name). Resolves with the profile name; shows nothing, throws.
const commInstall=async(e,opt)=>{
  const replace=opt&&opt.replace;
  let slug=replace;
  if(!slug){slug=resinSlug(e.display)||'community';let n=2;
    const base=slug.slice(0,36);while(resinById(slug))slug=base+'-'+(n++);}
  const body=new URLSearchParams({name:slug,display:e.display});
  if(!replace)body.append('mode','new');
  Object.entries(e.vals).forEach(([k,val])=>body.append(k,val));
  await api('/api/resin-profile/save',{method:'POST',body});
  // A profile comes from one share: the one it was overwritten with now.
  const h=commLs('tmCommunityInstalled')||{};Object.keys(h).forEach(k=>{if(h[k]===slug)delete h[k];});
  h[e.id]=slug;commLs('tmCommunityInstalled',h);
  commPost('/v1/profiles/'+e.id+'/installed').catch(()=>{});
  return slug;
};
// One vote per printer, changeable: 1, -1 or 0 (taken back).
const commVote=async(e,v)=>{await commPost('/v1/profiles/'+e.id+'/vote',{v});await commLoad(true);};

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
  im.onerror=()=>{URL.revokeObjectURL(u);bad(new Error('"'+(f.name||'The test photo')+'" is not a photo this browser can read.'));};
  im.src=u;
});

let commFormNo=0;
const commShareForm=async p=>{
  const no=++commFormNo,gone=()=>no!==commFormNo||$('commModal').classList.contains('hidden');
  const card=commModal();card.innerHTML='';show('commModal',true);
  card.appendChild(commEl('h2','margin:0 0 4px','Share to TinyMaker Community'));
  card.appendChild(commEl('div','color:var(--muted);font-size:13px;margin-bottom:12px',
    p.display+' · '+rzNums(p)));
  const wait=commEl('div',null,'Loading…');wait.className='hint';card.appendChild(wait);
  try{if(!commMeta)commMeta=await commFetch('/v1/meta');if(!commList)await commLoad(false);}
  catch(e){if(gone())return;wait.textContent='Could not reach TinyMaker Community. '+e.message;commBtns(card,[['Close',commClose,1]]);return;}
  let t=null;const run=rzRuns().filter(r=>r.from===p.name&&r.ph==='finished').sort((a,b)=>a.last<b.last?1:-1)[0];
  if(run&&labUi&&labUi.share)try{t=await labUi.share(run.id);}catch(e){}   // the form works without it
  if(gone())return;                             // closed, or opened for another resin meanwhile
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
  const tmW=field('Which test model',tm);if(t&&t.model&&commMeta.tm[t.model])tm.value=t.model;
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
  // Tested with Resin lab: its photos, notes and results come along, all in sight.
  const tested=[];
  if(t&&t.photos&&t.photos.length){
    const row=commEl('div','display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px');
    t.photos.forEach((b,i)=>{
      const c=document.createElement('input'),w=commEl('label','position:relative;cursor:pointer'),im=document.createElement('img');
      c.type='checkbox';c.checked=i<2;c.style.cssText='position:absolute;top:4px;left:4px;width:20px;height:20px;margin:0';
      c.setAttribute('aria-label','Send test photo '+(i+1));
      im.alt='Test photo '+(i+1);im.style.cssText='display:block;width:92px;height:92px;object-fit:cover;border-radius:8px';
      im.src=URL.createObjectURL(b);im.onload=()=>URL.revokeObjectURL(im.src);
      w.appendChild(im);w.appendChild(c);row.appendChild(w);tested.push([c,b]);});
    card.insertBefore(row,ph.parentNode.nextSibling);
  }
  const notes=document.createElement('textarea');notes.rows=3;notes.maxLength=600;notes.style.width='100%';
  notes.placeholder='Washing, curing, what worked and what did not (optional)';
  notes.value=t&&t.notes?String(t.notes).slice(0,600):'';
  field('Notes',notes);
  let labOn=null;
  if(t&&t.lab){
    const l=t.lab,w=commEl('div','font-size:13px;margin:0 0 12px'),h=commEl('label','display:flex;align-items:center;gap:8px'),d=document.createElement('details');
    labOn=document.createElement('input');labOn.type='checkbox';labOn.checked=true;labOn.style.cssText='width:auto;margin:0';
    h.appendChild(labOn);h.appendChild(commEl('span',null,'Also the Resin lab results'));w.appendChild(h);
    d.appendChild(commEl('summary','cursor:pointer;margin-top:4px','What is in them'));
    [...(l.good||[]),...(l.limits||[]),...l.tests.map(x=>x.name+': '+(x.done?x.result||'done':'not done'))]
      .forEach(x=>d.appendChild(commEl('div','margin-top:2px',x)));
    w.appendChild(d);card.appendChild(w);
  }
  const nick=document.createElement('input');nick.type='text';nick.maxLength=30;nick.placeholder='optional';
  nick.value=commLs('tmCommunityNick')||'';
  field('Nickname shown with the profile',nick);
  const agree=document.createElement('input');agree.type='checkbox';agree.style.cssText='width:auto;margin:0 8px 0 0';
  const al=commEl('label','display:flex;align-items:flex-start;font-size:13px;margin:4px 0 0');al.appendChild(agree);
  al.appendChild(commEl('span',null,'I tuned this profile myself. After review its numbers, notes, test results, nickname and photos are public; '+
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
      const files=[...tested.filter(([c])=>c.checked).map(([,b])=>b),...(ph.files||[])];
      if(!files.length)throw new Error('Add a photo of the printed test model.');
      if(files.length>3)throw new Error('At most 3 photos.');
      const fd=new FormData();
      fd.append('key',commKey());fd.append('agree','1');fd.append('display',p.display);fd.append('local_name',p.name);
      fd.append('values',JSON.stringify(commValues(p)));fd.append('notes',notes.value);fd.append('nick',nick.value);
      if(labOn&&labOn.checked)fd.append('lab',JSON.stringify(t.lab));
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
  if(e.verified){const v=commEl('span',null,'✓ verified by TinyMakerWiFi');v.className='rzTag v';card.appendChild(v);}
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
      await commInstall(e);
      commClose();msg('Installed "'+e.display+'". Pick it in the list to use it.');
      loadResinProfiles().then(commRedraw);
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
        try{await commVote(e,cur===val?0:val);
          const f=(commList||[]).find(x=>x.id===e.id);if(f)commDetail(f);}catch(err){msg(err.message,true);}
      });
      vr.appendChild(b);
    });
    card.appendChild(vr);
  }
};
