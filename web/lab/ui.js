/* ---------- STATE AND SCREENS ---------- */
let S=null;                       // the open resin, null = the table
const NEW=()=>({v:1,id:'r-'+uid(),rev:0,upd:0,dev:DEV,scr:'resin',name:'',type:'std',clear:false,ww:false,thick:false,wait:0,lh:.05,center:14,base:35,bl:4,start:14,tall:null,known:null,from:'',slug:'',buy:'',own:{},sel:{},res:{},bases:[],rests:[],prints:[],figs:[],clr:[],wb:null,dens:'',fig:null,dec:null,later:[],cur:null,run:null,step:null,t:null,found:null,saved:false,state:'',why:'',stAt:0});
const nm=r=>r.name||'New resin';
/* Nothing entered and nothing printed: not worth a place in the list. */
const blank=r=>!r.name&&!r.bases.length&&!r.rests.length&&!r.prints.length&&!Object.keys(r.res).length;
/* How far a resin is. */
const sum=d=>{const o=S;S=d;const k=route(),n=k.filter(i=>st(i)==='done').length,w=d.scr==='run'||k.some(i=>st(i)==='wait')||['eval','printed'].includes(d.scr)&&!!d.cur;S=o;
 return{k,n,on:n<k.length&&(n>0||w||d.bases.length>0||d.rests.length>0||d.prints.length>0)}};
const cubeSvg=b=>`<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="10" y="98" width="140" height="6" fill="#8a8a92"/>${[38,59,80,101,122].map(x=>`<path d="M${x} 98V${b?70:80}" stroke="#b9b9c0" stroke-width="3"/>`).join('')}<path d="${b?'M28 14H132V58Q131 66 124 69Q80 96 36 69Q29 66 28 58Z':'M28 14H132V82H28Z'}" fill="#e9e2cf"/></svg>`;
const artSvg=(w,h,c,b)=>`<svg viewBox="0 0 ${w} ${h}" class="${c}" aria-hidden="true">${b}</svg>`;
/* The grey print as it comes off the plate: n columns of the top row, m full bars of the bottom one. */
const greySvg=(n,m)=>artSvg(330,150,'art wide',Array.from({length:16},(_,i)=>{const x=7+i*20,g=n?i<n:1,f=m?i<m:1,o=1-i*.05;return`<rect x="${x}" y="14" width="15" height="46" fill="#e8923c" opacity="${g?o:.12}"/>`+(f?`<rect x="${x-.5}" y="84" width="16" height="52" fill="#e8923c" opacity="${o}"/>`:'')+`<rect x="${x+3.5}" y="84" width="8" height="52" fill="#e8923c"/>`}).join('')+`<g fill="#f2b06a">${[0,4,8,12].map(i=>`<rect x="${7+i*20}" y="65" width="15" height="4"/>`+(i%8?'':`<rect x="${7+i*20}" y="73" width="15" height="4"/>`)).join('')}</g>`);
/* The Fine details part with its numbers, both sides. all: before the print, a number opens its text on
   the picture; else next to the questions: the numbers wear the colour of their question and the text
   goes under the picture. DV: what is shown there, {c: the test, v: side, n: number}. */
let DV={c:null,v:'f',n:0};
const detTx=d=>`<b>${d[0]}. ${d[1]}</b> <span class="mut">${d[2]}</span><br>${d[3]}`;
const detFig=all=>{if(!all&&DV.c!==S.cur)DV={c:S.cur,v:'f',n:0};const at=all?'f':DV.v;
 return`${all?'<h3>13 checks in one print</h3>':''}<div class="dw"><span class="dsw">${['f','b'].map(v=>`<button class="${v===at?'':'sec'}" data-dv="${v}">${v==='f'?'Front':'Back'}</button>`).join('')}</span>${['f','b'].map(v=>`<div class="dfg" data-v="${v}" ${v===at?'':'hidden'}><div class="dfi"><img src="${v==='f'?IMG.detf:IMG.detb}" alt="The part from the ${v==='f'?'front':'back'}">${DET.filter(d=>d[4]===v).map(d=>`<button class="dn ${all?d[0]===1?'on':'':d[7]+(DV.n===d[0]?' sel':'')}" data-dn="${d[0]}" aria-label="${d[0]}. ${d[1]}" style="left:${d[5]}%;top:${d[6]}%">${d[0]}</button>`).join('')}${all?`<div class="dpop" ${v==='f'?'style="right:6px;bottom:6px"':'hidden'}>${v==='f'?detTx(DET[0]):''}</div>`:''}</div></div>`).join('')}</div>${all?'<p class="sm mut">Tap a number to see what it shows.</p>':`<div class="dtx">${detBox()}</div>`}`};
const detBox=()=>DV.n?`<div class="mbox sm">${detTx(DET[DV.n-1])}</div>`:'<p class="sm mut">Tap a number to see what it shows.</p>';
const detIn=g=>['f','b'].map(v=>`<span class="sd">${v==='f'?'front':'back'}</span>`+DET.filter(d=>d[4]===v&&d[7].includes(g)).map(d=>`<button class="dn in ${d[7]}" data-dn="${d[0]}" aria-label="${d[0]}. ${d[1]}">${d[0]}</button>`).join(' ')).join(' ');
const detSide=v=>{root.querySelectorAll('.dfg[data-v]').forEach(f=>f.hidden=f.dataset.v!==v);root.querySelectorAll('[data-dv]').forEach(b=>b.classList.toggle('sec',b.dataset.dv!==v))};
const detShow=(v,n)=>{DV.v=v;DV.n=n;detSide(v);root.querySelectorAll('.dfi .dn').forEach(b=>b.classList.toggle('sel',+b.dataset.dn===n));$('.dtx').innerHTML=detBox()};
const detShut=()=>{if($('.dtx'))return detShow(DV.v,0);root.querySelectorAll('.dpop').forEach(p=>p.hidden=true);root.querySelectorAll('.dn.on').forEach(b=>b.classList.remove('on'))};
function detView(v){detShut();if($('.dtx'))DV.v=v;detSide(v)}
function detPop(b){const d=DET[b.dataset.dn-1];
 if($('.dtx')){const chip=b.classList.contains('in');detShow(d[4],!chip&&DV.n===d[0]?0:d[0]);if(chip)$('.dw').scrollIntoView({block:'nearest'});return}
 const f=b.parentNode,p=f.querySelector('.dpop'),was=b.classList.contains('on')&&!p.hidden;detShut();if(was)return;b.classList.add('on');p.innerHTML=detTx(d);p.hidden=false;
 p.style.right=p.style.bottom='';p.style.left=Math.max(6,Math.min(f.clientWidth-p.offsetWidth-6,b.offsetLeft-p.offsetWidth/2))+'px';p.style.top=(b.offsetTop<f.clientHeight*.62?f.clientHeight-p.offsetHeight-6:40)+'px'}
/* What can be answered about it, [value, title, note]. The border between "the screen" and "not good"
   is three pixels, 0.38 mm. */
const DQ={thin:[['ok','All there','even the thinnest'],['lim','Only the thinnest missing','up to 0.26 mm: that is the screen'],['broken','Thicker ones missing or bent','0.38 mm and up']],
 win:[['open','All open','even the smallest'],['lim','Only the smallest closed','up to 0.26 mm: that is the screen'],['clog','Wider ones closed','0.38 mm and up']],
 feel:[['firm','Firm enough','a little soft, but it holds its shape'],['soft','Too soft','bends when you take it off, an edge dents under a fingernail']]};
const dq=q=>`<div class="opts ${DQ[q].length>2?'o3':''}">${DQ[q].map(o=>opt(q,...o)).join('')}</div>`;
/* The Screen edges part: tap a place to say how it is there. */
const NOEDGE='0'.repeat(EDGE.length),EDGE_IS=[['✓','whole'],['~','small flaw'],['✕','missing or ragged']];
const STRAIN='<div class="wn"><b>Strain the resin before the next print.</b> Pieces that did not hold on may still be in the vat.</div>';
const edgeFig=e=>`<div class="dfg eg"><div class="egi"><img src="${IMG.edges}" alt="The part, THIS SIDE UP">${EDGE.map(([n,x,y],i)=>`<button class="pt" data-ep="${i}" data-s="${e[i]}" style="left:${x}%;top:${y}%" aria-label="${n}: ${EDGE_IS[e[i]][1]}"><i>${EDGE_IS[e[i]][0]}</i></button>`).join('')}</div></div><p class="lg">${EDGE_IS.map(([c,t])=>`<span><b>${c}</b> ${t}</span>`).join('')}</p>`;
const edgeTx=e=>edgeBad(e)?[['2','missing'],['1','small flaws']].filter(([v])=>edgeAt(e,v)).map(([v,t])=>t+': '+edgeAt(e,v)).join('; '):'whole all around';
const art=id=>`<img src="${IMG[val(T[id].img)]}" alt="${T[id].n}">`;
/* ---- weighing the vat ----
   S.wb: the vat as it stands now, {g, k: the last print then, full: filled to the line}; worth
   nothing once anything else has been printed. */
