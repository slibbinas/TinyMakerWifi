/* ===== Resins: every resin (Resin library) and the tests of them (Resin labs) ====
   One row per resin: on the printer, tested by TinyMakerWiFi (gh-pages/resin), shared by
   other owners (parts/community.js) or waiting for somebody to test it (queue.json).
   The numbers of a resin are edited in Settings, Print; the tests are done by the wizard
   (parts/lab.js). The internet part is fetched by the browser, not by the printer. */
const RZ_MAX=40;                      // RESIN_MAX_PROFILES in the firmware
const RZ_LAB='tinymakerlab';          // the wizard's working profile, not a resin
const RZ_US='TinyMakerWiFi',rzUs=o=>o.id.startsWith('lib:');   // ours by where it comes from, not by a name anyone can type
const RZ_PAGE=20,RZ_TESTS=5;          // rows on a page; tests going on at once, postponed ones not counted
const rz={tab:'lib',page:'',op:{},first:'',f:'all',pg:0,q:'',post:false,all:false,ex:{},srt:false,later:'',want:null};
const rzEsc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// A piece of the line under a profile, escaped already: it wraps as a whole, the date at its end never splits.
const rzNb=x=>`<span class='rzNb'>${x.replace(/\d{4}-[\d-]+$/,d=>`<span class='rzD'>${d}</span>`)}</span>`;
const rzF1=x=>Number(x).toFixed(1),rzMm=h=>Number(h).toFixed(2)+' mm';
const rzKey=s=>String(s||'').trim().toLowerCase();
const rzB=(a,t,sec,off)=>`<button type='button' class='b${sec?' s':''}' data-a='${rzEsc(a)}'${off?' disabled':''}>${t}</button>`;
const rzLink=(a,t)=>`<a href='#' data-a='${rzEsc(a)}'>${t}</a>`;
const rzRow=(n,sub,acts,go,on)=>`<div class='rzR'${go?` data-go='${rzEsc(go)}'`:''}>${go?`<button type='button' class='n${on?' on':''}' data-a='${rzEsc(go)}'>`:`<span class='n'>`}${n}${sub?`<small>${sub}</small>`:''}${go?'</button>':'</span>'}${acts?`<span class='rzA'>${acts}</span>`:''}</div>`;
const rzPager=(a,pg,n)=>n<2?'':`<div class='pager'>${pg?rzLink(a+':-1','« Prev'):`<span class='pgOff'>« Prev</span>`}<span class='meta'>${pg+1} / ${n}</span>${pg<n-1?rzLink(a+':1','Next »'):`<span class='pgOff'>Next »</span>`}</div>`;

/* ---- icons: the glass of the flask stays the same, only what is in it changes ---- */
const RZ_FLASK=['',`<path d='M5.8 16.2L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L18.2 16.2z' fill='#ff9740' stroke='none'/>`,
  `<path d='M10 6V9L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L14 9V6z' fill='#ff9740' stroke='none'/>`].map((fill,i)=>
  `<svg viewBox='0 0 24 24' width='18' height='18' fill='none' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>${fill}<path d='M9 3h6M10 3v6L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L14 9V3' stroke='var(--fl)'/>${i===2?`<path d='M9 16l2.2 2.1 3.9-4.2' stroke='#1b1b1e' stroke-width='2.2'/>`:''}</svg>`);
// A drop over the vat: put this resin in; full and orange when it is there.
const RZ_VAT=['none','currentColor'].map(f=>`<svg viewBox='0 0 24 24' width='20' height='20' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M12 1.5c2.4 3 4 5 4 7.3a4 4 0 0 1-8 0c0-2.3 1.6-4.3 4-7.3z' fill='${f}'/><path d='M2.5 14v5.5a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V14M6.5 17.5h11'/></svg>`);
// The dots fill when others can have it.
const RZ_SHARE=['none','currentColor'].map(f=>`<svg viewBox='0 0 16 16' width='15' height='15' fill='${f}' stroke='currentColor' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='12' cy='3.6' r='1.9'/><circle cx='4' cy='8' r='1.9'/><circle cx='12' cy='12.4' r='1.9'/><path d='M5.7 7.1 10.3 4.5M5.7 8.9l4.6 2.6'/></svg>`);
const rzIcon=(a,h,t,c)=>`<button type='button' class='rbIcon rzI${c?' '+c:''}' data-a='${rzEsc(a)}' title='${t}' aria-label='${t}'>${h}</button>`;

const RZ_DL=`<svg viewBox='0 0 24 24' width='20' height='20' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M12 4v11M7 10.5l5 5 5-5M5 20h14'/></svg>`;
const rzVatIcon=name=>name===resinSel?`<span class='rbIcon rzI rzVat on' role='img' title='In the vat now' aria-label='In the vat now'>${RZ_VAT[1]}</span>`:rzIcon('use:'+name,RZ_VAT[0],'Put it in the vat','rzVat');

/* ---- the tests, from the wizard when it is loaded, from its note in this browser before ---- */
const rzRuns=()=>labCard?(labUi&&labUi.runs?labUi.runs():labRuns()).map(r=>({...r,state:r.state||(r.on?'started':'finished')})):[];
const rzActive=()=>rzRuns().find(r=>r.state==='active')||null;
const rzOpenRun=name=>rzRuns().find(r=>r.from===name&&r.state!=='finished')||null;
// The finished test the numbers of this profile come from; an install over it is newer than the test.
// also: the 0.10 mm profile the same test has printed and saved.
const rzTested=name=>rzRuns().filter(r=>(r.from===name||r.also===name)&&r.state==='finished'&&r.done&&r.saved!==false&&r.last>((commFrom()[name]||{}).at||0))
  .sort((a,b)=>b.last-a.last)[0]||null;
// A resin put in Resin labs is in testing, however little of it is done.
const rzTesting=r=>r?(r.state==='postponed'?'test postponed':'in testing')+', '+r.done+' of '+r.total:'';
const rzFlask=name=>{if(!labCard)return'';const s=rzOpenRun(name)?1:rzTested(name)?2:0;
  return rzIcon('flask:'+name,RZ_FLASK[s],['Test it in Resin labs','Go on with the test','Test result'][s]);};
// Orange once it is sent; grey again when it may be shared (anew): not published, or tested again since.
const rzShareIcon=name=>{const t=rzTested(name),s=commShareOf(name);if(!t)return'';
  const st=!commDone(s,t)?0:s.status==='published'?2:1;
  return rzIcon('share:'+name,RZ_SHARE[st===2?1:0],['Share it','In review','Shared'][st],st?'rzSent':'');};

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
// Photos of our own profiles: the prints on tinymakerwifi.com/resin, at the same layer height.
const rzPhotos={},rzPhMm={};             // rzPhMm: how many millimetres wide the view of a photo is
const rzPhotoLoad=async e=>{
  if(rzPhotos[e.name])return;rzPhotos[e.name]=[];
  try{
    const r=await fetch(RESIN_LIB_URL+'data/'+e.name.replace(/-010$/,'')+'.json',{signal:AbortSignal.timeout(10000)});if(!r.ok)return;
    const j=await r.json(),ok=p=>/^photos\/[\w.-]+$/.test(p||'');
    const mm=(f,w)=>{if(ok(f)&&w>0)rzPhMm[RESIN_LIB_URL+f]=+w;};mm(j.hero,j.heroMm);(j.tests||[]).forEach(t=>mm(t.photo,t.mm));
    const l=(j.tests||[]).filter(t=>ok(t.photo)&&Math.abs(t.lh-e.layerHeight)<.01&&t.step!=='vat').map(t=>t.photo).reverse();
    rzPhotos[e.name]=[...new Set([...(e.layerHeight<.075&&ok(j.hero)?[j.hero]:[]),...l])].slice(0,3).map(p=>RESIN_LIB_URL+p);
    resinsDraw();
  }catch(err){}
};

