/* ---------- WHERE EVERY TEST STANDS ----------
   The dashboard's Resins page lists the resins and the tests of each one. It asks here:
   runs() for all of them in short, list() for the tests of one. A dashboard without that
   page (no bridge.openResins) keeps the table and the list inside the wizard. With "Resin labs"
   (labs) only the table is on the dashboard, the tests of one resin are here. */
const inPage=()=>!!B.openResins&&!labs();
const as=(r,fn)=>{const o=S;S=r;try{return fn()}finally{S=o}};
const waits=()=>route().find(id=>st(id)==='wait'),nextUp=()=>next()||waits();
/* A test that is open: printing, or printed and not yet judged. The others wait for it. */
const live=()=>!!S.step&&(S.scr==='run'||['eval','printed','ended'].includes(S.scr)&&!!S.cur);
const phase=()=>S.scr==='run'&&S.step!=='strip'?'printing':live()?'answer':S.scr==='advice'?'ready':S.saved||S.state==='finished'?'finished':next()?'ready':waits()?'answer':'result';
const atStep=()=>live()||S.scr==='advice'||S.scr==='print'&&!S.saved?S.step:nextUp();
const isAre=id=>T[id].n+(/s$/.test(T[id].n)?' are':' is');
const pct=r=>{const s=B.status()||{};return r.run&&s.busy&&s.model===r.run.model&&s.totalLayers?Math.round(s.currentLayer/s.totalLayers*100):0};
function sayRun(ph,id){
 if(ph==='printing')return isAre(id)+' printing, '+pct(S)+' %';
 if(ph==='result')return'finished, save the result';
 if(ph==='finished')return S.saved?'finished, the result is saved':'finished, nothing was changed';
 if(S.scr==='advice')return T[id].n+': see what to do next';
 if(ph==='ready')return'next: '+T[id].n;
 if(S.scr==='run')return T[id].n+': run it on the printer screen';
 if(S.scr==='ended')return T[id].n+': the print ended, see what happened';
 return isAre(id)+' printed, look at it and answer'}
const doRun=ph=>ph==='printing'||ph==='answer'&&['run','ended'].includes(S.scr)?'Open':({answer:'Answer',ready:'Continue'})[ph]||'See the result';
/* While its model is in the slicer the line on the dashboard says what to press there. */
const sayFlow=()=>{const m=modelOf(flow.key);return cards().includes(m.card)?m.card+' is on the printer':flow.own?'choose your file, slice it and press Send to printer'+(m.size?', '+m.size+' mm long':''):'look at the sliced model and press Send to printer'};
const COL={strip:'Strips',base:'First layers',rest:'Wait',time:'Time',town:'Fine details',fine:'Fine cube',det:'Detail',walls:'Walls',bend:'Bending',clip:'Clip',pull:'Stretching',steps:'Clarity',tall:'0.10 mm',grey:'Grey edges',mini:'Figure'};
/* The tests of one resin in the order of its list, for the table of Resin labs: [id, short name, state]. */
const planOf=()=>{const l=ORD.filter(fits),n=next();return[...l.filter(must),...l.filter(id=>!must(id))].map(id=>[id,COL[id],st(id)==='todo'?(!S.sel[id]?'off':id===n?'next':'todo'):st(id)])};
const runOf=r=>as(r,()=>{const p=sum(r),clash=!!CLASH[r.id],ph=clash?'answer':phase(),id=atStep(),fl=!clash&&!!flow&&flow.id===r.id;return{id:r.id,name:nm(r),from:r.from,also:r.also&&r.found&&tall().ok?r.also:'',slug:r.slug,state:stateOf(r),why:r.why,done:p.n,total:p.k.length,plan:planOf(),on:p.on,saved:r.saved&&ph==='finished',ph,...(ph==='printing'?{pct:pct(r)}:{}),step:id?T[id].n:'',text:clash?'changed on another device too, choose which answers stay':fl?sayFlow():sayRun(ph,id),action:clash?'Choose':fl?'Back to the test':doRun(ph),last:r.upd}});
const runs=()=>Object.values(RECS).filter(r=>r!==draft).map(runOf);
let told='';
function sayRuns(news){const l=runs(),k=JSON.stringify(l.map(({last,...x})=>x));if(news===1&&k===told)return;
 try{localStorage.setItem('tmLabRuns',JSON.stringify(l))}catch(e){}
 if(k===told)return;told=k;drawLists();if(B.resinsChanged)B.resinsChanged()}