let notFull=false;                // "Not filled to the line?": the density is the saved one
const printKey=()=>{const l=(B.status()||{}).lastPrint;return l?l.name+'@'+l.at:''};
const heldG=()=>S.wb&&S.wb.k===printKey()&&!S.wb.full===notFull?S.wb.g:'';
const before=()=>{const g=heldG();return nf(g)>VAT.g&&(notFull?densOk():lineOk(g))?g:''};
const dTx=d=>'Density of this resin: '+d.toFixed(2)+' g/ml, ',badTare=()=>'<span class="bad">An empty vat weighs '+VAT.g+' g. Check the number.</span>';
const heldTx=()=>{const g=heldG();if(notFull)return g&&!(nf(g)>VAT.g)?badTare():S.dens||S.own.density?dTx(nf(dens()))+'saved before.':'No density is saved for this resin, the usual '+nf(dens()).toFixed(2)+' g/ml is used.';
 return!g?'The wizard works out the density from your weight.':lineOk(g)?dTx(lineDens(g))+'calculated from your weight.':badTare()};
const heldMl=()=>!notFull?full15()+' ml':nf(heldG())>VAT.g?f1((nf(heldG())-VAT.g)/nf(dens()))+' ml':'-';
const leftTx=c=>{const a=nf(c.w.a);return a>VAT.g&&a<nf(c.w.b)?'= '+f1((a-VAT.g)/nf(dens()))+' ml left':''};
const usedTx=c=>{const w=c.w,b=nf(w.b),a=nf(w.a),u=usedMl(c);if(!a)return'';if(a>=b)return'<p class="bad">The vat cannot weigh more than before. If you added resin, leave this empty.</p>';
 return`<table><tr><td>Used, by weight</td><td>${f1(b-a)} g</td></tr><tr><td>Density</td><td>${nf(dens()).toFixed(2)} g/ml</td></tr><tr><td>Really used</td><td>${u.toFixed(2)} ml</td></tr><tr><td>Printer calculated</td><td>${w.raw===-1?'reading...':w.raw>0?w.raw.toFixed(2)+' ml':'not known'}</td></tr></table>`
  +(w.raw===-1?'':!(w.raw>0)?'<p class="mut">The printer did not keep its count of this print, so the weight cannot be used.</p>':farOff(u,w.raw)?'<p class="bad">Too far apart, check the weights.</p>':'')};
const full15=()=>f1(VAT.ml).replace('.0','');
const weighBefore=()=>{if(!weighs(S.step))return'';const ml=full15();return`<div class="wg">${qh(`<h3>${notFull?'1. Weigh the vat':'1. Fill the vat to the '+ml+' ml line and weigh it'} <span class="mut sm">optional</span></h3>`,'weigh')}<p class="sm mut">Weigh the vat with resin, without the plate.</p><div class="f"><div class="sm mut">Resin in the vat<div class="big" id="wm">${heldMl()}</div></div><label>${notFull?'Vat':'Full vat'} weighs, g<input data-w="now" inputmode="decimal" maxlength="8" value="${esc(heldG())}" placeholder="e.g. 73.4"></label></div><p class="sm mut"><span id="wo">${heldTx()}</span> <button class="ln" data-go="notfull">${notFull?'Filled to the line?':'Not filled to the line?'}</button></p></div><h3>2. Print</h3>`};
const weighAfter=()=>!S.cur||!S.cur.w?'':`<div class="wg">${qh('<h3>Weigh the vat again <span class="mut sm">optional</span></h3>','weigh')}<p class="sm mut">Let the plate drip and weigh the vat without it, before you add resin. If you added some, leave this empty.</p><div class="f"><label>Vat after, g<input data-w="a" inputmode="decimal" maxlength="8" value="${esc(S.cur.w.a)}" placeholder="e.g. ${f1(nf(S.cur.w.b)-2.7)}"></label><div class="big left" id="wl">${leftTx(S.cur)}</div></div><p class="sm mut">Before the print: ${esc(S.cur.w.b)} g = ${f1((nf(S.cur.w.b)-VAT.g)/nf(dens()))} ml.</p><div class="sm" id="wo">${usedTx(S.cur)}</div></div>`;
function weighIn(k,v){v=v.replace(/[^\d.,]/g,'').slice(0,8);
 if(k==='now'){S.wb=v?{g:v,k:printKey(),...(notFull?{}:{full:1})}:null;$('#wm').textContent=heldMl();$('#wo').innerHTML=heldTx()}
 else{S.cur.w.a=v;S.wb=v?{g:v,k:printKey()}:null;$('#wl').textContent=leftTx(S.cur);$('#wo').innerHTML=usedTx(S.cur)}
 save()}
/* What the weighings say, for the verdict. */
const useTx=()=>{const c=calib(),l=weighed();if(!c)return'<p class="mut">Nothing was weighed. The printer counts the bare volume of the model, the real use is higher.</p>';
 return`<table>${l.map(x=>`<tr><td>${T[x.id].n}</td><td>${x.used.toFixed(2)} ml, the printer counted ${x.raw.toFixed(2)} ml</td></tr>`).join('')}</table><p>${c.n===2?`A print the printer counts as 5.0 ml will now show <b>${f1(5*c.k+c.f)} ml</b>.`:c.n===1?'One print weighed, '+(keepsOld(c)?'so the correction this resin already has stays.':'so this is a rough number.')+' Weigh the other one too to make it exact.':'The two weighings do not fit together, so '+(keepsOld(c)?'the correction this resin already has stays':'only the first one is used')+'. Weigh one of them again.'}</p><p class="sm mut">Lattice parts hold resin inside and take more than this.</p>`};
const greyTx=()=>{const m=measured().grey_threshold,v=props().grey_threshold===undefined?REST_OF.grey_threshold:props().grey_threshold;return v+(m===undefined?(v===REST_OF.grey_threshold?', recommended':'')+', not tested':m===255?', no grey pixels':'')};
const waitTx=()=>(props().pre_exposure_wait||0)+' s'+(S.thick&&measured().pre_exposure_wait===undefined?', not tested':'');
const densTx=()=>S.dens||S.own.density?props().density.toFixed(2)+' g/ml':weighed().length?nf(dens()).toFixed(2)+' g/ml, usual value':'not entered';
const useRow=()=>{const p=props();return p.cal_factor===undefined||p.cal_factor===1&&!p.cal_fixed_ml?'not measured':'× '+p.cal_factor.toFixed(2)+(p.cal_fixed_ml>.004?' + '+p.cal_fixed_ml.toFixed(2)+' ml per print':'')};
let noGrey=false;                 // the box on the grey screen: the label forbids grey pixels
const opt=(q,v,t,s,p)=>`<button class="opt" data-q="${q}" data-v="${v}" aria-pressed="${S.cur.a[q]===v}">${p||''}<span>${t}</span>${s?`<small>${s}</small>`:''}</button>`;
const out=(id,a)=>{try{return esc(T[id].out(a)||'')}catch(e){return''}};
const res=id=>{const r=S.res[id];if(!r||r.st!=='done')return'';
 if(id==='strip')return 'strip no. '+esc(r.a.bar)+', cubes start at '+f1(S.start)+' s';
 if(id==='base')return'found '+r.base+' s';
 if(id==='time'){const n=S.prints.filter(p=>p.model==='cube').length;return (n+(n===1?' cube':' cubes')+', found ')+f1(r.t)+' s'}
 if(id==='edges'||id==='town'){const p=S.prints.filter(p=>p.model===id&&p.a.stick==='yes'&&f1(p.t)===f1(r.t)).at(-1);return f1(r.t)+' s'+(p?', '+said(p.a):'')}if(id==='steps'&&S.clr.length>1)return S.clr.map(p=>f1(p.t)+' s: '+out(id,p.a)).join('<br>');return out(id,r.a)};
const said=a=>a.stick==='no'?'came off':a.e?edgeTx(a.e):Object.entries(a).filter(([k])=>TXT[k]).map(([k,v])=>TXT[k][v]||'').join(', ');
const saidRest=a=>esc(a.s)+' s: '+(a.w==='same'?'sides smooth':'waves on the sides');
const saidBase=a=>{a=baseNorm(a);return a.fell==='yes'?'fell off':a.nine==='easy'&&a.six==='push'?'the 9 mm pad went easily: check the plate':a.six==='easy'&&a.nine==='easy'?'both went easily':a.six==='easy'?'the 6 mm pad went easily':a.six==='soft'&&a.nine!=='easy'?'held, but weaker than before':'held tight'};
const howl=id=>{const h=val(T[id].how);return h?`<h3>What to do</h3><ol class="how">${h.map(x=>`<li>${x}</li>`).join('')}</ol>`:''};
const timed=()=>['base','rest','time','edges','town'].includes(S.step),tries=()=>S.step==='base'?S.bases:S.step==='rest'?S.rests:S.prints;
const photos=()=>`<h3>Photos</h3><p class="sm mut">On a phone you can take one right away. Photos are shrunk and stay with this test.</p><label class="btn sec file">Add a photo<input id="ph" type="file" accept="image/*" multiple></label><div class="ph">${S.cur.ph.map((p,k)=>`<figure>${photo(p)}${p.kb} KB <button data-del="${k}">Remove</button></figure>`).join('')}</div><h3>Note</h3><textarea id="nt" rows="2" maxlength="2000" aria-label="Note" placeholder="Optional">${esc(S.cur.note)}</textarea>`;
/* Which try of a timed test this is. */
const tryTx=()=>S.step==='base'?', '+S.cur.base+' s':S.step==='rest'?', '+esc(S.cur.a.s)+' s':T[S.step].model?', '+f1(S.cur.t)+' s':'';
const lf=()=>T[S.step].f.filter(f=>!(f.hide&&f.hide()));
const full=()=>{const a=S.cur.a;if(S.step==='strip')return!!a.bar;if(S.step==='rest')return!!a.w;if(S.step==='grey')return!!(a.g&&a.m);if(S.step==='base')return a.fell==='yes'||!!(a.fell&&a.six&&a.nine);if(S.step==='time')return a.stick==='no'||!!(a.stick&&a.inside&&a.bottom);if(S.step==='edges')return!!a.stick;if(S.step==='town')return a.stick==='no'||!!(a.stick&&a.thin&&a.win&&a.feel);return lf().every(f=>a[f.k])};
const b=(go,t,sec,dis)=>`<button class="${sec?'sec':''}" data-go="${go}" ${dis?'disabled':''}>${t}</button>`;
/* The "?" that opens a section of the guide: always the last column, at the right edge. */
const q=id=>`<button class="q" data-help="${id}" aria-label="Help: ${guideOf(id).n}" title="Why and how"><i>?</i></button>`;
const qh=(h,id)=>`<div class="qh"><div>${h}</div>${q(id)}</div>`;

