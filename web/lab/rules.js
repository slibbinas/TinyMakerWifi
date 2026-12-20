/* ---------- TIME RULES ----------
   Everything the wizard decides about exposure sits here, so a number can be changed
   in one place. How sure each one is:
   - stripsBelow, step: checked on ONE resin so far (a clear water-washable one,
     11.9 -> 9.8 -> 7.7 -> 5.6 s, right answer 7.7 s);
   - tall: printed with two opaque resins, for clear ones still a guess;
   - baseAdd, baseUp, baseDown, townStep: guesses, never checked. */
const RULES={
 bars:[.4,.55,.7,.85,1,1.15,1.35,1.6],  // the printer's strip test, share of the centre (Interface.ino expTestBarSecs)
 stripsBelow:2,    // cubes start this many strips below the first clean one
 step:.15,         // one step of the search = this share of the strip centre
 minTime:1.5,      // never suggest a shorter layer than this, s
 midGap:1,         // offer the middle only when good and bad are further apart than this, s
 baseAdd:5,        // GUESS: did not stick -> first layers this much longer, s
 baseUp:1.4,baseDown:.7,   // GUESS: the first layers test goes this many times longer or shorter
 townStep:.5,      // GUESS: Town broke or filled in -> this share of a step
 tall:1.35,        // a 0.10 mm layer needs this many times the 0.05 mm time, and half the first layers
 limits:{time:[1,30],base:[5,60],layers:[1,8]}};   // what the firmware accepts
const clamp=(v,[a,b])=>Math.min(b,Math.max(a,v));
const stripStart=(center,bar)=>r1(clamp(center*RULES.bars[Math.max(0,bar-1-RULES.stripsBelow)],RULES.limits.time));

/* prints: [{t, base, model:'cube'|'town', a:{stick,inside,bottom,thin,win}}], the last one is judged.
   Returns the heading, the reason and the buttons: {l, t, base?, end?, sec?}. */
function advise(prints,center){
  const p=prints[prints.length-1],stuck=prints.filter(x=>x.a.stick==='yes'),cubes=stuck.filter(x=>x.model==='cube'),Z=r1(center*RULES.step);
  const flats=cubes.filter(x=>x.a.bottom==='flat').map(x=>x.t),lows=stuck.filter(x=>x.a.bottom==='bow'||x.a.thin==='broken').map(x=>x.t);
  const best=flats.length?Math.min(...flats):null,low=lows.length?Math.max(...lows):null;
  const town=t=>'Town at '+f1(t)+' s',cube=t=>'Cube at '+f1(t)+' s',take=t=>'Take '+f1(t)+' s';
  const found=t=>'Time found: '+f1(t)+' s';
  if(p.a.stick==='no'){const b=clamp(p.base+RULES.baseAdd,RULES.limits.base);return{h:'First make it stick',why:'The print did not stay on the plate, so it says nothing about the layer time. The time stays the same, only the first layers get longer.'+(b===p.base?' '+'The first layers are already at the longest the printer allows: check that the plate is level and clean.':''),go:[{l:'Repeat, first layers '+b+' s',t:p.t,base:b}]}}
  if(p.model==='town'){
    if(p.a.thin==='broken'){const n=r1(p.t+Z*RULES.townStep);return{h:f1(p.t)+' s is too short for thin parts',why:'Broken or bent thin parts mean the layer is too soft. Half a step longer, then Town again.',go:[{l:town(n),t:n}]}}
    if(p.a.win==='clog'){const n=r1(p.t-Z*RULES.townStep),can=n>=RULES.minTime&&(low===null||n>low+.5);return{h:f1(p.t)+' s works, but the small windows filled in',why:'The thin parts are fine. A shorter time would open the windows, '+(can?'but then the bottom or the thin parts may start to bend.':low===null?'but there is nowhere shorter to go.':'but '+f1(low)+' s was already too short.'),go:[{l:'Accept '+f1(p.t)+' s',end:1,t:p.t}].concat(can?[{l:town(n),t:n,sec:1}]:[])}}
    return{h:'Time confirmed: '+f1(p.t)+' s',why:'Thin parts are fine, windows are open. All further tests print with this time.',go:[{l:'Continue',end:1,t:p.t}]}}
  if(p.a.bottom==='bow'&&p.a.inside==='clog')return{h:'The time stays as it is',why:'The inside is filled in (too long) and the bottom is bent (too short). Time alone will not fix that. Check that the resin is stirred, the film is not stretched, the room is not cold, and the cube was washed well.',go:[{l:'Repeat at '+f1(p.t)+' s',t:p.t}]};
  const mid=best!==null&&low!==null&&best-low>RULES.midGap?r1((best+low)/2):null,midBtn=mid!==null?[{l:'Try the middle too, '+f1(mid)+' s',t:mid,sec:1}]:[];
  if(p.a.bottom==='bow'){
    if(best!==null)return{h:found(best),why:'At '+f1(p.t)+' s the bottom of the cube is bent at the supports, so that is too short. '+f1(best)+' s is the shortest tried time with a flat bottom.',go:[{l:take(best),end:1,t:best}].concat(midBtn)};
    const n=r1(clamp(p.t+Z,RULES.limits.time));return{h:'Longer: '+f1(n)+' s',why:'The bottom is bent, and there is no flat cube yet.',go:[{l:cube(n),t:n}]}}
  if(p.a.inside==='open')return{h:found(p.t),why:'The channels are open and the bottom is flat.',go:[{l:take(p.t),end:1,t:p.t}]};
  const n=r1(p.t-Z);
  if(n<RULES.minTime||(low!==null&&n<=low+.05))return{h:found(p.t),why:'The inside is not quite clean, but there is nowhere shorter to go'+(low!==null?(': '+f1(low)+' s was already too short.'):'.'),go:[{l:take(p.t),end:1,t:p.t}].concat(midBtn)};
  return{h:'Shorter: '+f1(n)+' s',why:'The bottom is flat, but the channels are '+(p.a.inside==='clog'?'filled in':'partly filled in')+': resin inside cures where it should not.',go:[{l:cube(n),t:n}]};
}

