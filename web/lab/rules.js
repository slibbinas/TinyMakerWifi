/* ---------- TIME RULES ----------
   Everything the wizard decides about exposure sits here, so a number can be changed
   in one place. How sure each one is:
   - stripsBelow, step: checked on ONE resin so far (a clear water-washable one,
     11.9 -> 9.8 -> 7.7 -> 5.6 s, right answer 7.7 s);
   - baseAdd, townStep: guesses, never checked. */
const RULES={
 bars:[.4,.55,.7,.85,1,1.15,1.35,1.6],  // the printer's strip test, share of the centre (Interface.ino expTestBarSecs)
 stripsBelow:2,    // cubes start this many strips below the first clean one
 step:.15,         // one step of the search = this share of the strip centre
 minTime:1.5,      // never suggest a shorter layer than this, s
 midGap:1,         // offer the middle only when good and bad are further apart than this, s
 baseAdd:5,        // GUESS: did not stick -> first layers this much longer, s
 townStep:.5,      // GUESS: Town broke or filled in -> this share of a step
 limits:{time:[1,30],base:[5,60],layers:[1,8]}};   // what the firmware accepts
const clamp=(v,[a,b])=>Math.min(b,Math.max(a,v));
const stripStart=(center,bar)=>r1(clamp(center*RULES.bars[Math.max(0,bar-1-RULES.stripsBelow)],RULES.limits.time));

/* prints: [{t, base, model:'cube'|'town', a:{stick,inside,bottom,thin,win}}], the last one is judged.
   Returns the heading, the reason and the buttons: {l, t, base?, end?, sec?}. */
