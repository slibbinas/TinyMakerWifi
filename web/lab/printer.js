/* ---------- PRINTER ----------
   Tests print with their own resin profile, so the user's profiles are never touched.
   The profile in use before is remembered on the card and put back when the test ends. */
const TEST='tinymakerlab';
const form=o=>new URLSearchParams(o);
const guard=()=>{const s=B.status();return!s?'The printer is not answering.':s.busy?'The printer is busy. Try again when it is free.':s.webControl===false?'Web control is off. Turn it on: printer, System, Advanced, Network.':!s.sdReady?'There is no SD card in the printer.':s.resumePending?'The printer asks about an unfinished print. Answer that first.':''};
/* Everything the firmware stores in a profile: a missing field would keep the value of
   whatever resin is selected now. */
const REST_OF={transition_layers:5,slow_lift_distance:1,fast_lift_distance:2,slow_lift_feedrate:40,fast_lift_feedrate:50,drop_back_feedrate:50,grey_threshold:144,pre_exposure_wait:0,density:1.1,cal_factor:1,cal_fixed_ml:0};
const profileForm=(name,display,o)=>({name,display,layer_height:o.lh.toFixed(2),base_exposure:o.base,regular_exposure:o.t.toFixed(1),base_layers:o.bl,...REST_OF,...o.own});
/* The same fields of a profile already on the printer: its tests print with them, and
   saving the new time must not lose them. */
const ownOf=p=>Object.fromEntries(Object.keys(REST_OF).map(k=>[k,+p[camel(k)]]).filter(([,v])=>isFinite(v)));
const matches=(p,o)=>p&&Math.abs(p.layerHeight-o.lh)<.001&&Math.abs(p.regularExposure-o.t)<.051&&+p.baseExposure===+o.base&&+p.baseLayers===+o.bl&&(!o.own||o.own.grey_threshold===undefined||+p.greyThreshold===o.own.grey_threshold)&&(!o.own||o.own.pre_exposure_wait===undefined||Math.abs(p.preExposureWait-o.own.pre_exposure_wait)<.051);
const CFG=['layerHeight','baseExposure','regularExposure','baseLayers','transitionLayers','slowLiftDistance','fastLiftDistance','slowLiftFeedrate','fastLiftFeedrate','dropBackFeedrate','greyThreshold','preExposureWait'];
const refresh=async()=>{try{await B.loadConfig();await B.loadResinProfiles()}catch(e){}};
async function setProfile(o){
 const was=await B.api('/api/resin-profile'),sel=was.selected||'',cur=(was.profiles||[]).find(p=>p.name===sel);
 if(sel!==TEST){
  const c=await B.api('/api/config');
  if(cur&&CFG.some(k=>k in c&&k in cur&&Math.abs(c[k]-cur[k])>.051)&&await ask('Unsaved print settings','The settings on the printer differ from the profile '+'<b>'+esc(cur.display||sel)+'</b>. '+'The test switches profiles, so the changes will be lost. Save them in Settings first if you need them.',[['Go on',1],['Cancel',0]])!==1)return false;
  SET.prev=sel;mark(SET);await flush()}
 await B.api('/api/resin-profile/save',{method:'POST',body:form(profileForm(TEST,'Resin lab test',o))},15000);
 const now=await B.api('/api/resin-profile'),p=(now.profiles||[]).find(x=>x.name===TEST);
 if(!p){await B.api('/api/resin-profile/delete',{method:'POST',body:form({name:TEST})}).catch(()=>{});throw new Error('The printer lists 16 resin profiles at most and the test profile did not fit. Delete one you do not use.')}
 if(!matches(p,o))throw new Error('The printer stored other numbers than the ones sent. Nothing was started.');
 if(now.selected!==TEST)await B.api('/api/resin-profile/select',{method:'POST',body:form({name:TEST})},15000);
 await refresh();return true}
/* What the vat weighs empty and holds; the printer knows better than these two. */
let VAT={g:56.56,ml:15};
const vatOf=c=>{VAT={g:+c.vatEmptyG||VAT.g,ml:+c.vatMl||VAT.ml}};
/* The printer's own count of a weighed print (raw -1 = still to be read). It forgets the
   count as soon as another resin is selected, so it is read before the old one goes back. */
const uncounted=()=>Object.values(RECS).find(r=>r.cur&&r.cur.w&&r.cur.w.raw===-1);
async function takeCount(){const r=uncounted();if(!r)return;const c=await B.api('/api/config'),w=r.cur&&r.cur.w;if(!w)return;vatOf(c);w.raw=+c.lastPrintRawMl>0?+c.lastPrintRawMl:0;mark(r);schedule();if(S===r&&$('#wo'))$('#wo').innerHTML=usedTx(r.cur)}
let restoring=false,restoreAt=0;
/* From the first profile request until the print has started (or failed) the profile is
   ours: the two-second tick must not give the old one back in the middle of it. */
