/* ---------- STATE AND SCREENS ---------- */
let S=null;                       // the open resin, null = the table
const NEW=()=>({v:1,id:'r-'+uid(),rev:0,upd:0,dev:DEV,scr:'resin',name:'',type:'std',clear:false,ww:false,lh:.05,center:14,base:35,bl:4,start:14,tall:null,known:null,from:'',slug:'',buy:'',own:{},sel:{},res:{},prints:[],figs:[],clr:[],fig:null,dec:null,later:[],cur:null,run:null,step:null,t:null,found:null,saved:false});
const nm=r=>r.name||'New resin';
/* Nothing entered and nothing printed: not worth a place in the list. */
const blank=r=>!r.name&&!r.prints.length&&!Object.keys(r.res).length;
/* How far a resin is: for the table here and for the resin list of the dashboard. */
const sum=d=>{const o=S;S=d;const k=route(),n=k.filter(i=>st(i)==='done').length,run=d.scr==='run',w=k.some(i=>st(i)==='wait')||['eval','printed'].includes(d.scr)&&!!d.cur;S=o;
 return{k,n,run,w,fin:n===k.length,on:n<k.length&&(n>0||w||run||d.prints.length>0)}};
const runs=()=>{try{localStorage.setItem('tmLabRuns',JSON.stringify(Object.values(RECS).map(r=>{const p=sum(r);return{id:r.id,name:nm(r),from:r.from,slug:r.slug,done:p.n,total:p.k.length,on:p.on}})))}catch(e){}};
const cubeSvg=b=>`<svg viewBox="0 0 160 110" aria-hidden="true"><rect x="10" y="98" width="140" height="6" fill="#8a8a92"/>${[38,59,80,101,122].map(x=>`<path d="M${x} 98V${b?70:80}" stroke="#b9b9c0" stroke-width="3"/>`).join('')}<path d="${b?'M28 14H132V58Q131 66 124 69Q80 96 36 69Q29 66 28 58Z':'M28 14H132V82H28Z'}" fill="#e9e2cf"/></svg>`;
const opt=(q,v,t,s,p)=>`<button class="opt" data-q="${q}" data-v="${v}" aria-pressed="${S.cur.a[q]===v}">${p||''}<span>${t}</span>${s?`<small>${s}</small>`:''}</button>`;
const out=(id,a)=>{try{return esc(T[id].out(a)||'')}catch(e){return''}};
const res=id=>{const r=S.res[id];if(!r||r.st!=='done')return'';
 if(id==='strip')return 'strip no. '+esc(r.a.bar)+', cubes start at '+f1(S.start)+' s';
 if(id==='time'){const n=S.prints.filter(p=>p.model==='cube').length;return (n+(n===1?' cube':' cubes')+', found ')+f1(r.t)+' s'}
 if(id==='town')return 'confirmed '+f1(r.t)+' s';if(id==='steps'&&S.clr.length>1)return S.clr.map(p=>f1(p.t)+' s: '+out(id,p.a)).join('<br>');return out(id,r.a)};
const said=a=>a.stick==='no'?'came off':Object.entries(a).filter(([k])=>TXT[k]).map(([k,v])=>TXT[k][v]||'').join(', ');
const howl=id=>{const h=val(T[id].how);return h?`<h3>What to do</h3><ol class="how">${h.map(x=>`<li>${x}</li>`).join('')}</ol>`:''};
const timed=()=>S.step==='time'||S.step==='town';
const photos=()=>`<h3>Photos</h3><p class="sm mut">On a phone you can take one right away. Photos are shrunk and stay with this test.</p><label class="btn sec file">Add a photo<input id="ph" type="file" accept="image/*" multiple></label><div class="ph">${S.cur.ph.map((p,k)=>`<figure>${photo(p)}${p.kb} KB <button data-del="${k}">Remove</button></figure>`).join('')}</div><h3>Note</h3><textarea id="nt" rows="2" maxlength="2000" aria-label="Note" placeholder="Optional">${esc(S.cur.note)}</textarea>`;
const lf=()=>T[S.step].f.filter(f=>!(f.hide&&f.hide()));
const full=()=>{const a=S.cur.a;if(S.step==='strip')return!!a.bar;if(S.step==='time')return a.stick==='no'||!!(a.stick&&a.inside&&a.bottom);if(S.step==='town')return a.stick==='no'||!!(a.stick&&a.thin&&a.win);return lf().every(f=>a[f.k])};
const b=(go,t,sec,dis)=>`<button class="${sec?'sec':''}" data-go="${go}" ${dis?'disabled':''}>${t}</button>`;

