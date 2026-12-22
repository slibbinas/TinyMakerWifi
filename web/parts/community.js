/* ===== TinyMaker Community: resin profiles shared by other owners ===============
   The BROWSER talks to community.tinymakerwifi.com (Firmware_Hosting/community-worker);
   the printer never does. Installing goes through the same /api/resin-profile/save a
   library profile uses. No account: a random key made here, kept in this browser
   (localStorage is per printer address), identifies this printer's shares; the server
   stores only its hash. The list is its own view (button "Community", commView);
   Settings > Print > Resin links to it and shares from there (resinModalLib). */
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
  commViewDraw();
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
// The shares of other owners: this printer's own ones stay out of the list.
const commOthers=()=>{const mine=new Set(((commMine&&commMine.shares)||[]).map(s=>s.id));
  return (commList||[]).filter(e=>!mine.has(e.id));};
// One row of the resin window that leads somewhere: the library (opens in place)
// and "From other owners" (opens the Community view). Used by renderResinModal too.
const commLinkRow=(title,sub,mark,fn)=>{
  const b=document.createElement('button');b.type='button';b.className='cvLink';
  const t=document.createElement('b');t.textContent=title;
  const s=document.createElement('small');s.textContent=sub;t.appendChild(s);
  b.appendChild(t);b.appendChild(commEl('span',null,mark));
  b.addEventListener('click',fn);return b;
};
const commSection=wrap=>{
  if(!resinModalLib)return;
  if(commList===null&&commState!=='fail')commLoad(false);
  const n=commOthers().length;
  wrap.appendChild(commLinkRow('From other owners',
    commState==='load'||commList===null?'checking…':commState==='fail'?'Could not reach TinyMaker Community'
      :n?n+(n===1?' profile':' profiles')+', search and compare':'Nothing shared yet',
    '→',()=>{closeResinModal();openView('community');}));
};

/* ---- the Community view: one list, the tested library and the shared profiles ---- */
(()=>{const st=document.createElement('style');st.textContent=
  ".cvBar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}"+
  ".cvBar input[type=search]{flex:1 1 240px;width:auto;margin:0;height:42px;box-sizing:border-box;padding:0 12px;font:inherit;font-size:14px;border:1px solid var(--line2);border-radius:8px;background:var(--bg);color:var(--text)}"+
  ".cvBar select{flex:0 0 auto;width:auto;margin:0;height:42px;padding:0 10px}"+
  ".cvSeg{display:flex;flex:0 0 auto;border:1px solid var(--line2);border-radius:8px;overflow:hidden}"+
  ".cvSeg button{width:auto;margin:0;border:0;border-radius:0;background:transparent;color:var(--text);height:42px;padding:0 14px;font-size:13.5px;white-space:nowrap}"+
  ".cvSeg button.on{background:var(--accent);color:#fff}"+
  ".cvG{border-top:1px solid var(--line)}"+
  ".cvG>button{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:11px 4px;background:transparent;color:var(--text);text-align:left;border-radius:0;font-weight:400;min-height:52px}"+
  ".cvG>button:hover{background:var(--btnsec)}"+
  ".cvG .n{flex:1 1 auto;min-width:0;font-size:15px}"+
  ".cvG .n small,.cvV .m small{display:block;color:var(--muted);font-size:12.5px;margin-top:2px;font-weight:400}"+
  ".cvG .car{flex:0 0 14px;color:var(--muted)}"+
  ".cvOk{display:inline-block;padding:0 7px;border:1px solid var(--accent);border-radius:999px;color:var(--accent);font-size:11px;white-space:nowrap;vertical-align:1px}"+
  ".cvIn{padding:0 0 10px 24px}"+
  ".cvV{display:flex;align-items:center;gap:10px;padding:7px 0}"+
  ".cvV+.cvV{border-top:1px solid var(--line)}"+
  ".cvV img,.cvV .ph{flex:0 0 44px;width:44px;height:44px;border-radius:6px;object-fit:cover;background:var(--tile)}"+
  ".cvV img{cursor:pointer}"+
  ".cvV .m{flex:1 1 auto;min-width:0;font-size:14px;font-variant-numeric:tabular-nums}"+
  ".cvV .r{flex:0 0 auto;font-size:12.5px;color:var(--muted);white-space:nowrap}"+
  ".cvV button{margin:0}"+
  ".cvV .m .rr{display:none}"+
  ".cvMore{color:var(--link);background:none;border:0;width:auto;margin:6px 0 0;padding:6px 0;font-size:13px;font-weight:400}"+
  ".cvLink{display:flex;align-items:center;gap:10px;width:100%;margin:10px 0 0;padding:11px 8px;background:var(--tile);color:var(--text);text-align:left;font-weight:400;border-radius:8px}"+
  ".cvLink b{font-weight:600;flex:1 1 auto}.cvLink b small{display:block;font-weight:400;color:var(--muted);font-size:12.5px;margin-top:2px}"+
  "@media(max-width:640px){.cvG>button{flex-wrap:wrap}.cvG>button .n{flex:1 1 calc(100% - 24px)}.cvG>button .cvOk{margin:-4px 0 0 24px}"+
  ".cvIn{padding-left:0}.cvV .r{display:none}.cvV .m .rr{display:inline}.cvBar .cvSeg{flex:1 1 100%}.cvSeg button{flex:1}.cvBar select{flex:1 1 40%}}";
  document.head.appendChild(st);})();