/* The way back, and in which of its three parts a test is. */
const PARTS=['Print it','Printing','Look and answer'];
const back=(go,t)=>`<nav class="cr" aria-label="Back"><button data-go="${go}">‹ ${t}</button></nav>`;
const crumbs=t=>labs()?t?back('all',esc(nm(S))):back('home','Resin labs'):`<nav class="cr" aria-label="Where you are"><button data-go="home">${inPage()?'Resins':'My resin tests'}</button><span>›</span>${t?`<button data-go="all">${esc(nm(S))}</button><span>›</span><b>${t}</b>`:`<b>${esc(nm(S))}</b>`}</nav>`;
const doneOf=()=>{const k=route();return k.filter(id=>st(id)==='done').length+' of '+k.length+' tests done'};
const wiz=(ph,h)=>crumbs(T[S.step].n)+qh(`<h2>${h||T[S.step].n}</h2><p class="mut sm">${T[S.step].d} · ${doneOf()}</p>`,S.step)+`<ol class="pr">${PARTS.map((t,i)=>`<li class="${i<ph?'ok':i===ph?'on':''}">${i<ph?'✓':i+1+'.'} ${t}</li>`).join('')}</ol>`;
/* What keeps this test from printing now; a change of it redraws the screen (tick). */
const other=()=>Object.values(RECS).find(x=>x!==S&&x.run&&!x.run.ended);
const heldKey=()=>{const s=B.status()||{},o=other();return(s.dryRun?'d':'')+(o?o.id:s.busy?'b':'')};
let heldSaid='';
const held=()=>{const s=B.status()||{},o=other();heldSaid=heldKey();
 return(o?`<div class="wn">The ${esc(nm(o))} test is printing. This one can print when it is done.</div>`:s.busy?'<div class="wn">The printer is busy. This test can print when it is free.</div>':'')
  +(s.dryRun?`<div class="wn">Dry run is on: the light stays off, so nothing would harden. <button class="ln" data-go="dryoff">Turn off dry run</button></div>`:'')
  +(inVat(S)||!sel()?'':`<div class="wn">${vatName()?`In the vat now: <b>${esc(vatName())}</b>. `:''}Pour in ${esc(nm(S))} first.</div>`)};
/* Photos of every print of one test. */
const shots=id=>(id==='base'?S.bases:id==='rest'?S.rests:T[id].model?S.prints.filter(p=>p.model===T[id].model):id==='mini'?S.figs:id==='steps'?S.clr:[S.res[id]]).flatMap(p=>p&&p.ph||[]);

