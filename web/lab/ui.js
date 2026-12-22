/* ---------- STATE AND SCREENS ---------- */
let S=null;                       // the open resin, null = the table
const NEW=()=>({v:1,id:'r-'+uid(),rev:0,upd:0,dev:DEV,scr:'resin',name:'',type:'std',clear:false,ww:false,thick:false,wait:0,lh:.05,center:14,base:35,bl:4,start:14,tall:null,known:null,from:'',slug:'',buy:'',own:{},sel:{},res:{},bases:[],rests:[],prints:[],figs:[],clr:[],wb:null,dens:'',fig:null,dec:null,later:[],cur:null,run:null,step:null,t:null,found:null,saved:false});
const nm=r=>r.name||'New resin';
/* Nothing entered and nothing printed: not worth a place in the list. */
const blank=r=>!r.name&&!r.bases.length&&!r.rests.length&&!r.prints.length&&!Object.keys(r.res).length;
/* How far a resin is: for the table here and for the resin list of the dashboard. */
const sum=d=>{const o=S;S=d;const k=route(),n=k.filter(i=>st(i)==='done').length,run=d.scr==='run',w=k.some(i=>st(i)==='wait')||['eval','printed'].includes(d.scr)&&!!d.cur;S=o;
 return{k,n,run,w,fin:n===k.length,on:n<k.length&&(n>0||w||run||d.bases.length>0||d.rests.length>0||d.prints.length>0)}};
const runs=()=>{try{localStorage.setItem('tmLabRuns',JSON.stringify(Object.values(RECS).map(r=>{const p=sum(r);return{id:r.id,name:nm(r),from:r.from,slug:r.slug,done:p.n,total:p.k.length,on:p.on&&!r.paused}})))}catch(e){}};
const cubeSvg=b=>`<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="10" y="98" width="140" height="6" fill="#8a8a92"/>${[38,59,80,101,122].map(x=>`<path d="M${x} 98V${b?70:80}" stroke="#b9b9c0" stroke-width="3"/>`).join('')}<path d="${b?'M28 14H132V58Q131 66 124 69Q80 96 36 69Q29 66 28 58Z':'M28 14H132V82H28Z'}" fill="#e9e2cf"/></svg>`;
const artSvg=(w,h,c,b)=>`<svg viewBox="0 0 ${w} ${h}" class="${c}" aria-hidden="true">${b}</svg>`;
/* The grey print as it comes off the plate: n columns of the top row, m full bars of the bottom one. */
const greySvg=(n,m)=>artSvg(330,150,'art wide',Array.from({length:16},(_,i)=>{const x=7+i*20,g=n?i<n:1,f=m?i<m:1,o=1-i*.05;return`<rect x="${x}" y="14" width="15" height="46" fill="#e8923c" opacity="${g?o:.12}"/>`+(f?`<rect x="${x-.5}" y="84" width="16" height="52" fill="#e8923c" opacity="${o}"/>`:'')+`<rect x="${x+3.5}" y="84" width="8" height="52" fill="#e8923c"/>`}).join('')+`<g fill="#f2b06a">${[0,4,8,12].map(i=>`<rect x="${7+i*20}" y="65" width="15" height="4"/>`+(i%8?'':`<rect x="${7+i*20}" y="73" width="15" height="4"/>`)).join('')}</g>`);
const art=id=>`<img src="${IMG[val(T[id].img)]}" alt="${T[id].n}">`;
/* ---- weighing the vat ----
   S.wb: the vat as it stands now, {g, k: the last print then}; worth nothing once anything
   else has been printed. */
const printKey=()=>{const l=(B.status()||{}).lastPrint;return l?l.name+'@'+l.at:''};
const heldG=()=>S.wb&&S.wb.k===printKey()?S.wb.g:'';
const before=()=>{const g=heldG();return nf(g)>VAT.g&&densOk()?g:''};
const heldTx=()=>{const g=heldG();return!densOk()?'<span class="bad">The density must be between 0.8 and 2.0.</span>':!nf(g)?'The density is on the bottle or in the data sheet.':nf(g)>VAT.g?'In the vat: '+f1((nf(g)-VAT.g)/nf(dens()))+' ml. The printer counts from this number.':'<span class="bad">An empty vat weighs '+VAT.g+' g. Check the number.</span>'};
const usedTx=c=>{const w=c.w,b=nf(w.b),a=nf(w.a),u=usedMl(c);if(!a)return'';if(a>=b)return'<span class="bad">The vat cannot weigh more than before. If you added resin, leave this empty.</span>';
 if(w.raw===-1)return'Used '+f1(b-a)+' g. Reading what the printer counted...';if(!(w.raw>0))return'The printer did not keep its count of this print, so the weight cannot be used.';
 if(farOff(u,w.raw))return`<span class="bad">That is ${u.toFixed(2)} ml, the printer counted ${w.raw.toFixed(2)} ml. Too far apart, check the weights.</span>`;
 return`Used <b>${f1(b-a)} g = ${u.toFixed(2)} ml</b>. The printer counted ${w.raw.toFixed(2)} ml.`};
const weighBefore=()=>!weighs(S.step)?'':`<div class="wg">${qh('<h3>Weigh the resin <span class="mut sm">optional</span></h3>','weigh')}<p class="sm mut">Put the vat with resin on a scale, without the plate. Two prints of different size teach the printer how much resin a print really takes: this one and ${S.step==='town'?(second()==='pull'?'Stretching':'the Detail plate'):'the Town'}.</p><div class="f"><label>Vat before the print, g<input data-w="now" inputmode="decimal" maxlength="8" value="${esc(heldG())}" placeholder="e.g. 74.4"></label><label>Resin density, g/ml<input data-w="dens" inputmode="decimal" maxlength="8" value="${esc(dens())}"></label></div><p class="sm mut" id="wo">${heldTx()}</p></div>`;
const weighAfter=()=>!S.cur||!S.cur.w?'':`<div class="wg">${qh('<h3>Weigh the vat again <span class="mut sm">optional</span></h3>','weigh')}<p class="sm mut">Let the plate drip, take it off and weigh the vat before you add resin. If resin was added during the print, leave this empty.</p><div class="f"><label>Vat before the print, g<input data-w="b" inputmode="decimal" maxlength="8" value="${esc(S.cur.w.b)}"></label><label>Vat after the print, g<input data-w="a" inputmode="decimal" maxlength="8" value="${esc(S.cur.w.a)}" placeholder="e.g. ${f1(nf(S.cur.w.b)-2.7)}"></label></div><p class="sm" id="wo">${usedTx(S.cur)}</p></div>`;
function weighIn(k,v){v=v.replace(/[^\d.,]/g,'').slice(0,8);
 if(k==='now')S.wb=v?{g:v,k:printKey()}:null;else if(k==='dens')S.dens=v;else{S.cur.w[k]=k==='b'&&!v?'0':v;if(k==='a')S.wb=v?{g:v,k:printKey()}:null}
 $('#wo').innerHTML=k==='now'||k==='dens'?heldTx():usedTx(S.cur);save()}