function advise(prints,center){
  const p=prints[prints.length-1],stuck=prints.filter(x=>x.a.stick==='yes'),cubes=stuck.filter(x=>x.model==='cube'),Z=r1(center*RULES.step);
  const flats=cubes.filter(x=>x.a.bottom==='flat').map(x=>x.t),lows=stuck.filter(x=>x.a.bottom==='bow'||x.a.thin==='broken').map(x=>x.t);
  const best=flats.length?Math.min(...flats):null,low=lows.length?Math.max(...lows):null;
  const town=t=>L('Town at ','Town su ')+f1(t)+' s',cube=t=>L('Cube at ','Kubas su ')+f1(t)+' s',take=t=>L('Take ','Imti ')+f1(t)+' s';
  const found=t=>L('Time found: ','Laikas rastas: ')+f1(t)+' s';
  if(p.a.stick==='no'){const b=clamp(p.base+RULES.baseAdd,RULES.limits.base);return{h:L('First make it stick','Pirma sutvarkom prilipimą'),why:L('The print did not stay on the plate, so it says nothing about the layer time. The time stays the same, only the first layers get longer.','Spaudinys neišsilaikė ant platformos, todėl apie sluoksnio laiką iš jo spręsti negalima. Laikas lieka tas pats, ilginam tik pirmuosius sluoksnius.')+(b===p.base?' '+L('The first layers are already at the longest the printer allows: check that the plate is level and clean.','Pirmi sluoksniai jau ilgiausi, kokius leidžia printeris: patikrink, ar platforma lygi ir švari.'):''),go:[{l:L('Repeat, first layers ','Kartoti, pirmi sluoksniai ')+b+' s',t:p.t,base:b}]}}
  if(p.model==='town'){
    if(p.a.thin==='broken'){const n=r1(p.t+Z*RULES.townStep);return{h:L(f1(p.t)+' s is too short for thin parts','Plonoms dalims '+f1(p.t)+' s per mažai'),why:L('Broken or bent thin parts mean the layer is too soft. Half a step longer, then Town again.','Nulūžusios ar išlinkusios plonos dalys reiškia, kad sluoksnis per minkštas. Ilginam puse žingsnio ir kartojam Town.'),go:[{l:town(n),t:n}]}}
    if(p.a.win==='clog'){const n=r1(p.t-Z*RULES.townStep),can=n>=RULES.minTime&&(low===null||n>low+.5);return{h:L(f1(p.t)+' s works, but the small windows filled in',f1(p.t)+' s tinka, bet smulkūs langeliai užplaukę'),why:L('The thin parts are fine. A shorter time would open the windows, ','Plonos dalys sveikos. Langeliai atsivertų trumpinant laiką, ')+(can?L('but then the bottom or the thin parts may start to bend.','bet tada gali linkti apačia ar plonos dalys.'):low===null?L('but there is nowhere shorter to go.','bet trumpinti nebėra kur.'):L('but '+f1(low)+' s was already too short.','bet '+f1(low)+' s jau buvo per mažai.')),go:[{l:L('Accept ','Priimti ')+f1(p.t)+' s',end:1,t:p.t}].concat(can?[{l:town(n),t:n,sec:1}]:[])}}
    return{h:L('Time confirmed: ','Laikas patvirtintas: ')+f1(p.t)+' s',why:L('Thin parts are fine, windows are open. All further tests print with this time.','Plonos dalys sveikos, langeliai atviri. Toliau visi testai spausdinami su šiuo laiku.'),go:[{l:L('Continue','Tęsti'),end:1,t:p.t}]}}
  if(p.a.bottom==='bow'&&p.a.inside==='clog')return{h:L('The time stays as it is','Laiko nebekeičiam'),why:L('The inside is filled in (too long) and the bottom is bent (too short). Time alone will not fix that. Check that the resin is stirred, the film is not stretched, the room is not cold, and the cube was washed well.','Vidus užakęs (per ilgai), o apačia išlinkusi (per trumpai). Vien laiku šito neišspręsi. Patikrink, ar derva išmaišyta, ar plėvelė neišsitampiusi, ar kambaryje ne šalta, ar kubas gerai išplautas.'),go:[{l:L('Repeat at ','Kartoti su ')+f1(p.t)+' s',t:p.t}]};
  const mid=best!==null&&low!==null&&best-low>RULES.midGap?r1((best+low)/2):null,midBtn=mid!==null?[{l:L('Try the middle too, ','Dar bandyti vidurį, ')+f1(mid)+' s',t:mid,sec:1}]:[];
  if(p.a.bottom==='bow'){
    if(best!==null)return{h:found(best),why:L('At '+f1(p.t)+' s the bottom of the cube is bent at the supports, so that is too short. '+f1(best)+' s is the shortest tried time with a flat bottom.',f1(p.t)+' s kubo apačia prie atramų išlinkusi, taigi per trumpai. '+f1(best)+' s - trumpiausias išbandytas laikas, kai apačia dar lygi.'),go:[{l:take(best),end:1,t:best}].concat(midBtn)};
    const n=r1(clamp(p.t+Z,RULES.limits.time));return{h:L('Longer: ','Ilginam laiką iki ')+f1(n)+' s',why:L('The bottom is bent, and there is no flat cube yet.','Apačia išlinkusi, o lygaus kubo dar neturim.'),go:[{l:cube(n),t:n}]}}
  if(p.a.inside==='open')return{h:found(p.t),why:L('The channels are open and the bottom is flat.','Kanalai atviri ir apačia lygi.'),go:[{l:take(p.t),end:1,t:p.t}]};
  const n=r1(p.t-Z);
  if(n<RULES.minTime||(low!==null&&n<=low+.05))return{h:found(p.t),why:L('The inside is not quite clean, but there is nowhere shorter to go','Vidus dar ne visai švarus, bet trumpinti nebėra kur')+(low!==null?L(': '+f1(low)+' s was already too short.',': '+f1(low)+' s jau buvo per mažai.'):'.'),go:[{l:take(p.t),end:1,t:p.t}].concat(midBtn)};
  return{h:L('Shorter: ','Trumpinam laiką iki ')+f1(n)+' s',why:L('The bottom is flat, but the channels are '+(p.a.inside==='clog'?'filled in':'partly filled in')+': resin inside cures where it should not.','Apačia lygi, bet kanalai '+(p.a.inside==='clog'?'užakę':'dalinai užakę')+': derva viduje sukietėja ten, kur neturėtų.'),go:[{l:cube(n),t:n}]};
}
