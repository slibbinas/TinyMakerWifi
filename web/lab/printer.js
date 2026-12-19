/* ---------- PRINTER ----------
   Tests print with their own resin profile, so the user's profiles are never touched.
   The profile in use before is remembered on the card and put back when the test ends. */
const TEST='tinymakerlab';
const form=o=>new URLSearchParams(o);
const guard=()=>{const s=B.status();return!s?L('The printer is not answering.','Printeris neatsako.'):s.busy?L('The printer is busy. Try again when it is free.','Printeris užimtas. Bandyk, kai bus laisvas.'):s.webControl===false?L('Web control is off. Turn it on: printer, System, Advanced, Network.','Valdymas iš naršyklės išjungtas. Įjunk: printeris, System, Advanced, Network.'):!s.sdReady?L('There is no SD card in the printer.','Printeryje nėra SD kortelės.'):s.resumePending?L('The printer asks about an unfinished print. Answer that first.','Printeris klausia dėl nebaigto spaudinio. Pirma atsakyk jam.'):''};
/* Everything the firmware stores in a profile: a missing field would keep the value of
   whatever resin is selected now. */
const profileForm=(name,display,o)=>({name,display,layer_height:o.lh.toFixed(2),base_exposure:o.base,regular_exposure:o.t.toFixed(1),base_layers:o.bl,transition_layers:5,
 slow_lift_distance:1,fast_lift_distance:2,slow_lift_feedrate:40,fast_lift_feedrate:50,drop_back_feedrate:50,grey_threshold:144,pre_exposure_wait:0,density:1.1,cal_factor:1,cal_fixed_ml:0});
const matches=(p,o)=>p&&Math.abs(p.layerHeight-o.lh)<.001&&Math.abs(p.regularExposure-o.t)<.051&&+p.baseExposure===+o.base&&+p.baseLayers===+o.bl;
const CFG=['layerHeight','baseExposure','regularExposure','baseLayers','transitionLayers','slowLiftDistance','fastLiftDistance','slowLiftFeedrate','fastLiftFeedrate','dropBackFeedrate','greyThreshold','preExposureWait'];
const refresh=async()=>{try{await B.loadConfig();await B.loadResinProfiles()}catch(e){}};
async function setProfile(o){
 const was=await B.api('/api/resin-profile'),sel=was.selected||'',cur=(was.profiles||[]).find(p=>p.name===sel);
 if(sel!==TEST){
  const c=await B.api('/api/config');
  if(cur&&CFG.some(k=>k in c&&k in cur&&Math.abs(c[k]-cur[k])>.051)&&await ask(L('Unsaved print settings','Neišsaugoti spausdinimo nustatymai'),L('The settings on the printer differ from the profile ','Printerio nustatymai skiriasi nuo profilio ')+'<b>'+esc(cur.display||sel)+'</b>. '+L('The test switches profiles, so the changes will be lost. Save them in Settings first if you need them.','Testas perjungia profilį, tad pakeitimai dings. Jei jų reikia, pirma išsaugok juos nustatymuose.'),[[L('Go on','Tęsti'),1],[L('Cancel','Atšaukti'),0]])!==1)return false;
  SET.prev=sel;mark(SET);await flush()}
 await B.api('/api/resin-profile/save',{method:'POST',body:form(profileForm(TEST,'TinyMakerLab test',o))},15000);
 const now=await B.api('/api/resin-profile'),p=(now.profiles||[]).find(x=>x.name===TEST);
 if(!p){await B.api('/api/resin-profile/delete',{method:'POST',body:form({name:TEST})}).catch(()=>{});throw new Error(L('The printer lists 16 resin profiles at most and the test profile did not fit. Delete one you do not use.','Printeris rodo daugiausia 16 dervų profilių, ir testinis netilpo. Ištrink nenaudojamą.'))}
 if(!matches(p,o))throw new Error(L('The printer stored other numbers than the ones sent. Nothing was started.','Printeris įrašė ne tuos skaičius, kurie siųsti. Niekas nepaleista.'));
 if(now.selected!==TEST)await B.api('/api/resin-profile/select',{method:'POST',body:form({name:TEST})},15000);
 await refresh();return true}
let restoring=false,restoreAt=0;
/* From the first profile request until the print has started (or failed) the profile is
   ours: the two-second tick must not give the old one back in the middle of it. */
let starting=false;
async function claim(){if(starting)return false;starting=true;for(let i=0;restoring&&i<150;i++)await pause(100);return true}
/* Last look before the start: whatever happened meanwhile, never print with another time. */
async function ours(){if((await B.api('/api/resin-profile')).selected!==TEST)throw new Error(L('The resin profile on the printer changed meanwhile. Nothing was started, try again.','Dervos profilis printeryje tuo metu pasikeitė. Niekas nepaleista, bandyk dar kartą.'))}
/* Give the user's resin back. Safe to call any time; does nothing while printing. */
async function restoreProfile(){
 if(restoring||starting||!SET.prev||guard()||Date.now()<restoreAt)return;restoring=true;
 try{const p=await B.api('/api/resin-profile');
  if(p.selected===TEST&&SET.prev!==TEST)await B.api('/api/resin-profile/select',{method:'POST',body:form({name:SET.prev})},15000);
  SET.prev='';mark(SET);schedule();await refresh()}
 catch(e){restoreAt=Date.now()+30000;if(/not found/.test(e.message)){SET.prev='';mark(SET);note(L('Your previous resin profile is gone from the card. Pick a resin in Settings before printing.','Ankstesnio dervos profilio kortelėje nebėra. Prieš spausdindamas pasirink dervą nustatymuose.'))}}
 finally{restoring=false}}