function draw(){const home=!S;if(!home&&!V[S.scr])S.scr='path';$('#main').innerHTML=home?V.home():V[S.scr]();$('#side').hidden=home||S.scr==='path'||S.scr==='resin';$('.cols').classList.toggle('one',$('#side').hidden);if(!$('#side').hidden)side();$('#sync').textContent=syncText();for(const i of root.querySelectorAll('input[type=file]'))i.onchange=picked;fillPhotos()}
const V={
 home:()=>{const rows=Object.values(RECS).sort((x,y)=>y.upd-x.upd);
  const body=rows.map(d=>{const{k,n,run,w,fin}=sum(d);S=d;
   const c=ORD.map(i=>!k.includes(i)?['','','not needed']:st(i)==='done'?['ok','✓','done']:st(i)==='wait'?['wt','…','waits for your verdict']:['td','○','to do']);
   const state=run?'<span class="run">'+(d.step==='strip'?'Strips on the printer':'Printing')+'</span>':fin?`<span class="ok">Finished</span>`:n||w?(n+' of ')+k.length+(w?', waits for your verdict':''):'Not started';
   const h=`<tr><th scope="row">${esc(nm(d))}<small>${state}</small></th><td class="num">${d.found?f1(d.found)+' s':''}</td>${c.map(([q,s,l],i)=>`<td class="c ${q}" title="${COL[ORD[i]]}: ${l}" aria-label="${COL[ORD[i]]}: ${l}">${s}</td>`).join('')}<td><button class="${n||w||run?'':'sec'}" data-resin="${d.id}">${fin?'Result':n||w||run?'Continue':'Start'}</button></td><td><button class="sec x" data-rm="${d.id}" title="Delete this resin" aria-label="Delete ${esc(nm(d))}">✕</button></td></tr>`;S=null;return h}).join('');
  return`<h2>My resins</h2><p class="mut">${rows.length?'Pick a resin. The wizard goes on from where you stopped.':'The wizard finds the exposure time of your resin, shows what it can and cannot do, and turns the result into a profile. It starts with a one-minute strip test; every test print needs your OK.'}</p>${rows.length?`<div class="tw"><table class="mx"><thead><tr><th>Resin</th><th>Time</th>${ORD.map(i=>`<th class="v"><span>${COL[i]}</span></th>`).join('')}<th></th><th></th></tr></thead><tbody>${body}</tbody></table></div><p class="sm mut"><span class="ok">✓</span> done &nbsp; … waits for your verdict &nbsp; ○ to do &nbsp; empty - this resin does not need it</p>`:''}<div class="row">${b('fresh','New resin')}${b('pick','Pick a resin',1)}<label class="btn sec file">Import a copy<input id="imp" type="file" accept=".json,application/json"></label></div>`},
 resin:()=>`<h2>${esc(nm(S))}</h2>${S.known?`<p class="mut">Known so far: ${S.lh.toFixed(2)} mm layers, ${f1(S.known)} s per layer, first layers ${S.base} s × ${S.bl}. The first cube prints with this time, so the strips are optional. The profile on the printer stays as it is until you save a new one.</p>`:''}<div class="f"><label>Name<input id="nm" maxlength="40" value="${esc(S.name)}" placeholder="e.g. Resione G217"></label></div>${S.lh===.05?'<p class="sm mut">The tests print with 0.05 mm layers. The time for 0.10 mm is worked out from them at the end.</p>':''}
  <h3>Resin type</h3><p class="sm mut">It decides which tests the wizard suggests.</p><div class="opts">${Object.entries(TYPES).map(([k,t])=>`<button class="opt" data-type="${k}" aria-pressed="${S.type===k}"><span>${t.n}</span><small>${t.d}<br>${t.s}</small></button>`).join('')}</div>
  <label class="ck"><input type="checkbox" id="cl" ${S.clear?'checked':''}><span>Clear <span class="sm mut">transparent: light goes deeper, may turn yellow</span></span></label>
  <label class="ck"><input type="checkbox" id="ww" ${S.ww?'checked':''}>Water-washable</label>
  <details><summary>Starting numbers</summary><div class="f"><label>Strip centre, s<input id="ce" inputmode="decimal" value="${f1(S.center)}"></label><label>First layers, s<input id="bs" inputmode="numeric" value="${S.base}"></label><label>Number of first layers<input id="bl" inputmode="numeric" value="${S.bl}"></label></div></details>
  <div class="row">${b('begin','Show the test path')}${b('home','All resins',1)}</div>`,
 path:()=>{const n=next(),k=route(),got=k.filter(id=>st(id)==='done').length;let h=`<h2>${esc(nm(S))}</h2><p class="mut">${kindTx(S)}. ${got+' of '+k.length+' tests done'}${S.found?', time '+f1(S.found)+' s':''}.</p><div class="bar"><i style="width:${got/k.length*100}%"></i></div>`;
  for(const e of[1,2,3,4]){const ids=ORD.filter(id=>T[id].et===e&&fits(id));if(!ids.length)continue;h+=`<h3 class="et">${'Stage '+e+'. '}${STAGES[e][0]} <small>${STAGES[e][1]}</small></h3>`+ids.map(id=>{const s=st(id),on=S.sel[id],cur=id===n;return`<div class="step ${cur?'cur':''} ${on?'':'off'}" data-test="${id}">${pic(val(T[id].img))}<div class="tx"><b>${T[id].n}</b><span>${T[id].q}</span><small>${s==='done'?'<span class="ok">✓ '+res(id)+'</span>':s==='wait'?'Printed, waits for your verdict':T[id].time+(T[id].wait?' and a day of waiting':'')+(T[id].raw?', model not tried yet':'')}</small></div><div class="act">${s==='done'?`<button class="sec" data-open="${id}">${id==='mini'?'Another figure':'Repeat'}</button>`:s==='wait'?`<button data-eval="${id}">Judge</button>`:!on?'':cur?`<button data-open="${id}">Start</button>`:S.found&&st('town')==='done'?`<button class="sec" data-open="${id}">Start</button>`:''}${!must(id)&&s==='todo'?`<label class="ck"><input type="checkbox" data-sel="${id}" ${on?'checked':''}>Include</label>`:''}</div></div>`}).join('')}
  if(S.later.length)h+=`<h3 class="et">Check later</h3><ul class="lat">${S.later.map(l=>`<li>${day(l.d)} - ${T[l.id].laterN}</li>`).join('')}</ul>`;
  h+=`<details><summary>Extra tests when something goes wrong</summary><ul class="lat"><li><b>Handles</b> - when prints fall off or will not come off the plate</li><li><b>Wait before exposure</b> - when the sides of a large solid area are rough</li><li><b>Grey threshold</b> - when thin edges disappear</li></ul></details>`;
  return h+`<div class="row">${!n&&got===k.length?b('done','Verdict'):st('town')==='done'?b('done','Finish early',1):''}${b('home','All resins',1)}</div><details><summary>Manage this resin</summary><div class="row">${b('edit','Name and type',1)}${b('copy','Save a copy to a file',1)}${b('again','Start this resin over',1)}${b('remove','Delete',1)}</div></details>`},
 print:()=>{const s=T[S.step],m=S.step==='mini',g=m&&suggest(),strip=S.step==='strip';if(m&&!S.fig)S.fig=g.k;const ready=strip||!!cardModel(modelKey());return`<p class="mut sm">${'Stage '+s.et+'. '}${STAGES[s.et][0]}</p><h2>${s.n}</h2><p>${s.q}</p>${m?`<h3>Which one do we print?</h3><p class="sm mut">The wizard suggests: ${FIG[g.k].n}. ${g.w}</p><div class="opts">${Object.entries(FIG).map(([k,x])=>`<button class="opt" data-fig="${k}" aria-pressed="${S.fig===k}">${pic(x.img)}<span>${x.n}</span><small>${x.lv}. ${x.d}<br>Model by ${x.by}</small></button>`).join('')}</div>`:''}<div class="mod">${m?'':`<img src="${IMG[s.img]}" alt="${s.n}">`}<div>${strip?`<div class="big">${f1(S.center*RULES.bars[0])} - ${f1(S.center*RULES.bars[7])} s</div><p class="mut">8 strips, each one longer</p>`:`<div class="big">${f1(S.t)} s</div><p class="mut">per layer</p><p class="sm">${setup().lh.toFixed(2)+' mm layers, first '+setup().bl+' at '+S.base+' s'}</p>`}<p class="sm">${S.step==='time'?'About 2 h':s.time[0].toUpperCase()+s.time.slice(1)}</p></div></div>${howl(S.step)}${strip?'':model()}${timed()?line():''}<div class="row">${b('ask',strip?'Run the test':'Print',0,!ready)}${strip?'':b('manual','Change the time',1)}${b('path','To the test path',1)}</div>`},
 run:()=>S.step==='strip'?`<h2>Now at the printer</h2><ol class="how"><li>The plate is off, resin is in the vat</li><li>On the printer screen: <b>System</b>, <b>Advanced</b>, group <b>Resin</b>, <b>Exposure test</b></li><li>It shows <b>8 bars: ${(S.center*.4).toFixed(1)}-${(S.center*1.6).toFixed(1)}s</b>. Press <b>Start</b> and wait about a minute</li><li>At the end press <b>Skip</b>, not Pick: the wizard keeps the result itself</li><li>${T.strip.how[2]}</li></ol><div class="row">${b('stripdone','Done, I have the strips')}${b('stripoff','Cancel the test',1)}</div>`
  :`<h2>Printing: ${T[S.step].n}${S.run&&S.run.dry?' (dry run)':''}</h2><div class="bar"><i id="pb"></i></div><p id="pt" class="mut">&nbsp;</p><p class="sm mut">You can close this page: the wizard goes on from here when you come back. Do come back before your next print - only then does the printer get your own resin profile back.</p><div class="row">${b('dash','To the dashboard',1)}${b('home','All resins',1)}</div>`,
 ended:()=>{const how=S.run&&S.run.ended;return`<h2>${({stopped:'The print was stopped',power:'The power went out during the print',resin:'The printer ran out of resin',error:'The printer reported an error',dry:'The dry run is over'})[how]||'How did the print end?'}</h2><p>${how==='dry'?'Nothing was cured, so there is nothing to judge.':how==='unknown'?'The printer has no record of it. If the part is whole, judge it.':'If the part is whole enough, it can still be judged.'}</p><div class="row">${b('reprint','Print again')}${how==='dry'?'':b('toeval','Judge anyway',1)}${b('drop','To the test path',1)}</div>`},
 printed:()=>`<h2>${T[S.step].n}: printed</h2>${howl(S.step)}<p class="mut">It can be judged in a day. Another test can print meanwhile.</p><div class="row">${b('wait','I will judge it later')}${b('toeval','Judge now',1)}</div>`,
 eval:()=>{const id=S.step,a=S.cur.a;let h=`<h2>Judge: ${T[id].n}${timed()?', '+f1(S.cur.t)+' s':''}</h2>`;
  if(id==='strip')h+=`<h3>Which strip is the first one that is whole and clean?</h3><p class="sm mut">Count the holes. Shorter ones come out crooked or patchy.</p><div class="opts o4">${RULES.bars.map((m,i)=>opt('bar',String(i+1),'No. '+(i+1),f1(S.center*m)+' s')).join('')}</div>`;
  else if(timed()){h+=`<p class="mut">Judge it washed and dry, before curing.</p><h3>1. Did it stay on the plate?</h3><div class="opts">${opt('stick','yes','Yes','printed to the end')}${opt('stick','no','No','came off or never stuck')}</div>`+(a.stick==='no'?'':id==='time'?`<h3>2. Look right through the cube. Are the channels open?</h3><div class="opts">${opt('inside','open','Open','holes visible almost everywhere',pic('c56'))}${opt('inside','part','Partly','some holes filled in',pic('c77'))}${opt('inside','clog','Filled in','only a corner is open, or nothing',pic('c98'))}</div><h3>3. Look from the side at the half that had supports</h3><div class="opts">${opt('bottom','flat','Flat','edges and middle the same',cubeSvg(0))}${opt('bottom','bow','Bent','edges curled up, middle bulging',cubeSvg(1))}</div>`:`<div class="mod"><img src="${IMG.town98}" alt="Town" class="wide"></div><p class="sm mut">Where to look: the wheel and the frame at the ends, the windows in the middle. In the photo: a Town printed at 9.8 s.</p><h3>2. Thin parts: the spokes of the wheel and the frame</h3><div class="opts">${opt('thin','ok','Fine','straight, not broken')}${opt('thin','broken','Broken or bent','parts missing or crooked')}</div><h3>3. The windows of the building</h3><div class="opts">${opt('win','open','Open','separate windows visible')}${opt('win','clog','Filled in','merged or barely visible')}</div>`)}
  else h+=`<div class="mod"><img src="${IMG[id==='mini'?FIG[a.fig].img:T[id].img]}" alt="${T[id].n}"></div>`+lf().map((f,i)=>`<h3>${i+1}. ${val(f.t)}</h3>`+(f.num?`<input class="nr" data-num="${f.k}" aria-label="${val(f.t)}" inputmode="numeric" maxlength="3" placeholder="${f.ph}" value="${esc(a[f.k]||'')}">`:`<div class="opts o4">${f.o.map(o=>opt(f.k,...o)).join('')}</div>`)).join('');
  return h+photos()+`<div class="row"><button id="evb" data-go="eval" ${full()?'':'disabled'}>Next</button>${b('evlater','Judge later',1)}</div>`},
 advice:()=>{const a=advise(S.prints,S.center);return`<h2>${a.h}</h2><p>${a.why}</p>${line()}<div class="row">${a.go.map((g,k)=>`<button class="${g.sec?'sec':''}" data-adv="${k}">${g.l}</button>`).join('')}${b('manual','Enter my own time',1)}${b('back','Fix the answers',1)}</div>`},
 done:()=>{const k=route().filter(id=>st(id)==='done'),no=route().filter(id=>st(id)!=='done'),v=verd(),c=cover();return`<p class="mut sm">${esc(nm(S))}</p><h2 class="vd">${v.h}</h2><div class="mod">${c?photo(c):''}<div><div class="big">${S.found?f1(S.found)+' s':'-'}</div>${v.good.length?`<p><b class="ok">What is good</b><br>${v.good.join('<br>')}</p>`:''}${v.bad.length?`<p><b class="bad">What to keep in mind</b><br>${v.bad.join('<br>')}</p>`:''}</div></div>
  ${SET.owner?`<h3>Your decision</h3><div class="opts">${[['yes','Publish','ready for the resin page'],['more','Keep testing','left open'],['no','Do not publish','with the reason for the maker']].map(o=>`<button class="opt" data-dec="${o[0]}" aria-pressed="${S.dec===o[0]}"><span>${o[1]}</span><small>${o[2]}</small></button>`).join('')}</div>`:''}<h3>Profile</h3><table><tr><td>Layer height</td><td>${S.lh.toFixed(2)} mm</td></tr><tr><td>Layer time</td><td>${S.found?f1(S.found)+' s':'-'}</td></tr><tr><td>First layers</td><td>${S.base} s × ${S.bl}</td></tr></table>${S.lh===.05&&S.found?`<p class="sm mut">For 0.10 mm layers: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl} - ${tallNote(tall())}.</p>`:''}
  <h3>What the tests showed</h3><table>${k.map(id=>`<tr><td>${T[id].n}</td><td>${res(id)}</td></tr>`).join('')}</table>${no.length?`<p class="mut">Not finished: ${no.map(id=>T[id].n).join(', ')}.</p>`:''}${S.later.length?`<p class="mut">Still to check: ${S.later.map(l=>day(l.d)+' - '+T[l.id].laterN).join('; ')}.</p>`:''}
  <div class="row">${b('save',S.saved?'Profile saved':'Save the profile on the printer',0,S.saved||!S.found)}${b('zip','Download the package',1)}${b('path','To the test path',1)}${b('home','All resins',1)}</div><p class="sm mut">In the package: the verdict, the profile, the answers of every test, notes and photos.</p>`}};