/* ---- where a profile on the printer came from: {id,by,vals}, null = the user's own ---- */
const RZ_CMP=[['layerHeight','layer_height'],['baseExposure','base_exposure'],['regularExposure','regular_exposure'],
  ['baseLayers','base_layers'],['transitionLayers','transition_layers'],['slowLiftDistance','slow_lift_distance'],
  ['fastLiftDistance','fast_lift_distance'],['slowLiftFeedrate','slow_lift_feedrate'],['fastLiftFeedrate','fast_lift_feedrate'],
  ['dropBackFeedrate','drop_back_feedrate'],['greyThreshold','grey_threshold'],['preExposureWait','pre_exposure_wait']];
const rzOrig=p=>{
  if(p.builtin||rzTested(p.name))return null;
  const f=commFrom()[p.name],n=f?(f.id.startsWith('lib:')?f.id.slice(4):''):p.name;
  if(n){const e=(resinLib||[]).find(x=>x.name===n);return e||f?{id:'lib:'+n,by:RZ_US,name:e?e.display:'',vals:rzLib[n]||null}:null;}
  const e=(commList||[]).find(x=>x.id===f.id);
  return {id:f.id,by:e&&e.nick||f.by||'another owner',name:e?e.display:f.name||'',vals:e?e.vals:null};
};
// Whose the profile is when its share is not in the list any more: still that owner's, not the user's.
const rzGone=p=>{const o=commList&&p&&rzOrig(p);
  return o&&!o.id.startsWith('lib:')&&![...commList,...((commMine||{}).shares||[])].some(x=>x.id===o.id)?o.by:'';};
const rzChanged=p=>{const o=rzOrig(p);
  return !!(o&&o.vals)&&RZ_CMP.some(([a,b])=>o.vals[b]!=null&&p[a]!=null&&Math.abs(Number(o.vals[b])-Number(p[a]))>.001);};
const rzForget=name=>{commSetFrom(name,'');};
// A profile got another file name (Settings, Rename): what is known about it goes along.
const rzRenamed=async(was,now)=>{
  if(was===now)return;
  commRenamed(was,now);
  if(labCard){await labEnsure();if(labUi&&labUi.renamed)await labUi.renamed(was,now);}
};

/* ---- one list out of all the sources; the key is the name a person reads ---- */
const rzWords=s=>rzKey(s).split(/[^a-z0-9]+/).filter(Boolean);
// "Resione 217" is the resin "Resione G217": every word is a part of that name.
const rzLike=(name,q)=>{const w=rzWords(q),n=rzKey(name);return w.length>0&&w.every(x=>n.includes(x));};
const rzAll=()=>{
  const m=new Map(),get=name=>{const k=rzKey(name);if(!m.has(k))m.set(k,{id:k,name,on:[],profs:[],queue:null,runs:[],run:null});return m.get(k);};
  resinRows.filter(p=>p.name!==RZ_LAB&&!p.builtin).forEach(p=>{const o=rzOrig(p);get(o&&o.name||p.display||p.name).on.push(p);});
  (resinLib||[]).forEach(e=>get(e.display||e.name).profs.push({id:'lib:'+e.name,by:RZ_US,lh:Number(e.layerHeight),vals:rzLib[e.name]||null,up:commLibUp[e.name]|0,e}));
  commOthers().forEach(e=>get(e.display).profs.push({id:e.id,by:e.nick||'another owner',lh:Number(e.vals.layer_height),vals:e.vals,up:e.up|0,e}));
  resinQueue.forEach(x=>{get(x.name).queue=x;});
  const l=[...m.values()];
  rzRuns().forEach(r=>{
    let g=l.find(x=>x.on.some(p=>p.name===r.from))||l.find(x=>r.slug&&x.queue&&x.queue.slug===r.slug)||l.find(x=>x.id===rzKey(r.name));
    if(!g){const c=l.filter(x=>rzLike(x.name,r.name));if(c.length===1)g=c[0];}
    (g||get(r.name||'New resin')).runs.push(r);});
  m.forEach(g=>{
    g.run=g.runs.find(r=>r.state==='active')||g.runs.find(r=>r.state!=='finished')||null;
    g.on.sort((a,b)=>(b.name===resinSel)-(a.name===resinSel)||a.layerHeight-b.layerHeight);
    g.profs.sort((a,b)=>rzUs(b)-rzUs(a)||(rzUs(a)?a.lh-b.lh:b.up-a.up));});
  return [...m.values()].filter(g=>g.on.length||g.profs.length||g.queue||g.run);
};
const rzGet=id=>rzAll().find(g=>g.id===id)||null;
const rzP=n=>resinRows.find(p=>p.name===n)||null;
const rzProf=id=>{for(const g of rzAll()){const o=g.profs.find(x=>x.id===id);if(o)return [g,o];}return [null,null];};
// While a test prints the printer uses the wizard's profile: the resin of that test is in the vat.
const rzInVat=g=>{const a=resinSel===RZ_LAB&&rzActive();return a?g.runs.some(r=>r.id===a.id):g.on.some(p=>p.name===resinSel);};

/* ---- what cannot be done right now, and why ---- */
const rzWhy=()=>{const s=statusData||{};
  if(s.webControl===false)return 'Web control is off, so nothing can be changed from here.';
  if(s.busy)return 'The printer is '+(s.sdJob?'busy with the card':'printing')+'. You can look around, changes wait until it is done.';
  return'';};
const RZ_LOCK=/^(like|flask|gflask|share|use|inst|edit|del|orig|sw|post|dt|new|labinst)(:|$)/;

/* ---- Resin library: the list ---- */
const RZ_FILT={all:['All',()=>true],on:['On the printer',g=>g.on.length],us:[RZ_US,g=>g.profs.some(rzUs)],
  com:['Other owners',g=>g.profs.some(p=>!rzUs(p))],none:['No profile yet',g=>!g.profs.length&&!g.on.length]};
const rzShared=name=>{const s=commShareOf(name);return s?' · '+commShareLabel(s):'';};
const rzMine=p=>rzFlask(p.name)+rzShareIcon(p.name)+rzIcon('edit:'+p.name,'✎','Open its settings')+
  (rzChanged(p)?rzIcon('orig:'+p.name,'↺','Back to the original values'):'')+rzIcon('del:'+p.name,'✕',rzOrig(p)?'Uninstall':'Delete','rbDel');
const rzGFlask=g=>labCard?rzIcon('gflask:'+g.id,RZ_FLASK[g.run?1:0],g.run?'Go on with the test':'Test it in Resin labs'):'';
const rzNet=()=>resinLibState==='fail'?`<div class='hint rzNet'>This phone or computer could not reach the internet: only the resins on the printer are shown. ${rzLink('retry','Try again')}</div>`
  :commState==='fail'?`<div class='hint rzNet'>The profiles of other owners could not be reached. ${rzLink('retry','Try again')}</div>`:'';
let rzThanks=[['Resione','logos/resione.png','https://www.resione.com'],['SUNLU','logos/sunlu.png','https://www.sunlu.com']];
const rzThanksHtml=()=>rzThanks.length&&resinLibState!=='fail'?`<div>${rzThanks.map(([n,l,u])=>
  `<a href='${rzEsc(u)}' target='_blank' rel='noopener noreferrer'>${l?`<img src='${RESIN_LIB_URL+rzEsc(l)}' alt='${rzEsc(n)}'>`:rzEsc(n)}</a>`).join('')}</div><p>Resin labs was created with the help of ${rzEsc(rzThanks.map(x=>x[0]).join(', ').replace(/, ([^,]*)$/,' and $1'))}. They provided the resins free of charge and had no say in the results.</p>`:'';