/* What the weighings say, for the verdict. */
const useTx=()=>{const c=calib(),l=weighed();if(!c)return'<p class="mut">Nothing was weighed. The printer counts the bare volume of the model, the real use is higher.</p>';
 return`<table>${l.map(x=>`<tr><td>${T[x.id].n}</td><td>${x.used.toFixed(2)} ml, the printer counted ${x.raw.toFixed(2)} ml</td></tr>`).join('')}</table><p>${c.n===2?`A print the printer counts as 5.0 ml will now show <b>${f1(5*c.k+c.f)} ml</b>.`:c.n===1?'One print weighed, '+(keepsOld(c)?'so the correction this resin already has stays.':'so this is a rough number.')+' Weigh the other one too to make it exact.':'The two weighings do not fit together, so '+(keepsOld(c)?'the correction this resin already has stays':'only the first one is used')+'. Weigh one of them again.'}</p><p class="sm mut">Lattice parts hold resin inside and take more than this.</p>`};
const greyTx=()=>{const m=measured().grey_threshold,v=props().grey_threshold===undefined?REST_OF.grey_threshold:props().grey_threshold;return v+(m===undefined?(v===REST_OF.grey_threshold?', recommended':'')+', not tested':m===255?', no grey pixels':'')};
const waitTx=()=>(props().pre_exposure_wait||0)+' s'+(S.thick&&measured().pre_exposure_wait===undefined?', not tested':'');
const densTx=()=>S.dens||S.own.density?props().density.toFixed(2)+' g/ml':weighed().length?dens()+' g/ml, usual value':'not entered';
const useRow=()=>{const p=props();return p.cal_factor===undefined||p.cal_factor===1&&!p.cal_fixed_ml?'not measured':'× '+p.cal_factor.toFixed(2)+(p.cal_fixed_ml>.004?' + '+p.cal_fixed_ml.toFixed(2)+' ml per print':'')};
let noGrey=false;                 // the box on the grey screen: the label forbids grey pixels
const opt=(q,v,t,s,p)=>`<button class="opt" data-q="${q}" data-v="${v}" aria-pressed="${S.cur.a[q]===v}">${p||''}<span>${t}</span>${s?`<small>${s}</small>`:''}</button>`;
const out=(id,a)=>{try{return esc(T[id].out(a)||'')}catch(e){return''}};
const res=id=>{const r=S.res[id];if(!r||r.st!=='done')return'';
 if(id==='strip')return 'strip no. '+esc(r.a.bar)+', cubes start at '+f1(S.start)+' s';
 if(id==='base')return'found '+r.base+' s';
 if(id==='time'){const n=S.prints.filter(p=>p.model==='cube').length;return (n+(n===1?' cube':' cubes')+', found ')+f1(r.t)+' s'}
 if(id==='town')return 'confirmed '+f1(r.t)+' s';if(id==='steps'&&S.clr.length>1)return S.clr.map(p=>f1(p.t)+' s: '+out(id,p.a)).join('<br>');return out(id,r.a)};
const said=a=>a.stick==='no'?'came off':Object.entries(a).filter(([k])=>TXT[k]).map(([k,v])=>TXT[k][v]||'').join(', ');
const saidRest=a=>a.s+' s: '+(a.w==='same'?'sides smooth':'waves on the sides');
const saidBase=a=>{a=baseNorm(a);return a.fell==='yes'?'fell off':a.nine==='easy'&&a.six==='push'?'the 9 mm pad went easily: check the plate':a.six==='easy'&&a.nine==='easy'?'both went easily':a.six==='easy'?'the 6 mm pad went easily':a.six==='soft'&&a.nine!=='easy'?'held, but weaker than before':'held tight'};
const howl=id=>{const h=val(T[id].how);return h?`<h3>What to do</h3><ol class="how">${h.map(x=>`<li>${x}</li>`).join('')}</ol>`:''};
const timed=()=>['base','rest','time','town'].includes(S.step),tries=()=>S.step==='base'?S.bases:S.step==='rest'?S.rests:S.prints;
const photos=()=>`<h3>Photos</h3><p class="sm mut">On a phone you can take one right away. Photos are shrunk and stay with this test.</p><label class="btn sec file">Add a photo<input id="ph" type="file" accept="image/*" multiple></label><div class="ph">${S.cur.ph.map((p,k)=>`<figure>${photo(p)}${p.kb} KB <button data-del="${k}">Remove</button></figure>`).join('')}</div><h3>Note</h3><textarea id="nt" rows="2" maxlength="2000" aria-label="Note" placeholder="Optional">${esc(S.cur.note)}</textarea>`;
const lf=()=>T[S.step].f.filter(f=>!(f.hide&&f.hide()));
const full=()=>{const a=S.cur.a;if(S.step==='strip')return!!a.bar;if(S.step==='rest')return!!a.w;if(S.step==='grey')return!!(a.g&&a.m);if(S.step==='base')return a.fell==='yes'||!!(a.fell&&a.six&&a.nine);if(S.step==='time')return a.stick==='no'||!!(a.stick&&a.inside&&a.bottom);if(S.step==='town')return a.stick==='no'||!!(a.stick&&a.thin&&a.win);return lf().every(f=>a[f.k])};
const b=(go,t,sec,dis)=>`<button class="${sec?'sec':''}" data-go="${go}" ${dis?'disabled':''}>${t}</button>`;
/* The "?" that opens a section of the guide: always the last column, at the right edge. */
const q=id=>`<button class="q" data-help="${id}" aria-label="Help: ${guideOf(id).n}" title="Why and how"><i>?</i></button>`;
const qh=(h,id)=>`<div class="qh"><div>${h}</div>${q(id)}</div>`;

