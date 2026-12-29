/* ---------- TIME RULES ----------
   Everything the wizard decides about exposure sits here, so a number can be changed
   in one place. How sure each one is:
   - stripsBelow, step: checked on ONE resin so far (a clear water-washable one,
     11.9 -> 9.8 -> 7.7 -> 5.6 s, right answer 7.7 s);
   - tall: printed with two opaque resins, for clear ones still a guess;
   - three pixels, 0.38 mm: what the screen must print, measured with one resin (Tough74);
   - baseAdd, baseUp, baseDown, tallStep: guesses, never checked. */
const RULES={
 bars:[.4,.55,.7,.85,1,1.15,1.35,1.6],  // the printer's strip test, share of the centre (Interface.ino expTestBarSecs)
 stripsBelow:2,    // cubes start this many strips below the first clean one
 step:.15,         // one step of the search = this share of the strip centre
 minTime:1.5,      // never suggest a shorter layer than this, s
 midGap:1,         // a time in between only when the two are further apart than this, s
 baseAdd:5,        // GUESS: did not stick -> first layers this much longer, s
 baseUp:{easy:1.4,fell:1.8},   // GUESS: a pad went with no push / fell off -> first layers this many times longer
 baseDown:.7,      // GUESS: both pads held tight -> first layers this many times shorter
 tallStep:.5,      // GUESS: Fine details at 0.10 mm broke -> longer by this share of a step
 tall:1.35,        // a 0.10 mm layer needs this many times the 0.05 mm time, and half the first layers
 limits:{time:[1,30],base:[5,60],layers:[1,8]}};   // what the firmware accepts
const clamp=(v,[a,b])=>Math.min(b,Math.max(a,v));
const stripStart=(center,bar)=>r1(clamp(center*RULES.bars[Math.max(0,bar-1-RULES.stripsBelow)],RULES.limits.time));

/* ---- the places of the Screen edges part ----
   The answer is one character for each: 0 whole, 1 a small flaw, 2 missing. x %, y % on its picture. */
const EDGE=[['top left',2.5,4],['top',50,2],['top right',97.5,4],['left',1.5,50],['right',98.5,50],['bottom left',2.5,96],['bottom',50,98],['bottom right',97.5,96]];
const edgeAt=(e,v)=>EDGE.filter((_,i)=>String(e||'')[i]===v).map(x=>x[0]).join(', ');
const edgeBad=e=>/[12]/.test(e||'');

/* prints: [{t, base, model:'cube'|'edges'|'town', a:{stick,inside,bottom,e,thin,win,feel}}], the last one
   is judged. A resin has ONE time, the longest that still works: the cube says how long the middle of
   the screen allows, the edges, where the light is often weaker, say if that is enough there. Fine
   details only shows what the resin can do with it.
   Returns the heading, the reason, list: lines to know, seen: [what, answer, good?], strain: 1 = pieces
   may be in the vat, and the buttons: {l, t, base?, end?, both?: ends the edges too, step?: another
   test, sec?}. */
