/* ---------- WHERE EVERY TEST STANDS ----------
   The dashboard's Resins page lists the resins and the tests of each one. It asks here:
   runs() for all of them in short, list() for the tests of one. A dashboard without that
   page (no bridge.openResins) keeps the table and the list inside the wizard. */
const inPage=()=>!!B.openResins;
const as=(r,fn)=>{const o=S;S=r;try{return fn()}finally{S=o}};
const waits=()=>route().find(id=>st(id)==='wait'),nextUp=()=>next()||waits();
/* A test that is open: printing, or printed and not yet judged. The others wait for it. */
const live=()=>!!S.step&&(S.scr==='run'||['eval','printed','ended'].includes(S.scr)&&!!S.cur);
const phase=()=>S.scr==='run'&&S.step!=='strip'?'printing':live()?'answer':S.scr==='advice'?'ready':S.saved?'finished':next()?'ready':waits()?'answer':'result';
const atStep=()=>live()||S.scr==='advice'||S.scr==='print'&&!S.saved?S.step:nextUp();
const isAre=id=>T[id].n+(/s$/.test(T[id].n)?' are':' is');
const pct=r=>{const s=B.status()||{};return r.run&&s.busy&&s.model===r.run.model&&s.totalLayers?Math.round(s.currentLayer/s.totalLayers*100):0};
function sayRun(ph,id){
 if(ph==='printing')return isAre(id)+' printing, '+pct(S)+' %';
 if(ph==='result')return'finished, save the result';
 if(ph==='finished')return'finished, the result is saved';
 if(S.scr==='advice')return T[id].n+': see what to do next';
 if(ph==='ready')return'next: '+T[id].n;
 if(S.scr==='run')return T[id].n+': run it on the printer screen';
 if(S.scr==='ended')return T[id].n+': the print ended, see what happened';
 return isAre(id)+' printed, look at it and answer'}
const doRun=ph=>ph==='printing'||ph==='answer'&&['run','ended'].includes(S.scr)?'Open':({answer:'Answer',ready:'Continue'})[ph]||'See the result';
const runOf=r=>as(r,()=>{const p=sum(r),clash=!!CLASH[r.id],ph=clash?'answer':phase(),id=atStep();return{id:r.id,name:nm(r),from:r.from,slug:r.slug,done:p.n,total:p.k.length,on:p.on,ph,step:id?T[id].n:'',text:clash?'changed on another device too, choose which answers stay':sayRun(ph,id),action:clash?'Choose':doRun(ph),last:r.upd}});
const runs=()=>Object.values(RECS).map(runOf);
let told='';
function sayRuns(){const l=runs(),k=JSON.stringify(l.map(({last,...x})=>x));
 try{localStorage.setItem('tmLabRuns',JSON.stringify(l))}catch(e){}
 if(k===told)return;told=k;drawLists();if(B.resinsChanged)B.resinsChanged()}

/* ---- the tests of one resin ---- */
const testRow=id=>{const s=st(id),on=S.sel[id],act=live(),cur=act||S.scr==='advice'?S.step:next(),me=id===cur,free=S.found&&st('town')==='done';
 const say=s==='done'?res(id):s==='wait'?'Printed, waits for your answers':!on?'Skipped':T[id].d+(T[id].time===UNKNOWN?'':', '+(T[id].pick||'')+T[id].time)+(T[id].raw?', model not tried yet':'');
 const btn=(k,t,sec)=>`<button class="${sec?'sec':''}" data-${k}="${id}">${t}</button>`,later='<span class="lt">later</span>';
 const go=me&&(act||S.scr==='advice')?btn('cont',doRun(phase())):act?(s==='todo'&&on?later:''):s==='done'?btn('open',id==='mini'?'Another figure':'Repeat',1):s==='wait'?btn('eval','Answer'):!on?btn('unskip','Bring back',1):(must(id)?'':btn('skip','Skip',1))+(me?btn('open','Start'):free?btn('open','Start',1):later);
 return`<div class="ts ${on||s!=='todo'?'':'off'} ${me?'cur':''}" data-test="${id}"><div class="tx"><b>${s==='done'?'<span class="ok">✓</span> ':''}${T[id].n}${must(id)?'':' <small>optional</small>'}</b><small>${say}</small></div>${go}</div>`};
const testList=()=>ORD.filter(fits).map(testRow).join('')
 +(S.later.length?`<h3>Check later</h3><ul class="lat">${S.later.map(l=>`<li>${day(l.d)} - ${T[l.id].laterN}</li>`).join('')}</ul>`:'')
 +(st('town')==='done'?`<div class="row">${b('done','See the result',1)}</div>`:'')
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
   if(d.skip||d.unskip)return as(r,()=>{pickTest(d)});
   S=r;if(d.go)GO[d.go]();else pickTest(d);B.openLab()})}
 lists.set(host,id);drawLists()}
function drawLists(){for(const[h,id]of lists){if(!h.isConnected){lists.delete(h);continue}
 const r=RECS[id],w=h.shadowRoot.querySelector('.wrap'),t=r?as(r,testList):'';h.dataset.theme=document.documentElement.dataset.theme||'dark';
 if(h.said!==t){h.said=t;const open=w.querySelector('details[open]');w.innerHTML=t;if(open&&w.querySelector('details'))w.querySelector('details').open=true}}}
/* The dashboard has given a profile another name: its tests go with it. */
async function renamed(was,now){
 if(!cardRead)await pull();
 const p=(await onPrinter().catch(()=>[])).find(x=>x.name===now);
 Object.values(RECS).filter(r=>r.from===was).forEach(r=>{r.from=now;if(p&&p.display)r.name=p.display.slice(0,40);mark(r)});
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