function draw(){const home=!S;if(!home&&!V[S.scr])S.scr='path';$('#main').innerHTML=home?V.home():V[S.scr]();$('#side').hidden=home||S.scr==='path'||S.scr==='resin';$('.cols').classList.toggle('one',$('#side').hidden);if(!$('#side').hidden)side();$('#sync').textContent=syncText();for(const i of root.querySelectorAll('input[type=file]'))i.onchange=picked;fillPhotos()}
const V={
 home:()=>{const rows=Object.values(RECS).sort((x,y)=>y.upd-x.upd);
  const body=rows.map(d=>{const{k,n,run,w,fin}=sum(d);S=d;
   const c=ORD.map(i=>!k.includes(i)?['','','not needed']:st(i)==='done'?['ok','✓','done']:st(i)==='wait'?['wt','…','waits for your verdict']:['td','○','to do']);
   const state=(d.paused&&!run?'<span class="mut">Paused</span> · ':'')+(run?'<span class="run">'+(d.step==='strip'?'Strips on the printer':'Printing')+'</span>':fin?`<span class="ok">Finished</span>`:n||w?(n+' of ')+k.length+(w?', waits for your verdict':''):'Not started');
   const h=`<tr><th scope="row">${esc(nm(d))}<small>${state}</small></th><td class="num">${d.found?f1(d.found)+' s':''}</td>${c.map(([q,s,l],i)=>`<td class="c ${q}" title="${COL[ORD[i]]}: ${l}" aria-label="${COL[ORD[i]]}: ${l}">${s}</td>`).join('')}<td><button class="${n||w||run?'':'sec'}" data-resin="${d.id}">${fin?'Result':n||w||run?'Continue':'Start'}</button></td><td><button class="sec x" data-rm="${d.id}" title="Delete this resin" aria-label="Delete ${esc(nm(d))}">✕</button></td></tr>`;S=null;return h}).join('');
  return`${guideInvite()}<h2>My resin tests</h2><p class="mut">${rows.length?'Pick a resin. The wizard goes on from where you stopped.':'The wizard finds the exposure time of your resin, shows what it can and cannot do, and turns the result into a profile. It starts with a one-minute strip test; every test print needs your OK.'}</p>${rows.length?`<div class="tw"><table class="mx"><thead><tr><th>Resin</th><th>Time</th>${ORD.map(i=>`<th class="v"><span>${COL[i]}</span></th>`).join('')}<th></th><th></th></tr></thead><tbody>${body}</tbody></table></div><p class="sm mut"><span class="ok">✓</span> done &nbsp; … waits for your verdict &nbsp; ○ to do &nbsp; empty - this resin does not need it</p>`:''}<div class="row">${b('fresh','New resin')}${b('pick','Pick a resin',1)}<label class="btn sec file">Import a copy<input id="imp" type="file" accept=".json,application/json"></label></div>`},
 resin:()=>`<h2>${esc(nm(S))}</h2>${S.known?`<p class="mut">Known so far: ${S.lh.toFixed(2)} mm layers, ${f1(S.known)} s per layer, first layers ${S.base} s × ${S.bl}. The first cube prints with this time, so the strips and the first layers test are optional. The profile on the printer stays as it is until you save a new one.</p>`:''}<div class="f"><label>Name<input id="nm" maxlength="40" value="${esc(S.name)}" placeholder="e.g. Resione G217"></label></div>${S.lh===.05?'<p class="sm mut">The tests print with 0.05 mm layers. The time for 0.10 mm is worked out from them at the end.</p>':''}
  <h3>Resin type</h3><p class="sm mut">It decides which tests the wizard suggests.</p><div class="opts">${Object.entries(TYPES).map(([k,t])=>`<button class="opt" data-type="${k}" aria-pressed="${S.type===k}"><span>${t.n}</span><small>${t.d}<br>${t.s}</small></button>`).join('')}</div>
  <label class="ck"><input type="checkbox" id="cl" ${S.clear?'checked':''}><span>Clear <span class="sm mut">transparent: light goes deeper, may turn yellow</span></span></label>
  <label class="ck"><input type="checkbox" id="ww" ${S.ww?'checked':''}>Water-washable</label>
  <label class="ck"><input type="checkbox" id="th" ${S.thick?'checked':''}><span>Thick resin <span class="sm mut">over 800 mPa·s, or pours like honey</span></span></label>
  <details><summary>Starting numbers</summary><div class="f"><label>Strip centre, s<input id="ce" inputmode="decimal" value="${f1(S.center)}"></label><label>First layers, s<input id="bs" inputmode="numeric" value="${S.base}"></label><label>Number of first layers<input id="bl" inputmode="numeric" value="${S.bl}"></label></div></details>
  <div class="row">${b('begin','Show the test path')}${b('home','My resin tests',1)}</div>`,
 path:()=>{const n=next(),k=route(),got=k.filter(id=>st(id)==='done').length;let h=`<h2>${esc(nm(S))}</h2><p class="mut">${kindTx(S)}. ${got+' of '+k.length+' tests done'}${S.found?', time '+f1(S.found)+' s':''}.</p><div class="bar"><i style="width:${got/k.length*100}%"></i></div>`;
  for(const e of[1,2,3,4]){const ids=ORD.filter(id=>T[id].et===e&&fits(id));if(!ids.length)continue;h+=`<h3 class="et">${'Stage '+e+'. '}${STAGES[e][0]} <small>${STAGES[e][1]}</small></h3>`+ids.map(id=>{const s=st(id),on=S.sel[id],cur=id===n;return`<div class="step ${cur?'cur':''} ${on?'':'off'}" data-test="${id}">${art(id)}<div class="tx"><b>${T[id].n}</b><span>${T[id].q}</span><small>${s==='done'?'<span class="ok">✓ '+res(id)+'</span>':s==='wait'?'Printed, waits for your verdict':(T[id].pick||'')+T[id].time+(T[id].wait?' and a day of waiting':'')+(T[id].raw?', model not tried yet':'')}</small></div><div class="act">${s==='done'?`<button class="sec" data-open="${id}">${id==='mini'?'Another figure':'Repeat'}</button>`:s==='wait'?`<button data-eval="${id}">Judge</button>`:!on?'':cur?`<button data-open="${id}">Start</button>`:S.found&&st('town')==='done'?`<button class="sec" data-open="${id}">Start</button>`:''}${!must(id)&&s==='todo'?`<label class="ck"><input type="checkbox" data-sel="${id}" ${on?'checked':''}>Include</label>`:''}</div>${q(id)}</div>`}).join('')}
  if(S.later.length)h+=`<h3 class="et">Check later</h3><ul class="lat">${S.later.map(l=>`<li>${day(l.d)} - ${T[l.id].laterN}</li>`).join('')}</ul>`;
  return h+`<div class="row">${!n&&got===k.length?b('done','Verdict'):st('town')==='done'?b('done','Finish early',1):''}${b('home','My resin tests',1)}${got||Object.keys(S.res).length?b('pause','Pause test',1):''}</div><details><summary>Manage this resin</summary><div class="row">${b('edit','Name and type',1)}${b('copy','Save a copy to a file',1)}${b('again','Start this resin over',1)}${b('remove','Delete',1)}</div></details>`},
 print:()=>{const s=T[S.step],m=S.step==='mini',g=m&&suggest(),strip=S.step==='strip';if(m&&!S.fig)S.fig=g.k;const base=S.step==='base',grey=S.step==='grey',rest=S.step==='rest',zip=grey&&!cardModel(modelKey()),ready=strip||zip||!!cardModel(modelKey());return`${qh(`<p class="mut sm">${'Stage '+s.et+'. '}${STAGES[s.et][0]}</p><h2>${s.n}</h2>`,S.step)}<p>${s.q}</p>${m?`<h3>Which one do we print?</h3><p class="sm mut">The wizard suggests: ${FIG[g.k].n}. ${g.w}</p><div class="opts">${Object.entries(FIG).map(([k,x])=>`<button class="opt" data-fig="${k}" aria-pressed="${S.fig===k}">${pic(x.img)}<span>${x.n}</span><small>${x.lv}. ${x.d}<br>Model by ${x.by}</small></button>`).join('')}</div>${credit(FIG[S.fig])}`:''}<div class="mod">${m?'':art(S.step)}<div>${strip?`<div class="big">${f1(S.center*RULES.bars[0])} - ${f1(S.center*RULES.bars[7])} s</div><p class="mut">8 strips, each one longer</p>`:base?`<div class="big">${S.base} s</div><p class="mut">first ${S.bl} layers</p><p class="sm">${S.lh.toFixed(2)} mm layers, the rest at ${f1(S.t)} s</p>`:rest?`<div class="big">${S.wait} s</div><p class="mut">wait before each layer</p><p class="sm">${f1(S.t)} s per layer, first ${S.bl} at ${S.base} s</p>`:grey?`<div class="big">16 shades</div><p class="mut">from white to almost black</p><p class="sm">${f1(S.t)} s per layer, first ${S.bl} at ${S.base} s</p>`:`<div class="big">${f1(S.t)} s</div><p class="mut">per layer</p><p class="sm">${setup().lh.toFixed(2)+' mm layers, first '+setup().bl+' at '+S.base+' s'+(setup().own.pre_exposure_wait?', wait '+setup().own.pre_exposure_wait+' s':'')}</p>`}<p class="sm">${S.step==='time'?'About 2 h':s.time[0].toUpperCase()+s.time.slice(1)}</p></div></div>${grey?`<label class="ck gap"><input type="checkbox" id="ng" ${noGrey?'checked':''}>The label says to print without grey pixels (anti-aliasing)</label>${noGrey?'<p class="sm mut">Then there is nothing to test: the printer will drop every grey pixel.</p>':''}`:''}${howl(S.step)}${strip||grey&&noGrey?'':model()}${timed()?line():''}${weighBefore()}<div class="row">${grey&&noGrey?b('nogrey','Skip the test'):b('ask',strip?'Run the test':zip?'Send and print':'Print',0,!ready)}${strip||grey||rest?'':b('manual','Change the time',1)}${b('path','To the test path',1)}${b('pause','Pause test',1)}</div>`},
 run:()=>S.step==='strip'?`<h2>Now at the printer</h2><ol class="how"><li>The plate is off, resin is in the vat</li><li>On the printer screen: <b>System</b>, <b>Advanced</b>, group <b>Resin</b>, <b>Exposure test</b></li><li>It shows <b>8 bars: ${(S.center*.4).toFixed(1)}-${(S.center*1.6).toFixed(1)}s</b>. Press <b>Start</b> and wait about a minute</li><li>At the end press <b>Skip</b>, not Pick: the wizard keeps the result itself</li><li>${T.strip.how[2]}</li></ol><div class="row">${b('stripdone','Done, I have the strips')}${b('stripoff','Cancel the test',1)}</div>`
  :`<h2>Printing: ${T[S.step].n}${S.run&&S.run.dry?' (dry run)':''}</h2><div class="bar"><i id="pb"></i></div><p id="pt" class="mut">&nbsp;</p><p class="sm mut">You can close this page: the wizard goes on from here when you come back. Do come back before your next print - only then does the printer get your own resin profile back.</p><div class="row">${b('dash','To the dashboard',1)}${b('home','My resin tests',1)}</div>`,
 ended:()=>{const how=S.run&&S.run.ended;return`<h2>${({stopped:'The print was stopped',power:'The power went out during the print',resin:'The printer ran out of resin',error:'The printer reported an error',dry:'The dry run is over'})[how]||'How did the print end?'}</h2><p>${how==='dry'?'Nothing was cured, so there is nothing to judge.':how==='unknown'?'The printer has no record of it. If the part is whole, judge it.':'If the part is whole enough, it can still be judged.'}</p><div class="row">${b('reprint','Print again')}${how==='dry'?'':b('toeval','Judge anyway',1)}${b('drop','To the test path',1)}${b('pause','Pause test',1)}</div>`},
 printed:()=>`${qh(`<h2>${T[S.step].n}: printed</h2>`,S.step)}${weighAfter()}${howl(S.step)}<p class="mut">It can be judged in a day. Another test can print meanwhile.</p><div class="row">${b('wait','I will judge it later')}${b('toeval','Judge now',1)}${b('pause','Pause test',1)}</div>`,
 eval:()=>{const id=S.step,a=S.cur.a;let h=qh(`<h2>Judge: ${T[id].n}${id==='base'?', '+S.cur.base+' s':id==='rest'?', '+a.s+' s':timed()?', '+f1(S.cur.t)+' s':''}</h2>`,id)+weighAfter();
  if(id==='strip')h+=`<h3>Which strip is the first one that is whole and clean?</h3><p class="sm mut">Count the holes. Shorter ones come out crooked or patchy.</p><div class="opts o4">${RULES.bars.map((m,i)=>opt('bar',String(i+1),'No. '+(i+1),f1(S.center*m)+' s')).join('')}</div>`;
  else if(id==='base'){const up=baseAbove(S.bases,S.cur.base),how=q=>`<div class="opts">${opt(q,'push','It needed a push','then it snapped off')}${q==='six'&&up?opt(q,'soft','Needed a push, but less than at '+up+' s','it holds, but weaker than the last time'):''}${opt(q,'easy','With almost no push','it hardly held')}</div>`;h+=`<h3>1. Did a pad fall off during the print?</h3><div class="opts">${opt('fell','no','No','both are on the plate')}${opt('fell','yes','Yes','one or both fell')}</div>`+(a.fell==='yes'?'':`<h3>2. Push the 6 mm handle sideways, at the top, with one finger. How did it come off?</h3><p class="sm mut">A pad that holds needs a push, then snaps off. One that goes with almost no push holds too weakly.</p>${how('six')}<h3>3. Now the 9 mm one. How did it come off?</h3>${how('nine')}`)}
  else if(id==='rest')h+=`<div class="mod">${art(id)}</div><h3>${a.s==='1'?'Are the waves gone with the 1 s wait?':'Are there waves or steps along the sides?'}</h3><p class="sm mut">Hold the pieces against a light and look along the straight sides and the S-shaped cut, or run a fingernail up them. Skip the lowest millimetre. Fine upright lines on the curves are screen pixels, they do not count.</p><div class="opts">${opt('w','same',a.s==='1'?'Yes, smooth now':'No, smooth','')}${opt('w','rough',a.s==='1'?'No, still there':'Yes','horizontal waves or steps')}</div>`;
  else if(id==='grey'){const nr=q=>`<div class="opts n16">${Array.from({length:16},(_,i)=>opt(q,String(i+1),i+1)).join('')}</div>`;
   h+=`<p class="sm mut">Count from the end with two marks.</p>${greySvg(+a.g,+a.m)}<h3>1. Top row: how many columns grew?</h3>${nr('g')}<h3>2. Bottom row: how many bars are full width?</h3><p class="sm mut">A full bar is 2 mm wide. Where the grey edge did not cure, only a 1 mm core is left.</p>${nr('m')}${a.g&&a.m?`<p>Grey threshold: <b>${greyOf(+a.m)}</b>. The printer will not draw darker pixels, this resin does not cure from them.${a.g!==a.m?' The rows differ, so the bottom one decides: it is closer to the edge of a real model.':''}</p>`:''}`}
  else if(timed()){h+=`<p class="mut">Judge it washed and dry, before curing.</p><h3>1. Did it stay on the plate?</h3><div class="opts">${opt('stick','yes','Yes','printed to the end')}${opt('stick','no','No','came off or never stuck')}</div>`+(a.stick==='no'?'':id==='time'?`<h3>2. Look right through the cube. Are the channels open?</h3><div class="opts">${opt('inside','open','Open','holes visible almost everywhere',pic('c56'))}${opt('inside','part','Partly','some holes filled in',pic('c77'))}${opt('inside','clog','Filled in','only a corner is open, or nothing',pic('c98'))}</div><h3>3. Look from the side at the half that had supports</h3><div class="opts">${opt('bottom','flat','Flat','edges and middle the same',cubeSvg(0))}${opt('bottom','bow','Bent','edges curled up, middle bulging',cubeSvg(1))}</div>`:`<div class="mod"><img src="${IMG.town98}" alt="Town" class="wide"></div><p class="sm mut">Where to look: the wheel and the frame at the ends, the windows in the middle. In the photo: a Town printed at 9.8 s.</p><h3>2. Thin parts: the spokes of the wheel and the frame</h3><div class="opts">${opt('thin','ok','Fine','straight, not broken')}${opt('thin','broken','Broken or bent','parts missing or crooked')}</div><h3>3. The windows of the building</h3><div class="opts">${opt('win','open','Open','separate windows visible')}${opt('win','clog','Filled in','merged or barely visible')}</div>`)}
  else h+=`<div class="mod"><img src="${IMG[id==='mini'?FIG[a.fig].img:T[id].img]}" alt="${T[id].n}"></div>`+lf().map((f,i)=>`<h3>${i+1}. ${val(f.t)}</h3>`+(f.num?`<input class="nr" data-num="${f.k}" aria-label="${val(f.t)}" inputmode="numeric" maxlength="3" placeholder="${f.ph}" value="${esc(a[f.k]||'')}">`:`<div class="opts o4">${f.o.map(o=>opt(f.k,...o)).join('')}</div>`)).join('');
  return h+photos()+`${id==='base'?'<p class="sm mut">Next saves the answers. You choose the time on the next screen.</p>':''}<div class="row"><button id="evb" data-go="eval" ${full()?'':'disabled'}>Next</button>${b('evlater','Judge later',1)}${id==='grey'?b('reprint','Nothing grew, print again',1):''}${b('pause','Pause test',1)}</div>`},
 advice:()=>{const a=advice(),base=S.step==='base';return`${qh(`<h2>${a.h}</h2>`,S.step)}<p>${a.why}</p>${base&&a.go[0].end?'<p class="mut">All further tests print with '+(a.go[1]&&a.go[1].end?'the time you choose':'this time')+'.</p>':''}${line()}<div class="row">${a.go.map((g,k)=>`<button class="${g.sec?'sec':''}" data-adv="${k}">${g.l}</button>`).join('')}${base||S.step==='rest'?'':b('manual','Enter my own time',1)}${b('back','Fix the answers',1)}</div>`},
 done:()=>{const k=route().filter(id=>st(id)==='done'),no=route().filter(id=>st(id)!=='done'),v=verd(),c=cover();return`<p class="mut sm">${esc(nm(S))}</p><h2 class="vd">${v.h}</h2><div class="mod">${c?photo(c):''}<div><div class="big">${S.found?f1(S.found)+' s':'-'}</div>${v.good.length?`<p><b class="ok">What is good</b><br>${v.good.join('<br>')}</p>`:''}${v.bad.length?`<p><b class="bad">What to keep in mind</b><br>${v.bad.join('<br>')}</p>`:''}</div></div>
  ${SET.owner?`<h3>Your decision</h3><div class="opts">${[['yes','Publish','ready for the resin page'],['more','Keep testing','left open'],['no','Do not publish','with the reason for the maker']].map(o=>`<button class="opt" data-dec="${o[0]}" aria-pressed="${S.dec===o[0]}"><span>${o[1]}</span><small>${o[2]}</small></button>`).join('')}</div>`:''}<h3>Profile</h3><table><tr><td>Layer height</td><td>${S.lh.toFixed(2)} mm</td></tr><tr><td>Layer time</td><td>${S.found?f1(S.found)+' s':'-'}</td></tr><tr><td>First layers</td><td>${S.base} s × ${S.bl}</td></tr><tr><td>Wait before light</td><td>${waitTx()}</td></tr><tr><td>Grey threshold</td><td>${greyTx()}</td></tr><tr><td>Density</td><td>${densTx()}</td></tr><tr><td>Resin use</td><td>${useRow()}</td></tr></table>${S.lh===.05&&S.found?`<p class="sm mut">For 0.10 mm layers: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl} - ${tallNote(tall())}.</p>`:''}
  <h3>Resin use</h3>${useTx()}<h3>What the tests showed</h3><table>${k.map(id=>`<tr><td>${T[id].n}</td><td>${res(id)}</td></tr>`).join('')}</table>${no.length?`<p class="mut">Not finished: ${no.map(id=>T[id].n).join(', ')}.</p>`:''}${S.later.length?`<p class="mut">Still to check: ${S.later.map(l=>day(l.d)+' - '+T[l.id].laterN).join('; ')}.</p>`:''}
  <div class="row">${b('save',S.saved?'Profile saved':'Save the profile on the printer',0,S.saved||!S.found)}${b('zip','Download the package',1)}${b('path','To the test path',1)}${b('home','My resin tests',1)}</div><p class="sm mut">In the package: the verdict, the profile, the answers of every test, notes and photos. To add this resin to the <a href="https://tinymakerwifi.com/resin/" target="_blank" rel="noopener">resin page</a>, send the package to support@tinymakerwifi.com.</p>`}};