let view='';                      // 'path' or 'resin': the tests or the name of the open resin, whatever screen it stopped at
function draw(){if(!S)view='';else if(!V[S.scr])S.scr='path';$('#main').innerHTML=V[!S?'home':view||S.scr]();$('#sync').textContent=syncText();for(const i of root.querySelectorAll('input[type=file]'))i.onchange=picked;fillPhotos()}
const IMPORT='<label class="btn sec file">Import a copy<input id="imp" type="file" accept=".json,application/json"></label>';
const V={
 home:()=>{if(labs())return`<p class="mut">Pick a test in Resin labs.</p><div class="row">${b('home','Resin labs')}</div>`;if(inPage())return`<p class="mut">Pick a resin to test on the Resins page.</p><div class="row">${b('home','Resins')}</div>`;
  const rows=Object.values(RECS).sort((x,y)=>y.upd-x.upd),s=B.status();
  if(!rows.length&&!cardRead)return`<h2>My resin tests</h2><p class="mut">${s&&s.busy?'The printer is printing, so your tests cannot be read from it now. They will show here when it is free.':'Reading your tests from the printer...'}</p>`;
  const body=rows.map(d=>{const p=runOf(d);return`<div class="ts"><div class="tx"><b>${esc(nm(d))}</b><small>${d.found?f1(d.found)+' s · ':''}${p.done} of ${p.total} tests done, ${esc(p.text)}</small></div><button class="${p.on||p.ph!=='ready'?'':'sec'}" data-resin="${d.id}">${p.ph==='ready'&&!p.on?'Start':p.action}</button><button class="sec x" data-rm="${d.id}" title="Delete this resin" aria-label="Delete ${esc(nm(d))}">✕</button></div>`}).join('');
  return`${guideInvite()}<h2>My resin tests</h2><p class="mut">${rows.length?'Pick a resin. The wizard goes on from where you stopped.':'The wizard finds the exposure time of your resin, shows what it can and cannot do, and turns the result into a profile. It starts with a one-minute strip test; every test print needs your OK.'}</p>${body}<div class="row">${b('fresh','New resin')}${b('pick','Pick a resin',1)}${IMPORT}</div>`},
 resin:()=>crumbs()+`<h2>${isNew()?'Test a new resin':esc(nm(S))}</h2>${S.known?`<p class="mut">Known so far: ${S.lh.toFixed(2)} mm layers, ${f1(S.known)} s per layer, first layers ${S.base} s × ${S.bl}. The first cube prints with this time, so the strips and the first layers test are optional. The profile on the printer stays as it is until you save a new one.</p>`:''}<div class="f"><label>Name<input id="nm" maxlength="40" value="${esc(S.name)}" placeholder="e.g. Resione G217"></label></div><div id="lk">${isNew()?alikeTx():''}</div>${S.lh===.05?'<p class="sm mut">The tests print with 0.05 mm layers. The time for 0.10 mm is worked out from them at the end.</p>':''}
  <h3>Resin type</h3><p class="sm mut">It decides which tests the wizard suggests.</p><div class="opts">${Object.entries(TYPES).map(([k,t])=>`<button class="opt" data-type="${k}" aria-pressed="${S.type===k}"><span>${t.n}</span><small>${t.d}<br>${t.s}</small></button>`).join('')}</div>
  <label class="ck"><input type="checkbox" id="cl" ${S.clear?'checked':''}><span>Clear <span class="sm mut">transparent: light goes deeper, may turn yellow</span></span></label>
  <label class="ck"><input type="checkbox" id="ww" ${S.ww?'checked':''}>Water-washable</label>
  <label class="ck"><input type="checkbox" id="th" ${S.thick?'checked':''}><span>Thick resin <span class="sm mut">over 800 mPa·s, or pours like honey</span></span></label>
  <details><summary>Starting numbers</summary><div class="f"><label>Strip centre, s<input id="ce" inputmode="decimal" value="${f1(S.center)}"></label><label>First layers, s<input id="bs" inputmode="numeric" value="${S.base}"></label><label>Number of first layers<input id="bl" inputmode="numeric" value="${S.bl}"></label></div></details>
  <div class="row">${b('begin',isNew()?'Start the test':'Save')}${b(isNew()||S===draft?'home':'all','Cancel',1)}${isNew()&&(inPage()||labs())?IMPORT:''}</div>`,
 path:()=>{const k=route(),got=k.filter(id=>st(id)==='done').length;return crumbs()+`<h2>${esc(nm(S))}</h2><p class="mut">${kindTx(S)}. ${doneOf()}${S.found?', time '+f1(S.found)+' s':''}.</p><div class="bar"><i style="width:${got/k.length*100}%"></i></div>${testList()}`},
 next:()=>{const id=S.step,n=nextUp(),w=n&&st(n)==='wait';return crumbs(T[id].n)+`<h2><span class="ok">✓</span> ${isAre(id)} done</h2><p class="mut sm">${doneOf()}</p>${res(id)?`<p>${res(id)[0].toUpperCase()+res(id).slice(1)}.</p>`:''}<p>${!n?'That was the last one.':w?`<b>${T[n].n}</b> waits for your answers.`:`Next: <b>${T[n].n}</b>. ${T[n].d}.`}</p><div class="row">${n?b('on',w?'Answer':'Go on'):b('done','See the result')}${b('all','All tests',1)}</div>`},
 print:()=>{const s=T[S.step],isDet=()=>['town','tall'].includes(S.step),m=S.step==='mini',g=m&&suggest(),strip=S.step==='strip';if(m&&!S.fig)S.fig=g.k;const base=S.step==='base',grey=S.step==='grey',rest=S.step==='rest',edge=S.step==='edges',zip=!strip&&!!modelOf(modelKey()).zip&&!cardModel(modelKey()),ready=strip||zip||!!cardModel(modelKey()),stop=held(),flat=m||isDet(),chg=' · <button class="lnk" data-go="manual">Change</button>';return`${wiz(0)}${stop}<p>${s.q}</p>${m?`<h3>Which one do we print?</h3><p class="sm mut">The wizard suggests: ${FIG[g.k].n}. ${g.w}</p><div class="opts">${Object.entries(FIG).map(([k,x])=>`<button class="opt" data-fig="${k}" aria-pressed="${S.fig===k}">${pic(x.img)}<span>${x.n}</span><small>${x.lv}. ${x.d}<br>Model by ${x.by}</small></button>`).join('')}</div>${credit(FIG[S.fig])}`:''}<div class="mod${flat?' flat':''}">${flat?'':art(S.step)}<div>${strip?`<div class="big">${f1(S.center*RULES.bars[0])} - ${f1(S.center*RULES.bars[7])} s</div><p class="mut">8 strips, each one longer</p>`:base?`<div class="big">${S.base} s</div><p class="mut">first ${S.bl} layers${chg}</p><p class="sm">${S.lh.toFixed(2)} mm layers, the rest at ${f1(S.t)} s</p>`:rest?`<div class="big">${S.wait} s</div><p class="mut">wait before each layer</p><p class="sm">${f1(S.t)} s per layer, first ${S.bl} at ${S.base} s</p>`:grey?`<div class="big">16 shades</div><p class="mut">from white to almost black</p><p class="sm">${f1(S.t)} s per layer, first ${S.bl} at ${S.base} s</p>`:`<div class="big">${f1(S.t)} s</div><p class="mut">per layer${S.step==='town'?'':chg}</p><p class="sm">${setup().lh.toFixed(2)+' mm layers, first '+setup().bl+' at '+S.base+' s'+(setup().own.pre_exposure_wait?', wait '+setup().own.pre_exposure_wait+' s':'')+(flat?' · '+s.time:'')}</p>`}${flat?'':`<p class="sm">${S.step==='time'?'About 2 h':s.time[0].toUpperCase()+s.time.slice(1)}</p>`}</div></div>${grey?`<label class="ck gap"><input type="checkbox" id="ng" ${noGrey?'checked':''}>The label says to print without grey pixels (anti-aliasing)</label>${noGrey?'<p class="sm mut">Then there is nothing to test: the printer will drop every grey pixel.</p>':''}`:''}${isDet()?detFig(1):''}${howl(S.step)}${strip||grey&&noGrey?'':model()}${timed()?line():''}${weighBefore()}${edge?`<div class="wn"><b>Fill the vat to the ${full15()} ml line.</b> The part covers the whole screen: with little resin the corners come out bad for another reason.</div>`:''}${labs()&&!(grey&&noGrey)?`<p>Is ${esc(nm(S))} in the vat${strip?' and the plate off':', stirred, with no cured bits in it, and the plate clean'}?</p>`:''}<div class="row">${grey&&noGrey?b('nogrey','Skip the test'):b('ask',edge?'The vat is full, print':labs()?'Yes, start '+s.n:inVat(S)?strip?'Run this test':'Print this test':strip?'It is in the vat, run':'It is in the vat, print',0,!ready||!!heldKey())}${weighs(S.step)?b('plain','Skip the weighing',1,!ready||!!heldKey()):''}</div><p class="bk"><button class="lnk" data-go="all">‹ All tests of this resin</button></p>`},
 run:()=>S.step==='strip'?`${wiz(1)}<p>This one runs on the printer itself.</p><ol class="how"><li>The plate is off, resin is in the vat</li><li>On the printer screen: <b>System</b>, <b>Advanced</b>, group <b>Resin</b>, <b>Exposure test</b></li><li>It shows <b>8 bars: ${(S.center*.4).toFixed(1)}-${(S.center*1.6).toFixed(1)}s</b>. Press <b>Start</b> and wait about a minute</li><li>At the end press <b>Skip</b>, not Pick: the wizard keeps the result itself</li><li>${T.strip.how[2]}</li></ol><div class="row">${b('stripdone','Done, I have the strips')}${b('stripoff','Cancel the test',1)}</div>`
  :labs()?`${crumbs(T[S.step].n)}<h2>${isAre(S.step)} printing</h2><div class="bar"><i id="pb"></i></div><p id="pt" class="mut">&nbsp;</p><div class="row">${b('dash','Go to the dashboard')}</div>`
  :`${wiz(1,T[S.step].n+tryTx())}<div class="bar"><i id="pb"></i></div><p id="pt" class="mut">&nbsp;</p><p class="sm mut">Pause and Stop are on the dashboard, as with any print. You can close this page, the test waits for you here. Do come back before your next print - only then does the printer get your own resin profile back.</p><div class="row">${b('dash','Go to the dashboard')}${b('all','All tests',1)}</div>`,
 ended:()=>{const how=S.run&&S.run.ended;return`${wiz(1,T[S.step].n+tryTx())}<h3>${({stopped:'The print was stopped',power:'The power went out during the print',resin:'The printer ran out of resin',error:'The printer reported an error'})[how]||'How did the print end?'}</h3><p>${how==='unknown'?'The printer has no record of it. If the part is whole, judge it.':'If the part is whole enough, it can still be judged.'}</p><div class="row">${b('reprint','Print again')}${b('toeval','Judge anyway',1)}${b('all','All tests',1)}</div>`},
 printed:()=>`${wiz(2)}${weighAfter()}${howl(S.step)}<p class="mut">It can be judged in a day. Another test can print meanwhile.</p><div class="row">${b('wait','I will judge it later')}${b('toeval','Judge now',1)}</div>`,
 eval:()=>{const id=S.step,a=S.cur.a;let h=wiz(2,T[id].n+tryTx());
  if(id==='strip')h+=`<h3>Which strip is the first one that is whole and clean?</h3><p class="sm mut">Count the holes. Shorter ones come out crooked or patchy.</p><div class="opts o4">${RULES.bars.map((m,i)=>opt('bar',String(i+1),'No. '+(i+1),f1(S.center*m)+' s')).join('')}</div>`;
  else if(id==='base'){const up=baseAbove(S.bases,S.cur.base),how=q=>`<div class="opts">${opt(q,'push','It needed a push','then it snapped off')}${q==='six'&&up?opt(q,'soft','Needed a push, but less than at '+up+' s','it holds, but weaker than the last time'):''}${opt(q,'easy','With almost no push','it hardly held')}</div>`;h+=`<h3>1. Did a pad fall off during the print?</h3><div class="opts">${opt('fell','no','No','both are on the plate')}${opt('fell','yes','Yes','one or both fell')}</div>`+(a.fell==='yes'?'':`<h3>2. Push the 6 mm handle sideways, at the top, with one finger. How did it come off?</h3><p class="sm mut">A pad that holds needs a push, then snaps off. One that goes with almost no push holds too weakly.</p>${how('six')}<h3>3. Now the 9 mm one. How did it come off?</h3>${how('nine')}`)}
  else if(id==='rest')h+=`<div class="mod">${art(id)}</div><h3>${a.s==='1'?'Are the waves gone with the 1 s wait?':'Are there waves or steps along the sides?'}</h3><p class="sm mut">Hold the pieces against a light and look along the straight sides and the S-shaped cut, or run a fingernail up them. Skip the lowest millimetre. Fine upright lines on the curves are screen pixels, they do not count.</p><div class="opts">${opt('w','same',a.s==='1'?'Yes, smooth now':'No, smooth','')}${opt('w','rough',a.s==='1'?'No, still there':'Yes','horizontal waves or steps')}</div>`;
  else if(id==='grey'){const nr=q=>`<div class="opts n16">${Array.from({length:16},(_,i)=>opt(q,String(i+1),i+1)).join('')}</div>`;
   h+=`<p class="sm mut">Count from the end with two marks.</p>${greySvg(+a.g,+a.m)}<h3>1. Top row: how many columns grew?</h3>${nr('g')}<h3>2. Bottom row: how many bars are full width?</h3><p class="sm mut">A full bar is 2 mm wide. Where the grey edge did not cure, only a 1 mm core is left.</p>${nr('m')}${a.g&&a.m?`<p>Grey threshold: <b>${greyOf(+a.m)}</b>. The printer will not draw darker pixels, this resin does not cure from them.${a.g!==a.m?' The rows differ, so the bottom one decides: it is closer to the edge of a real model.':''}</p>`:''}`}
  else if(timed()){h+=`<p class="mut">${id==='edges'?'Hold the part so that you can read THIS SIDE UP. Judge it washed and dry.':'Judge it washed and dry, before curing.'}</p><h3>1. Did it stay on the plate?</h3><div class="opts">${opt('stick','yes','Yes','printed to the end')}${opt('stick','no','No','came off or never stuck')}</div>`+(a.stick==='no'?'':id==='edges'?`<h3>2. Is the frame whole all around?</h3><p class="sm mut">Tap a place to change it. Everything starts as whole.</p>${edgeFig(a.e||NOEDGE)}${edgeBad(a.e)?STRAIN:''}`:id==='time'?`<h3>2. Look right through the cube. Are the channels open?</h3><div class="opts">${opt('inside','open','Open','holes visible almost everywhere',pic('c56'))}${opt('inside','part','Partly','some holes filled in',pic('c77'))}${opt('inside','clog','Filled in','only a corner is open, or nothing',pic('c98'))}</div><h3>3. Look from the side at the half that had supports</h3><div class="opts">${opt('bottom','flat','Flat','edges and middle the same',cubeSvg(0))}${opt('bottom','bow','Bent','edges curled up, middle bulging',cubeSvg(1))}</div>`:`${a.mdl?'':detFig(0)}<h3>2. Thin parts ${a.mdl?'':detIn('a')}</h3><p class="sm mut">${a.mdl?'The posts, spokes and frames of your model.':'Ridges, posts, the cross, the mast, dots and lattice bars.'} Every row ends thinner than the screen can print, so a missing thin end is normal.</p>${dq('thin')}<h3>3. Openings ${a.mdl?'':detIn('b')}</h3><p class="sm mut">${a.mdl?'The windows, slots and holes of your model.':'Checkerboard, slots, low openings, narrow gaps and the lattice.'}</p>${dq('win')}<h3>4. How does it feel, before curing?</h3>${dq('feel')}`)}
  else h+=`<div class="mod"><img src="${IMG[id==='mini'?FIG[a.fig].img:T[id].img]}" alt="${T[id].n}"></div>`+lf().map((f,i)=>`<h3>${i+1}. ${val(f.t)}</h3>`+(f.num?`<input class="nr" data-num="${f.k}" aria-label="${val(f.t)}" inputmode="numeric" maxlength="3" placeholder="${f.ph}" value="${esc(a[f.k]||'')}">`:`<div class="opts o4">${f.o.map(o=>opt(f.k,...o)).join('')}</div>`)).join('');
  return h+weighAfter()+photos()+`${id==='base'?'<p class="sm mut">Next saves the answers. You choose the time on the next screen.</p>':''}<div class="row"><button id="evb" data-go="eval" ${full()?'':'disabled'}>Next</button>${b('evlater','Judge later',1)}${id==='strip'?'':b('reprint',id==='grey'?'Nothing grew, print again':'Print it again',1)}</div>`},
 advice:()=>{const a=advice(),base=S.step==='base',btn=(g,k)=>`<button class="${g.sec?'sec':''}" data-adv="${k}">${g.l}</button>`;return`${wiz(3)}<h3 class="ad">${a.h}</h3><p>${a.why}</p>${base&&a.go[0].end?'<p class="mut">All further tests print with '+(a.go[1]&&a.go[1].end?'the time you choose':'this time')+'.</p>':''}${a.seen?`<ul class="lat">${a.seen.map(([n,t,ok])=>`<li>${n}: <b${ok?' class="ok"':''}>${t}</b></li>`).join('')}</ul>`:''}${a.list?`<h3>What to expect</h3><ul class="lat">${a.list.map(x=>`<li>${x}</li>`).join('')}</ul>`:''}${line()}${a.strain?STRAIN:''}<div class="row">${a.go.map(btn).join('')}${base||['rest','town'].includes(S.step)?'':b('manual','Enter my own time',1)}${b('back','Fix the answers',1)}</div>`},
 done:()=>{const k=route().filter(id=>st(id)==='done'),no=route().filter(id=>st(id)!=='done'),v=verd(),c=cover();return`${crumbs('Result')}<h2 class="vd">${v.h}</h2><p class="mut sm">${doneOf()}</p>${labs()?nowTx():''}<div class="mod">${c?photo(c):''}<div><div class="big">${S.found?f1(S.found)+' s':'-'}</div>${v.good.length?`<p><b class="ok">What is good</b><br>${v.good.join('<br>')}</p>`:''}${v.bad.length?`<p><b class="bad">What to keep in mind</b><br>${v.bad.join('<br>')}</p>`:''}</div></div>
  ${SET.owner?`<h3>Your decision</h3><div class="opts">${[['yes','Publish','ready for the resin page'],['more','Keep testing','left open'],['no','Do not publish','with the reason for the maker']].map(o=>`<button class="opt" data-dec="${o[0]}" aria-pressed="${S.dec===o[0]}"><span>${o[1]}</span><small>${o[2]}</small></button>`).join('')}</div>`:''}<h3>Profile</h3><table><tr><td>Layer height</td><td>${S.lh.toFixed(2)} mm</td></tr><tr><td>Layer time</td><td>${S.found?f1(S.found)+' s':'-'}</td></tr><tr><td>First layers</td><td>${S.base} s × ${S.bl}</td></tr><tr><td>Wait before light</td><td>${waitTx()}</td></tr><tr><td>Grey threshold</td><td>${greyTx()}</td></tr><tr><td>Density</td><td>${densTx()}</td></tr><tr><td>Resin use</td><td>${useRow()}</td></tr></table>${S.lh===.05&&S.found?`<p class="sm mut">For 0.10 mm layers: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl} - ${tallNote(tall())}.</p>`:''}
  <h3>Resin use</h3>${useTx()}<h3>What the tests showed</h3><table>${k.map(id=>`<tr><td>${T[id].n}</td><td>${res(id)}${shots(id).length?`<div class="ph">${shots(id).map(photo).join('')}</div>`:''}</td></tr>`).join('')}</table>${no.length?`<p class="mut">Not finished: ${no.map(id=>T[id].n).join(', ')}.</p>`:''}${S.later.length?`<p class="mut">Still to check: ${S.later.map(l=>day(l.d)+' - '+T[l.id].laterN).join('; ')}.</p>`:''}
  <div class="row">${labs()?'':b('save',S.saved?'Saved to the printer':'Save to the printer',0,S.saved||!S.found)}${b('zip','Download the package',1)}${b('all','All tests',1)}</div><p class="sm mut">In the package: the verdict, the profile, the answers of every test, notes and photos. To add this resin to the <a href="https://tinymakerwifi.com/resin/" target="_blank" rel="noopener">resin page</a>, send the package to support@tinymakerwifi.com.</p>`}};
