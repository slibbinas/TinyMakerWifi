/* ===== Resins: one page for every resin ==========================================
   One row per resin: on the printer, tested by TinyMakerWiFi (gh-pages/resin), shared by
   other owners (parts/community.js), waiting for a test (queue.json) or under test (the
   Resin lab module). The dashboard's own window lists only what is on the printer.
   All of the internet part is fetched by the browser; the printer keeps the profiles. */
const RZ_LAB='tinymakerlab';          // the wizard's working profile, not a resin
const RZ_US='TinyMakerWiFi';
const rz={page:null,f:'all',q:'',more:false,edit:'',cap:12};
const rzEsc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const rzF1=x=>Number(x).toFixed(1),rzMm=h=>Number(h).toFixed(2)+' mm';
const rzKey=s=>String(s||'').trim().toLowerCase();
const rzB=(a,t,sec)=>`<button type='button' class='b${sec?' s':''}' data-a='${rzEsc(a)}'>${rzEsc(t)}</button>`;
const rzOk=t=>`<span class='rzOk'>✓ ${t}</span>`;

/* ---- numbers of the library profiles: the list has none, each file has them ---- */
const rzLib={};let rzLibBusy=false;
const rzLibLoad=async()=>{
  if(rzLibBusy||!resinLib)return;
  const todo=resinLib.filter(e=>!rzLib[e.name]);if(!todo.length)return;
  rzLibBusy=true;
  await Promise.all(todo.map(async e=>{try{
    const r=await fetch(RESIN_LIB_URL+(e.file||(e.name+'.json')),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(r.ok)rzLib[e.name]=await r.json();}catch(err){}}));
  rzLibBusy=false;resinsDraw();
};
// A profile of the library whose numbers were changed on this printer.
const RZ_CMP=[['layerHeight','layer_height'],['baseExposure','base_exposure'],['regularExposure','regular_exposure'],
  ['baseLayers','base_layers'],['transitionLayers','transition_layers'],['slowLiftDistance','slow_lift_distance'],
  ['fastLiftDistance','fast_lift_distance'],['slowLiftFeedrate','slow_lift_feedrate'],['fastLiftFeedrate','fast_lift_feedrate'],
  ['dropBackFeedrate','drop_back_feedrate'],['greyThreshold','grey_threshold'],['preExposureWait','pre_exposure_wait']];
const rzChanged=p=>{
  if(p.builtin)return !!p.edited;
  const l=rzLib[p.name];
  return !!l&&RZ_CMP.some(([a,b])=>l[b]!=null&&p[a]!=null&&Math.abs(Number(l[b])-Number(p[a]))>.001);
};
const rzFrom=p=>commInstalledFrom(p.name);
const rzBy=p=>{
  if(rzChanged(p))return 'changed by you';
  if(p.builtin)return 'starting point';
  const e=rzFrom(p);if(e)return 'from '+rzEsc(e.nick||'another owner');
  if(p.testedBy===RZ_US||(resinLib||[]).some(l=>l.name===p.name))return rzOk('tested by '+RZ_US);
  if(p.testedBy)return rzOk('tested by '+rzEsc(p.testedBy));
  if(rzRuns().some(r=>r.from===p.name&&r.done&&!r.on))return rzOk('tested by you');
  return 'your own';
};

/* ---- the tests, from the wizard when it is loaded, from its note in this browser before ---- */
const rzRuns=()=>labCard?(labUi&&labUi.runs?labUi.runs():labRuns()):[];
const rzWords=s=>rzKey(s).split(/[^a-z0-9]+/).filter(Boolean);
// "Resione 217" is the resin "Resione G217": every word is a part of that name.
const rzLike=(name,q)=>{const w=rzWords(q),n=rzKey(name);return w.length>0&&w.every(x=>n.includes(x));};

/* ---- one list out of five sources; the key is the name a person reads ---- */
const rzGroup=name=>({id:rzKey(name),name,on:[],lib:[],com:[],queue:null,run:null,runs:[],factory:false});
const rzAll=()=>{
  const m=new Map(),get=name=>{const k=rzKey(name);if(!m.has(k))m.set(k,rzGroup(name));return m.get(k);};
  resinRows.filter(p=>p.name!==RZ_LAB).forEach(p=>{
    // Its own key: a resin somebody named „Fast“ is not the factory one.
    if(p.builtin){const id=p.name.startsWith('slow')?'~slow':'~fast';
      if(!m.has(id))m.set(id,{...rzGroup(id==='~slow'?'Slow':'Fast'),id,factory:true});m.get(id).on.push(p);}
    else get(p.display||p.name).on.push(p);});
  (resinLib||[]).forEach(e=>{const g=get(e.display||e.name);g.lib.push(e);});
  commOthers().forEach(e=>get(e.display).com.push(e));
  resinQueue.forEach(x=>{get(x.name).queue=x;});
  const l=[...m.values()].filter(g=>!g.factory);
  rzRuns().forEach(r=>{
    let g=l.find(x=>x.on.some(p=>p.name===r.from))||l.find(x=>r.slug&&x.queue&&x.queue.slug===r.slug)||l.find(x=>x.id===rzKey(r.name));
    if(!g){const c=l.filter(x=>rzLike(x.name,r.name));if(c.length===1)g=c[0];}
    (g||get(r.name||'New resin')).runs.push(r);});
  m.forEach(g=>{
    g.runs.sort((a,b)=>!!b.on-!!a.on||(b.done||0)-(a.done||0));
    g.run=g.runs.find(r=>r.on)||null;g.past=g.runs.find(r=>!r.on&&r.done)||null;
    g.on.sort((a,b)=>a.layerHeight-b.layerHeight);
    g.com.sort((a,b)=>!!b.verified-!!a.verified||(b.up-b.down)-(a.up-a.down));
    g.fresh=g.lib.filter(e=>!resinRows.some(p=>p.name===e.name)).sort((a,b)=>a.layerHeight-b.layerHeight);
  });
  return [...m.values()];
};
const rzGet=id=>rzAll().find(g=>g.id===id)||null;
const rzByRun=id=>rzAll().find(g=>g.runs.some(r=>r.id===id))||null;
const rzP=n=>resinRows.find(p=>p.name===n);
// While a test prints the printer uses the wizard's profile: that resin is the one in the vat.
const rzPrintRun=()=>resinSel===RZ_LAB?rzRuns().find(r=>r.ph==='printing')||null:null;
const rzInVat=g=>{const r=rzPrintRun();return r?g.runs.some(x=>x.id===r.id):g.on.some(p=>p.name===resinSel);};
const rzState=g=>g.run?'test':g.on.length?'on':g.fresh.length?'ready':g.com.length?'com':'none';
const rzRunText=r=>r.done+' of '+r.total+' tests done'+(r.text?', '+rzEsc(r.text):'');
const rzBar=r=>`<span class='rzBar'><i style='width:${r.total?Math.round(r.done/r.total*100):0}%'></i></span>`;
const rzNums=p=>rzMm(p.layerHeight)+' · '+rzF1(p.regularExposure)+' s per layer';
const rzFull=p=>'first '+p.baseLayers+' layers '+p.baseExposure+' s';
const rzRange=l=>{const t=l.filter(x=>x>0);if(!t.length)return'';const a=Math.min(...t),b=Math.max(...t);
  return ' · '+rzF1(a)+(b>a?'-'+rzF1(b):'')+' s per layer';};
const rzKind=q=>q?[({abs:'ABS-like',flex:'flexible',cast:'castable'})[q.type]||q.type,
  ({ipa:'washed in IPA',alc95:'washed in alcohol 95%+',water:'washed in water'})[q.wash]||q.wash].filter(Boolean).map(rzEsc).join(', '):'';
const rzSub=g=>({
  test:()=>rzRunText(g.run)+rzBar(g.run),
  on:()=>g.on.map(p=>rzMm(p.layerHeight)+' '+rzF1(p.regularExposure)+' s').join(', ')+' · '+rzBy(g.on[0]),
  ready:()=>rzOk('tested by '+RZ_US)+rzRange(g.fresh.map(e=>(rzLib[e.name]||{}).regular_exposure)),
  com:()=>g.com.length+(g.com.length===1?' profile':' profiles')+' from other owners'+rzRange(g.com.map(e=>e.vals.regular_exposure))+' · not tested by us',
  none:()=>'No settings yet. You can be the first to test it'})[rzState(g)]();
const rzTags=g=>(rzInVat(g)?`<span class='rzTag v'>In the vat</span>`:'')+(g.run?`<span class='rzTag'>Testing</span>`:'')+
  (g.factory?`<span class='rzTag f'>Factory, locked</span>`:'');
const rzAct=g=>({
  test:()=>rzB('wiz:'+g.run.id,g.run.action||'Continue',g.run.ph==='printing'),
  on:()=>rzInVat(g)||g.factory?rzB('open:'+g.id,'Open',1):g.on.length>1?rzB('open:'+g.id,'Choose'):rzB('use:'+g.on[0].name,'Use'),
  ready:()=>rzB('pick:'+g.id,'Install'),
  com:()=>rzB('open:'+g.id,g.com.length===1?'View':'Compare'),
  none:()=>rzB('test:'+g.id,'Test it')})[rzState(g)]();
const RZ_FILT={all:['All',()=>true],on:['On the printer',g=>g.on.length],test:['My tests',g=>g.run],
  ready:['Ready to install',g=>!g.on.length&&(g.fresh.length||g.com.length)],none:['Needs a test',g=>rzState(g)==='none']};

/* ---- what cannot be done right now, and why ---- */
const rzWhy=()=>{const s=statusData||{};
  if(s.webControl===false)return 'Web control is off, so nothing can be changed from here.';
  if(s.busy)return 'The printer is '+(s.sdJob?'busy with the card':'printing')+'. You can look around, changes wait until it is done.';
  return'';};
const RZ_LOCK=/^(use|inst|cin|pick|edit|del|copy|restore|test|new|tdel|save|labinst|write|back)(:|$)/;
const rzLock=root=>{const w=rzWhy();if(w&&root)root.querySelectorAll('[data-a]').forEach(b=>{if(RZ_LOCK.test(b.dataset.a))b.disabled=true;});};
const rzWarn=h=>`<div class='rzW'>${h}</div>`;
// The numbers in force differ from the profile in use: changed on the printer's own screen.
const rzUnsaved=()=>{const p=rzP(resinSel);if(!p||p.name===RZ_LAB||!resinFormDiffers())return'';
  return rzWarn(`The printer now uses other numbers than “${rzEsc(p.display)}”: they were changed on its screen.<div class='rzB'>`+
    (p.builtin?rzB('copy:'+p.name+':now','Save them as a copy'):rzB('write','Save them into this resin'))+rzB('back','Go back to the saved ones',1)+`</div>`);};

/* ---- the list ---- */
const rzList=()=>{
  const q=rz.q.trim(),all=rzAll().filter(g=>!q||rzLike(g.name,q)),net=resinLibState!=='fail';
  if(!RZ_FILT[rz.f]||(!labCard&&rz.f==='test'))rz.f='all';
  const O={test:0,on:1,ready:2,com:3,none:4},l=all.filter(RZ_FILT[rz.f][1])
    .sort((a,b)=>!!b.run-!!a.run||rzInVat(b)-rzInVat(a)||O[rzState(a)]-O[rzState(b)]||a.factory-b.factory||
      (rzState(a)==='com'?b.com.length-a.com.length:0)||a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true}));
  const n=q?l.length:rz.cap,load=resinLibState==='load'||commState==='load';
  return `<div class='rzF' role='group' aria-label='Show'>`+Object.entries(RZ_FILT).filter(([k])=>(net||(k!=='ready'&&k!=='none'))&&(labCard||k!=='test'))
      .map(([k,[t,fn]])=>`<button type='button' class='${rz.f===k?'on':''}' aria-pressed='${rz.f===k}' data-a='f:${k}'>${t} (${all.filter(fn).length})</button>`).join('')+`</div>`+
    (net?commState==='fail'?`<div class='hint rzNet'>The profiles of other owners could not be reached. <button type='button' class='rzLink' data-a='retry'>Try again</button></div>`:''
      :`<div class='hint rzNet'>This phone or computer has no internet: only the resins on the printer are shown. <button type='button' class='rzLink' data-a='retry'>Try again</button></div>`)+
    (l.length?l.slice(0,n).map(g=>`<div class='rzR'><button type='button' class='n' data-a='open:${rzEsc(g.id)}'>${rzEsc(g.name)}${rzTags(g)}<small>${rzSub(g)}</small></button>${rzAct(g)}</div>`).join('')
      :`<div class='hint rzNone'>${load?'Loading…':q?'No resin with this name.':'Nothing here yet.'}</div>`)+
    (l.length>n?`<button type='button' class='rzLink' data-a='more'>Show ${l.length-n} more</button>`:'')+
    `<div class='rzEnd'><span>Your resin is not in the list?</span>${rzB('new','Test a new resin',1)}</div>`;
};