const cover=()=>{const c=S.figs.filter(f=>f.a.ok==='yes'&&f.ph.length).at(-1)||S.prints.filter(p=>p.ph.length&&S.found&&Math.abs(p.t-S.found)<.05).at(-1);return c?c.ph[0]:null};

/* CC BY asks for the author, the source, the licence and a word about the change. */
const credit=f=>`<p class="sm mut">${link(f.url,f.n)} by ${f.by}${f.cc?', '+link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')+', resized':''}</p>`;
/* Where the model for this test comes from: already on the card, sliced here, or the user's file. */
function model(){const key=modelKey(),m=modelOf(key),on=cardModel(key),l=cards(),pick=`<select id="cm" aria-label="Model on the card"><option value="">Choose a model already on the printer</option>${l.map(n=>`<option value="${esc(n)}" ${n===on?'selected':''}>${esc(n)}</option>`).join('')}</select>`,or=l.length?`<p class="sm mut">Or:</p>${pick}`:'';
 const body=on?`<p><span class="ok">✓</span> <b>${esc(on)}</b> is on the printer</p>${m.zip?'':`<details><summary>Use another model</summary>${pick}<div class="row">${b('slice',m.file?'Slice it again':'Open the slicer',1)}</div></details>`}`
  :m.zip?'<p class="sm mut">It is not on the printer yet. This one comes ready, no slicing needed.</p>'
  :m.file?`<p class="sm mut">It is not on the printer yet. The wizard opens it in the slicer with the right settings: you look at it and press Send to printer.</p><div class="row">${b('slice','Slice the model')}</div>${or}`
  :`<p class="sm">This model belongs to ${m.by}, so it does not come with the wizard. ${m.url?`${link(m.url,'Get it from the author')}, then slice it here.`:'If you have the file, slice it here.'}${m.size?' '+('Scale it to '+m.size+' mm long to fit the plate.'):''}</p><div class="row">${b('slice','Open the slicer')}</div>${or}`;
 return`<h3>Model</h3>`+body}