/* What the resin has on the printer now, next to what the tests found. NOW: {id: the test, p: its
   profile, null = none, undefined = could not be read}. */
let NOW=null;
async function readNow(){const r=S;let p;try{p=r.from?(await onPrinter()).find(x=>x.name===r.from)||null:null}catch(e){}NOW={id:r.id,p};if(S===r&&S.scr==='done')draw()}
const ten=()=>!!$('#t10')&&$('#t10').checked;
function nowTx(){if(!NOW||NOW.id!==S.id){NOW={id:S.id};readNow()}const p=NOW.p,m=measured(),c=calib(),v=props(),d=f=>p?f():'-';
 const l=[['Exposure',d(()=>f1(p.regularExposure)+' s'),S.found?f1(S.found)+' s':'-'],['First layers',d(()=>+p.baseExposure+' s × '+ +p.baseLayers),S.base+' s × '+S.bl],
  ['Wait before exposure',d(()=>(+p.preExposureWait||0)+' s'),(v.pre_exposure_wait||0)+' s'],['Resin use',d(()=>p.calSamples>0?'weighed':'not weighed'),!c?'not weighed':c.n===2?'weighed, exact':'weighed once, rough']];
 if(m.density!==undefined)l.push(['Density',d(()=>(+p.density).toFixed(2)+' g/ml'),m.density.toFixed(2)+' g/ml']);
 if(m.grey_threshold!==undefined)l.push(['Grey threshold',d(()=>+p.greyThreshold),m.grey_threshold]);
 return`<table class="now"><tr><th></th><th>Now</th><th>Test result</th></tr>${l.map(x=>`<tr>${x.map(y=>`<td>${y}</td>`).join('')}</tr>`).join('')}</table>${S.found?S.lh===.05?`<label class="ck"><input type="checkbox" id="t10" ${tall().ok?'checked':''}><span>Also save it for 0.10 mm: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl} <span class="sm mut">${tallNote(tall())}</span></span></label>`:'':'<p class="mut">There is no time yet, so nothing can be saved.</p>'}
  <div class="row">${p?b('update','Update my resin',0,!S.found)+b('save','Save as new',1,!S.found):b('save','Save my resin',0,!S.found)}${b('keep',p?'Keep as is':'Not now',1)}</div>`}
const cover=()=>{const c=S.figs.filter(f=>f.a.ok==='yes'&&f.ph.length).at(-1)||S.prints.filter(p=>p.ph.length&&S.found&&Math.abs(p.t-S.found)<.05).at(-1);return c?c.ph[0]:null};

/* CC BY asks for the author, the source, the licence and a word about the change. */
const credit=f=>`<p class="sm mut">${link(f.url,f.n)} by ${f.by}${f.cc?', '+link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')+', resized':''}</p>`;
/* Where the model for this test comes from: already on the card, sliced here, or the user's file. */
function model(){const key=modelKey(),m=modelOf(key),on=cardModel(key),l=cards(),pick=`<select id="cm" aria-label="Model on the card"><option value="">Choose a model on the printer</option>${l.map(n=>`<option value="${esc(n)}" ${n===on?'selected':''}>${esc(n)}</option>`).join('')}</select>`,or=l.length?`<span class="sm mut">or</span>${pick}`:'';
 const how=m.alt?S.clear?' It is printed lifted on supports: in a clear resin the long light of the first layers reaches the details above.':' It is printed flat on the plate, with no supports.':'',alt=m.alt?`<p class="sm alt"><b>Prefer AmeraLabs Town?</b> ${link(m.alt,'Download it from AmeraLabs')}, slice it in the dashboard slicer, lifted, with supports, and choose it in the list here. The wizard asks the same questions.</p>`:'';
 const body=on?`<p><span class="ok">✓</span> <b>${esc(on)}</b> is on the printer</p>${m.zip?'':`<details><summary>Use another model</summary>${pick}<div class="row">${b('slice',m.file?'Slice it again':'Open the slicer',1)}</div>${alt}</details>`}`
  :m.zip?'<p class="sm mut">It is not on the printer yet. This one comes ready, no slicing needed.</p>'
  :m.file?`<p class="sm mut">It is not on the printer yet. The wizard opens it in the slicer with the right settings: you look at it and press Send to printer.${how}</p><div class="row pk">${b('slice','Slice the model')}${or}</div>${alt}`
  :`<p class="sm">This model belongs to ${m.by}, so it does not come with the wizard. ${m.url?`${link(m.url,'Get it from the author')}, then slice it here.`:'If you have the file, slice it here.'}${m.size?' '+('Scale it to '+m.size+' mm long to fit the plate.'):''}</p><div class="row pk">${b('slice','Open the slicer')}${or}</div>`;
 return`<div class="mbox"><h3>Model</h3>${body}</div>`}
