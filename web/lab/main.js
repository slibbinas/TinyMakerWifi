/* ---------- MOUNT ---------- */
const keep=fn=>{if($('#nt')&&S&&S.cur)S.cur.note=$('#nt').value;fn();save();draw()};
/* File pickers listen themselves, not through the root: the screen may redraw while the
   picker (or the phone's camera) is open, and what was chosen must still arrive. */
async function picked(e){const t=e.target;
 if(t.id==='imp'){if(t.files[0])importRec(t.files[0]);return}
 const c=S&&S.cur;if(!c)return;
 for(const f of[...t.files]){try{c.ph.push(addPhoto(await shrink(f)))}catch(_){note(f.name+': '+'the browser cannot read this format. Try JPG or PNG.')}}if(S&&S.cur===c)keep(()=>{})}
function wire(){
 root.addEventListener('click',e=>{const x=e.target.closest('button');if(!x)return;const d=x.dataset;
  if(d.ans!==undefined)return close(+d.ans);
  if(d.go)return GO[d.go]();
  if(d.help)return help(d.help);
  if(d.at)return root.getElementById('g-'+d.at).scrollIntoView();
  if(d.pick)return PICK[+d.pick]();
  if(d.rm)return erase(RECS[d.rm]);
  if(d.resin)return resume(RECS[d.resin]);
  if(d.fig){S.fig=d.fig;save();return draw()}
  if(d.dec){S.dec=d.dec;save();return draw()}
  if(d.open)return open(d.open);
  if(d.eval){S.step=d.eval;S.cur=S.res[d.eval].cur;return go('eval')}
  if(d.type){readForm();S.type=d.type;preset();save();return draw()}
  if(d.q){keep(()=>{S.cur.a[d.q]=d.v;if(d.q==='stick'&&d.v==='no')S.cur.a={stick:'no'};if(d.q==='fell'&&d.v==='yes')S.cur.a={fell:'yes'}});const n=$(`[data-q="${d.q}"][data-v="${d.v}"]`);if(n)n.focus({preventScroll:true});return}
  if(d.del)return keep(()=>{const[p]=S.cur.ph.splice(+d.del,1);dropPhoto(p.n)});
  if(d.adv){const g=advice().go[+d.adv];if(g.base)S.base=g.base;if(S.step==='rest'){if(g.end){finish('rest',{t:S.t,base:S.base,a:{s:String(g.wait)},ph:[],note:''});go('path')}else{S.wait=g.wait;go('print')}}else if(S.step==='base'){if(g.end){finish('base',{t:S.t,base:g.base,a:{},ph:[],note:''});go('path')}else go('print')}else if(g.end){if(S.found!==g.t)S.tall=null;S.found=g.t;finish(S.step,{t:g.t,base:S.base,a:{},ph:[],note:''});go('path')}else{S.t=g.t;go('print')}}});
 root.addEventListener('input',e=>{const w=e.target.dataset.w;if(w)return weighIn(w,e.target.value);const k=e.target.dataset.num;if(k){S.cur.a[k]=e.target.value.replace(/\D/g,'').slice(0,3);$('#evb').disabled=!full();save()}});
 root.addEventListener('change',e=>{const t=e.target;
  if(t.id==='nt'&&S&&S.cur){S.cur.note=t.value;save()}
  if(['ww','cl','th'].includes(t.id)){S[{ww:'ww',cl:'clear',th:'thick'}[t.id]]=t.checked;readForm();preset();save();draw()}
  if(t.id==='ng'){noGrey=t.checked;draw()}
  if(t.id==='cm'){const key=modelKey();if(t.value)SET.models[key]=t.value;else delete SET.models[key];mark(SET);schedule();draw()}
  if(t.dataset.sel){S.sel[t.dataset.sel]=t.checked;if(t.dataset.sel==='mini'&&st('grey')==='todo')S.sel.grey=t.checked;save();draw()}});
 $('#dlg').addEventListener('cancel',e=>{e.preventDefault();if(!$('#dlg').dataset.work)close()})}
function head(){$('#top').innerHTML=`<h1>Resin lab</h1><span class="tag">experimental beta</span><span class="tag">${VER}</span>${b('guide','Guide',1)}`}

export const VERSION=VER;
/* host: an empty element of the dashboard; bridge: see web/parts/lab.js */
export async function mount(host,bridge){
 B=bridge;
 root=host.attachShadow({mode:'open'});root.innerHTML='<style>'+CSS_TEXT+'</style><div class="wrap"><header id="top"></header><p id="sync" class="sm mut" role="status"></p><div id="gd" hidden></div><div class="cols one"><main class="card" id="main"></main><aside class="card" id="side" hidden></aside></div></div><dialog id="dlg"></dialog>';
 const theme=()=>{host.dataset.theme=document.documentElement.dataset.theme||'dark'};theme();new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 await loadStore();head();wire();draw();setInterval(tick,2000);setInterval(drawStrip,700);
 return{show,test:{draw,advise,adviseBase,adviseRest,calibrate,greyOf,stripStart,RULES,state:()=>({S,RECS,SET,DIRTY,SREV}),flush,pull,contents}}}
/* The lab view was opened (again); want: the resin it was opened for, see enter().
   ?lab=owner in the address, once, marks the printer of the resin page's author: the
   verdict then also asks whether to publish. */
async function show(want){flow=null;if(want)closeGuide();if(want)work('Opening the resin...');
 try{B.api('/api/config').then(vatOf).catch(()=>{});if(!cardBusy())await B.loadFiles();tick();await pull();if(!SET.owner&&/[?&]lab=owner\b/.test(location.search)){SET.owner=true;mark(SET);schedule()}if(want)await enter(want);else if(S&&S.scr==='print')draw()}
 finally{if(want)done()}}