function verd(){const g=[],w=[],d=id=>S.res[id]&&S.res[id].st==='done'&&S.res[id].a,p=S.prints.filter(x=>x.model==='town').at(-1);let x;const o=id=>out(id,x);
 if(p&&p.a.stick==='yes'){if(p.a.thin==='broken')w.push('Thin parts break');else if(p.a.win==='clog')w.push('Small windows fill in');else g.push('Thin parts and windows are fine')}
 if(x=d('fine'))(x.crack==='none'?g:w).push(o('fine'));if(x=d('det'))(x.gap==='no'||x.beam==='no'?w:g).push(o('det'));if(x=d('walls'))(x.wall==='no'?w:g).push(o('walls'));
 if(x=d('bend'))(x.mm==='no'||x.back==='no'?w:g).push(o('bend'));if(x=d('clip'))(+x.n>=10&&x.hold==='yes'?g:w).push(o('clip'));if(x=d('pull'))(x.r==='ok'?g:w).push(o('pull'));const c=S.clr.filter(p=>S.found&&Math.abs(p.t-S.found)<.05).at(-1)||S.clr.at(-1);if(c)(c.a.read==='no'||c.a.yellow!=='no'?w:g).push(out('steps',c.a));
 S.figs.forEach(f=>(f.a.ok==='yes'?g:w).push(out('mini',f.a)));
 return{good:g,bad:w,h:st('town')!=='done'?'No verdict yet: the time is not confirmed':w.length?'The resin works, with limits':'The resin works'}}