let starting=false;
async function claim(){if(starting)return false;starting=true;for(let i=0;restoring&&i<150;i++)await pause(100);return true}
/* Last look before the start: whatever happened meanwhile, never print with another time. */
async function ours(){if((await B.api('/api/resin-profile')).selected!==TEST)throw new Error('The resin profile on the printer changed meanwhile. Nothing was started, try again.')}
/* Give the user's resin back. Safe to call any time; does nothing while printing. */
async function restoreProfile(){
 if(restoring||starting||!(SET.prev||uncounted())||guard()||Date.now()<restoreAt)return;restoring=true;
 try{await takeCount();if(!SET.prev)return;
  const p=await B.api('/api/resin-profile');
  if(p.selected===TEST&&SET.prev!==TEST)await B.api('/api/resin-profile/select',{method:'POST',body:form({name:SET.prev})},15000);
  SET.prev='';mark(SET);schedule();await refresh()}
 catch(e){restoreAt=Date.now()+30000;if(/not found/.test(e.message)){SET.prev='';mark(SET);note('Your previous resin profile is gone from the card. Pick a resin in Settings before printing.')}}
 finally{restoring=false}}

const cards=()=>(B.files()||[]).filter(f=>f.type==='model'&&f.printable!==false).map(f=>f.name);
const cardModel=key=>{const l=cards(),n=SET.models[key],d=modelOf(key).card;return l.includes(n)?n:l.includes(d)?d:''};

/* A model with ready layers goes to the card by itself, the slicer has nothing to do with it. */
async function sendZip(key){const m=modelOf(key);work('Sending the model to the printer...');
 const r=await fetch(B.GHP+'lab/models/'+m.card+'.zip').catch(()=>null);if(!r||!r.ok)throw new Error('Could not download the model, the internet is needed once.');
 const f=new FormData();f.append('action','replace');f.append('source','resin_lab');f.append('file',await r.blob(),m.card+'.zip');
 await B.api('/upload',{method:'POST',body:f},60000);
 for(let i=0;i<60;i++){await pause(1000);await B.refreshStatus().catch(()=>{});const s=B.status();if(!s||s.busy)continue;await B.loadFiles();if(cardModel(key))return}
 throw new Error('The printer has not unpacked the model. Look at its screen and try again.')}