// Who is thanked can change without a firmware release: resin/thanks.json, [[name, logo or '', address]].
const rzThanksLoad=async()=>{try{
  const r=await fetch(RESIN_LIB_URL+'thanks.json',{signal:AbortSignal.timeout(7000)});if(!r.ok)return;
  rzThanks=(await r.json()).filter(x=>Array.isArray(x)&&x[0]&&(!x[1]||/^logos\/[\w-]+\.png$/.test(x[1]))&&/^https:\/\//.test(x[2]));resinsDraw();}catch(e){}};
// The same button wherever a profile that is on the printer is shown: pressed after printing with it.
const rzUp=o=>{const my=commVoteOf(o.id)===1;return `<button type='button' class='rbIcon rzUp${my?' on':''}' data-a='like:${rzEsc(o.id)}' aria-pressed='${my}' title='${my?'You liked it. Press again to take it back':'It printed well'}' aria-label='It printed well, ${o.up}'>👍${o.up?' '+o.up:''}</button>`;};
const rzUps=o=>o&&o.up?'👍 '+o.up:'';
// A shop link only from our own lists: the library and the resins waiting for a test, never from another owner.
const rzBuy=g=>{const o=g.profs.find(x=>rzUs(x)&&x.vals&&x.vals.buy_url);return o?o.vals.buy_url:g.queue&&g.queue.buy||'';};
const rzMore=(n,m)=>n+(m?' more':'')+(n>1?' profiles by other owners':' profile by another owner');
const rzAuthor=o=>o.e.who||(o.e.nick?'n'+o.e.nick:o.id);      // the server tells two owners of the same name apart (who)
/* One profile reads the same in the Dashboard's window, in the list and on the page of its resin:
   layer height and times, who tested or shared it and when. */
const rzSrc=p=>{const id=p.builtin?'':rzFrom(p),lib=id.startsWith('lib:'),e=id&&(lib?resinLib:commList||[]).find(x=>lib?'lib:'+x.name===id:x.id===id);
  return e?{id,by:lib?RZ_US:e.nick||'another owner',vals:lib?rzLib[e.name]||null:e.vals,up:(lib?commLibUp[e.name]:e.up)|0,e}:null;};
// The server writes the time in milliseconds; shown as the day here, 2026-12-23.
const rzDay=t=>{const d=new Date(+t||NaN),n=x=>String(x).padStart(2,'0');return isNaN(d)?'':d.getFullYear()+'-'+n(d.getMonth()+1)+'-'+n(d.getDate());};
const rzWho=(p,o,date)=>{                // date: the author is said above the line already
  const own=p&&p.testedBy&&(!o||p.testedBy!==RZ_US&&rzChanged(p));   // tested again here: that is what its numbers come from
  const gone=!o&&!date&&rzGone(p),[who,on]=own?['tested by '+p.testedBy,p.testedOn]:!o?[gone?'by '+gone:'','']:rzUs(o)?['tested by '+RZ_US,(o.vals||{}).tested_on||(p||{}).testedOn]:['by '+o.by,rzDay(o.e.published)];
  return date&&o&&!own?on||'':who+(who&&on?', '+on:'');};
const rzTop=(p,o)=>{const v=o&&o.vals||{};return rzEsc(resinSub(p||{layerHeight:o.lh,baseExposure:v.base_exposure,regularExposure:v.regular_exposure}));};
const rzSub=(p,o,own,date)=>{const t=p&&rzTested(p.name),w=rzWho(p,o,date);
  return [t&&w.startsWith('tested by Resin lab')?'':rzEsc(w),rzEsc(own),p?rzTesting(rzOpenRun(p.name)):'',t?'tested by you, '+t.done+' of '+t.total:p&&rzChanged(p)?'changed by you':'',p?'':rzUps(o)]
    .filter(Boolean).map(rzNb).join(' · ')+(p?rzShared(p.name):'');};
const rzActs=(p,o)=>p?(o?rzUp(o):'')+rzVatIcon(p.name)+rzMine(p):rzIcon('inst:'+o.id,RZ_DL,'Install','rzDl');
const rzFound=()=>{const q=rz.q.trim();return rzAll().filter(g=>(!q||rzLike(g.name,q))&&RZ_FILT[rz.f][1](g));};
// Whether everything the list has now is unfolded: that is what "Expand all" / "Collapse all" turns over.
const rzAllOpen=l=>{const f=l.filter(g=>g.on.length||g.profs.length);return f.length>0&&f.every(rzOpenG);};
const rzList=()=>{
  const l=rzFound()
    .sort((a,b)=>(rz.srt?rzLikes(b)-rzLikes(a):0)||a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true}));
  const n=Math.max(1,Math.ceil(l.length/RZ_PAGE));rz.pg=Math.max(0,Math.min(rz.pg,n-1));
  const load=resinLibState==='load'||commState==='load';
  return `<div class='rzF' role='group' aria-label='Show'>`+Object.entries(RZ_FILT).map(([k,[t]])=>`<button type='button' class='${rz.f===k?'on':''}' aria-pressed='${rz.f===k}' data-a='f:${k}'>${t}</button>`).join('')+`<span class='rzV'><button type='button' class='${rz.srt?'on':''}' aria-pressed='${rz.srt}' data-a='srt'>Most 👍 first</button><button type='button' data-a='exall'>${rzAllOpen(l)?'Collapse all':'Expand all'}</button></span></div>`+rzNet()+
    (l.slice(rz.pg*RZ_PAGE,rz.pg*RZ_PAGE+RZ_PAGE).map(g=>{
      // Under the name one line per profile: what is on the printer, and ours that can be installed.
      const v=rzInVat(g),us=g.profs.filter(rzUs),ot=g.profs.filter(o=>!rzUs(o)),of=o=>g.on.find(p=>rzFrom(p)===o.id);
      // Of an author shown, every layer height, one profile each.
      const base=[...ot.filter(of),...(us.length||g.on.length?[]:ot.slice(0,1))],au=base.map(rzAuthor),lhs=new Set(base.map(o=>rzAuthor(o)+rzMm(o.lh)));
      const fits=o=>{const a=rzAuthor(o),k=a+rzMm(o.lh);return base.includes(o)||au.includes(a)&&!lhs.has(k)&&!!lhs.add(k);};
      const mine=g.on.filter(p=>!g.profs.some(o=>of(o)===p)),show=[...us,...ot.filter(fits).sort((a,b)=>a.lh-b.lh)],more=ot.filter(o=>!show.includes(o)).length;
      const run=g.run&&!g.on.some(p=>(rzOpenRun(p.name)||{}).id===g.run.id),twin=p=>g.on.some(x=>x!==p&&x.display===p.display&&rzMm(x.layerHeight)===rzMm(p.layerHeight));
      const op=rzOpenG(g),has=g.on.length||g.profs.length,up=rzLikes(g);
      const sub=run?rzTesting(g.run):!has?'no profile yet':op?'':rzHs(g.on.map(p=>p.layerHeight),g.profs.map(o=>o.lh))+(g.run?' '+rzTesting(g.run):'');
      const line=(p,o)=>`<div class='rzR rzS'><span class='n${p&&p.name===resinSel?' on':''}'>${rzOn(p)}${rzTop(p,o)}<small>${rzSub(p,o,p&&!o?(twin(p)?p.display+' ('+p.name+')':p.display!==g.name?p.display:''):'')}</small></span><span class='rzA'>${rzActs(p,o)}</span></div>`;
      return `<div class='rzGr' data-go='open:${rzEsc(g.id)}'>`+`<div class='rzR rzHd'>${has?`<button type='button' class='rzTg' aria-expanded='${op}' aria-label='${op?'Hide':'Show'} the profiles of ${rzEsc(g.name)}' data-a='tg:${rzEsc(g.id)}'><svg viewBox='0 0 16 16' width='14' height='14' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M6 3l5 5-5 5'/></svg></button>`:`<span class='rzTg'></span>`}<span class='rzNm'><button type='button' class='n${v?' on':''}' data-a='open:${rzEsc(g.id)}'>${rzEsc(g.name)} ›</button>${buyLink(rzBuy(g))}<small>${sub}</small></span>${(f=>f&&`<span class='rzA'>${f}</span>`)((up&&!op?`<span class='rzUpN'>👍 ${up}</span>`:'')+(run||!has?rzGFlask(g):''))}</div>`+(op?mine.map(p=>line(p)).join('')+show.map(o=>line(of(o),o)).join(''):'')+(op&&more?`<div class='rzR rzS'><button type='button' class='n rzMo' data-a='open:${rzEsc(g.id)}'>+ ${rzMore(more,show.some(o=>!rzUs(o)))} ›</button></div>`:'')+`</div>`;
    }).join('')||`<p class='hint'>${load?'Loading…':'Nothing found.'}</p>`)+
    rzPager('pg',rz.pg,n)+(l.length||load?'':rzRow('Your resin is not in the list?','',rzB('new','Test a new resin',1)))+
    (h=>h?`<footer class='rzFt'>${h}</footer>`:'')(rzThanksHtml()+(l.some(rzBuy)?`<p class='rzBn'>${BUY_NOTE}</p>`:''));
};

/* ---- one resin, one profile of it ---- */
// The page of a resin: a block per author with the lines of their profiles, the photos and one
// table, a column per layer height. What came from nobody is the user's own.
const rzFrom=p=>(commFrom()[p.name]||{}).id||((resinLib||[]).some(e=>e.name===p.name)?'lib:'+p.name:'');
const RZ_ROWS=[['Exposure',v=>rzF1(v.regular_exposure)+' s'],['First layers',v=>v.base_exposure+' s × '+v.base_layers],
  ['Transition layers',v=>v.transition_layers],['Lift, slow',v=>v.slow_lift_distance+' mm at '+v.slow_lift_feedrate],['Lift, fast',v=>v.fast_lift_distance+' mm at '+v.fast_lift_feedrate],
  ['Drop back',v=>v.drop_back_feedrate],['Grey threshold',v=>v.grey_threshold],['Wait before exposure',v=>v.pre_exposure_wait==null?null:v.pre_exposure_wait+' s'],['Density',v=>v.density?v.density+' g/ml':null]];
const rzLh=x=>x.p?x.p.layerHeight:x.o.lh;
// A number changed on this printer is orange, with the original after it; a dash is what a profile does not have.
const rzTable=l=>{
  const t=(f,v)=>{const r=v&&f(v);return r==null?'':String(r);};
  const cell=(f,x)=>{const n=t(f,x.p&&commValues(x.p)),o=t(f,x.o&&x.o.vals);
    return n&&o&&n!==o?`<b class='rzCh'>${rzEsc(n)}</b> <small>was ${rzEsc(o)}</small>`:rzEsc(n||o)||'-';};
  if(!l.some(x=>x.p||x.o.vals))return resinLibState==='fail'?'':`<p class='hint'>Loading…</p>`;
  return `<table class='rzT'><thead><tr><th>Layer height</th>${l.map(x=>`<th>${rzMm(rzLh(x))}</th>`).join('')}</tr></thead><tbody>`+
    RZ_ROWS.map(([n,f])=>[n,l.map(x=>cell(f,x))]).filter(([,c])=>c.some(x=>x!=='-')).map(([n,c])=>`<tr><td>${n}</td>${c.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')+`</tbody></table>`;};
const rzPics=(ph,t,say)=>ph.length?`<figure class='rzPg'><figcaption>${rzEsc(t)}</figcaption><div class='rzPh'>${ph.map((u,i)=>`<a href='${rzEsc(u)}' target='_blank' rel='noopener' data-say='${rzEsc(say)}'><img src='${rzEsc(u)}' alt='Test print ${i+1}' loading='lazy'></a>`).join('')}</div></figure>`:'';
// What stands beside an enlarged photo: the numbers of the profile it was printed with.
const rzPhSay=(o,by)=>[by,rzMm(o.lh)+' layers',...(o.vals?RZ_ROWS.filter(([n])=>/^(Exposure|First layers|Density)$/.test(n)).map(([n,f])=>{const t=f(o.vals);return t?n+': '+t:'';}):[])].filter(Boolean).join('\n');
const RZ_AU=5;                         // authors shown before "Show all"
// The list is folded, one line a resin. What was folded or unfolded by hand goes first (rz.ex); a search unfolds what it found.
const rzOpenG=g=>rz.ex[g.id]??(!!rz.q.trim()||rz.all);
const rzLikes=g=>g.profs.reduce((s,o)=>s+(o.up|0),0);
// Whether a profile is on the printer is a sign: orange when it is, grey when not. Folded it is on the layer height,
// unfolded on the line of the profile. A press on it says what it means (a phone shows no title).
const RZ_ONT=['Not on the printer yet','On the printer'];
const rzOn=y=>`<span class='rzOnI${y?' on':''}' role='img' aria-label='${RZ_ONT[+!!y]}' title='${RZ_ONT[+!!y]}' data-a='hint:${+!!y}'><svg viewBox='0 0 16 16' width='14' height='14' fill='none' stroke='currentColor' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M2 14h12M3.5 14V2h9v12M8 2v3M5.5 5h5v2.5h-5zM5.5 11h5'/></svg></span>`;
const rzHs=(on,all)=>{const f=l=>l.map(h=>Number(h).toFixed(2)),o=f(on);return [...new Set([...o,...f(all)])].sort().map(h=>{const y=o.includes(h);return `<span class='rzH${y?' on':''}' title='${h} mm: ${RZ_ONT[+y].toLowerCase()}' data-a='hint:${+y}:${h} mm'>${rzOn(y)}${h} mm</span>`;}).join('');};
const rzOne=g=>{
  const of=o=>g.on.find(p=>rzFrom(p)===o.id),us=g.profs.filter(rzUs),mine=g.on.filter(p=>!g.profs.some(o=>of(o)===p)),by=new Map(),l=[];
  if(us.length)l.push({k:'us',t:'by '+RZ_US,l:us.map(o=>({p:of(o),o}))});
  const own=mine.filter(p=>!rzGone(p)),left=new Map();
  if(own.length)l.push({k:'me',t:'Yours',l:own.map(p=>({p}))});
  mine.forEach(p=>{const by=rzGone(p);if(by)left.set(by,[...(left.get(by)||[]),{p}]);});
  g.profs.filter(o=>!rzUs(o)).forEach(o=>{
    const k=rzAuthor(o),x=by.get(k)||{k:o.id,t:'by '+o.by,l:[],up:0};by.set(k,x);
    x.l.push({p:of(o),o});x.up+=o.up;if(o.id<x.k)x.k=o.id;});
  l.push(...[...by.values()].sort((a,b)=>b.up-a.up),...[...left].map(([n,x])=>({k:'left:'+n,t:'by '+n,l:x})));
  l.forEach(x=>x.l.sort((a,b)=>rzLh(a)-rzLh(b)));
  const vat=x=>x.l.some(y=>y.p&&y.p.name===resinSel);
  // Open at first: the author of what is in the vat, or the first one. Decided once the lists are here.
  const first=rz.first||(l.find(vat)||l[0]||{}).k;if(resinLib&&commList)rz.first=first;
  us.forEach(o=>rzPhotoLoad(o.e));
  const pics=x=>x.l.filter(y=>y.o).map(({o})=>rzPics(rzUs(o)?rzPhotos[o.e.name]||[]:Array.from({length:o.e.photos|0},(_,i)=>commPhoto(o.id,i)),rzMm(o.lh),rzPhSay(o,x.t))).join('');
  const line=({p,o})=>{const s=p&&commShareOf(p.name);
    return `<div class='rzR rzS'><span class='n${p&&p.name===resinSel?' on':''}'>${rzOn(p)}${rzTop(p,o)}<small>${rzSub(p,o,!o&&p.display!==g.name?p.display:'',true)}${s&&s.status==='rejected'&&s.reason?`<br><span class='rzNo'>Reason: ${rzEsc(s.reason)}</span>`:''}</small></span><span class='rzA'>${rzActs(p,o)}</span></div>`;};
  const more=x=>{const c=x.l.filter(y=>y.o&&!rzUs(y.o)).map(y=>y.o),same=c.every(o=>o.e.notes===c[0].e.notes);
    return c.map((o,i)=>{const h=c.length>1?rzMm(o.lh)+' ':'',lab=o.e.lab;
      return (o.e.notes&&(!same||!i)?`<p class='rzNote'>${same?'':`<b>${h}</b>`}${rzEsc(o.e.notes)}</p>`:'')+
        (lab?`<details class='rzNote'><summary>${h?h+'test results':'Test results'}</summary>${lab.tests.map(t=>`<div>${rzEsc(t.name)}: ${rzEsc(t.done?t.result||'done':'not done')}</div>`).join('')}</details>`:'');}).join('');};
  const block=x=>{const op=rz.op[x.k]==null?x.k===first:rz.op[x.k];
    return `<section class='rzAu'><button type='button' class='rzAh' data-a='au:${rzEsc(x.k)}' aria-expanded='${op}'><i>${op?'▾':'▸'}</i><b>${rzEsc(x.t)}</b><span>${op?'':rzHs(x.l.filter(y=>y.p).map(rzLh),x.l.map(rzLh))+(x.up?'👍 '+x.up:'')+(vat(x)?' <em>in the vat</em>':'')}</span></button>`+
      (op?`<div class='rzAb'>${x.l.map(line).join('')}<div class='rzPs'>${pics(x)}</div>${rzTable(x.l)}${more(x)}</div>`:'')+`</section>`;};
  return `<div class='rzBack'>${rzLink('back','‹ Resin library')}</div><h2>${rzEsc(g.name)}<span class='rzBuy'>${buyLink(rzBuy(g))}</span></h2>`+
    (rz.op.all?l:l.slice(0,RZ_AU)).map(block).join('')+(l.length>RZ_AU&&!rz.op.all?rzLink('au:all','Show all '+l.length):'')+
    (l.length?'':`<p>Nobody has shared a profile of this resin yet. You can test it yourself.</p><div class='rzA'>${rzB('gflask:'+g.id,g.run?'Go on with the test':'Test it')}</div>`)+(rzBuy(g)?`<div class='hint rzNet'>${BUY_NOTE}</div>`:'');};

/* ---- Resin labs ---- */
// Every test there is, so that the ones a resin does not need are seen too.
const RZ_PLAN={strip:'Strips',base:'First layers',rest:'Wait',time:'Time',town:'Town',fine:'Fine cube',det:'Detail',walls:'Walls',bend:'Bending',clip:'Clip',pull:'Stretching',steps:'Clarity',tall:'0.10 mm',grey:'Grey edges',mini:'Figure'},RZ_SAY={done:'done',next:'next',wait:'waits for your answers',todo:'to do',off:'not included'};
const rzCnt=r=>r.done+' of '+r.total;
const rzNoLab=()=>`<p>Resin labs finds the settings of your resin with a few small test prints: the wizard tells what to print, asks what you see and works out the numbers.</p>
  <p class='hint'>It is a module on the SD card, 0.4 MB. Nothing reboots. Without it Resin library works all the same.</p><div class='rzA'>${rzB('labinst','Install Resin labs')}</div>`;
const rzLabs=()=>{
  if(!labCard)return rzNoLab();
  const l=rzRuns(),a=l.find(r=>r.state==='active'),st=l.filter(r=>r.state==='started'),po=l.filter(r=>r.state==='postponed'),full=(a?1:0)+st.length>=RZ_TESTS;
  const show=[...(a?[a]:[]),...st,...(rz.post?po:[])];
  const row=r=>{const on=r===a,p=r.state==='postponed',pl=r.plan||[];
    return `<tr class='${on?'on':p?'po':''}'><th scope='row'>${rzEsc(r.name)}<small>${rzCnt(r)}${p?', postponed'+(r.why?': '+rzEsc(r.why):''):', '+rzEsc(r.text)}</small></th>`+
      Object.keys(RZ_PLAN).map(k=>{const i=pl.findIndex(t=>t[0]===k),t=pl[i];return t?`<td class='t' title='${rzEsc(t[1])}: ${RZ_SAY[t[2]]}'><i class='bb ${t[2]}'><span class='g'>${t[2]==='done'?'✓':t[2]==='wait'?'…':''}</span><span class='n'>${i+1}</span></i></td>`:`<td class='t no' title='${RZ_PLAN[k]}: not for this kind of resin'>-</td>`;}).join('')+
      `<td class='a'><div>${on?rzB('cont:'+r.id,'Continue'):rzB('sw:'+r.id,p?'Resume':'Switch to this',1)}${p?'<span></span>':rzB('post:'+r.id,'Postpone',1)}${rzIcon('dt:'+r.id,'✕','Delete test','rbDel')}</div></td></tr>`;};
  return (a?'':`<p class='hint'>No test is running. Pick one below or start a new one.</p>`)+
    (show.length?`<table class='rzPl'><thead><tr><th>Resin</th>${Object.values(RZ_PLAN).map(n=>`<th class='v'><span>${n}</span></th>`).join('')}<th></th></tr></thead><tbody>${show.map(row).join('')}</tbody></table>
      <p class='rzKey'><span class='k'><i class='bb done'>✓</i>done</span> <span class='k'><i class='bb next'></i>next</span> <span class='k'><i class='bb wait'>…</i>waits for your answers</span> <span class='k'><i class='bb todo'></i>to do</span> <span class='k'><i class='bb off'></i>not included</span> <span class='k na'>- not for this kind of resin</span></p>`:'')+
    (po.length?`<p><button type='button' class='rzLink' data-a='tpo' aria-expanded='${rz.post}'>${rz.post?'▾ Hide the postponed':'▸ Show the postponed'} (${po.length})</button></p>`:'')+
    `<div class='rzA rzNew'>${rzB('new','Test a new resin',1,full)}${full?'<small>5 tests at once is the limit. Finish or postpone one.</small>':''}</div>`;
};

/* ---- the two blocks above the page, drawn like the dry run one ---- */
const rzPut=(id,h,on)=>{const e=$(id);show(id,on);if(on&&e.rzSaid!==h){e.rzSaid=h;e.innerHTML=h;}};
const rzSeen=id=>!$(id).classList.contains('hidden');
const rzWait=r=>[r.id,r.step,r.done].join();
const rzBanner=()=>{
  const a=rzActive(),print=a&&a.ph==='printing';
  const on=!!a&&(print||!(rzSeen('labView')||(rzSeen('resinsView')&&rz.tab==='labs')));
  let t='',b='';
  if(on){
    const ln=rzLink('cont:'+a.id,'Back to test')+' · '+rzLink('tab:labs','All tests'),s=statusData||{};
    if(print)t=`${rzEsc(a.step)} is printing, ${a.pct!=null?a.pct:s.totalLayers?Math.round((s.currentLayer||0)*100/s.totalLayers):0} %. ${ln}`;
    else if(a.ph==='answer'&&rz.later!==rzWait(a)){t=`${rzEsc(a.step)} is printed. Wash it, look at it and answer.`;b=`<div class='rzA'>${rzB('cont:'+a.id,'Answer')}${rzB('later','Later',1)}</div>`;}
    else if(a.ph==='answer')t=`${rzEsc(a.step)} is printed, it waits for your answer. ${ln}`;
    else t=`${rzCnt(a)} done, ${rzEsc(a.text)}. ${ln}`;
  }
  rzPut('testBanner',on?`<strong>Testing ${rzEsc(a.name)}.</strong><div>${t}</div>${b}`:'',on);
};
const rzAnswers=()=>{
  const l=commNews,n=l.length,bad=l.some(s=>s.status==='rejected'),pages=Math.ceil(n/3);
  if(!n)return rzPut('shareBanner','',false);
  rz.np=Math.max(0,Math.min(rz.np||0,pages-1));
  const no=s=>s.status==='rejected',act=s=>no(s)?rzB('again:'+s.local_name,'Share again',n>1):rzB('show:'+s.local_name,'Show it',n>1);
  $('shareBanner').classList.toggle('rzOkB',!bad);
  rzPut('shareBanner',n===1?`<strong>Your ${rzEsc(l[0].display)} is ${bad?'not ':''}published.</strong><div>${bad?'Reason: '+rzEsc(l[0].reason)+'. You can change it and share again.':'Everybody can install it from Resin library now. Thank you!'}</div><div class='rzA'>${act(l[0])}${rzB('seen','OK',1)}</div>`
    :`<strong>${bad?'Answers about '+n+' of your resins.':n+' of your resins are published.'}</strong>${bad?'':'<div>Everybody can install them from Resin library now. Thank you!</div>'}`+
      l.slice(rz.np*3,rz.np*3+3).map(s=>rzRow(rzEsc(s.display)+(resinById(s.local_name)?' · '+rzMm(resinById(s.local_name).layerHeight):''),no(s)?`<span class='rzNo'>Not published: ${rzEsc(s.reason)}</span>`:`<span class='rzYes'>Published</span>`,act(s))).join('')+
      `<div class='rzA rzEnds'>${rzB('seen','OK')}${rzPager('np',rz.np,pages)}</div>`,true);
};

/* ---- drawing ---- */
let rzHtml='';
const resinsDraw=()=>{
  if(resinModalOpen)renderResinModal();
  rzBanner();rzAnswers();
  if(!rzSeen('resinsView'))return;
  const wiz=rzSeen('labView'),tab=wiz?'labs':rz.tab;
  document.querySelectorAll('#rzNav a').forEach(a=>a.classList.toggle('on',a.dataset.a==='tab:'+tab));
  let g=tab==='lib'&&rz.page?rzGet(rz.page):null;
  if(rz.page&&tab==='lib'&&!g&&resinRowsLoaded&&resinLibState!=='load'&&commState!=='load')rz.page='';
  const why=rzWhy();
  show('rzTop',tab==='lib'&&!g);$('rzTop').lastElementChild.disabled=!!why;show('rzBody',!wiz);
  const h=wiz?'':(why?`<div class='rzW'>${why}</div>`:'')+(tab==='labs'?rzLabs():g?rzOne(g):rzList());
  if(h===rzHtml)return;
  rzHtml=h;$('rzBody').innerHTML=h;
  if(why)$('rzBody').querySelectorAll('[data-a]').forEach(b=>{if(RZ_LOCK.test(b.dataset.a)&&!b.classList.contains('n'))b.disabled=true;});
};
const resinsOpen=()=>{
  if(resinLib===null||resinLibState==='fail')loadResinLib(true).then(rzLibLoad);else rzLibLoad();
  commLoad(commState==='fail');
  if(!resinQueue.length){loadResinQueue();rzThanksLoad();}
  if(!labUi)labAsk=true;
  readLabCard().then(()=>{labQuiet();resinsDraw();});
};
const resinsGo=(tab,page)=>{Object.assign(rz,{tab,page:page||'',op:{},first:''});closeResinModal();openView('resins');window.scrollTo(0,0);};
const resinsOf=name=>{const g=rzAll().find(x=>x.on.some(p=>p.name===name));return g?g.id:'';};
// From the resin window and from Settings. Numbers typed in Settings and not saved: ask first.
const resinsFromHere=async()=>{
  if(rzSeen('configView')&&resinFormDiffers()){
    const k=await uiChoice('The values on screen differ from "'+resinTitle(resinSel)+'". Save them before you leave?',
      [{label:'Cancel',value:'cancel',secondary:true},{label:'Leave anyway',value:'drop'},{label:'Save first',value:'save'}]);
    if(!k||k==='cancel')return;
    try{
      if(k==='save'){await api('/api/config',{method:'POST',body:configFormData()});
        await api('/api/resin-profile/save',{method:'POST',body:new URLSearchParams({name:resinSel})});}
      await loadConfig();await loadResinProfiles();
    }catch(e){msg(e.message,true);return;}
  }
  resinsGo('lib');
};

/* ---- the wizard asked for something ---- */
const rzWizard=async fn=>{
  await labEnsure();
  if(!labUi)throw new Error('Resin labs could not be read from the printer. Try again in a moment.');
  if(!labUi[fn])throw new Error('Resin labs on the printer is too old for this. Update it in Settings, Update.');
  return labUi;
};
const rzPause=async()=>{const w=await rzWizard('activate');await w.activate('');};
// Another resin is picked, or a print started, while a test is on: the test waits in Resin labs.
// A wizard that cannot be read must not keep the user from printing.
const rzAskPause=async(a,head)=>{
  if(!await uiConfirm(head+' The test will be paused and wait in Resin labs.'))return false;
  try{await rzPause();}catch(e){msg(e.message,true);}
  return true;
};
const rzMaySwitch=async name=>{
  const a=rzActive();
  if(!a||a.from===name||(statusData&&statusData.busy))return true;
  return rzAskPause(a,'Switch to "'+resinTitle(name)+'"?\n\nYou are testing '+a.name+'.');
};
// Before any print started from the dashboard: 0 = no, 1 = go on, 2 = go on, already confirmed.
// The numbers of a test may still be on the printer (strips not answered, a test left by another
// device). Pausing does not take them off, so the printer itself is asked, whatever the test says.
const rzMayStart=async name=>{
  const may=await rzAskStart(name);if(!may)return 0;
  try{if((await api('/api/resin-profile')).selected!==RZ_LAB)return may;}
  catch(e){msg(e.message,true);return 0;}
  await loadConfig();await loadResinProfiles();
  msg('The printer still has the numbers of a test. Pick the resin that is in the vat, then start again.',true);
  openResinModal();
  return 0;
};
const rzAskStart=async name=>{
  const a=rzActive();if(!a)return 1;
  await labEnsure();
  const m=labUi&&labUi.model?labUi.model(name):null;
  if(m){
    const k=await uiChoice('This model belongs to the '+m.name+' test.\n\nStarted here it prints with the ordinary numbers of the resin, and the test does not get its answer.',
      [{label:'Cancel',value:'',secondary:true},{label:'Print without the test',value:'print',secondary:true},{label:'Open the test',value:'open'}]);
    if(k==='open')labGo({id:m.id,step:m.step});
    if(k!=='print')return 0;
    try{await rzPause();}catch(e){msg(e.message,true);}
    return 2;
  }
  return await rzAskPause(a,'Start "'+shortName(name)+'"?\n\nIt is not part of the '+a.name+' test.')?2:0;
};
const rzFull=()=>rzRuns().filter(r=>r.state==='active'||r.state==='started').length>=RZ_TESTS;
const RZ_FULL='5 tests at once is the limit. Finish or postpone one.';
const rzActivate=async id=>{
  const r=rzRuns().find(x=>x.id===id);if(!r)return false;
  if(r.state==='active')return true;
  if(statusData&&statusData.busy)throw new Error('Printing: finish it before you switch the test.');
  if(r.state==='postponed'&&rzFull())throw new Error(RZ_FULL);
  if(!await uiConfirm('Switch to '+r.name+'?\n\nIts settings go to the printer. Is '+r.name+' in the vat?',{ok:'Yes, switch'}))return false;
  const w=await rzWizard('activate');await w.activate(id);
  rz.later='';await refreshAfterSettingsSwap();
  return true;
};
// want: {profile}, {slug} or {fresh,name} - what the wizard opens the new test with.
const rzBegin=async(name,want)=>{
  if(!labCard){rz.want=want;return rzModal(`<h2>Testing needs Resin labs</h2>${rzNoLab()}<div class='modalBtns'>${rzB('close','Not now',1)}</div>`);}
  if(statusData&&statusData.busy)throw new Error('Not while printing.');
  if(rzFull())throw new Error(RZ_FULL);
  const a=rzActive();
  if(!await uiConfirm('Test '+name+'?'+(a?'\n\nThe test of '+a.name+' will wait in Resin labs.':'')+'\n\nThe tests are done one by one, you can stop at any time.',{ok:'Start testing'}))return;
  labGo(want);
};

/* ---- install ---- */
const rzSlugFree=n=>{let s=resinSlug(n)||'resin',k=2;const b=s.slice(0,36);while(rzP(s))s=b+'-'+(k++);return s;};
const rzInstall=async(id,b)=>{
  const [g,o]=rzProf(id);if(!o)return;
  const us=id.startsWith('lib:'),same=g.on.find(p=>Math.abs(p.layerHeight-o.lh)<.01);
  let to='',display=o.e.display;
  if(same){
    const k=await uiChoice('"'+same.display+'" is already on the printer. What to do with the profile by '+o.by+'?'+
      (same.calSamples?'\n\nReplacing also deletes its weighed prints.':''),
      [{label:'Cancel',value:'',secondary:true},{label:'Install next to it',value:'next'},{label:'Replace mine',value:'swap'}]);
    if(!k)return;
    if(k==='swap'){to=same.name;display=same.display;}else display=(display+' by '+o.by).slice(0,40);
  }
  // The printer lists no more than this: one over it would be on the card and not in any list.
  if(!to&&resinRows.length>=RZ_MAX)throw new Error('The printer holds '+RZ_MAX+' resins at most. Uninstall one you do not use.');
  if(b){b.disabled=true;if(b.classList.contains('rzDl')){b.classList.add('wait');b.title='Installing…';b.setAttribute('aria-label','Installing…');}else b.textContent='Installing…';}
  try{
    if(!o.vals){await rzLibLoad();o.vals=rzLib[o.e.name];if(!o.vals)throw new Error('The library file could not be downloaded.');}
    const name=to||(us&&!rzP(o.e.name)?o.e.name:rzSlugFree(display)),body=new URLSearchParams({name,display});
    if(!to)body.append('mode','new');
    [...RZ_CMP.map(x=>x[1]),'density','cal_factor','cal_fixed_ml',...(us?['tested_by','tested_on','buy_url']:[])]
      .forEach(k=>{if(o.vals[k]!=null)body.append(k,o.vals[k]);});
    await api('/api/resin-profile/save',{method:'POST',body});
    commSetFrom(name,id,us?{}:{by:o.by,name:o.e.display});
    if(!us)commPost('/v1/profiles/'+id+'/installed').catch(()=>{});
    msg((to?'Replaced "':'Installed "')+display+'".');
    await loadConfig();await loadResinProfiles();
  }finally{rzHtml='';resinsDraw();}
};

/* ---- a photo, enlarged over the page ---- */
// The arrows go through all photos of the same author. What is shown is taken at the press: the page below may be redrawn.
let rzPv=null;
const rzPvShow=i=>{const v=rzPv,n=v.n=(i+v.set.length)%v.set.length,x=v.set[n],mm=rzPhMm[x.u];
  $('rzPv').scrollTop=0;$('rzPvI').src=x.u;
  $('rzPvT').innerHTML=`<b>${rzEsc(v.name)}</b>${x.say.map(t=>`<span>${rzEsc(t)}</span>`).join('')}${v.set.length>1?`<span>Photo ${n+1} of ${v.set.length}</span>`:''}${mm&&mm<72?`<img src='${rzEsc(x.u)}' alt='' style='width:${mm}mm'><small>&asymp; actual size</small>`:''}`;};
const rzPvClose=()=>{if(!rzPv)return;const u=rzPv.set[rzPv.n].u;rzPv=null;$('rzPv').classList.add('hidden');$('rzPvI').removeAttribute('src');document.body.style.overflow='';
  const a=[...document.querySelectorAll('#rzBody .rzPh a')].find(x=>x.href===u);if(a)a.focus({preventScroll:true});};
const rzPvOpen=a=>{
  if(!$('rzPv')){const m=document.createElement('div'),x=c=>`<button type='button' class='x${c}'>&#10005; Close</button>`;m.id='rzPv';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-label','Photo');
    m.innerHTML=x('')+`<button type='button' class='p' aria-label='Previous photo'>&#8249;</button><button type='button' class='n' aria-label='Next photo'>&#8250;</button><img id='rzPvI' alt='Test print'><div id='rzPvT'></div>`+x(' bot');
    let sx=null,swiped=false;const vp=window.visualViewport,zoomed=()=>!!vp&&vp.scale>1.02;
    if(vp)vp.addEventListener('resize',()=>{m.style.touchAction=zoomed()?'auto':'';});   // pinched: a finger moves the photo, not to the next one
    m.addEventListener('click',e=>{const b=e.target.closest('button');if(b&&!b.matches('.x'))rzPvShow(rzPv.n+(b.matches('.p')?-1:1));else if(b||(!swiped&&!e.target.closest('img')))rzPvClose();swiped=false;});
    m.addEventListener('touchstart',e=>{sx=e.touches.length===1&&!zoomed()?e.touches[0].clientX:null;swiped=false;},{passive:true});
    m.addEventListener('touchend',e=>{const d=sx==null?0:e.changedTouches[0].clientX-sx;sx=null;if(Math.abs(d)>45&&rzPv&&rzPv.set.length>1){swiped=true;setTimeout(()=>swiped=false,400);rzPvShow(rzPv.n+(d<0?1:-1));}});
    document.body.appendChild(m);}
  const l=[...a.closest('.rzAu').querySelectorAll('.rzPh a')],h=document.querySelector('#rzBody h2');
  rzPv={n:0,name:h?h.firstChild.textContent:'',set:l.map(x=>({u:x.href,say:x.dataset.say.split('\n')}))};
  $('rzPv').classList.remove('hidden');$('rzPv').classList.toggle('one',l.length<2);document.body.style.overflow='hidden';rzPvShow(l.indexOf(a));$('rzPv').querySelector('.x').focus();};
$('rzBody').addEventListener('click',e=>{const a=e.target.closest('.rzPh a[data-say]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();rzPvOpen(a);});
document.addEventListener('keydown',e=>{
  if(!rzPv||e.altKey||e.ctrlKey||e.metaKey)return;
  const d={ArrowLeft:-1,ArrowRight:1}[e.key];
  if(e.key==='Escape')rzPvClose();else if(d)rzPvShow(rzPv.n+d);
  else if(e.key==='Tab'){const b=[...$('rzPv').querySelectorAll('button')].filter(x=>x.offsetWidth);b[(b.indexOf(document.activeElement)+(e.shiftKey?-1:1)+b.length)%b.length].focus();}
  else return;
  e.preventDefault();e.stopImmediatePropagation();},true);

/* ---- small windows ---- */
const rzModal=h=>{let m=$('rzModal');
  if(!m){m=document.createElement('div');m.id='rzModal';m.className='modal hidden';m.innerHTML=`<div class='modalCard rz' role='dialog' aria-modal='true'></div>`;
    m.addEventListener('click',e=>{if(e.target===m)rzClose();else rzClick(e);});document.body.appendChild(m);}
  m.firstChild.innerHTML=h;show('rzModal',true);};
const rzClose=()=>{if($('rzModal'))show('rzModal',false);};
document.addEventListener('keydown',e=>{if(e.key==='Escape')rzClose();});
// The wizard has written its result into a profile.
const resinsSaved=async name=>{
  await refreshAfterSettingsSwap();
  resinsGo('lib',resinsOf(name));
  const t=rzTested(name);
  rzModal(`<h2>${rzEsc(resinTitle(name))} is saved</h2><p>It is on the printer now${t?', '+rzCnt(t)+' tests done':''}. Share it, so others do not have to test it again?</p>
    <div class='modalBtns'>${rzB('close','Not now',1)}${rzB('share:'+name,'Share')}</div>`);
};

/* ---- every button: data-a = 'action:argument' ---- */
const rzWant=g=>g.on.length?{profile:g.on[0].name}:g.queue?{slug:g.queue.slug}:{fresh:true,name:g.name};
const RZ={
  close:rzClose,tab:t=>resinsGo(t),f:k=>{rz.f=k;rz.pg=0;},tg:id=>{const g=rzAll().find(x=>x.id===id);rz.ex[id]=!rzOpenG(g);},exall:()=>{const l=rzFound(),to=!rzAllOpen(l);rz.all=to;rz.ex=Object.fromEntries(l.map(g=>[g.id,to]));},srt:()=>{rz.srt=!rz.srt;rz.pg=0;},pg:d=>{rz.pg+=+d;},np:d=>{rz.np+=+d;},
  open:id=>{Object.assign(rz,{page:id,op:{},first:''});window.scrollTo(0,0);},
  // Unfolds or folds an author; au:all shows every author.
  au:k=>{const b=document.querySelector(`.rzAh[data-a="${CSS.escape('au:'+k)}"]`);rz.op[k]=!(b&&b.getAttribute('aria-expanded')==='true');},
  back:()=>{rz.page='';},
  retry:()=>{loadResinLib(true).then(rzLibLoad);commLoad(true);loadResinQueue();},
  use:n=>{closeResinModal();return applyResinProfile(n);},
  inst:(id,b)=>rzInstall(id,b),
  edit:async n=>{closeResinModal();if(n!==resinSel)await applyResinProfile(n);if(n!==resinSel)return;
    openView('config');setCfgPane('print');$('cfgResinButton').scrollIntoView({block:'center'});},
  orig:async n=>{const p=rzP(n),o=rzOrig(p);
    if(!await uiConfirm('Bring back the original values by '+o.by+'?\n\nYour changes will be lost.',{danger:true,ok:'Bring back'}))return;
    const body={name:n,mode:'edit'};RZ_CMP.forEach(([,k])=>{if(o.vals[k]!=null)body[k]=o.vals[k];});
    await api('/api/resin-profile/save',{method:'POST',body:new URLSearchParams(body)});await refreshAfterSettingsSwap();},
  del:n=>deleteResinRow(rzP(n)),
  like:async id=>{await commVote(id,commVoteOf(id)===1?0:1);},
  share:n=>{const s=commShareOf(n),t=rzTested(n);closeResinModal();rzClose();
    if(s&&s.status==='pending')return msg('It is in review already.');
    if(commDone(s,t))return msg('It is shared already.');
    return commShareForm(rzP(n));},
  again:n=>{commSeen(n);const p=rzP(n);if(!p||!rzTested(n))throw new Error('This resin is not on the printer with its test result any more.');return commShareForm(p);},
  show:n=>{commSeen(n);resinsGo('lib',resinsOf(n));},seen:()=>commSeen(),
  // The flask of a profile, and of a resin that is not on the printer.
  flask:async n=>{const r=rzOpenRun(n);
    if(!r&&rzTested(n))return resinsGo('lib',resinsOf(n));
    if(!r){closeResinModal();return rzBegin(resinTitle(n),{profile:n});}
    closeResinModal();if(await rzActivate(r.id))labGo({id:r.id});},
  gflask:async id=>{const g=rzGet(id);if(!g.run)return rzBegin(g.name,rzWant(g));
    if(await rzActivate(g.run.id))labGo({id:g.run.id});},
  cont:id=>labGo({id}),sw:id=>rzActivate(id),later:()=>{const a=rzActive();if(a)rz.later=rzWait(a);},tpo:()=>{rz.post=!rz.post;},
  post:id=>{const r=rzRuns().find(x=>x.id===id);
    rzModal(`<h2>Postpone ${rzEsc(r.name)}?</h2><label>Why? (you will see it in the list)<input id='rzReason' type='text' maxlength='80' autocomplete='off' placeholder='e.g. waiting for a new film'></label>
      <div class='modalBtns'>${rzB('close','Cancel',1)}${rzB('dopost:'+id,'Postpone')}</div>`);$('rzReason').focus();},
  dopost:async id=>{const why=$('rzReason').value.trim();rzClose();const w=await rzWizard('postpone');await w.postpone(id,why);rz.post=true;},
  dt:async id=>{const r=rzRuns().find(x=>x.id===id);
    if(!await uiConfirm('Delete the test of '+r.name+'?\n\nIts answers and photos will be lost. The resin and its values stay.',{danger:true,ok:'Delete test'}))return;
    const w=await rzWizard('discard');await w.discard(id);},
  new:()=>{const want={fresh:true,name:rz.q.trim()};
    if(!labCard)return rzBegin('',want);
    if(statusData&&statusData.busy)throw new Error('Not while printing.');
    if(rzFull())throw new Error(RZ_FULL);labGo(want);},
  labinst:async()=>{const w=rz.want;rz.want=null;rzClose();if(!labManifest.length)await labRefresh();
    if(!labManifest.length)throw new Error('The module could not be found on the internet.');
    await labInstall(labManifest[0]);await readLabCard();if(labCard&&w)labGo(w);}
};
RZ.hint=x=>{const [y,h]=x.split(':');msg((h?h+': ':'')+(h?RZ_ONT[y].toLowerCase():RZ_ONT[y])+(+y?'.':'. Install puts it there.'));};
// A press anywhere on a resin or on a line of it (data-go) opens it, except on its buttons and links.
const rzClick=async e=>{let b=e.target.closest('[data-a]');
  if(!b&&!e.target.closest('a,.rzA')&&!String(getSelection()))b=e.target.closest('[data-go]');
  if(!b||b.disabled)return;e.preventDefault();
  const d=b.dataset.a||b.dataset.go,i=d.indexOf(':'),a=i<0?d:d.slice(0,i),x=i<0?'':d.slice(i+1);
  if(!RZ[a])return;try{await RZ[a](x,b);}catch(err){msg(err.message,true);}resinsDraw();};
['resinsView','resinModal','testBanner','shareBanner'].forEach(id=>$(id).addEventListener('click',rzClick));
$('rzQ').addEventListener('input',()=>{rz.ex={};rz.q=$('rzQ').value;rz.pg=0;resinsDraw();});
$('resinModalLib').addEventListener('click',resinsFromHere);
$('cfgResinLib').addEventListener('click',e=>{e.preventDefault();resinsFromHere();});
$('resinsViewButton').addEventListener('click',()=>resinsGo(rz.tab));
// The state of the printer and of the tests changes what is shown here.
let rzWas='';setInterval(()=>{const s=statusData||{},w=rzWhy()+resinSel+JSON.stringify(rzRuns())+(s.busy?s.currentLayer:'');if(w!==rzWas){rzWas=w;resinsDraw();}},1000);
setTimeout(commAnswers,4000);