const cover=()=>{const c=S.figs.filter(f=>f.a.ok==='yes'&&f.ph.length).at(-1)||S.prints.filter(p=>p.ph.length&&S.found&&Math.abs(p.t-S.found)<.05).at(-1);return c?c.ph[0]:null};

/* Where the model for this test comes from: already on the card, sliced here, or the user's file. */
function model(){const key=modelKey(),m=modelOf(key),on=cardModel(key),l=cards(),pick=`<select id="cm" aria-label="Model on the card"><option value="">Choose a model already on the printer</option>${l.map(n=>`<option value="${esc(n)}" ${n===on?'selected':''}>${esc(n)}</option>`).join('')}</select>`,or=l.length?`<p class="sm mut">Or:</p>${pick}`:'';
 const body=on?`<p><span class="ok">✓</span> <b>${esc(on)}</b> is on the printer</p><details><summary>Use another model</summary>${pick}<div class="row">${b('slice',m.file?'Slice it again':'Open the slicer',1)}</div></details>`
  :m.file?`<p class="sm mut">It is not on the printer yet. The wizard opens it in the slicer with the right settings: you look at it and press Send to printer.</p><div class="row">${b('slice','Slice the model')}</div>${or}`
  :`<p class="sm">This model belongs to ${m.by}, so it does not come with the wizard. ${m.url?`<a href="${m.url}" target="_blank" rel="noopener noreferrer">Get it from the author</a>, then slice it here.`:'If you have the file, slice it here.'}${m.size?' '+('Scale it to '+m.size+' mm long to fit the plate.'):''}</p><div class="row">${b('slice','Open the slicer')}</div>${or}`;
 return`<h3>Model</h3>`+body}