/* ---- the page of one resin ---- */
const RZ_IN=[['Seconds per layer','regularExposure','regular_exposure',1,30,.1],['First layers, s','baseExposure','base_exposure',5,60,1],
  ['Number of first layers','baseLayers','base_layers',1,8,1],['Transition layers','transitionLayers','transition_layers',0,10,1],
  ['Slow lift, mm','slowLiftDistance','slow_lift_distance',1,3,1],['Fast lift, mm','fastLiftDistance','fast_lift_distance',1,3,1],
  ['Slow lift speed','slowLiftFeedrate','slow_lift_feedrate',20,50,10],['Fast lift speed','fastLiftFeedrate','fast_lift_feedrate',20,50,10],
  ['Drop back speed','dropBackFeedrate','drop_back_feedrate',20,50,10],['Grey threshold','greyThreshold','grey_threshold',0,255,1],
  ['Wait before exposure, s','preExposureWait','pre_exposure_wait',0,10,.5]];
const rzForm=p=>{const ro=p.builtin?' disabled':'',inp=([t,k,n,a,b,s])=>`<label>${t}<input data-k='${n}' type='number' min='${a}' max='${b}' step='${s}' value='${p[k]??''}'${ro}></label>`;
  return `<div class='rzE' id='rzForm'>${RZ_IN.slice(0,3).map(inp).join('')}</div><details class='rzD'><summary>${p.builtin?'':'Name, movement'+' and other settings'}${p.builtin?'Movement and other settings':''}</summary><div class='rzE' id='rzForm2'>`+
    (p.builtin?'':`<label class='w'>Name<input id='rzName' type='text' maxlength='40' value='${rzEsc(p.display)}'></label><label>Layer height<select data-k='layer_height'>${[.05,.1].map(h=>`<option value='${h}'${Math.abs(p.layerHeight-h)<.01?' selected':''}>${rzMm(h)}</option>`).join('')}</select></label>`)+
    RZ_IN.slice(3).map(inp).join('')+`</div>${p.builtin?'':`<div class='hint'>The printed layer height is set here, not by the sliced file. Always slice with 0.05 mm layers.</div>`}</details><div class='rzB rzFB'>${p.builtin?rzB('view:'+p.name,'Close',1):rzB('save:'+p.name,'Save')+rzB('view:'+p.name,'Cancel',1)}</div>`;};
