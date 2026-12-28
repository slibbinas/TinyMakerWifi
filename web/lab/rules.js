/* ---------- TIME RULES ----------
   Everything the wizard decides about exposure sits here, so a number can be changed
   in one place. How sure each one is:
   - stripsBelow, step: checked on ONE resin so far (a clear water-washable one,
     11.9 -> 9.8 -> 7.7 -> 5.6 s, right answer 7.7 s);
   - tall: printed with two opaque resins, for clear ones still a guess;
   - three pixels, 0.38 mm: what the screen must print, measured with one resin (Tough74);
   - baseAdd, baseUp, baseDown, townStep: guesses, never checked. */
const RULES={
 bars:[.4,.55,.7,.85,1,1.15,1.35,1.6],  // the printer's strip test, share of the centre (Interface.ino expTestBarSecs)
 stripsBelow:2,    // cubes start this many strips below the first clean one
 step:.15,         // one step of the search = this share of the strip centre
 minTime:1.5,      // never suggest a shorter layer than this, s
 midGap:1,         // offer the middle only when good and bad are further apart than this, s
 baseAdd:5,        // GUESS: did not stick -> first layers this much longer, s
 baseUp:{easy:1.4,fell:1.8},   // GUESS: a pad went with no push / fell off -> first layers this many times longer
 baseDown:.7,      // GUESS: both pads held tight -> first layers this many times shorter
 townStep:.5,      // GUESS: Fine details broke or filled in -> this share of a step
 tall:1.35,        // a 0.10 mm layer needs this many times the 0.05 mm time, and half the first layers
 limits:{time:[1,30],base:[5,60],layers:[1,8]}};   // what the firmware accepts
const clamp=(v,[a,b])=>Math.min(b,Math.max(a,v));
const stripStart=(center,bar)=>r1(clamp(center*RULES.bars[Math.max(0,bar-1-RULES.stripsBelow)],RULES.limits.time));

/* prints: [{t, base, model:'cube'|'town', a:{stick,inside,bottom,thin,win,feel}}], the last one is judged.
   Returns the heading, the reason and the buttons: {l, t, base?, end?, sec?, ls: what you gain and lose}.
   Fine details - thin: ok | lim (only what is under 3 screen pixels is missing) | broken; win: open |
   lim | clog; feel: firm | soft (records from 0.3.10 and older have none). Two prints of it at most:
   the second is confirmed, or shown next to the first one (cmp) to choose from. */