function verd(){const g=[],w=[],d=id=>S.res[id]&&S.res[id].st==='done'&&S.res[id].a,p=S.prints.filter(x=>x.model==='town').at(-1);let x;const o=id=>out(id,x);
 if(p&&p.a.stick==='yes'){if(p.a.thin==='broken')w.push('Thin parts break');else if(p.a.win==='clog')w.push('Small windows fill in');else g.push('Thin parts and windows are fine')}
 if(x=d('fine'))(x.crack==='none'?g:w).push(o('fine'));if(x=d('det'))(x.gap==='no'||x.beam==='no'?w:g).push(o('det'));if(x=d('walls'))(x.wall==='no'?w:g).push(o('walls'));
 if(x=d('bend'))(x.mm==='no'||x.back==='no'?w:g).push(o('bend'));if(x=d('clip'))(+x.n>=10&&x.hold==='yes'?g:w).push(o('clip'));if(x=d('pull'))(x.r==='ok'?g:w).push(o('pull'));const c=S.clr.filter(p=>S.found&&Math.abs(p.t-S.found)<.05).at(-1)||S.clr.at(-1);if(c)(c.a.read==='no'||c.a.yellow!=='no'?w:g).push(out('steps',c.a));
 S.figs.forEach(f=>(f.a.ok==='yes'?g:w).push(out('mini',f.a)));
 return{good:g,bad:w,h:st('town')!=='done'?'No verdict yet: the time is not confirmed':w.length?'The resin works, with limits':'The resin works'}}