const rzProfile=p=>{
  const on=p.name===resinSel,sh=!p.builtin&&commShareOf(p.name),e=rzFrom(p),v=e?commVoteOf(e.id):0;
  return `<div class='rzR rzA'><span class='n'>${rzNums(p)}${on?`<span class='rzTag v'>In the vat</span>`:''}<small>${rzFull(p)} · ${rzBy(p)}`+
    (sh?' · '+rzEsc(commShareLabel(sh)):'')+`</small>${sh&&sh.status==='rejected'&&sh.reason?`<small class='rzNet'>Reason: ${rzEsc(sh.reason)}</small>`:''}</span>`+
    (on?'':rzB('use:'+p.name,'Use'))+(p.builtin?rzB('view:'+p.name,'View',1):rzB('edit:'+p.name,'Edit',1))+rzB('copy:'+p.name,'Copy',1)+
    (rzChanged(p)?rzB('restore:'+p.name,'Restore',1):'')+(!p.builtin&&!e&&!sh?rzB('share:'+p.name,'Share',1):'')+
    (e?`<span class='rzV'>Did it print well? <button type='button' class='b s x${v===1?' on':''}' data-a='vote:${e.id}:1' aria-label='It printed well'>👍</button><button type='button' class='b s x${v===-1?' on':''}' data-a='vote:${e.id}:-1' aria-label='It did not print well'>👎</button></span>`:'')+
    (p.builtin?'':`<button type='button' class='b s x' data-a='del:${rzEsc(p.name)}' title='Remove from the printer' aria-label='Remove from the printer'>✕</button>`)+`</div>`+(rz.edit===p.name?rzForm(p):'');
};
const rzOne=g=>{
  const s=rzState(g),T=g.run,m=rz.more?g.com.length:4,buy=(g.on.find(p=>p.buyUrl)||{}).buyUrl||(g.lib.find(e=>e.buyUrl)||{}).buyUrl||(g.queue||{}).buy;
  let h=`<nav class='rzC' aria-label='Where you are'><button type='button' class='rzLink' data-a='list'>Resins</button><span>›</span><b>${rzEsc(g.name)}</b></nav><h2>${rzEsc(g.name)}${rzTags(g)}</h2>`+
    (T?'':`<div class='hint'>${rzSub(g)}</div>`)+(g.queue?`<div class='hint'>${rzKind(g.queue)}</div>`:'')+
    (/^https:\/\/tinymakerwifi\.com\/r\//.test(buy||'')?`<div class='hint'><a href='${rzEsc(buy)}' target='_blank' rel='noopener noreferrer'>Buy this resin</a> - an affiliate link: the shop pays this project a small share, at no extra cost to you.</div>`:'');
  if(g.factory)h+=`<div class='hint'>Settings to start from when your resin has none. They cannot be changed or removed, so there is always something to go back to. Want to adjust them? Make a copy.</div>`;
  if(g.on.length)h+=`<h3>${g.factory?'Settings':'On the printer'}</h3>`+(g.on.some(p=>p.name===resinSel)?rzUnsaved():'')+g.on.map(rzProfile).join('');
  if(!g.factory){
    h+=`<h3>${T?'Your test in Resin lab':'Test'}</h3>`;
    if(T)h+=`<div class='rzR rzA rzTop'><span class='n'>${rzRunText(T)}${rzBar(T)}</span>${rzB('wiz:'+T.id,T.action||'Continue')}${rzB('tdel:'+T.id,'Discard the test',1)}</div><div id='rzTests'></div>`;
    else h+=(g.past?`<div class='rzR'><span class='n'>You finished this test<small>Your answers and photos are kept</small></span>${rzB('wiz:'+g.past.id,'See it',1)}</div>`:'')+
      `<div class='rzR'><span class='n'>${g.past?'Test it again, for example with a new bottle':s==='none'?'Find its settings with a few small test prints':'Check these settings on your own printer'}<small>The first test takes about a minute${labCard?'':' · needs the Resin lab module'}</small></span>${rzB('test:'+g.id,g.past?'Test again':'Test it',s!=='none')}</div>`;
    g.runs.filter(r=>r!==T&&r.on).forEach(r=>{h+=`<div class='rzR'><span class='n'>Another test of this resin<small>${rzRunText(r)}</small></span>${rzB('wiz:'+r.id,r.action||'Continue',1)}${rzB('tdel:'+r.id,'Discard',1)}</div>`;});
  }
  if(g.fresh.length)h+=`<h3>Tested by ${RZ_US}</h3>`+g.fresh.map(e=>{const v=rzLib[e.name];
    return `<div class='rzR'><span class='n'>${rzMm(e.layerHeight)}${v?' · '+rzF1(v.regular_exposure)+' s per layer':''}<small>${v?'first '+v.base_layers+' layers '+v.base_exposure+' s':''}${e.testedOn?(v?' · ':'')+'tested '+rzEsc(e.testedOn):''}</small></span>${rzB('inst:'+e.name,'Install')}</div>`;}).join('');
  if(g.com.length)h+=`<h3>From other owners</h3><div class='hint'>Not tested by ${RZ_US}. Check the first print.</div>`+g.com.slice(0,m).map(e=>{const v=e.vals,got=resinRows.some(p=>{const x=rzFrom(p);return x&&x.id===e.id;});
    return `<div class='rzR'><button type='button' class='n' data-a='detail:${e.id}' title='Photos and notes'>${v.layer_height?rzMm(v.layer_height)+' · ':''}${rzF1(v.regular_exposure)} s per layer · by&nbsp;${rzEsc(e.nick||'anonymous')}${e.verified?' '+rzOk('verified'):''}<small>first ${rzEsc(v.base_layers)} layers ${rzEsc(v.base_exposure)} s · 👍&nbsp;${e.up|0} 👎&nbsp;${e.down|0} · photos</small></button>${got?`<span class='rzT'>Installed</span>`:rzB('cin:'+e.id,'Install',1)}</div>`;}).join('')+
    (g.com.length>m?`<button type='button' class='rzLink' data-a='more'>Show ${g.com.length-m} more</button>`:'');
  return h;
};

/* ---- drawing; the search field is made once, or typing would lose the caret ---- */
let rzHtml='';
const resinsDraw=()=>{
  if(resinModalOpen)renderResinModal();
  const v=$('resinsView');if(!v||v.classList.contains('hidden'))return;
  const g=rz.page&&rzGet(rz.page);if(rz.page&&!g&&resinRowsLoaded&&!rzLibBusy&&resinLibState!=='load')rz.page=null;
  const why=rzWhy(),top=why?rzWarn(rzEsc(why)):'';
  show('rzHead',!g);
  // A form being filled in is not redrawn under the person's hands.
  if(rz.edit&&$('rzForm')&&g&&rzHtml.startsWith('edit:'+rz.edit))return;
  const h=top+(g?rzOne(g):rzUnsaved()+rzList());
  if((rz.edit?'edit:'+rz.edit:'')+h===rzHtml&&$('rzBody').firstChild)return;
  rzHtml=(rz.edit?'edit:'+rz.edit:'')+h;
  $('rzBody').innerHTML=h;rzLock($('rzBody'));
  if(g&&g.run&&labUi&&labUi.list)labUi.list($('rzTests'),g.run.id);
};
const resinsOpen=()=>{
  if(resinLib===null||resinLibState==='fail')loadResinLib(true).then(rzLibLoad);else rzLibLoad();
  if(commState!=='load'&&!commOthers().length)commLoad(true);
  if(!resinQueue.length)loadResinQueue();
  if(!labUi)labAsk=true;
  readLabCard().then(()=>{labQuiet();resinsDraw();});
  resinsDraw();
};
const resinsGo=id=>{rz.page=id||null;rz.edit='';rz.more=false;rzHtml='';closeResinModal();openView('resins');window.scrollTo(0,0);};
// From the wizard: the resin of one test, or the list.
const resinsGoRun=run=>{const g=run&&rzByRun(run);resinsGo(g&&g.id);};

/* ---- small windows ---- */
const rzModal=(h,after)=>{let m=$('rzModal');
  if(!m){m=document.createElement('div');m.id='rzModal';m.className='modal hidden';m.innerHTML=`<div class='modalCard rz' role='dialog' aria-modal='true'></div>`;
    m.addEventListener('click',e=>{if(e.target===m)rzClose();else rzClick(e);});document.body.appendChild(m);}
  m.firstChild.innerHTML=h;show('rzModal',true);rzLock(m);if(after)after();};
const rzClose=()=>{if($('rzModal'))show('rzModal',false);};
document.addEventListener('keydown',e=>{if(e.key==='Escape')rzClose();});
const rzAskVat=async(name,head)=>{
  const p=rzP(name);if(!p)return;
  if(name===resinSel){msg(head+'.');return;}
  if(await uiChoice(head+'.\n'+rzNums(p)+'. It is in the resin list on the dashboard.\n\nIs this resin in the vat now?',
    [{label:'Not yet',value:false,secondary:true},{label:'Yes, print with it',value:true}]))await rzUse(name);
};
const rzUse=async name=>{await applyResinProfile(name);rzHtml='';resinsDraw();if(resinSel===name)msg('"'+resinTitle(name)+'" is in the vat now.');};
const rzSlugFree=n=>{let s=resinSlug(n)||'resin',k=2;const b=s.slice(0,36);while(rzP(s))s=b+'-'+(k++);return s;};
const rzReload=async()=>{await loadResinProfiles();rzHtml='';resinsDraw();};
const rzPost=(o)=>api('/api/resin-profile/save',{method:'POST',body:new URLSearchParams(o)});
const rzNeedLab=want=>{
  if(resinLibState==='fail')return rzModal(`<h2>Testing needs Resin lab</h2><p>It is not on the printer, and this phone or computer has no internet to get it.</p><div class='rzB'>${rzB('close','Close',1)}</div>`);
  rz.want=want;
  rzModal(`<h2>Testing needs Resin lab</h2><p>It is a wizard that finds the settings of your resin with a few small test prints. It goes to the SD card, the printer does not restart.</p><div class='rzB'>${rzB('labinst','Install and start the test')}${rzB('close','Not now',1)}</div>`);
};
const rzTest=want=>labCard?labGo(want):rzNeedLab(want);
const rzWant=g=>g.on.length?{profile:(g.on.find(p=>p.name===resinSel)||g.on[0]).name}:g.queue?{slug:g.queue.slug}:{fresh:true,name:g.name};
const rzNew=()=>rzModal(`<h2>Test a new resin</h2><div class='hint'>Write the name on the bottle.</div><input id='rzNew' type='text' maxlength='40' autocomplete='off' placeholder='e.g. Resione G217' value='${rzEsc(rz.q)}'><div id='rzSame'></div><div class='rzB'>${rzB('newgo','Start the test')}${rzB('close','Cancel',1)}</div>`,()=>{
  const same=()=>{const t=$('rzNew').value.trim(),l=t.length<2?[]:rzAll().filter(g=>!g.factory&&rzLike(g.name,t)).slice(0,3);
    $('rzSame').innerHTML=l.length?`<div class='hint rzNet'>Already in the list. Is it one of these?</div>`+l.map(g=>`<div class='rzR'><span class='n'>${rzEsc(g.name)}<small>${rzSub(g)}</small></span>${rzB('open:'+g.id,'Open',1)}</div>`).join(''):'';};
  $('rzNew').addEventListener('input',same);same();$('rzNew').focus();});
const rzCopy=(p,now)=>rzModal(`<h2>Copy ${rzEsc(p.builtin?p.display:p.display+', '+rzMm(p.layerHeight))}</h2><p>The copy is yours: change it as you like. The original stays.</p><input id='rzCp' type='text' maxlength='40' autocomplete='off' placeholder='Name on the bottle'><div id='rzCpE' class='hint rzNet'></div><div class='rzB'>${rzB('cpgo:'+p.name+(now?':now':''),'Make a copy')}${rzB('close','Cancel',1)}</div>`,()=>$('rzCp').focus());

/* ---- every button: data-a = 'action:argument' ---- */
const RZ={
  close:rzClose,list:()=>resinsGo(),open:id=>{rzClose();resinsGo(id);},f:k=>{rz.f=k;rz.cap=12;resinsDraw();},
  more:()=>{if(rz.page)rz.more=true;else rz.cap+=40;resinsDraw();},
  retry:()=>{loadResinLib(true).then(rzLibLoad);commLoad(true);loadResinQueue();resinsDraw();},
  use:n=>{closeResinModal();return rzUse(n);},
  view:n=>{rz.edit=rz.edit===n?'':n;rzHtml='';resinsDraw();},edit:n=>RZ.view(n),
  save:async n=>{
    const p=rzP(n),o={name:n,mode:'edit'};let bad=null;
    document.querySelectorAll('#rzForm [data-k],#rzForm2 [data-k]').forEach(i=>{if(i.tagName==='INPUT'&&i.value===i.defaultValue){if(i.value)o[i.dataset.k]=i.value;return;}   // untouched: not judged (45 is fine for the printer, not for a step of 10)
      if(i.tagName==='INPUT'&&(i.value===''||!i.checkValidity()))bad=bad||i;o[i.dataset.k]=i.value;});
    if(bad){const d=bad.closest('details');if(d)d.open=true;bad.reportValidity();return;}
    const name=$('rzName').value.trim(),to=resinSlug(name);
    if(!to){msg('That name has no letters or digits to use.',true);return;}
    await rzPost(o);
    if(name!==p.display){const r=await api('/api/resin-profile/rename',{method:'POST',body:new URLSearchParams({name:n,to:rzP(to)&&to!==n?rzSlugFree(name):to,display:name})});
      if(r&&r.oldLeft)msg('The old copy could not be removed.',true);rz.page=rzKey(name);
      if(r&&r.name&&r.name!==n){commRenamed(n,r.name);if(labCard)await labEnsure();if(labUi&&labUi.renamed)await labUi.renamed(n,r.name);}}
    rz.edit='';await loadConfig();await rzReload();refreshDashModelInfo();msg('Saved.');},
  copy:a=>{const [n,now]=a.split(':');rzCopy(rzP(n),!!now);},
  cpgo:async a=>{const [n,now]=a.split(':'),name=$('rzCp').value.trim(),p=rzP(n);
    if(!resinSlug(name)){$('rzCpE').textContent='Write a name.';$('rzCp').focus();return;}
    if(rzAll().some(g=>g.on.length&&rzKey(g.name)===rzKey(name))){$('rzCpE').textContent='This name is taken. Pick another one.';$('rzCp').focus();return;}
    const s=rzSlugFree(name);
    if(now){await rzPost({name:s,mode:'new',display:name});await loadConfig();}
    else await rzPost({...Object.fromEntries(Object.entries(commValues(p)).filter(([,v])=>v!=null)),name:s,mode:'new',display:name});
    rzClose();await loadResinProfiles();resinsGo(rzKey(name));if(!now)RZ.view(s);},
  write:async()=>{await rzPost({name:resinSel,display:resinTitle(resinSel)});await loadConfig();await rzReload();msg('Saved into "'+resinTitle(resinSel)+'".');},
  back:async()=>{await api('/api/resin-profile/select',{method:'POST',body:new URLSearchParams({name:resinSel})});await loadConfig();await rzReload();refreshDashModelInfo();},
  restore:async n=>{const p=rzP(n);rz.edit='';
    if(p.builtin){await resetResinRow(p);rzHtml='';return resinsDraw();}
    if(!await uiConfirm('Restore "'+p.display+'", '+rzMm(p.layerHeight)+'?\nYour changes are replaced with the tested numbers.',{ok:'Restore'}))return;
    const l=rzLib[n],o={name:n,mode:'edit'};RZ_CMP.forEach(([,k])=>{if(l[k]!=null)o[k]=l[k];});
    await rzPost(o);await loadConfig();await rzReload();msg('Restored.');},
  del:async n=>{const p=rzP(n);
    if(n===resinSel){msg('This resin is in the vat. Pick another one first.',true);return;}
    await deleteResinRow(p);await rzReload();},
  pick:id=>{const g=rzGet(id);if(g.fresh.length===1)return RZ.inst(g.fresh[0].name);
    rzModal(`<h2>${rzEsc(g.name)}</h2><div class='hint'>Which layer height do you print with?</div>`+g.fresh.map(e=>`<div class='rzR'><span class='n'>${rzMm(e.layerHeight)}${rzLib[e.name]?' · '+rzF1(rzLib[e.name].regular_exposure)+' s per layer':''}<small>${e.layerHeight<.075?'finer detail':'prints faster'}</small></span>${rzB('inst:'+e.name,'Install')}</div>`).join('')+`<div class='rzB'>${rzB('close','Cancel',1)}</div>`);},
  inst:async(n,b)=>{const e=resinLib.find(x=>x.name===n);if(!await installResinProfile(e,b||document.createElement('button')))return;
    rzClose();await rzReload();await rzAskVat(n,'"'+e.display+'" is on the printer');},
  cin:async(id,b)=>{const e=commOthers().find(x=>x.id===id),g=rzAll().find(x=>x.com.includes(e)||x.com.some(c=>c.id===id));
    const same=g.on.find(p=>Math.abs(p.layerHeight-Number(e.vals.layer_height))<.01&&!(resinLib||[]).some(l=>l.name===p.name));let replace='';
    if(same){const a=await uiChoice('The printer already has "'+same.display+'" for '+rzMm(same.layerHeight)+'.\nReplacing it also deletes its weighed prints.',[{label:'Cancel',value:'',secondary:true},{label:'Keep both',value:'both',secondary:true},{label:'Replace it',value:'rep'}]);
      if(!a)return;if(a==='rep')replace=same.name;}
    if(b){b.disabled=true;b.textContent='Installing…';}
    try{const n=await commInstall(e,{replace});await rzReload();await rzAskVat(n,'"'+e.display+'" is on the printer');}
    finally{rzHtml='';resinsDraw();}},
  detail:id=>{const e=commOthers().find(x=>x.id===id);if(e)commDetail(e);},
  vote:async a=>{const [id,v]=a.split(':'),e=commOthers().find(x=>x.id===id),cur=commVoteOf(id);await commVote(e,cur===+v?0:+v);rzHtml='';resinsDraw();},
  share:n=>commShareForm(rzP(n)),
  test:id=>rzTest(rzWant(rzGet(id))),wiz:id=>labGo({id}),new:rzNew,
  newgo:()=>{const n=$('rzNew').value.trim();if(!n){$('rzNew').focus();return;}
    const g=rzAll().find(x=>!x.factory&&x.id===rzKey(n));rzClose();
    if(g&&g.run)return labGo({id:g.run.id});rzTest(g?rzWant(g):{fresh:true,name:n});},
  labinst:async()=>{const w=rz.want;rzClose();if(!labManifest.length)await labRefresh();
    if(!labManifest.length){msg('The Resin lab module could not be found on the internet.',true);return;}
    await labInstall(labManifest[0]);await readLabCard();if(labCard)labGo(w);},
  tdel:async id=>{const r=rzRuns().find(x=>x.id===id);if(!labUi||!labUi.discard){await labEnsure();}
    if(!labUi||!labUi.discard){msg(labUi?'This Resin lab is too old for that. Update it in Settings > Update.':'Resin lab is still loading. Try again in a moment.',true);return;}
    if(!await uiConfirm('Discard the '+(r?r.name:'')+' test?\nIts answers and photos will be deleted. The settings on the printer stay.',{ok:'Discard the test',danger:true}))return;
    await labUi.discard(id);rzHtml='';resinsDraw();}
};
const rzClick=async e=>{const b=e.target.closest('[data-a]');if(!b||b.disabled)return;e.preventDefault();
  const i=b.dataset.a.indexOf(':'),a=i<0?b.dataset.a:b.dataset.a.slice(0,i),x=i<0?'':b.dataset.a.slice(i+1);
  if(!RZ[a])return;try{await RZ[a](x,b);}catch(err){msg(err.message,true);}};
$('resinsView').addEventListener('click',rzClick);
$('resinModal').addEventListener('click',rzClick);
$('rzQ').addEventListener('input',()=>{rz.q=$('rzQ').value;rz.cap=12;resinsDraw();});
$('cfgResinsButton').addEventListener('click',()=>resinsGo());
$('resinsViewButton').addEventListener('click',()=>resinsGo());
// The state of the printer changes what may be done here.
let rzWas='';setInterval(()=>{const w=rzWhy()+'|'+resinSel+'|'+rzRuns().map(r=>r.id+r.done+r.ph+r.text).join();if(w!==rzWas){rzWas=w;resinsDraw();}},1000);