function verd(){const g=[],w=[],d=id=>S.res[id]&&S.res[id].st==='done'&&S.res[id].a,ps=S.prints.filter(x=>x.model==='town'),now=x=>S.found&&f1(x.t)===f1(S.found),p=ps.filter(now).at(-1)||ps.at(-1),e=S.prints.filter(x=>x.model==='edges'&&x.a.stick==='yes'&&now(x)).at(-1);let x;const o=id=>out(id,x);
 if(p&&p.a.stick==='yes'){if(p.a.thin==='broken')w.push('Thin parts break');else if(p.a.win==='clog')w.push('Small openings fill in');else g.push('Thin parts and openings are fine');if(p.a.feel==='soft')w.push('Too soft before curing: large or tall parts may warp')}
 if(e)edgeBad(e.a.e)?w.push('Screen edges, '+edgeTx(e.a.e)):g.push('The edges of the screen print as well as the middle');
 if(x=d('fine'))(x.crack==='none'?g:w).push(o('fine'));if(x=d('det'))(x.gap==='no'||x.beam==='no'?w:g).push(o('det'));if(x=d('walls'))(x.wall==='no'?w:g).push(o('walls'));
 if(x=d('bend'))(x.mm==='no'||x.back==='no'?w:g).push(o('bend'));if(x=d('clip'))(+x.n>=10&&x.hold==='yes'?g:w).push(o('clip'));if(x=d('pull'))(x.r==='ok'?g:w).push(o('pull'));const c=S.clr.filter(p=>S.found&&Math.abs(p.t-S.found)<.05).at(-1)||S.clr.at(-1);if(c)(c.a.read==='no'||c.a.yellow!=='no'?w:g).push(out('steps',c.a));
 S.figs.forEach(f=>(f.a.ok==='yes'?g:w).push(out('mini',f.a)));
 return{good:g,bad:w,h:st('town')!=='done'?'No verdict yet: the needed tests are not finished':w.length?'The resin works, with limits':'The resin works'}}
const good=p=>p.a.stick==='yes'&&(p.model==='cube'?p.a.bottom==='flat'&&p.a.inside!=='clog':!edgeBad(p.a.e));
const advice=()=>S.step==='rest'?adviseRest(S.rests):S.step==='base'?adviseBase(S.bases):advise(S.prints,S.center);
function line(){
 if(S.step==='base')return S.bases.length<2?'':`<ol class="hist">${S.bases.map(p=>`<li><b>${p.base} s</b> - ${saidBase(p.a)}</li>`).join('')}</ol>`;
 if(S.step==='rest')return S.rests.length<2?'':`<ol class="hist">${S.rests.map(p=>`<li>${saidRest(p.a)}</li>`).join('')}</ol>`;
 if(S.step==='town')return'';const ps=S.prints.filter(p=>p.model!=='town');if(!ps.length)return'';const ts=ps.map(p=>p.t),lo=Math.max(0,Math.min(...ts)-1.5),hi=Math.max(...ts)+1.5,x=t=>30+(t-lo)/(hi-lo)*540,seen={},lab='Times tried';
 return`<h3>${lab}</h3><svg class="line" viewBox="0 0 600 96" role="img" aria-label="${lab}"><path d="M30 50H570" stroke="var(--line2)" stroke-width="2"/><text x="30" y="90" font-size="13" fill="var(--muted)">shorter</text><text x="570" y="90" font-size="13" text-anchor="end" fill="var(--muted)">longer</text>${ps.map(p=>{const k=f1(p.t),n=seen[k]=(seen[k]||0)+1,c=good(p)?'var(--ok)':'var(--bad)',X=x(p.t)+(n-1)*20;return(n===1?`<text x="${X}" y="30" font-size="15" font-weight="600" text-anchor="middle" fill="var(--text)">${k} s</text>`:'')+(p.model==='cube'?`<rect x="${X-7}" y="43" width="14" height="14" fill="${c}"/>`:`<path d="M${X} 40l10 10l-10 10l-10-10z" fill="${c}"/>`)}).join('')}</svg><p class="sm mut">Square - cube, diamond - screen edges. <span class="ok">Green</span> - good, <span class="bad">red</span> - not good yet.</p>`}

/* ---------- DIALOGS ---------- */
let answer=null;
/* While another part of the dashboard is shown a dialog would block it unseen: a note waits
   until the wizard is opened (show), a question counts as closed without an answer. */
let later='';
const seen=()=>$('#main').getClientRects().length>0;
const dlg=h=>{const d=$('#dlg');delete d.dataset.work;d.className='';d.innerHTML=h;if(!d.open)d.showModal()};
const close=v=>{const d=$('#dlg');if(d.open)d.close();delete d.dataset.sec;const a=answer;answer=null;if(a)a(v)};
/* ask(title, html, [[label, value], ...]) -> the value; null when closed without an answer */
const ask=(h,p,btns)=>new Promise(r=>{close();if(!seen())return r(null);dlg(`<h2>${h}</h2><p>${p}</p><div class="row">${btns.map((x,i)=>`<button class="${i?'sec':''}" data-ans="${i}">${x[0]}</button>`).join('')}</div>`);answer=i=>r(i===undefined?null:btns[i][1])});
const note=t=>{close();if(!seen()){later=t;return}dlg(`<p>${esc(t)}</p><div class="row"><button data-go="close">OK</button></div>`)};
const work=t=>{close();if(!seen())return;dlg(`<p class="mut">${esc(t)}</p><div class="bar busy"><i></i></div>`);$('#dlg').dataset.work='1'};
const done=()=>{const d=$('#dlg');if(d.dataset.work){delete d.dataset.work;if(d.open)d.close()}};