const good=p=>p.a.stick==='yes'&&(p.model==='cube'?p.a.bottom==='flat':p.a.thin==='ok');
const advice=()=>S.step==='rest'?adviseRest(S.rests):S.step==='base'?adviseBase(S.bases):advise(S.prints,S.center);
function line(){
 if(S.step==='base')return S.bases.length<2?'':`<ol class="hist">${S.bases.map(p=>`<li><b>${p.base} s</b> - ${saidBase(p.a)}</li>`).join('')}</ol>`;
 if(S.step==='rest')return S.rests.length<2?'':`<ol class="hist">${S.rests.map(p=>`<li>${saidRest(p.a)}</li>`).join('')}</ol>`;
 const ps=S.prints;if(!ps.length)return'';const ts=ps.map(p=>p.t),lo=Math.max(0,Math.min(...ts)-1.5),hi=Math.max(...ts)+1.5,x=t=>30+(t-lo)/(hi-lo)*540,seen={},lab='Times tried';
 return`<h3>${lab}</h3><svg class="line" viewBox="0 0 600 96" role="img" aria-label="${lab}"><path d="M30 50H570" stroke="var(--line2)" stroke-width="2"/><text x="30" y="90" font-size="13" fill="var(--muted)">shorter</text><text x="570" y="90" font-size="13" text-anchor="end" fill="var(--muted)">longer</text>${ps.map(p=>{const k=f1(p.t),n=seen[k]=(seen[k]||0)+1,c=good(p)?'var(--ok)':'var(--bad)',X=x(p.t)+(n-1)*20;return(n===1?`<text x="${X}" y="30" font-size="15" font-weight="600" text-anchor="middle" fill="var(--text)">${k} s</text>`:'')+(p.model==='cube'?`<rect x="${X-7}" y="43" width="14" height="14" fill="${c}"/>`:`<circle cx="${X}" cy="50" r="8" fill="${c}"/>`)}).join('')}</svg><p class="sm mut">Square - cube, circle - Town. <span class="ok">Green</span> - the shape is good, <span class="bad">red</span> - it bends, breaks or came off.</p>`}