/* ---- which test is the active one ----
   state: active (one, its resin is in the vat) | started | postponed (with why) | finished.
   Kept in the record, so every device knows. '' = a record from before 0.3: begun; until one of
   them is given a state, the one printing or with its resin in the vat counts as the active. */
const STATES=['active','started','postponed','finished'],LIMIT=5;
const LIMIT_TX=LIMIT+' tests at once is the limit. Finish or postpone one.';
const over=r=>as(r,phase)==='finished';
function active(){const l=Object.values(RECS).filter(r=>!over(r)),a=l.filter(r=>r.state==='active').sort((x,y)=>y.stAt-x.stAt)[0];
 if(a||l.some(r=>r.state))return a||null;
 const on=l.sort((x,y)=>sum(y).on-sum(x).on||y.upd-x.upd);return on.find(r=>r.run&&!r.run.ended)||on.find(inVat)||null}
const stateOf=r=>over(r)?'finished':r===active()?'active':r.state==='postponed'?'postponed':'started';
let draft=null;                    // a test being entered: it counts once "Start the test" is pressed
const dropDraft=()=>{if(!draft)return;const d=draft;draft=null;if(fresh===d)fresh=null;if(S===d)S=null;removeRec(d.id)};
const counts=r=>!!RECS[r.id]&&r!==draft&&['active','started'].includes(stateOf(r));
const atLimit=r=>!counts(r)&&Object.values(RECS).filter(counts).length>=LIMIT;
const setState=(r,s,why)=>{r.state=s;r.why=why||'';r.stAt=Date.now()};
function makeActive(r){const a=active();if(a&&a!==r){setState(a,'started');mark(a)}setState(r,'active');mark(r)}
/* Its profile becomes the one in use. A resin that has none on the printer gets one with the
   numbers its test starts from. */
async function useOwn(r){
 const l=(await B.api('/api/resin-profile')).profiles||[],free=l.map(p=>p.name);
 if(!r.from||!free.includes(r.from)){
  const id=freeId(nm(r),free);await B.api('/api/resin-profile/save',{method:'POST',body:form({...profileForm(id,nm(r),{t:r.known||r.start,base:r.base,bl:r.bl,lh:r.lh,own:as(r,props)}),mode:'new'})},15000);
  if(!((await B.api('/api/resin-profile')).profiles||[]).some(p=>p.name===id)){await B.api('/api/resin-profile/delete',{method:'POST',body:form({name:id})}).catch(()=>{});throw new Error('The printer has no room for another resin profile. Delete one you do not use.')}
  r.from=id;mark(r)}
 await selectProfile(r.from)}
async function activate(id){
 const r=RECS[id],s=B.status()||{};if(!id){const a=active();if(!a)return;if(s.busy)throw new Error('The printer is printing. Finish the print first.');setState(a,'started');mark(a);return void await flush().catch(()=>{})}
 if(!r)throw new Error('This test could not be read. Reload the page.');
 if(s.busy){if(r===active())return;throw new Error('The printer is printing. Finish the print before you switch the test.')}
 const g=guard();if(g)throw new Error(g);if(atLimit(r))throw new Error(LIMIT_TX);
 if(!await claim())throw new Error('The printer is being prepared for a test. Try again in a moment.');
 try{await takeCount().catch(()=>{});await useOwn(r)}finally{starting=false}
 if(over(r))r.saved=false;makeActive(r);sayRuns();if(S&&seen())draw();await flush().catch(()=>{})}
/* Whose model is this? Of the active test only: {id, name, step, fig}, else null. Fine details serves two
   tests: the one that is open or next goes first. */