async function startPrint(){
 const g=guard();if(g)return note(g);
 if(modelOf(modelKey()).zip&&!cardModel(modelKey())){try{await sendZip(modelKey())}catch(e){done();return note(e.message)}done();const b=guard();if(b)return note(b)}
 const model=cardModel(modelKey());if(!model)return note('This model is not on the printer yet.');
 const s=B.status(),dry=!!s.dryRun,o=setup(),wb=weighs(S.step)&&!dry?before():'';
 if(dry&&await ask('Dry run is on','The printer will only move, nothing will cure. There will be nothing to judge.',[['Start anyway',1],['Cancel',0]])!==1)return;
 if(s.askRefill&&!dry&&!wb&&await ask('Is the vat full?','The printer counts how much resin is left.',[['Yes, filled full',1],['No',0]])===1)await B.api('/api/vat/refilled',{method:'POST'}).catch(()=>{});
 work('Preparing the printer...');
 if(!await claim())return;
 try{
  if(!await setProfile(o)){done();return}
  if(wb)await B.api('/api/vat/weight',{method:'POST',body:form({grams:nf(wb)})}).catch(()=>{});   // after the profile: the printer counts with its density
  S.cur={t:S.t,base:S.base,model:T[S.step].model||S.step,a:S.step==='mini'?{fig:S.fig}:S.step==='rest'?{s:String(S.wait)}:{},ph:[],note:'',at:Date.now(),...(wb?{w:{b:wb,a:'',raw:0}}:{})};
  S.run={model,at:Date.now(),lp:(s.lastPrint&&s.lastPrint.at)||0,seen:false,dry,ended:''};S.scr='run';mark(S);await flush();
  const url=f=>'/api/print/start?name='+encodeURIComponent(model)+(f?'&force=1':'');
  let r=null;await ours();try{r=await B.api(url(0),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}
  if(r&&r.warning==='low_resin'){done();
   if(await ask('Little resin left','By the printer\'s count there is '+r.vatRemainingMl+' ml.',[['Start anyway',1],['Cancel',0]])!==1)throw new Error('');
   await ours();try{await B.api(url(1),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}}
  S.run.at=Date.now();S.wb=null;done();B.refreshStatus();go('run')}
 catch(e){done();S.run=null;S.cur=null;S.scr='print';draw();starting=false;restoreAt=0;restoreProfile();if(e.message)note(e.message)}
 finally{starting=false}}
/* The answer got lost on the way: did the print start all the same? */
async function started(model){for(let i=0;i<4;i++){await pause(1500);await B.refreshStatus().catch(()=>{});const s=B.status();if(s&&s.busy&&s.model===model)return true}return false}

async function startStrip(){
 const g=guard();if(g)return note(g);work('Preparing the printer...');if(!await claim())return;
 try{if(!await setProfile({t:S.center,base:S.base,bl:S.bl,lh:S.lh,own:props()})){done();return}
  S.cur={t:S.center,base:S.base,model:'strip',a:{},ph:[],note:'',at:Date.now()};S.run=null;done();go('run')}
 catch(e){done();note(e.message);starting=false;restoreAt=0;restoreProfile()}
 finally{starting=false}}

/* Every two seconds: where is the running test? */
function tick(){
 if(!cardRead&&!working&&!cardBusy())pull();          // the card was busy when the lab opened
 const s=B.status();if(!s||starting)return;
 const r=Object.values(RECS).find(x=>x.run&&!x.run.ended);
 if(r){const u=r.run;
  if(s.busy){if(s.model===u.model&&!u.seen){u.seen=true;mark(r)}}
  else{const l=s.lastPrint,fresh=l&&l.name===u.model&&l.result!=='printing'&&(l.at!==u.lp||u.seen);
   if(u.dry?u.seen:fresh)end(r,u.dry?'dry':l.result);else if((u.seen||Date.now()-u.at>45000)&&!(l&&l.result==='printing')){u.miss=(u.miss||0)+1;if(u.miss>5)end(r,'unknown')}}}
 if(S&&S.scr==='run'&&S.step!=='strip')progress(s);
 if(!s.busy){if(!r&&(SET.prev||uncounted())&&!Object.values(RECS).some(x=>x.scr==='run'&&x.step==='strip'))restoreProfile();if((Object.keys(DIRTY).length||Object.keys(DEL).length)&&!working&&sync.s==='wait')schedule()}}
function end(r,how){r.run.ended=how;if(r.cur&&r.cur.w&&how!=='dry'&&how!=='unknown')r.cur.w.raw=-1;const ok=how==='finished';r.scr=ok?(T[r.step].wait?'printed':'eval'):'ended';if(ok)r.run=null;mark(r);schedule();restoreAt=0;if(S===r)draw();restoreProfile()}
function progress(s){const b=$('#pb'),p=$('#pt');if(!b||!p)return;const mine=s.busy&&s.model===S.run.model,n=s.totalLayers?Math.round(s.currentLayer/s.totalLayers*100):0;
 b.style.width=(mine?n:0)+'%';p.textContent=mine?n+' %, '+'layer '+(s.layerText||'')+(s.remainingTime?', '+'left '+s.remainingTime:''):s.busy?'The printer is doing something else: '+(s.model||s.state||''):'Waiting for the printer...'}

/* ---------- SLICING: through the dashboard's own slicer, 0.05 mm layers ---------- */
const radio=(n,v)=>{const e=document.querySelector(`input[name="${n}"][value="${v}"]`);if(e&&!e.checked)e.click()};
async function gunzip(buf){return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}
async function prepare(key){
 const g=guard();if(g)return note(g);const m=modelOf(key);let file=null;
 if(m.file){work('Loading the model...');
  try{const r=await fetch(B.GHP+'lab/models/'+m.file+'.stl.gz');if(!r.ok)throw new Error('HTTP '+r.status);file=new File([await gunzip(await r.arrayBuffer())],m.card+'.stl')}
  catch(e){done();return note('Could not download the model, the internet is needed once. '+e.message)}}
 done();flow={key,own:!file};B.openView('home');B.slicerOpen(true);
 if(!await B.slicerLoadMod()){flow=null;B.openLab();return note('The slicer did not load. Check the internet connection and try again.')}
 /* The support type goes first: with "no" the slicer keeps the part as the file has it. */
 radio('slicerFitBy','flat');radio('slicerSize','keep');radio('slicerSupType',m.sup);radio('slicerRaft',m.raft);radio('slicerPlace',m.place);radio('slicerTip','0');radio('slicerSupDens','1');
 const inp=document.getElementById('slicerFile');
 if(!file){const nm=()=>{const e=document.getElementById('slicerName');if(e){e.value=m.card;e.dispatchEvent(new Event('input',{bubbles:true}))}};
  inp.addEventListener('change',()=>{let n=0;const t=setInterval(()=>{const e=document.getElementById('slicerName');if(++n>60)clearInterval(t);else if(e&&e.value&&e.value!==m.card&&!document.getElementById('slicerGo').disabled){clearInterval(t);nm()}},500)},{once:true});return}
 const d=new DataTransfer();d.items.add(file);inp.files=d.files;inp.dispatchEvent(new Event('change'));
 for(let i=0;i<120;i++){await pause(500);const go=document.getElementById('slicerGo');if(go&&!go.disabled&&document.getElementById('slicerName').value===m.card){go.click();return}}}
/* ---------- THE STRIP: one line above the dashboard while a test is under way ----------
   Like the dry run banner, but narrow. It shows outside the lab view only: the test print
   running, the model handed to the slicer (flow), or a test opened at its print or judging
   screen. Pause test marks the resin paused on the printer: no strip and no Lab button until
   Continue in the table of resins, which opens the same step. The answers stay. A running print has no Pause: Stop on the dashboard stops it, and the
   user's profile comes back by itself when it ends (tick). */
let flow=null,paused=null,strip=null;
const STRIP_CSS='#labBar{display:flex;align-items:center;gap:10px;margin:0 0 12px;padding:6px 10px 6px 12px;border:1px solid var(--accent);border-left-width:4px;border-radius:8px;background:var(--banner);font-size:13px;line-height:1.3}#labBar[hidden],#labBar [hidden]{display:none}#labBar .lm{flex:1;min-width:0}#labBar b{color:var(--warncol)}#labBar button{width:auto;flex:none;margin:0;padding:6px 10px;font-size:12.5px}#labBar button.sec{background:var(--btnsec);color:var(--btnsec-t)}';
const SAY={print:'ready to print',eval:'waiting for your answers',printed:'printed, judge it when it has rested',ended:'the print ended, see what happened'};
/* A test printed and waiting for its answers, though not open: the one changed last. */
const toJudge=()=>Object.values(RECS).filter(x=>!x.paused&&x.step&&T[x.step]&&(x.scr==='eval'||x.scr==='ended')).sort((a,b)=>(b.upd||0)-(a.upd||0))[0]||null;
function stripState(){
 const r=Object.values(RECS).find(x=>x.run&&!x.run.ended),rec=r||(flow&&S)||(S&&!S.paused&&S.step&&SAY[S.scr]&&S)||toJudge();if(!rec)return null;
 const t=rec.step==='strip'?'':' '+(rec.step==='base'?rec.base:rec.step==='rest'?rec.wait:f1(rec.t))+' s',what=T[rec.step].n+t,head='<b>Resin lab</b> · '+esc(nm(rec))+' · '+esc(what)+' · ';
 if(r){const s=B.status()||{},mine=s.busy&&s.model===r.run.model,n=s.totalLayers?Math.round(s.currentLayer/s.totalLayers*100):0;
  return{rec,what,key:'',h:head+(r.step==='strip'?'the exposure test runs on the printer screen':(mine?'printing '+n+' %':'starting the print')+' · the printer uses the test profile')}}
 if(flow){const m=modelOf(flow.key),on=cards().includes(m.card);
  return{rec,what,key:'flow',h:head+esc(on?m.card+' is on the printer':flow.own?'choose your file, slice it and press Send to printer'+(m.size?', '+m.size+' mm long':''):'look at the sliced model and press Send to printer')}}
 return{rec,what,key:rec.id+'|'+rec.step+'|'+rec.scr,h:head+SAY[rec.scr]}}
function drawStrip(){
 const at=document.getElementById('dryRunBanner'),lab=document.getElementById('labView');if(!at)return;
 if(!strip){const c=document.createElement('style');c.textContent=STRIP_CSS;document.head.append(c);
  strip=document.createElement('section');strip.id='labBar';strip.hidden=true;strip.innerHTML='<span class="lm"></span><button type="button" data-a="back">Back to the test</button><button type="button" class="sec" data-a="pause">Pause test</button>';
  strip.onclick=e=>{const a=e.target.dataset.a;if(!a)return;const st=stripState();flow=null;if(a==='pause'){if(st&&st.key){st.rec.paused=true;mark(st.rec);schedule();if(S===st.rec)S=null}paused=st&&{at:Date.now(),h:'<b>Resin lab</b> · Test paused. Open Resin lab to go on from '+esc(st.what)+'.'}}else{paused=null;if(st&&S!==st.rec){S=st.rec;draw()}B.openLab()}drawStrip()};
  at.before(strip)}
 const inLab=lab&&!lab.classList.contains('hidden');if(paused&&(inLab||Date.now()-paused.at>5000))paused=null;
 const st=inLab?null:stripState(),show=!!paused||!!st,h=paused?paused.h:st&&st.h;
 strip.hidden=!show;if(!show)return;
 const lm=strip.querySelector('.lm');if(lm.innerHTML!==h)lm.innerHTML=h;strip.querySelector('[data-a=pause]').hidden=!!paused||!st.key}