function side(){$('#side').innerHTML=`<h2>Test path</h2><ol class="hist">${route().map(id=>`<li class="${id===S.step&&S.scr!=='done'?'cur':''}"><b>${T[id].n}</b> ${st(id)==='done'?'<span class="ok">✓</span>':''}${st(id)==='done'?`<br><span class="mut">${res(id)}</span>`:st(id)==='wait'?`<br><span class="mut">waits for your verdict</span>`:''}${id==='base'&&st(id)!=='done'?S.bases.map(p=>`<br><span class="mut">${p.base} s: ${saidBase(p.a)}</span>`).join(''):''}${(id==='time'||id==='town')&&S.prints.length?S.prints.filter(p=>p.model===T[id].model).map(p=>`<br><span class="mut">${f1(p.t)} s: ${said(p.a)}</span>`).join(''):''}</li>`).join('')}</ol>`}

/* ---------- DIALOGS ---------- */
let answer=null;
const dlg=h=>{const d=$('#dlg');delete d.dataset.work;d.className='';d.innerHTML=h;if(!d.open)d.showModal()};
const close=v=>{const d=$('#dlg');if(d.open)d.close();delete d.dataset.sec;const a=answer;answer=null;if(a)a(v)};
/* ask(title, html, [[label, value], ...]) -> the value; null when closed without an answer */
const ask=(h,p,btns)=>new Promise(r=>{close();dlg(`<h2>${h}</h2><p>${p}</p><div class="row">${btns.map((x,i)=>`<button class="${i?'sec':''}" data-ans="${i}">${x[0]}</button>`).join('')}</div>`);answer=i=>r(i===undefined?null:btns[i][1])});
const note=t=>{close();dlg(`<p>${esc(t)}</p><div class="row"><button data-go="close">OK</button></div>`)};
const work=t=>{close();dlg(`<p class="mut">${esc(t)}</p><div class="bar busy"><i></i></div>`);$('#dlg').dataset.work='1'};
const done=()=>{const d=$('#dlg');if(d.dataset.work){delete d.dataset.work;if(d.open)d.close()}};

/* ---------- ACTIONS ---------- */
const num=(id,d,lim)=>{const v=parseFloat(String($(id).value).replace(',','.'));return v>0?clamp(v,lim):d};
const top=()=>B.scrollTop();
const go=s=>{S.scr=s;save();draw();top()};
const open=id=>{S.step=id;S.cur=null;S.run=null;if(id==='mini')S.fig=null;if(id==='rest')S.wait=0;noGrey=false;S.t=id==='base'||id==='rest'?S.found||S.start:id==='time'?(S.res.time&&S.res.time.t||S.start):id==='strip'?S.center:id==='tall'?tall().t:S.found;go('print')};
const finish=(id,o)=>{S.res[id]={st:'done',...o};S.saved=false;const l=T[id].later&&T[id].later();if(l){S.later=S.later.filter(x=>x.id!==id);l.forEach(n=>S.later.push({id,d:new Date(Date.now()+n*864e5).toLocaleDateString('sv')}))}};
const readForm=()=>{S.name=$('#nm').value.trim().slice(0,40);S.center=r1(num('#ce',S.center,RULES.limits.time));S.base=Math.round(num('#bs',S.base,RULES.limits.base));S.bl=Math.round(num('#bl',S.bl,RULES.limits.layers))};
const GO={
 begin(){readForm();if(!S.name){note('Give the resin a name first.');return}go('path')},
 edit(){go('resin')},path(){S.cur=null;go('path')},done(){go('done')},
 home(){if(S&&S.scr==='resin'){readForm();if(blank(S))removeRec(S.id);else save()}S=null;draw();top()},
 pick(){pickResin()},
 fresh(){S=NEW();preset();draw();top();$('#nm').focus({preventScroll:true})},
 dash(){B.openView('home')},
 guide(){const at=$('#dlg').dataset.sec;close();openGuide(at)},guideoff(){closeGuide();top()},guideno(){localStorage.setItem('tmLabGuide','1');draw()},
 slice(){prepare(modelKey())},
 toeval(){S.run=null;go('eval')},
 reprint(){S.run=null;S.cur=null;go('print')},
 drop(){S.run=null;S.cur=null;go('path')},
 pause(){const n=$('#nt');if(n&&S.cur)S.cur.note=n.value;S.paused=true;save();S=null;draw();top()},
 wait(){S.res[S.step]={st:'wait',cur:S.cur};S.cur=null;go('path')},
 evlater(){S.cur.note=$('#nt').value;if(S.step==='strip'||timed()){save();S=null;draw();return top()}GO.wait()},
 async ask(){const strip=S.step==='strip',k=await ask(T[S.step].n+(strip?'':', '+(S.step==='base'?S.base:S.step==='rest'?S.wait:f1(S.t))+' s'),strip?'Is the plate off and the resin in the vat?':'Is the plate clean, the resin stirred, and no cured bits in the vat?'+'<br><span class="mut sm">'+'The printer will start printing '+esc(cardModel(modelKey())||modelOf(modelKey()).card)+'.</span>',[['Yes, start',1],['Cancel',0]]);if(k)strip?startStrip():startPrint()},
 stripdone(){go('eval');restoreAt=0;restoreProfile()},
 stripoff(){S.cur=null;go('path');restoreAt=0;restoreProfile()},
 close(){close()},
 nogrey(){finish('grey',{t:S.t,base:S.base,model:'grey',a:{no:'yes'},ph:[],note:'',at:Date.now()});S.cur=null;go('path')},
 manual(){const base=S.step==='base';dlg(`<h2>Your own time</h2><label>${base?'First layers, s (5-60)':'Layer time, s (1-30)'}<input id="mt" inputmode="decimal" value="${base?S.base:f1(S.t||S.start)}"></label><div class="row">${b('mset','Use it')}${b('close','Cancel',1)}</div>`)},
 mset(){if(S.step==='base')S.base=Math.round(num('#mt',S.base,RULES.limits.base));else S.t=r1(num('#mt',S.t,RULES.limits.time));close();S.cur=null;go('print')},
 eval(){const c=S.cur,id=S.step;c.note=$('#nt').value.trim();
  if(timed()){tries().push(c);S.cur=null;S.t=c.t;return go('advice')}
  finish(id,c);if(id==='tall')S.tall=c.a.v==='thin'?r1(clamp(c.t+S.center*RULES.step*RULES.townStep*RULES.tall,RULES.limits.time)):c.t;if(id==='mini')S.figs.push(c);if(id==='steps')S.clr.push(c);S.cur=null;if(id==='strip')S.start=stripStart(S.center,+c.a.bar);go('path')},
 back(){S.cur=tries().pop();S.t=S.cur.t;if(S.step==='base')S.base=S.cur.base;if(S.step==='rest')S.wait=+S.cur.a.s;go('eval')},
 save(){dlg(`<h2>Save the profile</h2><label>Profile name<input id="pn" maxlength="40" value="${esc(nm(S).slice(0,40))}"></label><p class="sm mut">${S.lh.toFixed(2)} mm, ${f1(S.found)} s, first layers ${S.base} s × ${S.bl}</p>${S.lh===.05?`<label class="ck"><input type="checkbox" id="p10" checked><span>Also for 0.10 mm: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl}<br><span class="sm mut">${tallNote(tall())}</span></span></label>`:''}<div class="row">${b('pset','Save')}${b('close','Cancel',1)}</div>`)},
 pset(){saveProfile($('#pn').value.trim(),!!$('#p10')&&$('#p10').checked)},
 async again(){if(await ask('Start over?','The answers and photos of this resin will be deleted.',[['Start over',1],['Cancel',0]])){photosOf(S).forEach(dropPhoto);const o=S;S={...NEW(),id:o.id,rev:o.rev,name:o.name,type:o.type,clear:o.clear,ww:o.ww,thick:o.thick,lh:o.lh};if(o.known)Object.assign(S,{known:o.known,start:o.known,own:o.own});S.from=o.from;S.slug=o.slug;S.buy=o.buy;preset();go('resin')}},
 remove(){erase(S)},
 copy(){exportRec()},zip(){pack()}};