function ownerOf(name){const r=active();if(!r||!name)return null;
 return as(r,()=>{const own=k=>cardModel(k)===name||modelOf(k).card===name,at=atStep(),l=[at,...route().filter(id=>st(id)==='todo'),...ORD.filter(fits)].filter(id=>id&&id!=='strip');
  for(const id of l){const fig=id==='mini'?Object.keys(FIG).find(f=>own('mini-'+f)):'';if(id==='mini'?fig:own(id==='tall'?'town':id))return{id:r.id,name:nm(r),step:id,...(fig?{fig}:{})}}
  return null})}
async function postpone(id,why){const r=RECS[id];if(!r)return;
 if(r.run&&!r.run.ended&&(B.status()||{}).busy)throw new Error('This test is printing now. Wait for the print to end.');
 setState(r,'postponed',String(why||'').trim().slice(0,80));mark(r);await flush().catch(()=>{})}

/* ---- what was done in a test ----
   Every print of it, the first one first: {p: the record, h: heading, t: what was answered}.
   The timed tests and the figures keep all of them, the others the last one. */
let unfold='';                     // the test unfolded in a list: resin/test
const foldKey=id=>S.id+'/'+id;
function pastOf(id){const r=S.res[id];if(!r||r.st!=='done')return[];
 const m=T[id].model,l=id==='base'?S.bases:id==='rest'?S.rests:id==='time'||id==='town'?S.prints.filter(p=>p.model===m):id==='mini'?S.figs:id==='steps'?S.clr:[r],
  h=p=>id==='strip'?'Strip no. '+esc(p.a.bar):id==='base'?p.base+' s':id==='rest'?esc(p.a.s)+' s wait':id==='mini'&&FIG[p.a.fig]?FIG[p.a.fig].n+', '+f1(p.t)+' s':f1(p.t)+' s',
  t=p=>id==='strip'?'':id==='base'?saidBase(p.a):id==='rest'?(p.a.w?p.a.w==='same'?'sides smooth':'waves on the sides':''):id==='time'||id==='town'?said(p.a):out(id,p.a),
  mine=p=>id==='base'?p.base===r.base:id==='rest'?p.a.s===r.a.s:(id==='time'||id==='town')&&f1(p.t)===f1(r.t),
  a=l.length?l:[r],last=a.length>1?a.findLastIndex(mine):-1;
 return a.map((p,i)=>({p,h:h(p),t:t(p),on:i===last}))}
const pastTx=id=>pastOf(id).map(({p,h,t,on})=>{const w=p.w&&nf(p.w.a)?p.w:null,d=p.at?new Date(p.at).toLocaleDateString():'';
 return`<div class="tr"><p class="hd"><b>${h}</b>${on?'<span class="ok sm">✓ chosen</span>':''}<small>${d}</small></p>${t?`<p>${t[0].toUpperCase()+t.slice(1)}.</p>`:''}${w?`<p class="sm mut">Vat ${esc(w.b)} g before, ${esc(w.a)} g after</p>`:''}${p.note?`<p class="sm mut nt">${esc(p.note)}</p>`:''}${p.ph.length?`<div class="ph">${p.ph.map(x=>`<button data-big="${x.n}" data-cap="${T[id].n}, ${h}${d?', '+d:''}" aria-label="Show the photo larger">${photo(x)}</button>`).join('')}</div>`:''}</div>`}).join('');
/* Clicks that only show what is there. at: the shadow root of the list. */
function lookAt(d,at,redraw){
 if(d.past){const k=foldKey(d.past);unfold=unfold===k?'':k;redraw();const n=at.querySelector(`[data-past="${d.past}"]`);if(n)n.focus({preventScroll:true});return true}
 if(!d.big)return false;if(!urls[d.big])return true;
 const g=document.createElement('dialog');g.className='bigp';g.innerHTML=`<img alt=""><div class="row"><span class="sm mut"></span><button class="sec">Close</button></div>`;
 g.querySelector('img').src=urls[d.big];g.querySelector('span').textContent=d.cap;
 g.onclick=e=>{e.stopPropagation();if(e.target===g||e.target.closest('button'))g.close()};g.onclose=()=>g.remove();at.append(g);g.showModal();return true}