const good=p=>p.a.stick==='yes'&&(p.model==='cube'?p.a.bottom==='flat':p.a.thin==='ok');
function line(){
 const ps=S.prints;if(!ps.length)return'';const ts=ps.map(p=>p.t),lo=Math.max(0,Math.min(...ts)-1.5),hi=Math.max(...ts)+1.5,x=t=>30+(t-lo)/(hi-lo)*540,seen={},lab='Times tried';
 return`<h3>${lab}</h3><svg class="line" viewBox="0 0 600 96" role="img" aria-label="${lab}"><path d="M30 50H570" stroke="var(--line2)" stroke-width="2"/><text x="30" y="90" font-size="13" fill="var(--muted)">shorter</text><text x="570" y="90" font-size="13" text-anchor="end" fill="var(--muted)">longer</text>${ps.map(p=>{const k=f1(p.t),n=seen[k]=(seen[k]||0)+1,c=good(p)?'var(--ok)':'var(--bad)',X=x(p.t)+(n-1)*20;return(n===1?`<text x="${X}" y="30" font-size="15" font-weight="600" text-anchor="middle" fill="var(--text)">${k} s</text>`:'')+(p.model==='cube'?`<rect x="${X-7}" y="43" width="14" height="14" fill="${c}"/>`:`<circle cx="${X}" cy="50" r="8" fill="${c}"/>`)}).join('')}</svg><p class="sm mut">Square - cube, circle - Town. <span class="ok">Green</span> - the shape is good, <span class="bad">red</span> - it bends, breaks or came off.</p>`}