const cards=()=>(B.files()||[]).filter(f=>f.type==='model'&&f.printable!==false).map(f=>f.name);
const cardModel=key=>{const l=cards(),n=SET.models[key],d=modelOf(key).card;return l.includes(n)?n:l.includes(d)?d:''};

async function startPrint(){
 const g=guard();if(g)return note(g);
 const model=cardModel(modelKey());if(!model)return note(L('This model is not on the printer yet.','Šio modelio printeryje dar nėra.'));
 const s=B.status(),dry=!!s.dryRun,o={t:S.t,base:S.base,bl:S.bl,lh:S.lh};
 if(dry&&await ask(L('Dry run is on','Įjungtas bandymas be šviesos'),L('The printer will only move, nothing will cure. There will be nothing to judge.','Printeris tik judės, niekas nesukietės. Vertinti nebus ko.'),[[L('Start anyway','Vis tiek pradėti'),1],[L('Cancel','Atšaukti'),0]])!==1)return;
 if(s.askRefill&&!dry&&await ask(L('Is the vat full?','Ar vonelė pilna?'),L('The printer counts how much resin is left.','Printeris skaičiuoja, kiek dervos liko.'),[[L('Yes, filled full','Taip, pripildyta'),1],[L('No','Ne'),0]])===1)await B.api('/api/vat/refilled',{method:'POST'}).catch(()=>{});
 work(L('Preparing the printer...','Ruošiamas printeris...'));
 if(!await claim())return;
 try{
  if(!await setProfile(o)){done();return}
  S.cur={t:S.t,base:S.base,model:T[S.step].model||S.step,a:S.step==='mini'?{fig:S.fig}:{},ph:[],note:'',at:Date.now()};
  S.run={model,at:Date.now(),lp:(s.lastPrint&&s.lastPrint.at)||0,seen:false,dry,ended:''};S.scr='run';mark(S);await flush();
  const url=f=>'/api/print/start?name='+encodeURIComponent(model)+(f?'&force=1':'');
  let r=null;await ours();try{r=await B.api(url(0),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}
  if(r&&r.warning==='low_resin'){done();
   if(await ask(L('Little resin left','Mažai dervos'),L('By the printer\'s count there is ','Printerio skaičiavimu, vonelėje liko ')+dot(r.vatRemainingMl)+' ml.',[[L('Start anyway','Vis tiek pradėti'),1],[L('Cancel','Atšaukti'),0]])!==1)throw new Error('');
   await ours();try{await B.api(url(1),{method:'POST'},15000)}catch(e){if(!await started(model))throw e}}
  S.run.at=Date.now();done();B.refreshStatus();go('run')}
 catch(e){done();S.run=null;S.cur=null;S.scr='print';draw();starting=false;restoreAt=0;restoreProfile();if(e.message)note(e.message)}
 finally{starting=false}}
/* The answer got lost on the way: did the print start all the same? */
async function started(model){for(let i=0;i<4;i++){await pause(1500);await B.refreshStatus().catch(()=>{});const s=B.status();if(s&&s.busy&&s.model===model)return true}return false}

async function startStrip(){
 const g=guard();if(g)return note(g);work(L('Preparing the printer...','Ruošiamas printeris...'));if(!await claim())return;
 try{if(!await setProfile({t:S.center,base:S.base,bl:S.bl,lh:S.lh})){done();return}
  S.cur={t:S.center,base:S.base,model:'strip',a:{},ph:[],note:'',at:Date.now()};S.run=null;done();go('run')}
 catch(e){done();note(e.message);starting=false;restoreAt=0;restoreProfile()}
 finally{starting=false}}

/* Every two seconds: where is the running test? */
function tick(){
 const s=B.status();if(!s||starting)return;
 const r=Object.values(RECS).find(x=>x.run&&!x.run.ended);
 if(r){const u=r.run;
  if(s.busy){if(s.model===u.model&&!u.seen){u.seen=true;mark(r)}}
  else{const l=s.lastPrint,fresh=l&&l.name===u.model&&l.result!=='printing'&&(l.at!==u.lp||u.seen);
   if(u.dry?u.seen:fresh)end(r,u.dry?'dry':l.result);else if((u.seen||Date.now()-u.at>45000)&&!(l&&l.result==='printing')){u.miss=(u.miss||0)+1;if(u.miss>5)end(r,'unknown')}}}
 if(S&&S.scr==='run'&&S.step!=='strip')progress(s);
 if(!s.busy){if(!r&&SET.prev&&!Object.values(RECS).some(x=>x.scr==='run'&&x.step==='strip'))restoreProfile();if((Object.keys(DIRTY).length||Object.keys(DEL).length)&&!working&&sync.s==='wait')schedule()}}
function end(r,how){r.run.ended=how;const ok=how==='finished';r.scr=ok?(T[r.step].wait?'printed':'eval'):'ended';if(ok)r.run=null;mark(r);schedule();restoreAt=0;if(S===r)draw();restoreProfile()}
function progress(s){const b=$('#pb'),p=$('#pt');if(!b||!p)return;const mine=s.busy&&s.model===S.run.model,n=s.totalLayers?Math.round(s.currentLayer/s.totalLayers*100):0;
 b.style.width=(mine?n:0)+'%';p.textContent=mine?n+' %, '+L('layer ','sluoksnis ')+(s.layerText||'')+(s.remainingTime?', '+L('left ','liko ')+s.remainingTime:''):s.busy?L('The printer is doing something else: ','Printeris dirba kitą darbą: ')+(s.model||s.state||''):L('Waiting for the printer...','Laukiam printerio...')}

/* ---------- SLICING: through the dashboard's own slicer, 0.05 mm layers ---------- */
let bar=null;
const radio=(n,v)=>{const e=document.querySelector(`input[name="${n}"][value="${v}"]`);if(e&&!e.checked)e.click()};
async function gunzip(buf){return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}
async function prepare(key){
 const g=guard();if(g)return note(g);const m=modelOf(key);let file=null;
 if(m.file){work(L('Loading the model...','Kraunamas modelis...'));
  try{const r=await fetch(B.GHP+'lab/models/'+m.file+'.stl.gz');if(!r.ok)throw new Error('HTTP '+r.status);file=new File([await gunzip(await r.arrayBuffer())],m.card+'.stl')}
  catch(e){done();return note(L('Could not download the model, the internet is needed once. ','Modelio atsisiųsti nepavyko, vieną kartą reikia interneto. ')+e.message)}}
 done();showBar(key,!file);B.openView('home');B.slicerOpen(true);
 if(!await B.slicerLoadMod()){hideBar();B.openLab();return note(L('The slicer did not load. Check the internet connection and try again.','Sliceris neužsikrovė. Patikrink internetą ir bandyk dar kartą.'))}
 /* The support type goes first: with "no" the slicer keeps the part as the file has it. */
 radio('slicerFitBy','flat');radio('slicerSize','keep');radio('slicerSupType',m.sup);radio('slicerRaft',m.raft);radio('slicerPlace',m.place);radio('slicerTip','0');radio('slicerSupDens','1');
 const inp=document.getElementById('slicerFile');
 if(!file){const nm=()=>{const e=document.getElementById('slicerName');if(e){e.value=m.card;e.dispatchEvent(new Event('input',{bubbles:true}))}};
  inp.addEventListener('change',()=>{let n=0;const t=setInterval(()=>{const e=document.getElementById('slicerName');if(++n>60)clearInterval(t);else if(e&&e.value&&e.value!==m.card&&!document.getElementById('slicerGo').disabled){clearInterval(t);nm()}},500)},{once:true});return}
 const d=new DataTransfer();d.items.add(file);inp.files=d.files;inp.dispatchEvent(new Event('change'));
 for(let i=0;i<120;i++){await pause(500);const go=document.getElementById('slicerGo');if(go&&!go.disabled&&document.getElementById('slicerName').value===m.card){go.click();return}}}
function showBar(key,own){hideBar();const m=modelOf(key);bar=document.createElement('div');bar.id='labBar';
 bar.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:12px;z-index:900;width:min(640px,calc(100vw - 20px));box-sizing:border-box;display:flex;gap:12px;align-items:center;background:var(--card);color:var(--text);border:2px solid var(--accent);border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.35;box-shadow:0 4px 18px #0006';
 const t=document.createElement('span'),b=document.createElement('button');t.style.flex='1';b.type='button';b.className='button';b.style.cssText='width:auto;flex:none';b.textContent=L('Back to the test','Grįžti į testą');b.onclick=()=>{hideBar();B.openLab()};
 const say=()=>{const on=cards().includes(m.card);t.textContent='TinyMakerLab: '+(on?L(m.card+' is on the printer.',m.card+' jau printeryje.'):own?L('choose your file, slice it and press Send to printer.'+(m.size?' Make it '+m.size+' mm long.':''),'pasirink savo failą, supjaustyk ir spausk „Send to printer“.'+(m.size?' Ilgis turi būti '+m.size+' mm.':'')):L('look at the sliced model and press Send to printer.','apžiūrėk supjaustytą modelį ir spausk „Send to printer“.'))};
 bar.append(t,b);document.body.append(bar);say();bar.t=setInterval(say,1500)}
function hideBar(){if(bar){clearInterval(bar.t);bar.remove();bar=null}}