/* ---- the tests of one resin ---- */
const testRow=(id,no)=>{const s=st(id),on=S.sel[id],act=live(),cur=act||S.scr==='advice'?S.step:next(),me=id===cur,free=S.found&&st('town')==='done',opt=!must(id)&&s==='todo';
 const say=s==='done'?res(id):s==='wait'?'Printed, waits for your answers':T[id].d+(T[id].time===UNKNOWN?'':', '+(T[id].pick||'')+T[id].time)+(T[id].raw?', model not tried yet':'');
 const btn=(k,t,sec)=>`<button class="${sec?'sec':''}" data-${k}="${id}">${t}</button>`,later=labs()?'':'<span class="lt">later</span>',nx=labs()&&me&&s==='todo'&&on&&!act?'Next: ':'';
 const go=me&&(act||S.scr==='advice')?btn('cont',doRun(phase())):act?(s==='todo'&&on?later:''):s==='done'?'':s==='wait'?btn('eval','Answer'):!on?'':me?btn('open','Start'):free?btn('open','Start',1):later;
 if(s==='done'){const o=unfold===foldKey(id);
  return`<div class="ts ${me?'cur':''}" data-test="${id}"><button class="th" data-past="${id}" aria-expanded="${o}"><i class="no ok">✓</i><span class="tx"><b>${T[id].n}</b><small>${say}</small></span><svg class="ar" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></button>${go}</div>`
   +(o?`<div class="dt" data-of="${id}">${pastTx(id)}${act?'':`<div class="row">${btn('open',id==='mini'?'Another figure':'Repeat',1)}</div>`}</div>`:'')}
 return`<div class="ts ${on||s!=='todo'?'':'off'} ${me?'cur':''}" data-test="${id}"><i class="no">${no}</i><div class="tx"><b>${T[id].n}${weighs(id)&&s==='todo'&&on?' <small class="run">⚖ weigh the vat</small>':''}</b><small>${nx+say}</small></div>${opt?`<button class="sw" role="checkbox" aria-checked="${!!on}" data-${on?'skip':'unskip'}="${id}" ${act?'disabled':''}>${on?'☑':'☐'} Include</button>`:''}${go}</div>`};
/* Two groups: without the first no result can be given, in the second the user picks. */
const testGroup=(t,d,l,from)=>{if(!l.length)return'';const n=l.filter(id=>st(id)==='done').length,of=l.filter(id=>st(id)!=='todo'||S.sel[id]).length;
 return`<h3 class="grp">${t} <small>${n} of ${of} done</small></h3><p class="sm mut">${d}</p>`+l.map((id,i)=>testRow(id,from+i)).join('')};
const testGroups=()=>{const l=ORD.filter(fits),a=l.filter(must),b=l.filter(id=>!must(id));
 return testGroup('Needed','The result can be seen after these.',a,1)+testGroup('Extra','They tell more about the resin. Tick the ones you want.',b,a.length+1)};
const testList=()=>testGroups()
 +(S.later.length?`<h3>Check later</h3><ul class="lat">${S.later.map(l=>`<li>${day(l.d)} - ${T[l.id].laterN}</li>`).join('')}</ul>`:'')
 +(st('town')==='done'?`<div class="row">${b('done',nextUp()?'Finish here, see the result':'See the result',1)}</div>`:'')
 +`<details><summary>Manage this test</summary><div class="row">${b('edit','Name and type',1)}${b('copy','Save a copy to a file',1)}${inPage()?'':b('again','Start this resin over',1)+b('remove','Delete',1)}</div></details>`;