/* First layers. tries: [{base, a:{stick,off,slot}}], the last one is judged. Never goes back
   to a time already known to be bad: between a bad short one and a bad long one it takes the
   middle. Buttons: {l, base, end?}. */
function adviseBase(tries,flex){
  const p=tries[tries.length-1],a=p.a,b=p.base,[min,max]=RULES.limits.base,lim=v=>clamp(Math.round(v+1e-9),[min,max]);
  const soft=tries.filter(x=>x.a.stick==='no').map(x=>x.base),hard=tries.filter(x=>x.a.off==='tool'||x.a.slot==='clog').map(x=>x.base),lo=soft.length?Math.max(...soft):0,hi=hard.length?Math.min(...hard):0;
  const take=(n,why)=>({h:'First layers: '+n+' s',why,go:[{l:'Take '+n+' s',base:n,end:1}]}),again=(h,n,why)=>({h,why,go:[{l:'Print at '+n+' s',base:n}]});
  if(a.stick==='no'){
    if(b>=max)return again('More time will not help',max,max+' s is the longest the printer allows. Check that the plate is level and clean, then repeat.');
    let n=lim(b*RULES.baseUp);if(hi&&n>=hi)n=Math.round((b+hi)/2);
    return n<=b?take(hi,b+' s did not hold, '+hi+' s did. Use a scraper to take parts off.'):again('Longer: '+n+' s',n,'A pad fell off, so the first layers need more time.')}
  if(a.off==='tool'||a.slot==='clog'){
    if(b<=min)return take(min,'This is the shortest the printer allows.');
    let n=lim(b*RULES.baseDown);if(lo&&n<=lo)n=Math.round((b+lo)/2);
    return n>=b||n<=lo?take(b,lo+' s did not hold, so this is the shortest time that does.'):again('Shorter: '+n+' s',n,a.off==='tool'&&a.slot==='clog'?'The pads sit too tight and the slots filled in.':a.off==='tool'?'The pads hold, but too tight.':'The pads hold, but the light filled in the slots.')}
  return take(b,flex?'All three pads held.':'All three pads held, came off by hand and the slots are open.');
}

/* Wait before light. tries: [{a:{s:'0'|'1', w:'same'|'rough'}}], the last one is judged. One
   second either helps or it does not: longer waits are not searched for.
   Buttons: {l, wait, end?}. */
function adviseRest(tries){
  const a=tries[tries.length-1].a,one=a.s==='1';
  if(a.w==='same')return one?{h:'Wait: 1 s',why:'The difference is gone, so the wait helps.',go:[{l:'Take 1 s',wait:1,end:1}]}:{h:'No wait needed',why:'The sides are the same without a wait.',go:[{l:'Continue',wait:0,end:1}]};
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