const commF={q:'',s:'all',l:'',o:'n'},commOpen={},commFull={};let commCap=10;
// Times of the library profiles: the manifest has none, each profile file has them.
const commLibVals={};let commLibAsked=false;
const commLibLoad=async()=>{
  if(commLibAsked||!resinLib||!resinLib.length)return;
  commLibAsked=true;
  await Promise.all(resinLib.map(async e=>{
    try{const r=await fetch(RESIN_LIB_URL+(e.file||(e.name+'.json')),{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(r.ok)commLibVals[e.name]=await r.json();}catch(err){}
  }));
  commViewDraw();
};
const commViewOpen=()=>{
  if(commList===null||commState==='fail')commLoad(true);
  // The page loads the library at start; if that is still under way, wait for it.
  if(resinLibState==='load'){const t=setInterval(()=>{if(resinLibState==='load')return;clearInterval(t);commLibLoad();commViewDraw();},300);}
  else if(resinLib===null||resinLibState==='fail')loadResinLib(true).then(commLibLoad);
  else commLibLoad();
  commViewDraw();
};
// Everything as one kind of row: the library first-class, the shares after it.
const commAll=()=>{
  const lib=(resinLib||[]).map(e=>{const j=commLibVals[e.name]||{};return {lib:e,id:'lib:'+e.name,display:e.display,official:true,verified:true,
    up:0,down:0,nick:'TinyMakerWiFi',created:0,vals:{layer_height:Number(j.layer_height||e.layerHeight||0),
      regular_exposure:j.regular_exposure,base_exposure:j.base_exposure,base_layers:j.base_layers}};});
  const others=commOthers().map(e=>({...e,nick:e.nick||'anonymous',created:Date.parse(e.published||e.created)||0,
    vals:{...e.vals,layer_height:Number(e.vals.layer_height||0)}}));
  return lib.concat(others);
};
const commScore=e=>(e.official?1e6:0)+(e.verified?1e5:0)+(e.up+1)/(e.up+e.down+2)*100+e.up;
const commF1=x=>Number(x).toFixed(1);
const commViewDraw=()=>{
  const v=$('commView');if(!v||v.classList.contains('hidden'))return;
  // The header, search and filters are made once: redrawing them would take the
  // caret and the phone keyboard's word guess away while the user types.
  if(!$('cvR')){
    v.innerHTML='';
    v.appendChild(commEl('h2',null,'Community resins'));
    const hint=commEl('div',null,'Resin settings other TinyMaker owners found. ');hint.className='hint';
    hint.appendChild(Object.assign(commEl('span',null,'✓ verified'),{className:'cvOk'}));
    hint.appendChild(document.createTextNode(' means TinyMakerWiFi printed with them. The rest are not tested by us: check the first print.'));
    v.appendChild(hint);
    const f=commEl('div','color:var(--warncol);font-size:13px;margin-top:6px',
      'Could not reach TinyMaker Community - this list comes from the internet, not from the printer. Only the tested library is shown. ');
    f.id='cvF';const a=commEl('a',null,'Try again');a.href='#';a.addEventListener('click',e=>{e.preventDefault();commLoad(true);});f.appendChild(a);v.appendChild(f);
    const bar=commEl('div');bar.className='cvBar';
    const q=document.createElement('input');q.type='search';q.id='cvQ';q.placeholder='Search a resin, e.g. Elegoo';q.value=commF.q;
    q.addEventListener('input',()=>{commF.q=q.value;commCap=10;commViewDraw();});
    bar.appendChild(q);
    const seg=commEl('div');seg.className='cvSeg';seg.id='cvS';bar.appendChild(seg);
    ['all','ok'].forEach(k=>{const b=commEl('button');b.type='button';b.dataset.v=k;
      b.addEventListener('click',()=>{commF.s=k;commViewDraw();});seg.appendChild(b);});
    const lay=document.createElement('select');lay.id='cvL';lay.setAttribute('aria-label','Layer height');
    lay.addEventListener('change',()=>{commF.l=lay.value;commViewDraw();});bar.appendChild(lay);
    const ord=document.createElement('select');ord.id='cvO';ord.setAttribute('aria-label','Order');
    [['n','Most shared first'],['new','Newest first'],['az','A to Z']].forEach(([k,t])=>ord.add(new Option(t,k)));
    ord.value=commF.o;ord.addEventListener('change',()=>{commF.o=ord.value;commViewDraw();});bar.appendChild(ord);
    v.appendChild(bar);
    const o=commEl('div');o.id='cvR';v.appendChild(o);
  }
  $('cvF').hidden=commState!=='fail';
  const all=commAll(),lay=$('cvL');
  const lhs=[...new Set(all.map(e=>e.vals.layer_height).filter(x=>x>0))].sort((a,b)=>a-b);
  if(lay.dataset.k!==lhs.join('|')){
    lay.dataset.k=lhs.join('|');lay.innerHTML='';lay.add(new Option('Any layer',''));
    lhs.forEach(x=>lay.add(new Option(x.toFixed(2)+' mm',String(x))));
  }
  lay.value=commF.l;if(lay.value!==commF.l){commF.l='';lay.value='';}
  const ql=commF.q.trim().toLowerCase();
  const base=all.filter(e=>(!ql||e.display.toLowerCase().includes(ql))&&(!commF.l||e.vals.layer_height===Number(commF.l)));
  const list=commF.s==='ok'?base.filter(e=>e.verified):base;
  const cnt={all:'All ('+base.length+')',ok:'✓ Verified ('+base.filter(e=>e.verified).length+')'};
  document.querySelectorAll('#cvS button').forEach(b=>{b.textContent=cnt[b.dataset.v];b.className=commF.s===b.dataset.v?'on':'';});
  const g={};list.forEach(e=>{const k=e.display.trim().toLowerCase();(g[k]=g[k]||[]).push(e);});
  const keys=Object.keys(g),newest=k=>Math.max(...g[k].map(e=>e.created));
  keys.forEach(k=>g[k].sort((a,b)=>commScore(b)-commScore(a)));
  keys.sort(commF.o==='az'?(a,b)=>g[a][0].display.localeCompare(g[b][0].display):commF.o==='new'?(a,b)=>newest(b)-newest(a)
    :(a,b)=>g[b].length-g[a].length||g[a][0].display.localeCompare(g[b][0].display));
  const out=$('cvR');out.innerHTML='';
  if(!keys.length)out.appendChild(Object.assign(commEl('div',null,
    commState==='load'||resinLibState==='load'?'Loading…':(ql||commF.l||commF.s!=='all')?'Nothing matches. Try a shorter name.':'Nothing shared yet.'),{className:'hint'}));
  const have=commLs('tmCommunityInstalled')||{};
  keys.slice(0,commCap).forEach(k=>{
    const rows=g[k],name=rows[0].display,box=commEl('div'),h=commEl('button');box.className='cvG';
    h.type='button';h.setAttribute('aria-expanded',String(!!commOpen[k]));
    h.appendChild(Object.assign(commEl('span',null,commOpen[k]?'▾':'▸'),{className:'car'}));
    const t=Object.assign(commEl('span',null,name),{className:'n'});
    const ts=rows.map(e=>e.vals.regular_exposure).filter(x=>x>0),lo=Math.min(...ts),hi=Math.max(...ts);
    t.appendChild(commEl('small',null,rows.length+(rows.length===1?' profile':' profiles')+
      (ts.length?' · '+commF1(lo)+(hi>lo?'-'+commF1(hi):'')+' s per layer':'')+(rows.length===1?' · by\u00a0'+rows[0].nick:'')));
    h.appendChild(t);
    if(rows.some(e=>e.verified))h.appendChild(Object.assign(commEl('span',null,
      rows.some(e=>e.official)?'✓ tested by TinyMakerWiFi':'✓ verified'),{className:'cvOk'}));
    h.addEventListener('click',()=>{commOpen[k]=!commOpen[k];commViewDraw();});box.appendChild(h);
    if(commOpen[k]){
      const inn=commEl('div');inn.className='cvIn';const m=commFull[k]?rows.length:4;
      rows.slice(0,m).forEach(e=>{
        const r=commEl('div');r.className='cvV';const vv=e.vals;
        // Official profiles have no test print photo: no tile at all.
        if(!e.official){const im=document.createElement('img');im.loading='lazy';im.alt='Test print';im.src=commPhoto(e.id,0);
          im.addEventListener('click',()=>commDetail(e));
          // A photo that does not load leaves the blank tile, not its alt text.
          im.addEventListener('error',()=>im.replaceWith(Object.assign(commEl('span'),{className:'ph'})));r.appendChild(im);}
        const mm=commEl('span',null,(vv.layer_height?vv.layer_height.toFixed(2)+' mm':'')+
          (vv.regular_exposure>0?' · '+commF1(vv.regular_exposure)+' s':'')+' · by\u00a0'+e.nick+' ');mm.className='m';
        if(e.verified)mm.appendChild(Object.assign(commEl('span',null,'✓ verified'),{className:'cvOk'}));
        const votes=e.official?'':'👍 '+e.up+'  👎 '+e.down;
        const sm=commEl('small',null,(vv.base_exposure>0?'bottom '+vv.base_exposure+' s × '+vv.base_layers:'')+
          (e.official?(e.lib.testedOn?' · tested '+e.lib.testedOn:''):' · '+new Date(e.created).toISOString().slice(0,10)));
        if(votes)sm.appendChild(Object.assign(commEl('span',null,' · '+votes.replace(/ +/g,'\u00a0')),{className:'rr'}));
        mm.appendChild(sm);r.appendChild(mm);
        r.appendChild(Object.assign(commEl('span',null,votes),{className:'r'}));
        if(e.official){
          const got=resinRows.some(p=>p.name===e.lib.name),b=smallBtn(got?'Installed':'Install');b.disabled=got;
          b.addEventListener('click',async()=>{await installResinProfile(e.lib,b);await loadResinProfiles();commViewDraw();});
          r.appendChild(b);
        }else{const b=smallBtn(have[e.id]?'Installed':'View');b.addEventListener('click',()=>commDetail(e));r.appendChild(b);}
        inn.appendChild(r);
      });
      if(rows.length>m){const b=commEl('button',null,'Show '+(rows.length-m)+' more for '+name);b.type='button';b.className='cvMore';
        b.addEventListener('click',()=>{commFull[k]=true;commViewDraw();});inn.appendChild(b);}
      box.appendChild(inn);
    }
    out.appendChild(box);
  });
  if(keys.length>commCap){const b=commEl('button',null,'Show '+(keys.length-commCap)+' more resins');b.type='button';b.className='cvMore';
    b.addEventListener('click',()=>{commCap+=20;commViewDraw();});out.appendChild(b);}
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
      loadResinProfiles().then(commViewDraw);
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