/* What the buttons of the list do. true = the wizard has to show something now. */
function pickTest(d){
 const sel=(id,v)=>{S.sel[id]=v;if(id==='mini'&&st('grey')==='todo')S.sel.grey=v;if(!v&&S.scr==='print'&&S.step===id)S.scr='path';save()};
 if(d.skip)sel(d.skip,false);else if(d.unskip)sel(d.unskip,true);
 else if(d.open)open(d.open);else if(d.eval){S.step=d.eval;S.cur=S.res[d.eval].cur;go('eval')}else if(d.cont)onward();else return false;
 return!d.skip&&!d.unskip}
/* list(host, id): the same list inside the dashboard's page, kept up to date until the
   element leaves the page. It has a shadow root of its own, so no style leaks either way. */
const lists=new Map();
function list(host,id){
 if(!host.shadowRoot){const s=host.attachShadow({mode:'open'});s.innerHTML='<style>'+CSS_TEXT+'</style><div class="wrap"></div>';
  s.addEventListener('click',e=>{const x=e.target.closest('button'),r=RECS[lists.get(host)];if(!x||!r)return;const d=x.dataset;
   if(d.go==='copy')return as(r,()=>{exportRec()});
   if(d.past||d.big)return as(r,()=>{lookAt(d,s,drawLists)});
   if(d.skip||d.unskip)return as(r,()=>{pickTest(d)});
   S=r;if(d.go)GO[d.go]();else pickTest(d);B.openLab()})}
 lists.set(host,id);drawLists()}
function drawLists(){for(const[h,id]of lists){if(!h.isConnected){lists.delete(h);continue}
 const r=RECS[id],w=h.shadowRoot.querySelector('.wrap'),t=r?as(r,testList):'';h.dataset.theme=themeNow();
 if(h.said!==t){h.said=t;const open=w.querySelector('details[open]');w.innerHTML=t;if(open&&w.querySelector('details'))w.querySelector('details').open=true;fillPhotos(w)}}}
/* The dashboard has given a profile another name: its tests go with it. */
async function renamed(was,now){
 if(!cardRead)await pull();
 const p=(await onPrinter().catch(()=>[])).find(x=>x.name===now);
 Object.values(RECS).filter(r=>r.from===was).forEach(r=>{r.from=now;if(p&&p.display)r.name=p.display.slice(0,40);mark(r)});
 Object.values(RECS).filter(r=>r.also===was).forEach(r=>{r.also=now;mark(r)});
 if(SET.prev===was||SET.vat&&SET.vat.sel===was){if(SET.prev===was)SET.prev=now;if(SET.vat&&SET.vat.sel===was)SET.vat.sel=now;mark(SET)}
 sayRuns();if(S&&seen())draw();await flush().catch(()=>{})}
/* The dashboard has asked already. */
async function discard(id){const r=RECS[id];if(!r)return;
 if(r.run&&!r.run.ended&&(B.status()||{}).busy)throw new Error('This test is printing now. Stop the print first.');
 if(S===r)S=null;removeRec(id);if(!S)draw();await flush().catch(()=>{})}

/* ---- which resin is in the vat ----
   After a test print the user's own profile goes back, but the resin poured in for the test
   stays: SET.vat = {id: the resin tested, sel: the profile that went back}. It holds until
   another profile is picked on the dashboard. */
let SEL=null;                      // the profile selected on the printer: {name, display}
async function readSel(){if(B.resin){SEL=B.resin()||null;return}
 const j=await B.api('/api/resin-profile').catch(()=>null);if(j){const p=(j.profiles||[]).find(x=>x.name===j.selected);SEL=j.selected?{name:j.selected,display:p&&p.display||j.selected}:null}}
const sel=()=>B.resin?B.resin()||null:SEL,twin=n=>String(n||'').replace(/-0(05|10)$/,'');
const poured=()=>{const s=sel(),v=SET.vat;return v&&s&&(s.name===TEST||s.name===v.sel)?v.id:''};
const inVat=r=>{const s=sel(),v=poured();return v?v===r.id:!!s&&!!r.from&&twin(s.name)===twin(r.from)};
const vatName=()=>{const s=sel(),v=poured();return v?RECS[v]?nm(RECS[v]):'':s&&!['fast','slow',TEST].includes(s.name)?s.display:''};