/* ---------- ACTIONS ---------- */
const num=(id,d,lim)=>{const v=parseFloat(String($(id).value).replace(',','.'));return v>0?clamp(v,lim):d};
const top=()=>B.scrollTop();
const go=s=>{view='';S.scr=s;save();draw();top()};
const open=id=>{hideBar(0);S.step=id;S.cur=null;S.run=null;if(id==='mini')S.fig=null;if(id==='rest')S.wait=0;noGrey=notFull=false;S.t=id==='base'||id==='rest'?S.found||S.start:id==='time'?(S.res.time&&S.res.time.t||S.start):id==='strip'?S.center:id==='tall'?tall().t:S.found;go('print')};
/* Another time for the resin: what was printed with the old one has to be looked at again. */
const retime=t=>{if(S.found&&f1(S.found)===f1(t))return;S.found=t;S.tall=null;S.sel.edges=true;delete S.res.edges;delete S.res.town;if(S.res.time&&S.res.time.st==='done')S.res.time.t=t};
const finish=(id,o)=>{S.res[id]={st:'done',...o};S.saved=false;if(S.state==='finished')setState(S,'started');const l=T[id].later&&T[id].later();if(l){S.later=S.later.filter(x=>x.id!==id);l.forEach(n=>S.later.push({id,d:new Date(Date.now()+n*864e5).toLocaleDateString('sv')}))}};
const readForm=()=>{S.name=$('#nm').value.trim().slice(0,40);S.center=r1(num('#ce',S.center,RULES.limits.time));S.base=Math.round(num('#bs',S.base,RULES.limits.base));S.bl=Math.round(num('#bl',S.bl,RULES.limits.layers))};
const GO={
 async begin(){readForm();if(!S.name){note('Give the resin a name first.');return}
  if(isNew()&&!KNOWN){const r=S;work('Checking the name...');await loadKnown();done();if(S!==r)return;if(alike(S.name).length)return}   // the first look at what is alike: Start pressed again goes on
  if(labs()&&S.scr==='resin'){const r=S;if(atLimit(r))return note(LIMIT_TX);const was=draft;draft=null;save();work('Preparing the printer...');
   try{await activate(r.id)}catch(e){draft=was;done();return note(e.message)}done();fresh=null;r.scr='path';if(S===r)GO.all();return}
  fresh=null;const first=S.scr==='resin';if(first)S.scr='path';save();first&&inPage()?onward():GO.all()},
 edit(){view='resin';draw();top()},done(){NOW=null;go('done')},on(){onward()},
 /* The tests of this resin. What is open stays open: its row there leads back to it. */
 all(){const n=$('#nt');if(n&&S.cur)S.cur.note=n.value;if(['eval','printed'].includes(S.scr)&&st(S.step)==='wait'){S.cur=null;S.scr='path'}if(S.scr==='resin')S.scr='path';save();
  if(inPage()){const id=S.id;S=null;draw();return B.openResins(id)}view='path';draw();top()},
 home(){const n=$('#nt');if(n&&S&&S.cur){S.cur.note=n.value;save()}if(S&&S===draft)dropDraft();else if(S&&S.scr==='resin'){readForm();if(blank(S))removeRec(S.id);else save()}S=null;draw();labs()?B.openLabs():inPage()?B.openResins():top()},
 async dryoff(){try{await(B.dryRunOff?B.dryRunOff():B.api('/api/config/dry-run?enabled=0',{method:'POST'}));await B.refreshStatus()}catch(e){note(e.message)}draw()},
 pick(){pickResin()},
 fresh(name){view='';S=fresh=NEW();if(labs())draft=S;S.name=String(name||'').slice(0,40);preset();KNOWN=null;loadKnown();draw();top();$('#nm').focus({preventScroll:true})},
 dash(){B.openView('home')},
 guide(){const at=$('#dlg').dataset.sec;close();openGuide(at)},guideoff(){closeGuide();top()},guideno(){localStorage.setItem('tmLabGuide','1');draw()},
 slice(){prepare(modelKey())},
 toeval(){S.run=null;go('eval')},
 async reprint(){const r=S,c=S.cur;if(c&&(c.ph.length||c.note)&&await ask('Print it again?','The photos and the note of this print will be deleted.',[['Print again',1],['Cancel',0]])!==1)return;
  if(c)c.ph.forEach(p=>dropPhoto(p.n));if(st(r.step)==='wait')delete r.res[r.step];r.run=null;r.cur=null;go('print')},
 wait(){S.res[S.step]={st:'wait',cur:S.cur};S.cur=null;S.scr='path';GO.all()},
 evlater(){S.cur.note=$('#nt').value;if(S.step==='strip'||timed())return GO.all();GO.wait()},
 notfull(){notFull=!notFull;draw()},plain(){GO.ask(true)},
 async ask(plain){const strip=S.step==='strip';if(!plain&&weighs(S.step)&&heldG()&&!before())return note('Check the weight, or skip the weighing.');
  const k=labs()||await ask(T[S.step].n+(strip?'':', '+(S.step==='base'?S.base:S.step==='rest'?S.wait:f1(S.t))+' s'),strip?'Is the plate off and the resin in the vat?':'Is the plate clean, the resin stirred, and no cured bits in the vat?'+'<br><span class="mut sm">'+'The printer will start printing '+esc(cardModel(modelKey())||modelOf(modelKey()).card)+'.</span>',[['Yes, start',1],['Cancel',0]]);if(k)strip?startStrip():startPrint(plain===true)},
 stripdone(){go('eval');restoreAt=0;restoreProfile()},
 stripoff(){S.cur=null;go('print');restoreAt=0;restoreProfile()},
 close(){close()},
 nogrey(){finish('grey',{t:S.t,base:S.base,model:'grey',a:{no:'yes'},ph:[],note:'',at:Date.now()});S.cur=null;go('next')},
 manual(){const base=S.step==='base';dlg(`<h2>Your own time</h2><label>${base?'First layers, s (5-60)':'Layer time, s (1-30)'}<input id="mt" inputmode="decimal" value="${base?S.base:f1(S.t||S.start)}"></label><div class="row">${b('mset','Use it')}${b('close','Cancel',1)}</div>`)},
 mset(){if(S.step==='base')S.base=Math.round(num('#mt',S.base,RULES.limits.base));else S.t=r1(num('#mt',S.t,RULES.limits.time));close();S.cur=null;go('print')},
 eval(){const c=S.cur,id=S.step;c.note=$('#nt').value.trim();
  if(timed()){if(id==='edges'&&c.a.stick==='yes'&&!c.a.e)c.a.e=NOEDGE;tries().push(c);S.cur=null;S.t=c.t;return go('advice')}
  finish(id,c);if(id==='tall')S.tall=c.a.v==='thin'?r1(clamp(c.t+S.center*RULES.step*RULES.tallStep*RULES.tall,RULES.limits.time)):c.t;if(id==='mini')S.figs.push(c);if(id==='steps')S.clr.push(c);S.cur=null;if(id==='strip')S.start=stripStart(S.center,+c.a.bar);go('next')},
 back(){S.cur=tries().pop();S.t=S.cur.t;if(S.step==='base')S.base=S.cur.base;if(S.step==='rest')S.wait=+S.cur.a.s;go('eval')},
 update(){saveProfile(NOW&&NOW.p?NOW.p.display||S.from:nm(S),ten(),'u')},
 async keep(){const r=S,k=await ask('Close the test and change nothing?','You can also leave it in Resin labs and decide later.',[['Close the test',1],['Leave it',0]]);if(k===null)return;
  if(k){setState(r,'finished');mark(r);schedule()}S=null;draw();B.openLabs()},
 save(){const nw=labs()&&S.from?' (mine)':'';dlg(`<h2>Save the profile</h2><label>Profile name<input id="pn" maxlength="40" value="${esc(nm(S).slice(0,40-nw.length)+nw)}"></label><p class="sm mut">${S.lh.toFixed(2)} mm, ${f1(S.found)} s, first layers ${S.base} s × ${S.bl}</p>${S.lh===.05?`<label class="ck"><input type="checkbox" id="p10" ${labs()?ten()?'checked':'':'checked'}><span>Also for 0.10 mm: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl}<br><span class="sm mut">${tallNote(tall())}</span></span></label>`:''}<div class="row">${b('pset','Save')}${b('close','Cancel',1)}</div>`)},
 pset(){saveProfile($('#pn').value.trim(),!!$('#p10')&&$('#p10').checked,labs()?'n':'')},
 async again(){if(await ask('Start over?','The answers and photos of this resin will be deleted.',[['Start over',1],['Cancel',0]])){photosOf(S).forEach(dropPhoto);const o=S;S={...NEW(),id:o.id,rev:o.rev,state:o.state,why:o.why,stAt:o.stAt,name:o.name,type:o.type,clear:o.clear,ww:o.ww,thick:o.thick,lh:o.lh};if(o.known)Object.assign(S,{known:o.known,start:o.known,own:o.own});S.from=o.from;S.slug=o.slug;S.buy=o.buy;preset();go('resin')}},
 remove(){erase(S)},
 copy(){exportRec()},zip(){pack()}};
async function erase(r){if(await ask('Delete '+esc(nm(r))+'?','Its answers and photos will be deleted from this browser and from the printer. Saved resin profiles stay.',[['Delete',1],['Cancel',0]])){S=null;removeRec(r.id);draw();labs()?B.openLabs():top()}}
/* From a list of resins: to what is open, else to the tests of the resin. */
function resume(r){hideBar(0);S=r;view='';if(inPage())return onward();if(S.scr==='print')S.scr='path';draw();top()}
/* Straight to the start of one test. What is open waits first; a test whose turn has not come
   (no time found yet) leads to the list, which says what is next. */
function openStep(r,id,fig){S=r;view='';
 if(live()||S.scr==='advice'||!T[id]||!fits(id))return resume(r);
 if(st(id)==='wait'){S.step=id;S.cur=S.res[id].cur;return go('eval')}
 if(st(id)==='todo'&&id!==next()&&!(S.found&&st('town')==='done')){S.scr='path';return resume(r)}
 S.sel[id]=true;open(id);if(id==='mini'&&FIG[fig]){S.fig=fig;save();draw()}}
/* On with the open resin: what is open now, the next test, or the result. */
function onward(){hideBar(0);view='';const ph=phase(),n=nextUp();
 if(live()||S.scr==='advice'||S.scr==='resin'){draw();return top()}
 if(ph==='finished'||ph==='result')return go('done');
 if(S.scr==='print'){draw();return top()}
 if(st(n)==='wait'){S.step=n;S.cur=S.res[n].cur;return go('eval')}open(n)}
/* A new resin: is it one of those that are known already? "217" finds Resione G217. */
let fresh=null,KNOWN=null,ALIKE=[];
const isNew=()=>S===fresh;
async function loadKnown(){const r=S,[l,w]=await Promise.all([onPrinter().catch(()=>[]),waiting()]);if(S!==r)return;
 KNOWN=[...l.map(p=>({n:p.display||p.name,s:'On the printer, '+f1(p.regularExposure)+' s',f:()=>useProfile(p)})),...w.map(x=>({n:x.name,s:'Waiting for a test',f:()=>useQueue(x)}))];
 const e=$('#lk');if(e)e.innerHTML=alikeTx()}
const words=t=>String(t).toLowerCase().split(/[^a-z0-9]+/).filter(x=>x.length>1);
const alike=t=>{const w=words(t);if(!w.length)return[];const l=[...Object.values(RECS).filter(r=>r!==S).map(r=>({n:nm(r),s:'Your test, '+runOf(r).text,f:()=>resume(r)})),...(KNOWN||[])];
 return l.filter((x,i)=>w.every(y=>x.n.toLowerCase().includes(y))&&l.findIndex(z=>z.n.toLowerCase()===x.n.toLowerCase())===i).slice(0,3)};
const alikeTx=()=>{ALIKE=alike(S.name);return ALIKE.length?`<p class="sm">Already in the list. Is it one of these?</p>${ALIKE.map((x,i)=>`<div class="ts"><div class="tx"><b>${esc(x.n)}</b><small>${esc(x.s)}</small></div><button class="sec" data-alike="${i}">This one</button></div>`).join('')}`:''};
function takeAlike(i){const o=S,x=ALIKE[i];fresh=null;S=null;if(RECS[o.id])removeRec(o.id);x.f()}
/* What can be picked: the resins on this printer, the ones waiting for a test on our resin
   page and the ones tested there. A resin with a time starts from it; only the factory
   profiles are left out, they are no resin. The last two lists need the internet. */