function advise(prints,center){
  const p=prints[prints.length-1],X=f1(p.t),Z=r1(center*RULES.step),[,max]=RULES.limits.time,stuck=prints.filter(x=>x.a.stick==='yes');
  const cube=t=>'Cube at '+f1(t)+' s',edges=t=>'Screen edges at '+f1(t)+' s',take=t=>'Take '+f1(t)+' s';
  if(p.a.stick==='no'){const b=clamp(p.base+RULES.baseAdd,RULES.limits.base);return{h:'First make it stick',why:'The print did not stay on the plate, so it says nothing about the layer time. The time stays the same, only the first layers get longer.'+(b===p.base?' '+'The first layers are already at the longest the printer allows: check that the plate is level and clean.':''),go:[{l:'Repeat, first layers '+b+' s',t:p.t,base:b}]}}
  if(p.model==='town')return{h:'Fine details at '+X+' s',why:'The time does not change here: it is set by the cube and the screen edges. This test shows what the resin can do with it.',
    seen:[['Thin parts','thin',{ok:'all there',lim:'only the thinnest missing',broken:'the thicker ones are missing or bent too'}],['Openings','win',{open:'all open',lim:'only the smallest closed',clog:'the wider ones close too'}],['Feel','feel',{firm:'firm',soft:'too soft, large or tall parts may warp'}]].filter(([,k,w])=>w[p.a[k]]).map(([n,k,w])=>[n,w[p.a[k]],!['broken','clog','soft'].includes(p.a[k])]),
    go:[{l:'Continue',end:1,t:p.t}]};

  /* One answer for every time, the newest. */
  const by={};stuck.filter(x=>x.model==='cube').forEach(x=>{by[f1(x.t)]=x});
  const cubes=Object.values(by),flat=cubes.filter(x=>x.a.bottom==='flat'),ts=(l,f)=>l.filter(f).map(x=>x.t);
  const works=ts(flat,x=>x.a.inside!=='clog'),clogs=ts(flat,x=>x.a.inside==='clog'),bows=ts(cubes,x=>x.a.bottom==='bow');
  const best=works.length?Math.max(...works):null,over=t=>{const l=clogs.filter(c=>c>t);return l.length?Math.min(...l):null};
  /* The next longer time worth a cube; null = nowhere to go. */
  const longer=t=>{const c=by[f1(t)],hi=over(t);if(c&&c.a.inside!=='open')return null;const n=hi===null?r1(Math.min(t+Z,max)):hi-t>RULES.midGap?r1((t+hi)/2):null;return n!==null&&n>t?n:null};
  /* The edges are known at this time, so it is the time of the resin. */
  const settled=(t,e)=>{const miss=edgeAt(e,'2'),flaw=edgeAt(e,'1'),part=by[f1(t)]&&by[f1(t)].a.inside!=='open',hi=over(t);
    if(!miss&&!flaw)return{h:'Resin time: '+f1(t)+' s',why:'The edges are whole'+(best!==null&&f1(best)===f1(t)?', and in the middle '+f1(t)+' s is the longest time that still works':'')+'. This is the time of this resin.',go:[{l:take(t),end:1,t}]};
    return{h:'Resin time: '+f1(t)+' s',why:'The edges are not perfect, but there is nowhere longer to go: '+(part?'at '+f1(t)+' s the channels in the middle are already partly filled':hi!==null?'at '+f1(hi)+' s the channels in the middle were filled in':'the printer allows no longer time')+'. This is the best single time for this resin on this screen.',
      list:[...(miss?['Large parts: keep small details out of these places: '+miss+'.']:[]),...(flaw?['Small flaws are possible here: '+flaw+'.']:[]),...(part?['Narrow openings in the middle may partly close.']:[])],go:[{l:take(t),end:1,t}]}};

  if(p.model==='edges'){
    if(!edgeBad(p.a.e))return settled(p.t,p.a.e);
    const miss=edgeAt(p.a.e,'2'),short=miss?'The frame is missing here: '+miss+'. So '+X+' s is too short for the edges.':'The frame has small flaws here: '+edgeAt(p.a.e,'1')+'. So '+X+' s is a little short for the edges.';
    if(best!==null&&best>p.t+.05)return{h:'Longer: '+f1(best)+' s',why:short+' The cube at '+f1(best)+' s still worked, so print the edges with that time.',strain:1,go:[{l:edges(best),t:best},{l:take(p.t),end:1,t:p.t,sec:1}]};
    const n=longer(p.t),hi=over(p.t);if(n===null)return{...settled(p.t,p.a.e),strain:1};
    return{h:'Longer: '+f1(n)+' s',why:short+' In the middle there is still room: '+(by[X]?'at '+X+' s the channels were open'+(hi!==null?', and only at '+f1(hi)+' s they filled in':''):'no cube has shown yet that it is too long')+'. First a cube at '+f1(n)+' s, then the edges with the same time.',strain:1,
      go:[{l:cube(n),t:n,step:'time'},{l:take(p.t),end:1,t:p.t,sec:1}]}}

  if(p.a.bottom==='bow'&&p.a.inside==='clog')return{h:'The time stays as it is',why:'The inside is filled in (too long) and the bottom is bent (too short). Time alone will not fix that. Check that the resin is stirred, the film is not stretched, the room is not cold, and the cube was washed well.',go:[{l:'Repeat at '+X+' s',t:p.t}]};
  const bent=p.a.bottom==='bow'?'At '+X+' s the bottom of the cube is bent at the supports, so that is too short. ':'',low=bows.length?Math.max(...bows):null;
  if(best!==null){
    const B=f1(best),c=by[B],n=longer(best),hi=over(best),seen=stuck.filter(x=>x.model==='edges'&&f1(x.t)===B).at(-1);
    if(n!==null&&hi===null)return{h:'Longer: '+f1(n)+' s',why:bent+(f1(p.t)===B?'The bottom is flat and the channels are fully open':'At '+B+' s the channels were fully open')+', so there is room to go longer. A longer time makes the part firmer and helps the weaker edges of the screen. The test goes up until the channels start to fill in.',go:[{l:cube(n),t:n},{l:edges(best),end:1,t:best,sec:1}]};
    if(seen){const r=settled(best,seen.a.e);r.go[0].both=1;return r}
    const down=r1(best-Z),other=n!==null?n:c.a.inside==='part'&&down>=RULES.minTime&&(low===null||down>low+.05)?down:null;
    return{h:B+' s is the longest that works in the middle',why:bent+(c.a.inside==='part'?'The bottom is flat and the channels are partly filled: longer would fill them in.':hi!==null?'The bottom is flat and the channels are open, and at '+f1(hi)+' s they were filled in.':'The bottom is flat and the channels are open, and the printer allows no longer time.')+' Next, check that the same time is enough at the edges of the screen.',
      go:[{l:edges(best),end:1,t:best},...(other!==null&&!by[f1(other)]?[{l:cube(other),t:other,sec:1}]:[])]}}
  if(clogs.length){
    const hi=Math.min(...clogs),n=low===null?r1(hi-Z):hi-low>RULES.midGap?r1((hi+low)/2):null,on={l:edges(hi),end:1,t:hi};
    if(n===null||n<RULES.minTime)return{h:f1(hi)+' s is the best there is',why:'The channels are filled in, but there is nowhere shorter to go'+(low!==null?': at '+f1(low)+' s the bottom was already bent.':'.')+' Next, check that the same time is enough at the edges of the screen.',go:[on]};
    return{h:(low===null?'Shorter: ':'In between: ')+f1(n)+' s',why:low===null?'The bottom is flat, but the channels are filled in: resin inside cures where it should not. If '+f1(hi)+' s is good enough for you, go on with it.':'At '+f1(hi)+' s the channels were filled in, and at '+f1(low)+' s the bottom was bent.',go:[{l:cube(n),t:n},{...on,sec:1}]}}
  const n=r1(clamp(low+Z,RULES.limits.time));return{h:'Longer: '+f1(n)+' s',why:'The bottom is bent, and there is no flat cube yet.',go:[{l:cube(n),t:n}]};
}

