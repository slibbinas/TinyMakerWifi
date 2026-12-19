/* ---------- TIME RULES ----------
   Everything the wizard decides about exposure sits here, so a number can be changed
   in one place. How sure each one is:
   - stripsBelow, step: checked on ONE resin so far (a clear water-washable one,
     11.9 -> 9.8 -> 7.7 -> 5.6 s, right answer 7.7 s);
   - tall: printed with two opaque resins, for clear ones still a guess;
   - baseAdd, townStep: guesses, never checked. */
const RULES={
 bars:[.4,.55,.7,.85,1,1.15,1.35,1.6],  // the printer's strip test, share of the centre (Interface.ino expTestBarSecs)
 stripsBelow:2,    // cubes start this many strips below the first clean one
 step:.15,         // one step of the search = this share of the strip centre
 minTime:1.5,      // never suggest a shorter layer than this, s
 midGap:1,         // offer the middle only when good and bad are further apart than this, s
 baseAdd:5,        // GUESS: did not stick -> first layers this much longer, s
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