const camel=k=>k.replace(/_(.)/g,(_,c)=>c.toUpperCase());
const webJson=async f=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),7000);try{const r=await fetch(B.GHP+'resin/'+f,{cache:'no-store',signal:c.signal});return r.ok?await r.json():null}catch(e){return null}finally{clearTimeout(t)}};
const onPrinter=async()=>((await B.api('/api/resin-profile')).profiles||[]).filter(p=>p.name!==TEST&&!p.builtin);
const waiting=async()=>{const q=await webJson('queue.json');return(q&&Array.isArray(q.resins)?q.resins:[]).filter(r=>r&&SLUG.test(r.slug)&&typeof r.name==='string')};
let PICK=[];
async function pickResin(){work('Reading the resins...');let l,q,m;
 try{[l,q,m]=await Promise.all([onPrinter(),waiting(),webJson('manifest.json')])}catch(e){done();return note(e.message)}
 done();const has=n=>l.some(p=>p.name===n),lib=(m&&Array.isArray(m.profiles)?m.profiles:[]).filter(e=>SLUG.test(e.name)&&+e.layerHeight<.06&&!has(e.name));
 const mine=k=>Object.values(RECS).some(k)?'In your list. ':'';PICK=[];
 const group=(h,d,a,fn,tx)=>a.length?`<h3>${h}</h3>${d?`<p class="sm mut">${d}</p>`:''}`+a.map(x=>{PICK.push(()=>fn(x));const[n,s]=tx(x);return`<button class="opt" data-pick="${PICK.length-1}"><span>${esc(n)}</span><small>${s}</small></button>`}).join(''):'';
 const h=group('On this printer','The test starts from its time.',l,useProfile,p=>[p.display||p.name,mine(r=>r.from===p.name)+`${(+p.layerHeight).toFixed(2)} mm, ${f1(p.regularExposure)} s, first layers ${+p.baseExposure} s × ${+p.baseLayers}`])
  +group('Waiting for a test','No time yet, the test starts with the strips.',q,useQueue,r=>[r.name,mine(x=>x.slug===r.slug)+kindTx(kindOf(r))+(r.by==='user'?'. Requested by users':'. TinyMakerWiFi has it')])
  +group('Tested by TinyMakerWiFi','Test it again yourself, starting from the published time.',lib,useLibrary,e=>[e.display||e.name,mine(r=>r.from===e.name)+(+e.layerHeight).toFixed(2)+' mm']);
 if(!h)return note('There are no resins to pick. Use New resin.');
 dlg(`<h2>Pick a resin</h2><div class="pick">${h}</div><div class="row">${b('close','Cancel',1)}</div>`)}
const kindOf=r=>({type:r.type==='flex'?'flex':['tough','abs'].includes(r.type)?'tough':'std',clear:r.clear===true||/clear|transparent/i.test(r.color||''),ww:r.wash==='water',thick:r.thick===true});
/* Of two records of one resin the one begun and not finished, like labFind in the dashboard. */
const begun=k=>{const l=Object.values(RECS).filter(r=>k(r)&&!((inPage()||labs())&&over(r))),r=l.find(x=>sum(x).on)||l[0];if(r){close();resume(r)}return!!r};
function useProfile(p){if(begun(r=>r.from===p.name))return;close();
 const t=r1(clamp(+p.regularExposure,RULES.limits.time));fresh=null;S={...NEW(),name:String(p.display||p.name).slice(0,40),lh:+p.layerHeight>.06?.1:.05,base:Math.round(clamp(+p.baseExposure,RULES.limits.base)),bl:Math.round(clamp(+p.baseLayers,RULES.limits.layers)),known:t,start:t,from:p.name,buy:BUY.test(p.buyUrl)?p.buyUrl:'',own:ownOf(p)};preset();entered()}
function useQueue(q){if(begun(r=>r.slug===q.slug))return;close();
 fresh=null;S={...NEW(),name:q.name.slice(0,40),...kindOf(q),slug:q.slug,buy:BUY.test(q.buy)?q.buy:''};preset();entered()}
/* With Resin labs a test exists once it is started: Cancel leaves nothing behind. */
const entered=()=>{view='';if(labs())draft=S;else save();draw();top()};
async function useLibrary(e){if(begun(r=>r.from===e.name))return;work('Reading the resin...');
 const j=await webJson(/^[a-z0-9_-]+\.json$/.test(e.file)?e.file:e.name+'.json');done();if(!j||!(+j.regular_exposure>0))return note('Could not download this resin. Check the internet connection and try again.');
 useProfile({...Object.fromEntries(Object.entries(j).map(([k,v])=>[camel(k),v])),name:e.name,display:j.name||e.display})}
/* The dashboard opened the wizard for one resin (labGo in web/parts/lab.js). */
async function enter(w){
 if(w.id){if(!RECS[w.id]){S=null;draw();return note('This test could not be read. Pick it from the list.')}done();return w.step?openStep(RECS[w.id],w.step,w.fig):resume(RECS[w.id])}
 if(w.fresh){done();return GO.fresh(w.name)}if(w.slug?begun(r=>r.slug===w.slug):begun(r=>r.from===w.profile))return;
 try{const r=w.slug?(await waiting()).find(x=>x.slug===w.slug):(await onPrinter()).find(x=>x.name===w.profile);if(!r)throw new Error('This resin could not be read. Pick it from the list.');w.slug?useQueue(r):useProfile(r)}
 catch(e){S=null;draw();note(e.message)}}
/* One profile; false = the user did not want to replace the one that is there. */
async function saveOne(id,name,o,same,sure){
 const about={...(o.ok?{tested_by:'Resin lab',tested_on:new Date().toLocaleDateString('sv')}:{}),...(o.buy?{buy_url:o.buy}:{})};
 const post=m=>B.api('/api/resin-profile/save',{method:'POST',body:form({...profileForm(id,name,o),...about,...m})},15000),what='<b>'+esc(name)+'</b>, '+o.lh.toFixed(2)+' mm: ';work('Saving...');
 const was=same&&(await onPrinter()).find(x=>x.name===id),wipes=was&&was.calSamples>0&&measured().cal_factor===undefined;
 try{await post({mode:'new'})}catch(e){if(!/exists/.test(e.message))throw e;done();
  if(!(sure&&!wipes)&&await ask('This profile exists',what+(same?'replace its time and first layers with the new ones?'+(wipes?' The resin use correction stays, the weighings behind it are cleared.':''):'replace it? Its weighing results will be lost.'),[['Replace',1],['Cancel',0]])!==1)return false;work('Saving...');
  /* The same resin: what was set or weighed since the test began stays. */
  if(was){o={...o,own:{...ownOf(was),...measured()}};if(!o.buy&&BUY.test(was.buyUrl))about.buy_url=was.buyUrl}await post({})}
 const p=((await B.api('/api/resin-profile')).profiles||[]).find(x=>x.name===id);if(p&&!matches(p,o))throw new Error('The printer stored other numbers than the ones sent.');
 return true}
const idOf=n=>n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,24);
/* A profile id nobody has: the longest ones lose their end to the number. */
function freeId(n,taken){const a=idOf(n)||'resin';let id=a;for(let i=2;taken.includes(id)||id===TEST;i++)id=a.slice(0,21)+'-'+i;return id}
/* how: 'u' = the numbers of the resin tested change, 'n' = a new one next to it, '' = the name decides. */
async function saveProfile(name,both,how){
 const r=S,mine=!!r.from&&how!=='n'&&(how==='u'||name===nm(r).slice(0,40)),g=guard(),vat=inVat(r);let nid=idOf(name);if(how==='n'&&nid&&!g){let l;try{l=(await B.api('/api/resin-profile')).profiles||[]}catch(e){return note(e.message)}nid=freeId(name,l.map(p=>p.name))}
 const id=mine?r.from:nid;
 if(!id)return $('#pn').focus();if(g)return note(g);
 if(id===TEST)return note('That name is used by the tests. Pick another one.');
 /* Two names in use for a pair: x + x-010, and x-005 + x. */
 const o=tall(),id10=/.-005$/.test(id)?id.slice(0,-4):id.slice(0,36)+'-010';
 try{const one=await saveOne(id,name,{t:r.found,base:r.base,bl:r.bl,lh:r.lh,own:props(),buy:r.buy,ok:st('town')==='done'},mine,how==='u'),two=both&&await saveOne(id10,name,{...o,buy:r.buy},mine);
  if(one){r.saved=true;if(labs())setState(r,'finished');if(!r.from||!mine&&labs())r.from=id;r.also=two?id10:mine?r.also||'':'';mark(r);schedule()}done();await refresh();draw();
  if(!one&&!two||labs()&&!one)return;const kept='Saved: '+[one&&r.lh.toFixed(2)+' mm',two&&'0.10 mm'].filter(Boolean).join(' and ')+'.',use=one?id:id10;
  if(how==='u'&&vat){work('Selecting the resin...');await selectProfile(id);done()}
  else if(how!=='u'&&await ask(esc(name)+' is on the printer',kept+' It is in the resin list on the dashboard.<br>Is this resin in the vat now?',[['Yes, print with it',1],['Not yet',0]])===1){
   work('Selecting the resin...');await selectProfile(use);done()}
  if(labs()){await flush().catch(()=>{});if(S===r)S=null;draw();B.saved?B.saved(id,r.id):B.openLabs()}else if(inPage()&&S===r)GO.all()}
 catch(e){done();note(e.message)}}