function side(){$('#side').innerHTML=`<h2>Test path</h2><ol class="hist">${route().map(id=>`<li class="${id===S.step&&S.scr!=='done'?'cur':''}"><b>${T[id].n}</b> ${st(id)==='done'?'<span class="ok">✓</span>':''}${st(id)==='done'?`<br><span class="mut">${res(id)}</span>`:st(id)==='wait'?`<br><span class="mut">waits for your verdict</span>`:''}${(id==='time'||id==='town')&&S.prints.length?S.prints.filter(p=>p.model===T[id].model).map(p=>`<br><span class="mut">${f1(p.t)} s: ${said(p.a)}</span>`).join(''):''}</li>`).join('')}</ol>`}

/* ---------- DIALOGS ---------- */
let answer=null;
const dlg=h=>{const d=$('#dlg');delete d.dataset.work;d.innerHTML=h;if(!d.open)d.showModal()};
const close=v=>{const d=$('#dlg');if(d.open)d.close();const a=answer;answer=null;if(a)a(v)};
/* ask(title, html, [[label, value], ...]) -> the value; null when closed without an answer */
const ask=(h,p,btns)=>new Promise(r=>{close();dlg(`<h2>${h}</h2><p>${p}</p><div class="row">${btns.map((x,i)=>`<button class="${i?'sec':''}" data-ans="${i}">${x[0]}</button>`).join('')}</div>`);answer=i=>r(i===undefined?null:btns[i][1])});
const note=t=>{close();dlg(`<p>${esc(t)}</p><div class="row"><button data-go="close">OK</button></div>`)};
const work=t=>{close();dlg(`<p class="mut">${esc(t)}</p><div class="bar busy"><i></i></div>`);$('#dlg').dataset.work='1'};
const done=()=>{const d=$('#dlg');if(d.dataset.work){delete d.dataset.work;if(d.open)d.close()}};