/* First layers. tries: [{base, a:{fell,six,nine}}], the last one is judged. Two pads, 9 and 6 mm, with
   a handle that is pushed sideways with one finger. How hard they come off does not matter (a
   scraper or cold air takes off anything that holds): the test looks for the shortest time at
   which both still hold tight. fell: no|yes (during the print); six, nine: push (needed a push, then
   snapped off) | easy (went with almost no push). The 6 mm pad goes first, so the 9 mm one going
   easily while the 6 mm one held means the plate, not the time. Records from 0.1.8 and older say
   {stick,off,slot}: baseNorm reads them as held tight, or fell. Once a time holds too weakly the
   answer is the shortest one that held tight: one step of margin. Buttons: {l, base, end?}. */
const baseNorm=a=>a.fell?a:a.stick==='no'?{fell:'yes'}:{fell:'no',six:'push',nine:'push'};
/* soft: the 6 mm pad needed a push, but less than at the time above - the felt limit. */
const baseOdd=a=>a.fell==='no'&&a.nine==='easy'&&a.six==='push',baseWeak=a=>!baseOdd(a)&&(a.fell==='yes'||a.six==='easy'||a.six==='soft'||a.nine==='easy'),baseTight=a=>!baseOdd(a)&&!baseWeak(a);
/* The shortest time that held tight and is longer than b: what a softer hold goes back to. */
const baseAbove=(tries,b)=>{const up=tries.filter(x=>baseTight(baseNorm(x.a))&&x.base>b).map(x=>x.base);return up.length?Math.min(...up):0};
function adviseBase(tries){
  const N=tries.map(x=>({base:x.base,a:baseNorm(x.a)})),p=N[N.length-1],b=p.base,[min,max]=RULES.limits.base,lim=v=>clamp(Math.round(v+1e-9),[min,max]);
  const odd=x=>baseOdd(x.a),weak=x=>baseWeak(x.a),tight=x=>baseTight(x.a);
  const vat=' Take the pieces out of the vat before the next print.';
  const take=(n,why)=>({h:'First layers: '+n+' s',why,go:[{l:'Take '+n+' s',base:n,end:1}]}),again=(h,n,why)=>({h,why,go:[{l:'Print at '+n+' s',base:n}]});
  if(p.a.six==='soft'&&p.a.nine!=='easy'&&p.a.fell==='no'){const hi=baseAbove(tries,b);if(hi)return{h:'Which time do you take?',why:b+' s held, but weaker than '+hi+' s.',go:[{l:'Take '+hi+' s, holds tighter',base:hi,end:1},{l:'Take '+b+' s, good enough',base:b,end:1,sec:1}]}}
  if(odd(p))return again('Check the plate',b,'The 9 mm pad went easily while the 6 mm one held, so the time is not to blame: the plate is not level or not clean. Level and clean it, then print the same time again.');
  if(weak(p)){
    const up=N.filter(x=>tight(x)&&x.base>b).map(x=>x.base),hi=up.length?Math.min(...up):0;
    if(hi)return take(hi,b+' s held too weakly, '+hi+' s held tight. One step of margin is the point.');
    if(b>=max)return again('More time will not help',max,max+' s is the longest the printer allows. Check that the plate is level and clean, then repeat.'+(p.a.fell==='yes'?vat:''));
    const n=lim(b*RULES.baseUp[p.a.fell==='yes'?'fell':'easy']);
    return again('Longer: '+n+' s',n,(p.a.fell==='yes'?'A pad fell off during the print. Also check that the plate is level and clean.'+vat:'A pad went with almost no push: the first layers hold too weakly.'))}
  const down=N.filter(x=>weak(x)&&x.base<b).map(x=>x.base),lo=down.length?Math.max(...down):0;
  if(b<=min)return take(min,'This is the shortest the printer allows.');
  const n=lim(b*RULES.baseDown);
  if(lo&&n<=lo||n>=b)return take(b,lo?lo+' s held too weakly, so '+b+' s is the shortest that holds tight.':'Both pads held tight.');
  const r=again('Shorter: '+n+' s',n,'Both pads held tight, so a shorter time may still hold. The test goes down until a pad holds too weakly. If '+b+' s is good enough for you, take it.');
  r.go.push({l:'Take '+b+' s',base:b,end:1,sec:1});return r;
}