async function erase(r){if(await ask('Delete '+esc(nm(r))+'?','Its answers and photos will be deleted from this browser and from the printer. Saved resin profiles stay.',[['Delete',1],['Cancel',0]])){S=null;removeRec(r.id);draw();top()}}
function resume(r){S=r;if(S&&S.paused){S.paused=false;mark(S);schedule()}if(S&&S.scr==='print'&&!S.cur)S.scr='path';draw();top()}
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
const kindOf=r=>({type:r.type==='flex'?'flex':['tough','abs'].includes(r.type)?'tough':'std',clear:/clear|transparent/i.test(r.color||''),ww:r.wash==='water'});
/* Of two records of one resin the one begun and not finished, like labFind in the dashboard. */
const begun=k=>{const l=Object.values(RECS).filter(k),r=l.find(x=>sum(x).on)||l[0];if(r){close();resume(r)}return!!r};
function useProfile(p){if(begun(r=>r.from===p.name))return;close();
 const t=r1(clamp(+p.regularExposure,RULES.limits.time));S={...NEW(),name:String(p.display||p.name).slice(0,40),lh:+p.layerHeight>.06?.1:.05,base:Math.round(clamp(+p.baseExposure,RULES.limits.base)),bl:Math.round(clamp(+p.baseLayers,RULES.limits.layers)),known:t,start:t,from:p.name,buy:BUY.test(p.buyUrl)?p.buyUrl:'',own:ownOf(p)};preset();save();draw();top()}
function useQueue(q){if(begun(r=>r.slug===q.slug))return;close();
 S={...NEW(),name:q.name.slice(0,40),...kindOf(q),slug:q.slug,buy:BUY.test(q.buy)?q.buy:''};preset();save();draw();top()}
async function useLibrary(e){if(begun(r=>r.from===e.name))return;work('Reading the resin...');
 const j=await webJson(/^[a-z0-9_-]+\.json$/.test(e.file)?e.file:e.name+'.json');done();if(!j||!(+j.regular_exposure>0))return note('Could not download this resin. Check the internet connection and try again.');
 useProfile({...Object.fromEntries(Object.entries(j).map(([k,v])=>[camel(k),v])),name:e.name,display:j.name||e.display})}
/* The dashboard opened the wizard for one resin (labGo in web/parts/lab.js). */
async function enter(w){
 if(w.fresh){done();return GO.fresh()}if(w.slug?begun(r=>r.slug===w.slug):begun(r=>r.from===w.profile))return;
 try{const r=w.slug?(await waiting()).find(x=>x.slug===w.slug):(await onPrinter()).find(x=>x.name===w.profile);if(!r)throw new Error('This resin could not be read. Pick it from the list.');w.slug?useQueue(r):useProfile(r)}
 catch(e){S=null;draw();note(e.message)}}
/* One profile; false = the user did not want to replace the one that is there. */
async function saveOne(id,name,o,same){
 const about={...(o.ok?{tested_by:'Resin lab',tested_on:new Date().toLocaleDateString('sv').slice(0,7)}:{}),...(o.buy?{buy_url:o.buy}:{})};
 const post=m=>B.api('/api/resin-profile/save',{method:'POST',body:form({...profileForm(id,name,o),...about,...m})},15000),what='<b>'+esc(name)+'</b>, '+o.lh.toFixed(2)+' mm: ';work('Saving...');
 const was=same&&(await onPrinter()).find(x=>x.name===id);
 try{await post({mode:'new'})}catch(e){if(!/exists/.test(e.message))throw e;done();
  if(await ask('This profile exists',what+(same?'replace its time and first layers with the new ones?'+(was&&was.calSamples>0&&measured().cal_factor===undefined?' The resin use correction stays, the weighings behind it are cleared.':''):'replace it? Its weighing results will be lost.'),[['Replace',1],['Cancel',0]])!==1)return false;work('Saving...');
  /* The same resin: what was set or weighed since the test began stays. */
  if(was){o={...o,own:{...ownOf(was),...measured()}};if(!o.buy&&BUY.test(was.buyUrl))about.buy_url=was.buyUrl}await post({})}
 const p=((await B.api('/api/resin-profile')).profiles||[]).find(x=>x.name===id);if(p&&!matches(p,o))throw new Error('The printer stored other numbers than the ones sent.');
 return true}
async function saveProfile(name,both){
 const r=S,mine=!!r.from&&name===nm(r).slice(0,40),g=guard(),id=mine?r.from:name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,24);
 if(!id)return $('#pn').focus();if(g)return note(g);
 if(id===TEST)return note('That name is used by the tests. Pick another one.');
 /* Two names in use for a pair: x + x-010, and x-005 + x. */
 const o=tall(),id10=/.-005$/.test(id)?id.slice(0,-4):id.slice(0,36)+'-010';
 try{const one=await saveOne(id,name,{t:r.found,base:r.base,bl:r.bl,lh:r.lh,own:props(),buy:r.buy,ok:st('town')==='done'},mine),two=both&&await saveOne(id10,name,{...o,buy:r.buy},mine);
  if(one){r.saved=true;if(!r.from)r.from=id;mark(r);schedule()}done();await refresh();draw();
  if(one||two)note('Saved: '+[one&&r.lh.toFixed(2)+' mm',two&&'0.10 mm'].filter(Boolean).join(' and ')+'. Pick it under Settings, Resin when you print with this resin.')}
 catch(e){done();note(e.message)}}