function advise(prints,center){
  const p=prints[prints.length-1],stuck=prints.filter(x=>x.a.stick==='yes'),cubes=stuck.filter(x=>x.model==='cube'),Z=r1(center*RULES.step);
  const flats=cubes.filter(x=>x.a.bottom==='flat').map(x=>x.t),lows=stuck.filter(x=>x.a.bottom==='bow'||x.a.thin==='broken').map(x=>x.t);
  const best=flats.length?Math.min(...flats):null,low=lows.length?Math.max(...lows):null;
  const town=t=>'Fine details at '+f1(t)+' s',cube=t=>'Cube at '+f1(t)+' s',take=t=>'Take '+f1(t)+' s';
  const found=t=>'Time found: '+f1(t)+' s';
  if(p.a.stick==='no'){const b=clamp(p.base+RULES.baseAdd,RULES.limits.base);return{h:'First make it stick',why:'The print did not stay on the plate, so it says nothing about the layer time. The time stays the same, only the first layers get longer.'+(b===p.base?' '+'The first layers are already at the longest the printer allows: check that the plate is level and clean.':''),go:[{l:'Repeat, first layers '+b+' s',t:p.t,base:b}]}}
  if(p.model==='town'){
    const X=f1(p.t),bad=p.a.thin==='broken',clog=p.a.win==='clog',soft=p.a.feel==='soft',end=[{l:'Accept '+X+' s',end:1,t:p.t}];
    if(!bad&&!clog&&!soft)return{h:'Time confirmed: '+X+' s',why:'Everything this screen can print is there. All further tests print with this time.',go:[{l:'Continue',end:1,t:p.t}]};
    const fine='Finer openings, cleaner arches.',firm='A firmer part, thin ends hold better.',thick='The smallest openings may close, arches grow thicker.',warp='Too soft: large or tall parts may warp while printing.',bend='A softer part, thin ends may bend.',ask='No time is best at both. Choose what matters more for your prints:';
    const other=stuck.filter(x=>x.model==='town'&&f1(x.t)!==X).at(-1);
    if(other){const[a,z]=[other,p].sort((x,y)=>x.t-y.t);return{h:'Two prints, choose one',why:'Neither is perfect. A third one would not show anything new: this is the limit of the resin on this screen.',cmp:[a,z],go:[{l:take(a.t),end:1,t:a.t,ls:[fine,a.a.feel==='soft'?warp:bend]},{l:take(z.t),end:1,t:z.t,ls:[firm,thick]}]}}
    const half=Z*RULES.townStep,up=r1(p.t+half),dn=r1(p.t-half),full=stuck.filter(x=>x.t>p.t&&(x.a.inside==='clog'||x.a.win==='clog')).map(x=>x.t),hi=full.length?Math.min(...full):null;
    const canUp=up<=RULES.limits.time[1]&&(hi===null||up<hi),noUp=' There is nowhere longer to go'+(hi===null?'.':': '+f1(hi)+' s already filled the openings in.');
    if(bad&&clog)return{h:'Time alone will not fix both',why:'Thin parts are missing (too short) and openings are filled in (too long). First check that the resin is stirred, the part is washed well, the film is not stretched and the room is not cold.'+(canUp?'':noUp),ask:canUp?ask:'',go:canUp?[{...end[0],ls:[fine,'Thin parts stay weak.']},{l:town(up),t:up,sec:1,ls:[firm,thick]}]:end};
    if(bad)return{h:X+' s is too short for thin parts',why:'Parts that this screen can print are missing or bent, and the openings are fine.'+(canUp?' Half a step longer, then Fine details again.':noUp),go:canUp?[{l:town(up),t:up}]:end};
    if(clog&&soft)return{h:X+' s is as good as it gets',why:'Openings are filled in, which asks for a shorter time, but the part is already too soft for that. This is the limit of the resin on this screen, common with clear resins.',go:end};
    if(clog){if(dn>=RULES.minTime&&(low===null||dn>low+.5))return{h:X+' s is too long for the openings',why:'The thin parts are fine and the part is firm, so there is room to go shorter.',ask,go:[{l:town(dn),t:dn,ls:[fine,bend]},{...end[0],sec:1,ls:[firm,thick]}]};
      return{h:X+' s is as good as it gets',why:'Openings are filled in, '+(low===null?'but there is nowhere shorter to go.':'but '+f1(low)+' s was already too short.'),go:end}}
    return{h:X+' s works, but the part is too soft',why:'Everything this screen can print is there. A shorter time would only make it softer, so it is not offered.'+(canUp?'':noUp),ask:canUp?ask:'',go:canUp?[{...end[0],ls:[fine,warp]},{l:town(up),t:up,sec:1,ls:[firm,thick]}]:end}}
  if(p.a.bottom==='bow'&&p.a.inside==='clog')return{h:'The time stays as it is',why:'The inside is filled in (too long) and the bottom is bent (too short). Time alone will not fix that. Check that the resin is stirred, the film is not stretched, the room is not cold, and the cube was washed well.',go:[{l:'Repeat at '+f1(p.t)+' s',t:p.t}]};
  const mid=best!==null&&low!==null&&best-low>RULES.midGap?r1((best+low)/2):null,midBtn=mid!==null?[{l:'Try the middle too, '+f1(mid)+' s',t:mid,sec:1}]:[];
  if(p.a.bottom==='bow'){
    if(best!==null)return{h:found(best),why:'At '+f1(p.t)+' s the bottom of the cube is bent at the supports, so that is too short. '+f1(best)+' s is the shortest tried time with a flat bottom.',go:[{l:take(best),end:1,t:best}].concat(midBtn)};
    const n=r1(clamp(p.t+Z,RULES.limits.time));return{h:'Longer: '+f1(n)+' s',why:'The bottom is bent, and there is no flat cube yet.',go:[{l:cube(n),t:n}]}}
  if(p.a.inside==='open')return{h:found(p.t),why:'The channels are open and the bottom is flat.',go:[{l:take(p.t),end:1,t:p.t}]};
  const n=r1(p.t-Z);
  if(n<RULES.minTime||(low!==null&&n<=low+.05))return{h:found(p.t),why:'The inside is not quite clean, but there is nowhere shorter to go'+(low!==null?(': '+f1(low)+' s was already too short.'):'.'),go:[{l:take(p.t),end:1,t:p.t}].concat(midBtn)};
  return{h:'Shorter: '+f1(n)+' s',why:'The bottom is flat, but the channels are '+(p.a.inside==='clog'?'filled in':'partly filled in')+': resin inside cures where it should not. If '+f1(p.t)+' s is good enough for you, take it.',go:[{l:cube(n),t:n},{l:take(p.t),end:1,t:p.t,sec:1}]};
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