/* Wait before light. tries: [{a:{s:'0'|'1', w:'same'|'rough'}}], the last one is judged. One
   second either helps or it does not: longer waits are not searched for.
   Buttons: {l, wait, end?}. */
function adviseRest(tries){
  const a=tries[tries.length-1].a,one=a.s==='1';
  if(a.w==='same')return one?{h:'Wait: 1 s',why:'The waves are gone, so the wait helps.',go:[{l:'Take 1 s',wait:1,end:1}]}:{h:'No wait needed',why:'The sides are smooth without a wait.',go:[{l:'Continue',wait:0,end:1}]};
  return one?{h:'No wait needed',why:'The wait did not help, so it stays at 0 s. The layer time is the next suspect: the cubes will check it.',go:[{l:'Continue',wait:0,end:1}]}
    :{h:'Repeat with a 1 s wait',why:'The resin under a large area may not settle in time. One more print shows if a wait helps.',go:[{l:'Print with a 1 s wait',wait:1}]}}

/* ---------- GREY EDGES ----------
   16 columns, 255 down to 16. m = how many bars of the bottom row came out full width: the
   printer drops everything darker than the last of them. */
const greyOf=m=>Math.min(255,272-16*m);

/* ---------- RESIN USE ----------
   The printer counts the bare volume of the layers (raw, ml); the vat on a scale says what
   was really taken. used = raw * k + f, the same limits as the firmware (resinFitCalibration). */
const USE={k:[.5,2],density:[.8,2],gap:.5,share:.25};
const farOff=(used,raw)=>used<USE.k[0]*raw||used>USE.k[1]*raw+10;
/* l: [{raw, used}], the smaller print first. n = weighings used, -1 = two that do not fit. */
function calibrate(l,vat){
  const ok=k=>k>=USE.k[0]&&k<=USE.k[1];if(!l.length)return null;
  if(l.length===2){const[a,b]=l,d=b.raw-a.raw,k=(b.used-a.used)/d,f=Math.max(0,a.used-k*a.raw);
    if(d>=USE.gap&&d>=USE.share*b.raw&&ok(k)&&f<=Math.min(10,vat/4))return{n:2,k,f}}
  const k=l[0].used/l[0].raw;return ok(k)?{n:l.length===2?-1:1,k,f:0}:null}