/* ---------- ACTIONS ---------- */
const num=(id,d,lim)=>{const v=parseFloat(String($(id).value).replace(',','.'));return v>0?clamp(v,lim):d};
const top=()=>B.scrollTop();
const go=s=>{S.scr=s;save();draw();top()};
const open=id=>{S.step=id;S.cur=null;S.run=null;if(id==='mini')S.fig=null;S.t=id==='time'?(S.res.time&&S.res.time.t||S.start):id==='strip'?S.center:id==='tall'?tall().t:S.found;go('print')};
const finish=(id,o)=>{S.res[id]={st:'done',...o};S.saved=false;const l=T[id].later&&T[id].later();if(l){S.later=S.later.filter(x=>x.id!==id);l.forEach(n=>S.later.push({id,d:new Date(Date.now()+n*864e5).toLocaleDateString('sv')}))}};
const readForm=()=>{S.name=$('#nm').value.trim().slice(0,40);S.center=r1(num('#ce',S.center,RULES.limits.time));S.base=Math.round(num('#bs',S.base,RULES.limits.base));S.bl=Math.round(num('#bl',S.bl,RULES.limits.layers))};
const GO={
 begin(){readForm();if(!S.name){note('Give the resin a name first.');return}go('path')},
 edit(){go('resin')},path(){S.cur=null;go('path')},done(){go('done')},
 home(){if(S&&S.scr==='resin'){readForm();if(blank(S))removeRec(S.id);else save()}S=null;draw();top()},
 pick(){pickResin()},
 fresh(){S=NEW();preset();draw();top();$('#nm').focus({preventScroll:true})},
 dash(){B.openView('home')},
 slice(){prepare(modelKey())},
 toeval(){S.run=null;go('eval')},
 reprint(){S.run=null;S.cur=null;go('print')},
 drop(){S.run=null;S.cur=null;go('path')},
 wait(){S.res[S.step]={st:'wait',cur:S.cur};S.cur=null;go('path')},
 evlater(){S.cur.note=$('#nt').value;if(S.step==='strip'||timed()){save();S=null;draw();return top()}GO.wait()},
 async ask(){const strip=S.step==='strip',k=await ask(T[S.step].n+(strip?'':', '+f1(S.t)+' s'),strip?'Is the plate off and the resin in the vat?':'Is the plate clean, the resin stirred, and no cured bits in the vat?'+'<br><span class="mut sm">'+'The printer will start printing '+esc(cardModel(modelKey()))+'.</span>',[['Yes, start',1],['Cancel',0]]);if(k)strip?startStrip():startPrint()},
 stripdone(){go('eval');restoreAt=0;restoreProfile()},
 stripoff(){S.cur=null;go('path');restoreAt=0;restoreProfile()},
 close(){close()},
 manual(){dlg(`<h2>Your own time</h2><label>Layer time, s (1-30)<input id="mt" inputmode="decimal" value="${f1(S.t||S.start)}"></label><div class="row">${b('mset','Use it')}${b('close','Cancel',1)}</div>`)},
 mset(){S.t=r1(num('#mt',S.t,RULES.limits.time));close();S.cur=null;go('print')},
 eval(){const c=S.cur,id=S.step;c.note=$('#nt').value.trim();
  if(timed()){S.prints.push(c);S.cur=null;S.t=c.t;return go('advice')}
  finish(id,c);if(id==='tall')S.tall=c.a.v==='thin'?r1(clamp(c.t+S.center*RULES.step*RULES.townStep*RULES.tall,RULES.limits.time)):c.t;if(id==='mini')S.figs.push(c);if(id==='steps')S.clr.push(c);S.cur=null;if(id==='strip')S.start=stripStart(S.center,+c.a.bar);go('path')},
 back(){S.cur=S.prints.pop();S.t=S.cur.t;go('eval')},
 save(){dlg(`<h2>Save the profile</h2><label>Profile name<input id="pn" maxlength="40" value="${esc(nm(S).slice(0,40))}"></label><p class="sm mut">${S.lh.toFixed(2)} mm, ${f1(S.found)} s, first layers ${S.base} s × ${S.bl}</p>${S.lh===.05?`<label class="ck"><input type="checkbox" id="p10" checked><span>Also for 0.10 mm: ${f1(tall().t)} s, first layers ${S.base} s × ${tall().bl}<br><span class="sm mut">${tallNote(tall())}</span></span></label>`:''}<div class="row">${b('pset','Save')}${b('close','Cancel',1)}</div>`)},
 pset(){saveProfile($('#pn').value.trim(),!!$('#p10')&&$('#p10').checked)},
 async again(){if(await ask('Start over?','The answers and photos of this resin will be deleted.',[['Start over',1],['Cancel',0]])){photosOf(S).forEach(dropPhoto);const o=S;S={...NEW(),id:o.id,rev:o.rev,name:o.name,type:o.type,clear:o.clear,ww:o.ww,lh:o.lh};if(o.known)Object.assign(S,{known:o.known,start:o.known,own:o.own});S.from=o.from;S.slug=o.slug;S.buy=o.buy;preset();go('resin')}},
 remove(){erase(S)},
 copy(){exportRec()},zip(){pack()}};
