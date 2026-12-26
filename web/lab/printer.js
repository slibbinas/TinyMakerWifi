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
 if(!p){await B.api('/api/resin-profile/delete',{method:'POST',body:form({name:TEST})}).catch(()=>{});throw new Error('The printer has no room for another resin profile, so the test profile did not fit. Delete one you do not use.')}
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
/* The user's choice from now on, not a test's: nothing has to go back after it. */
async function selectProfile(name){await B.api('/api/resin-profile/select',{method:'POST',body:form({name})},15000);SET.prev='';SET.vat=null;mark(SET);schedule();await refresh();await readSel()}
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

/* Asked again right before a print: a dry run hardens nothing, so there would be nothing to judge. */
async function fit(){await B.refreshStatus().catch(()=>{});const g=guard()||((B.status()||{}).dryRun?'Dry run is on: the light stays off, so nothing would harden. Turn it off first.':'');if(g){draw();note(g)}return!g}
async function startPrint(plain){
 if(!await fit())return;if(labs()&&atLimit(S))return note(LIMIT_TX);
 if(modelOf(modelKey()).zip&&!cardModel(modelKey())){try{await sendZip(modelKey())}catch(e){done();return note(e.message)}done();if(!await fit())return}
 const model=cardModel(modelKey());if(!model)return note('This model is not on the printer yet.');
 const s=B.status(),wb=!plain&&weighs(S.step)?before():'';if(wb&&S.wb.full)S.dens=lineDens(wb).toFixed(3);const o=setup();
 if(s.askRefill&&!wb&&await ask('Is the vat full?','The printer counts how much resin is left.',[['Yes, filled full',1],['No',0]])===1)await B.api('/api/vat/refilled',{method:'POST'}).catch(()=>{});
 work('Preparing the printer...');
 if(!await claim())return;
 try{
  if(!await setProfile(o)){done();return}
  if(wb)await B.api('/api/vat/weight',{method:'POST',body:form({grams:nf(wb)})}).catch(()=>{});   // after the profile: the printer counts with its density
  S.cur={t:S.t,base:S.base,model:T[S.step].model||S.step,a:S.step==='mini'?{fig:S.fig}:S.step==='rest'?{s:String(S.wait)}:T[S.step].model==='town'&&model!==MODELS.town.card?{mdl:'own'}:{},ph:[],note:'',at:Date.now(),...(wb?{w:{b:wb,a:'',raw:0}}:{})};
  S.run={model,at:Date.now(),lp:(s.lastPrint&&s.lastPrint.at)||0,seen:false,ended:''};S.scr='run';makeActive(S);await flush();
  const url=f=>'/api/print/start?name='+encodeURIComponent(model)+(f?'&force=1':'');
  let r=null;await ours();try{r=await B.api(url(0),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}
  if(r&&r.warning==='low_resin'){done();
   if(await ask('Little resin left','By the printer\'s count there is '+r.vatRemainingMl+' ml.',[['Start anyway',1],['Cancel',0]])!==1)throw new Error('');
   await ours();try{await B.api(url(1),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}}
  S.run.at=Date.now();S.wb=null;pour();done();B.refreshStatus();go('run');if(labs())B.openView('home')}
 catch(e){done();S.run=null;S.cur=null;S.scr='print';draw();starting=false;restoreAt=0;restoreProfile();if(e.message)note(e.message)}
 finally{starting=false}}
/* The answer got lost on the way: did the print start all the same? */
async function started(model){for(let i=0;i<4;i++){await pause(1500);await B.refreshStatus().catch(()=>{});const s=B.status();if(s&&s.busy&&s.model===model)return true}return false}

/* From now on the vat holds this resin. */
const pour=()=>{SET.vat={id:S.id,sel:SET.prev};mark(SET)};
async function startStrip(){
 if(!await fit())return;if(labs()&&atLimit(S))return note(LIMIT_TX);work('Preparing the printer...');if(!await claim())return;
 try{if(!await setProfile({t:S.center,base:S.base,bl:S.bl,lh:S.lh,own:props()})){done();return}
  S.cur={t:S.center,base:S.base,model:'strip',a:{},ph:[],note:'',at:Date.now()};S.run=null;makeActive(S);pour();done();go('run')}
 catch(e){done();note(e.message);starting=false;restoreAt=0;restoreProfile()}
 finally{starting=false}}

/* Every two seconds: where is the running test? */
function tick(){
 if(!cardRead&&!working&&!cardBusy())pull();          // the card was busy when the lab opened
 const s=B.status();if(!s||starting)return;
 if(S&&!view&&S.scr==='print'&&heldKey()!==heldSaid)draw();
 const r=Object.values(RECS).find(x=>x.run&&!x.run.ended);
 if(r){const u=r.run;
  if(s.busy){if(s.model===u.model&&!u.seen){u.seen=true;mark(r)}}
  else{const l=s.lastPrint,fresh=l&&l.name===u.model&&l.result!=='printing'&&(l.at!==u.lp||u.seen);
   if(fresh)end(r,l.result);else if((u.seen||Date.now()-u.at>45000)&&!(l&&l.result==='printing')){u.miss=(u.miss||0)+1;if(u.miss>5)end(r,'unknown')}}}
 if(S&&S.scr==='run'&&S.step!=='strip')progress(s);
 if(!s.busy){if(!r&&(SET.prev||uncounted())&&!Object.values(RECS).some(x=>x.scr==='run'&&x.step==='strip'))restoreProfile();if((Object.keys(DIRTY).length||Object.keys(DEL).length)&&!working&&sync.s==='wait')schedule()}}
function end(r,how){r.run.ended=how;if(r.cur&&r.cur.w&&how!=='unknown')r.cur.w.raw=-1;const ok=how==='finished';r.scr=ok?(T[r.step].wait?'printed':'eval'):'ended';if(ok)r.run=null;mark(r);schedule();restoreAt=0;if(S===r)draw();restoreProfile()}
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
 done();flow={key,own:!file,id:S.id};B.openView('home');B.slicerOpen(true);
 if(!await B.slicerLoadMod()){flow=null;B.openLab();return note('The slicer did not load. Check the internet connection and try again.')}
 /* The support type goes first: with "no" the slicer keeps the part as the file has it. */
 radio('slicerFitBy','flat');radio('slicerSize','keep');radio('slicerSupType',m.sup);radio('slicerRaft',m.raft);radio('slicerPlace',m.place);radio('slicerTip','0');radio('slicerSupDens','1');
 const inp=document.getElementById('slicerFile');
 if(!file){const nm=()=>{const e=document.getElementById('slicerName');if(e){e.value=m.card;e.dispatchEvent(new Event('input',{bubbles:true}))}};
  inp.addEventListener('change',()=>{let n=0;const t=setInterval(()=>{const e=document.getElementById('slicerName');if(++n>60)clearInterval(t);else if(e&&e.value&&e.value!==m.card&&!document.getElementById('slicerGo').disabled){clearInterval(t);nm()}},500)},{once:true});return}
 const d=new DataTransfer();d.items.add(file);inp.files=d.files;inp.dispatchEvent(new Event('change'));
 for(let i=0;i<120;i++){await pause(500);const go=document.getElementById('slicerGo');if(go&&!go.disabled&&document.getElementById('slicerName').value===m.card){go.click();return}}}
/* ---------- THE STRIP: one line above the dashboard while there is a test ----------
   One for all of them: the one printing, then the one waiting for answers, then the resin in
   the vat, then the last one touched. The ✕ only hides it, until a test is opened again; a
   test that prints or waits for answers always shows. While a model is in the slicer (flow)
   it says what to press there. */
let flow=null,strip=null;
const BAR_OFF='tmLabBarOff';
const barHidden=()=>{try{return!!localStorage.getItem(BAR_OFF)}catch(e){return false}};
const hideBar=v=>{try{v?localStorage.setItem(BAR_OFF,'1'):localStorage.removeItem(BAR_OFF)}catch(e){}};
const STRIP_CSS='#labBar{display:flex;align-items:center;gap:4px 14px;margin:0 0 12px;padding:5px 6px 5px 14px;border:1px solid var(--line2);border-left:4px solid var(--accent);border-radius:8px;background:var(--card);font-size:14px}#labBar[hidden]{display:none}#labBar span{flex:1;min-width:0}#labBar small{color:var(--muted);font-size:13px}#labBar button{width:auto;flex:none;margin:0;min-height:40px;padding:8px 14px;font-size:13.5px}#labBar button.sec{background:var(--btnsec);color:var(--btnsec-t,var(--text))}#labBar button.l{background:none;color:var(--link);font-weight:400;padding:8px 4px}#labBar button.x{background:none;color:var(--muted);font-weight:400;padding:8px 10px}@media(max-width:640px){#labBar{flex-wrap:wrap;padding-top:9px}#labBar span{flex:1 1 100%}#labBar .x{margin-left:auto}}';
const rank=p=>p.ph==='printing'?3:p.ph==='answer'?2:inVat(RECS[p.id])?1:0;
const begunRuns=()=>runs().filter(p=>p.ph!=='finished'&&(p.on||p.ph!=='ready')).sort((x,y)=>rank(y)-rank(x)||y.last-x.last);
function drawStrip(){
 drawLists();if(B.strip)return sayRuns(1);const home=document.getElementById('homeView');if(!home)return;
 if(!strip){const c=document.createElement('style');c.textContent=STRIP_CSS;document.head.append(c);
  strip=document.createElement('section');strip.id='labBar';strip.hidden=true;home.before(strip);
  strip.onclick=e=>{const x=e.target.closest('button');if(!x)return;const l=begunRuns(),a=x.dataset.a,r=flow?S:l[0]&&RECS[l[0].id];
   if(a==='hide'){flow=null;hideBar(1)}
   else if(r&&a==='all'){if(inPage())l.length>1?B.openResins():B.openResins(r.id);else{S=l.length>1?null:r;view='path';draw();B.openLab()}}
   else if(r){S=r;flow?draw():onward();flow=null;B.openLab()}
   drawStrip()}}
 const f=flow&&S,l=f?[]:begunRuns(),p=l[0],show=!home.classList.contains('hidden')&&!!(f||p&&(rank(p)>1||!barHidden()));
 strip.hidden=!show;if(!show)return;
 const say=f?sayFlow()
  :(p.ph==='ready'?p.done+' of '+p.total+' done, ':'')+p.text+(l.length>1?' · '+(l.length-1)+' more waiting':'');
 const h=`<span>${esc(f?nm(S):p.name)} test <small>· ${esc(say)}</small></span><button type="button" class="${p&&p.ph==='printing'?'sec':''}" data-a="go">${f?'Back to the test':p.action}</button>${f?'':'<button type="button" class="l" data-a="all">All tests</button>'}${p&&rank(p)>1?'':'<button type="button" class="x" data-a="hide" title="Hide, nothing is deleted" aria-label="Hide this line, nothing is deleted">✕</button>'}`;
 if(strip.said!==h){strip.said=h;strip.innerHTML=h}}
