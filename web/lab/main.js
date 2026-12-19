/* ---------- MOUNT ---------- */
const keep=fn=>{if($('#nt')&&S&&S.cur)S.cur.note=$('#nt').value;fn();save();draw()};
/* File pickers listen themselves, not through the root: the screen may redraw while the
   picker (or the phone's camera) is open, and what was chosen must still arrive. */
async function picked(e){const t=e.target;
 if(t.id==='imp'){if(t.files[0])importRec(t.files[0]);return}
 const c=S&&S.cur;if(!c)return;
 for(const f of[...t.files]){try{c.ph.push(addPhoto(await shrink(f)))}catch(_){note(f.name+': '+L('the browser cannot read this format. Try JPG or PNG.','naršyklė neskaito šio formato. Bandyk JPG arba PNG.'))}}if(S&&S.cur===c)keep(()=>{})}
function wire(){
 root.addEventListener('click',e=>{const x=e.target.closest('button');if(!x)return;const d=x.dataset;
  if(d.ans!==undefined)return close(+d.ans);
  if(d.lang){LANG=d.lang;try{localStorage.setItem('tmLabLang',LANG)}catch(_){}if(S&&S.scr==='resin')readForm();if($('#nt')&&S&&S.cur)S.cur.note=$('#nt').value;texts();head();return draw()}
  if(d.go)return GO[d.go]();
  if(d.resin){S=RECS[d.resin];if(S&&S.scr==='print'&&!S.cur)S.scr='path';draw();return top()}
  if(d.fig){S.fig=d.fig;save();return draw()}
  if(d.dec){S.dec=d.dec;save();return draw()}
  if(d.open)return open(d.open);
  if(d.eval){S.step=d.eval;S.cur=S.res[d.eval].cur;return go('eval')}
  if(d.type){readForm();S.type=d.type;preset();save();return draw()}
  if(d.q){keep(()=>{S.cur.a[d.q]=d.v;if(d.q==='stick'&&d.v==='no')S.cur.a={stick:'no'}});const n=$(`[data-q="${d.q}"][data-v="${d.v}"]`);if(n)n.focus({preventScroll:true});return}
  if(d.del)return keep(()=>{const[p]=S.cur.ph.splice(+d.del,1);dropPhoto(p.n)});
  if(d.adv){const g=advise(S.prints,S.center).go[+d.adv];if(g.base)S.base=g.base;if(g.end){S.found=g.t;finish(S.step,{t:g.t,base:S.base,a:{},ph:[],note:''});go('path')}else{S.t=g.t;go('print')}}});
 root.addEventListener('input',e=>{const k=e.target.dataset.num;if(k){S.cur.a[k]=e.target.value.replace(/\D/g,'').slice(0,3);$('#evb').disabled=!full();save()}});
 root.addEventListener('change',e=>{const t=e.target;
  if(t.id==='lh'){S.lh=+t.value;save()}
  if(t.id==='nt'&&S&&S.cur){S.cur.note=t.value;save()}
  if(t.id==='ww'){S.ww=t.checked;readForm();preset();save();draw()}
  if(t.id==='cm'){const key=modelKey();if(t.value)SET.models[key]=t.value;else delete SET.models[key];mark(SET);schedule();draw()}
  if(t.dataset.sel){S.sel[t.dataset.sel]=t.checked;save();draw()}});
 $('#dlg').addEventListener('cancel',e=>{e.preventDefault();if(!$('#dlg').dataset.work)close()})}
function head(){$('#top').innerHTML=`<h1>TinyMakerLab</h1><span class="tag">${L('experimental beta','eksperimentinė beta')}</span><span class="tag">${VER}</span><span class="lang"><button data-lang="en" aria-pressed="${LANG==='en'}">EN</button><button data-lang="lt" aria-pressed="${LANG==='lt'}">LT</button></span>`}

export const VERSION=VER;
/* host: an empty element of the dashboard; bridge: see web/parts/lab.js */
export async function mount(host,bridge){
 B=bridge;try{LANG=localStorage.getItem('tmLabLang')||(/^lt/i.test(navigator.language)?'lt':'en')}catch(e){}
 if(LANG!=='lt')LANG='en';texts();
 root=host.attachShadow({mode:'open'});root.innerHTML='<style>'+CSS_TEXT+'</style><div class="wrap"><header id="top"></header><p id="sync" class="sm mut" role="status"></p><div class="cols one"><main class="card" id="main"></main><aside class="card" id="side" hidden></aside></div></div><dialog id="dlg"></dialog>';
 const theme=()=>{host.dataset.theme=document.documentElement.dataset.theme||'dark'};theme();new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 await loadStore();head();wire();draw();setInterval(tick,2000);
 return{show,test:{advise,stripStart,RULES,state:()=>({S,RECS,SET,DIRTY,SREV}),flush,pull,contents}}}
/* The lab view was opened (again). */
async function show(){hideBar();if(!cardBusy())await B.loadFiles();tick();await pull();if(S&&S.scr==='print')draw()}