async function erase(r){if(await ask('Delete '+esc(nm(r))+'?','Its answers and photos will be deleted from this browser and from the printer. Saved resin profiles stay.',[['Delete',1],['Cancel',0]])){S=null;removeRec(r.id);draw();top()}}
function resume(r){S=r;if(S&&S.scr==='print'&&!S.cur)S.scr='path';draw();top()}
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
 const about={...(o.ok?{tested_by:'TinyMakerLab',tested_on:new Date().toLocaleDateString('sv').slice(0,7)}:{}),...(o.buy?{buy_url:o.buy}:{})};
 const post=m=>B.api('/api/resin-profile/save',{method:'POST',body:form({...profileForm(id,name,o),...about,...m})},15000),what='<b>'+esc(name)+'</b>, '+o.lh.toFixed(2)+' mm: ';work('Saving...');
 const was=same&&(await onPrinter()).find(x=>x.name===id);
 try{await post({mode:'new'})}catch(e){if(!/exists/.test(e.message))throw e;done();
  if(await ask('This profile exists',what+(same?'replace its time and first layers with the new ones?'+(was&&was.calSamples>0?' The resin use correction stays, the weighings behind it are cleared.':''):'replace it? Its weighing results will be lost.'),[['Replace',1],['Cancel',0]])!==1)return false;work('Saving...');
  /* The same resin: what was set or weighed since the test began stays. */
  if(was){o={...o,own:ownOf(was)};if(!o.buy&&BUY.test(was.buyUrl))about.buy_url=was.buyUrl}await post({})}
 const p=((await B.api('/api/resin-profile')).profiles||[]).find(x=>x.name===id);if(p&&!matches(p,o))throw new Error('The printer stored other numbers than the ones sent.');
 return true}
async function saveProfile(name,both){
 const r=S,mine=!!r.from&&name===nm(r).slice(0,40),g=guard(),id=mine?r.from:name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,24);
 if(!id)return $('#pn').focus();if(g)return note(g);
 if(id===TEST)return note('That name is used by the tests. Pick another one.');
 /* Two names in use for a pair: x + x-010, and x-005 + x. */
 const o=tall(),id10=/.-005$/.test(id)?id.slice(0,-4):id.slice(0,36)+'-010';
 try{const one=await saveOne(id,name,{t:r.found,base:r.base,bl:r.bl,lh:r.lh,own:r.own,buy:r.buy,ok:st('town')==='done'},mine),two=both&&await saveOne(id10,name,{...o,buy:r.buy},mine);
  if(one){r.saved=true;if(!r.from)r.from=id;mark(r);schedule()}done();await refresh();draw();
  if(one||two)note('Saved: '+[one&&r.lh.toFixed(2)+' mm',two&&'0.10 mm'].filter(Boolean).join(' and ')+'. Pick it under Settings, Resin when you print with this resin.')}
 catch(e){done();note(e.message)}}
