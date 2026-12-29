/* ---------- TEXTS AND TESTS ----------
   Records keep only the codes (o[0] of every answer), never the words. */
const ORD=['strip','base','rest','time','edges','town','fine','det','walls','bend','clip','pull','steps','tall','grey','mini'];
const G=()=>S.type==='flex';
const mmo=a=>a.map(v=>[v,v,'']);
const REST=['Wash and dry it','Cure for 5 min','Let it rest for a day'];
const UNKNOWN='duration not known yet';
const TYPES={
 std:{n:'Standard',d:'M70, 14K',s:'What matters most: fine detail',on:['fine','det','bend','mini']},
 tough:{n:'Tough',d:'tough, ABS-like, nylon-like',s:'What matters most: it must not snap when bent',on:['det','bend','clip','mini']},
 flex:{n:'Rubber',d:'flexible, F69',s:'What matters most: it must spring back',on:['bend','pull','walls']}};
const T={
 strip:{n:'Strips',d:'Rough time, no model',et:1,must:1,img:'strip',q:'From how many seconds does the resin cure at all?',time:'about 1 min',how:['Take the plate off and pour resin in','The printer lights 8 strips by itself, no model needed','Rinse the film with the strips and count the holes: strip no. 3 has 3 holes']},
 base:{n:'First layers',d:'Does it stick to the plate',et:1,must:1,raw:1,img:'base',q:'How short can the first layers be and still hold the pads tight?',time:'about 1 h',how:['Take the plate out and push each handle sideways, at the top, with one finger: first the 6 mm, then the 9 mm','Note how hard you had to push. A pad that goes with almost no push holds too weakly']},
 rest:{n:'Wait',d:'Pause before each layer',et:1,must:1,raw:1,img:'rest',q:'Does the resin need a moment to settle before each layer?',time:'about 45 min',how:['Wash and dry both pieces','Look along their sides against a light: the straight ones and the S-shaped cut, not the top'],out:a=>a.s==='1'?'Wait 1 s':'No wait needed'},
 time:{n:'Time',d:'The exact time per layer',et:1,must:1,img:'cube',model:'cube',q:'What is the longest time that still works in the middle of the screen?',time:'2 h each, usually 2-4 cubes'},
 edges:{n:'Screen edges',d:'The same time at the edges',et:1,must:1,img:'edges',model:'edges',q:'Is the same time enough at the edges of the screen? The light is often weaker there.',time:'about 15 min',how:['Look at the frame while the part is still on the plate, then wash and dry it','Check all four corners and all four sides']},
 town:{n:'Fine details',d:'What this resin can show',et:1,must:1,img:'detf',model:'town',q:'What can this resin show with the time found?',time:'about 1 h 30 min'},
 fine:{n:'Fine cube',d:'The thinnest details',et:2,img:'fine',q:'Does the resin survive washing and drying?',time:'about 1 h 50 min',how:['Look at it right after taking it off','Wash it the same way as the big cube, and look again','Look once more when it is dry'],
  f:[{k:'crack',t:'When did you first see a crack or a broken beam?',o:[['none','Intact','never'],['off','Right off the plate',''],['wash','After washing',''],['dry','After drying','']]}],
  out:a=>({none:'Good for very thin parts too',off:'Not for parts this thin',wash:'The time is right, washing is the problem: wash shorter',dry:'The time is right, drying is the problem'})[a.crack],
  later:()=>S.ww?[7]:null,laterN:'Fine cube: has it cracked'},
 det:{n:'Detail plate',d:'Slots and beams',et:2,raw:1,img:'det',q:'How narrow a slot stays open, and how thin a beam still flexes?',time:UNKNOWN,how:['Wash it and hold it against a lamp: which slots are open','Cure for 5 min','Bend each hook about 1 mm with a finger and let go'],
  f:[{k:'gap',t:'Narrowest open slot, mm',o:mmo(['0.2','0.3','0.4','0.5','0.6']).concat([['no','None','']])},{k:'beam',t:'Thinnest beam that flexes without breaking, mm',hide:G,o:mmo(['0.5','0.7','0.9','1.1','1.3']).concat([['no','None','']])}],
  out:a=>'Slots '+(a.gap==='no'?'all filled in':'from '+a.gap+' mm')+(a.beam?', beam '+(a.beam==='no'?'all break':'from '+a.beam+' mm'):'')},
 walls:{n:'Thin walls',d:'How thin a wall stays straight',et:2,raw:1,img:'walls',q:'Does a thin soft wall stay straight?',time:UNKNOWN,how:['Look at it right after taking it off','Wash it briefly, rubber swells, and look again','Look once more when it is dry'],
  f:[{k:'wall',t:'Thinnest wall that stayed straight, mm',o:mmo(['0.4','0.6','0.8','1.0','1.5','2.0']).concat([['no','None','']])}],out:a=>a.wall==='no'?'Walls warp, wash shorter':'Walls from '+a.wall+' mm'},
 bend:{n:'Bending',d:'How far it bends',et:3,img:'bend',wait:1,q:'What kind of material is it: brittle, flexible or tough?',time:'about 1 h 45 min',how:()=>REST.concat(G()?'Fold each strip by 180° and let go':'Bend each strip along the angle scale next to it'),
  f:[{k:'mm',t:()=>G()?'Thickest strip that did not crack, mm':'Thickest strip that survived 90°, mm',o:mmo(['0.4','0.5','0.75','1.0','1.5']).concat([['no','None','']])},{k:'deg',t:'At what angle did the 1.5 mm strip break?',o:[['30','Within 30°',''],['60','Within 60°',''],['90','Within 90°',''],['no','Did not break','']],hide:G},{k:'back',t:'Did the strips spring back?',hide:()=>!G(),o:[['yes','Yes',''],['no','They stayed bent','']]}],
  out:a=>a.mm==='no'?'Even the thinnest strip breaks':G()?'Folds up to '+a.mm+' mm thick, '+(a.back==='yes'?'springs back':'stays bent'):'Survives 90° up to '+a.mm+' mm thick'+(a.deg==='no'?', 1.5 mm did not break':', 1.5 mm broke within '+a.deg+'°')},
 clip:{n:'Clip',d:'Does a clip hold',et:3,img:'clip',wait:1,q:'Does the resin survive repeated flexing?',time:UNKNOWN,how:REST.concat('Snap the clip onto the rod and off, 10 times'),
  f:[{k:'n',t:'How many times without a crack?',num:1,ph:'0 - 10'},{k:'hold',t:'Does it still hold afterwards?',o:[['yes','It holds',''],['no','It does not','']]}],out:a=>('Survived '+a.n+' times, ')+(a.hold==='yes'?'still holds':'no longer holds')},
 pull:{n:'Stretching',d:'Does it spring back',et:3,raw:1,img:'pull',wait:1,q:'Have the time and the curing spoiled the rubber?',time:UNKNOWN,how:REST.concat('Stretch it until the gap between the grooves grows from 10 to 20 mm, and let go'),
  f:[{k:'r',t:'What happened when you let go?',o:[['ok','Back to 10 mm',''],['long','Stayed longer',''],['torn','It tore','']]}],out:a=>({ok:'Springs back, time and curing are right',long:'Stays stretched: change the curing and repeat',torn:'Tears: change the time or the curing and repeat'})[a.r]},
 steps:{n:'Clear steps',d:'How clear it stays',et:3,raw:1,img:'steps',q:'How thick can a part be and still look clear?',time:'about 50 min',how:['Wash it and let it dry, do not cure it yet','Lay its flat side on white paper with small print and look through each step','Photograph it on that paper','To compare exposures, print it again with another time: every result stays'],
  f:[{k:'read',t:'Thickest step you can still read through, mm',o:mmo(['1','2','4','6','8']).concat([['no','None','']])},{k:'yellow',t:'From which step does it look yellow, mm',o:mmo(['1','2','4','6','8']).concat([['no','Not yellow','']])}],
  out:a=>(a.read==='no'?'Text not readable through any step':'Text readable through '+a.read+' mm')+(a.yellow==='no'?', not yellow':', yellow from '+a.yellow+' mm'),later:()=>[7,30],laterN:'Clear steps: is it more yellow'},
 tall:{n:'Fine details at 0.10 mm',d:'The time for thicker layers',et:4,img:'detf',q:'Is the time worked out for thicker layers right?',time:'about 1 h',how:['The same part as in Fine details, only the layers are twice as thick','Wash and dry it, and judge it before curing'],
  f:[{k:'v',t:'How did it turn out?',o:[['ok','Well','thin parts fine, openings open'],['clog','Openings filled in','thin parts fine'],['thin','Thin parts broke','or bent: the layer is too soft'],['off','Came off the plate','says nothing about the time']]}],out:a=>({ok:'0.10 mm works',clog:'0.10 mm works, small openings fill in',thin:'0.10 mm: thin parts break, needs longer',off:'0.10 mm: came off the plate, repeat'})[a.v]},
 grey:{n:'Grey edges',d:'Which grey pixels cure',et:4,img:'grey',q:'From which shade of grey does the resin start to cure? Only small, detailed models need it.',time:'about 17 min',out:a=>a.no?'No grey pixels, as the label says':'Grey threshold '+greyOf(+a.m)},
 mini:{n:'Complex figure',d:'A real, complex thing',et:4,img:()=>FIG[S.fig||suggest().k].img,q:'Can the resin print a real, complex thing?',time:'4-5 h',pick:'1 of 3 figures, you choose at the start, ',how:['Wash and dry it','Look at the thin places and the faces','Photograph it: a good figure becomes the cover of this resin'],
  f:[{k:'ok',t:'How did it turn out?',o:[['yes','Well','good enough to show'],['part','With flaws','some parts broke or filled in'],['no','It failed','the cube stays on the cover']]}],out:a=>FIG[a.fig].n+': '+({yes:'it worked',part:'with flaws',no:'it failed'})[a.ok]}};
/* Other people's models: never bundled, only named. A link only where we know it. */
const FIG={kolona:{n:'Column of people',lv:'Easiest',d:'For dark resins: the shape shows through the gaps',img:'kolona',by:'caomengge',cc:1,url:'https://sketchfab.com/3d-models/makonde-ujamaa-family-tree-of-life-53110f6a63d6494a914ad4dfa2a61c09'},
 bokstas:{n:'Tower of Agony',lv:'Medium',d:'Faces, fingers, folds. The one resins are compared on',img:'mini',by:'Naqash Afzal',url:'https://makerworld.com/en/models/3101093'},
 apolonas:{n:'Apollo and Daphne',lv:'Hardest',d:'Thin leaves. For when the Tower already works',img:'apolonas',by:'Andrew (apmcrory)',cc:1,url:'https://sketchfab.com/3d-models/berninis-apollo-and-daphne-baroque-57333014332a49f4b3346bc73ef7fc16'}};
const STAGES={1:['Time','required for every resin'],2:['Fine detail','picked by resin type'],3:['Material','picked by resin type'],4:['Finale','optional']};
const TXT={inside:{open:'inside open',part:'inside partly filled',clog:'inside filled'},bottom:{flat:'bottom flat',bow:'bottom bent'},thin:{ok:'thin parts fine',lim:'only the thinnest parts missing',broken:'thin parts break'},win:{open:'openings open',lim:'only the smallest openings closed',clog:'openings filled'},feel:{firm:'firm',soft:'too soft'}};
function suggest(){const ok=S.figs.filter(f=>f.a.ok==='yes').map(f=>f.a.fig),fine=S.res.fine&&S.res.fine.a&&S.res.fine.a.crack;
 if(ok.includes('bokstas'))return{k:'apolonas',w:'The Tower already worked, the hardest one is next.'};
 if(fine==='off'||S.figs.some(f=>f.a.fig==='bokstas'&&f.a.ok==='no'))return{k:'kolona',w:fine==='off'?'The beams of the fine cube broke, so start with the easiest one.':'The Tower failed, try an easier one.'};
 return{k:'bokstas',w:'It is printed with every resin, so the results can be compared.'}}
const fits=id=>{if(id==='rest')return S.thick;if(T[id].must)return true;if(id==='mini')return S.type!=='flex';return{grey:true,fine:S.type!=='flex',det:true,walls:S.type==='flex',bend:true,clip:S.type==='tough',pull:S.type==='flex',steps:S.clear,tall:S.lh===.05}[id]};
/* A resin picked from the printer already has its numbers: the strips and the first layers are
   optional. So are the first layers once cubes have been printed with them (a test begun
   before 0.1.7). A result finished before 0.3.12 stands without the screen edges: there they are
   not ticked, and optional until they are. */
const must=id=>!!T[id].must&&!(S.known&&(id==='strip'||id==='base'))&&!(id==='base'&&S.prints.length&&!S.bases.length&&!S.res.base)&&!(id==='edges'&&S.sel.edges===false);
const preset=()=>{S.sel={};ORD.forEach(id=>S.sel[id]=must(id)||TYPES[S.type].on.includes(id)||(id==='fine'&&S.ww&&S.type!=='flex')||(['steps','tall'].includes(id)&&S.clear));S.sel.grey=S.sel.mini};
/* The type with what comes on top of it, in words. */
const kindTx=r=>TYPES[r.type].n+(r.clear?', clear':'')+(r.ww?', water-washable':'')+(r.thick?', thick':'');
/* The 0.10 mm profile of a resin tested at 0.05 mm: worked out, until Fine details has been printed
   with it. S.tall = the time tried or suggested after a try; a new 0.05 mm time clears it. */
const tall=()=>{const t=S.tall||r1(clamp(S.found*RULES.tall,RULES.limits.time)),r=S.res.tall;
 return{t,base:S.base,bl:Math.max(1,Math.round(S.bl/2)),lh:.1,own:props(),ok:!!r&&r.st==='done'&&['ok','clog'].includes(r.a.v)&&Math.abs(r.t-t)<.05}};
const tallNote=o=>o.ok?'checked with Fine details':'calculated, not printed';
/* What the test on the screen prints with. */
const setup=()=>S.step==='tall'?{...tall(),t:S.t}:{t:S.t,base:S.base,bl:S.bl,lh:S.lh,own:S.step==='grey'?{...props(),grey_threshold:0}:S.step==='rest'?{...props(),pre_exposure_wait:S.wait}:props()};
const route=()=>ORD.filter(id=>fits(id)&&S.sel[id]);
const st=id=>S.res[id]?S.res[id].st:'todo',next=()=>route().find(id=>st(id)==='todo');

/* ---------- MODELS ----------
   file: our own STL on gh-pages (lab/models/<file>.stl.gz), card: the name the slicer gets.
   zip: ready layers (lab/models/<card>.zip): a slicer cannot make shades of grey, and the screen
   edges part is as large as the screen itself.
   sup 'no' = flat on the plate, printed as it stands; 'regular' = lifted on supports with
   a raft. The figures are not ours: the user brings the file. Fine details is printed flat, and
   lifted only in a clear resin, where the long light of the first layers reaches the details. */
const LIFT={sup:'regular',raft:'3',place:'lift'},FLAT={sup:'no',raft:'0',place:'auto'};
const MODELS={
 base:{file:'TM_padai',card:'TMLab-pads',...FLAT},rest:{file:'TM_laukimas',card:'TMLab-wait-S',...FLAT},grey:{zip:1,card:'TMLab-grey-edges'},
 time:{file:'TM_test_S16',card:'TMLab-cube',...LIFT},fine:{file:'TM_test_Dmax20',card:'TMLab-fine-cube',...LIFT},
 edges:{zip:1,card:'TMLab-screen-edges'},
 town:{file:'TM_smulkmenos2',card:'TMLab-details2',alt:'https://ameralabs.com/blog/town-calibration-part/'},
 det:{file:'TM_detales',card:'TMLab-detail',...FLAT},walls:{file:'TM_sieneles',card:'TMLab-walls',...FLAT},
 bend:{file:'TM_lenkimas',card:'TMLab-bending',...FLAT},clip:{file:'TM_spaustukas',card:'TMLab-clip',...FLAT},
 pull:{file:'TM_tempimas',card:'TMLab-stretch',...FLAT},steps:{file:'TM_laipteliai',card:'TMLab-clear-steps',...FLAT}};
const modelKey=()=>S.step==='mini'?'mini-'+S.fig:S.step==='tall'?'town':S.step;
const modelOf=key=>key.startsWith('mini-')?{card:'TMLab-'+{kolona:'column',bokstas:'tower',apolonas:'apollo'}[key.slice(5)],by:FIG[key.slice(5)].by,url:FIG[key.slice(5)].url,...LIFT}:key==='town'?{...MODELS.town,...(S.clear?LIFT:FLAT)}:MODELS[key];
/* ---------- THE DETAILS PART ----------
   [no., name, sizes, what to look at, view f|b, x %, y % on that picture, group]. Group a: thin parts,
   b: openings, ab: both. */
const DET=[
 [1,'Checkerboard','1 mm squares','Raised and sunk squares should be the same size. Sunk ones smaller: the time is too long. Raised ones smaller: too short.','f',69.3,52.8,'b'],
 [2,'Slots','0.13 - 1.02 mm wide','Count the open slots, from the widest. The longer the time, the fewer stay open.','f',20.7,39.9,'b'],
 [3,'Ridges','0.13 - 1.02 mm thick','Count the whole ridges, from the thickest. Thin ones missing or wavy: the time is too short. The bar above them should not sag.','f',42.8,45.9,'a'],
 [4,'Low openings','0.1 - 1.0 mm tall','Count the ones you can see through. Low ones closed: light cures through the layers above.','f',31.8,56.1,'b'],
 [5,'Leaning posts','0.26 - 0.64 mm thick, 1 - 4 mm long','The film bends them at every lift. Count the thicknesses where all four stand straight.','f',17,16.4,'a'],
 [6,'Cross in a ring','two 0.5 mm bars','The bars should be round and whole, with no skin in the corners where they cross.','f',87.7,37.2,'a'],
 [7,'Mast','a wide plate and a needle','A tall thin part with a plate on top. The plate should be flat, the needle should be there.','f',44.9,10.9,'a'],
 [8,'Letters on a leaning wall','raised and sunk','Raised letters thick and sunk ones narrow: too long. The other way round: too short. Steps across the wall are layers on the overhang.','b',25.9,43.7,''],
 [9,'Dots','0.26 - 1.02 mm, square and round','The smallest dot that is there is the smallest detail this resin holds on the screen.','b',27.9,29.2,'a'],
 [10,'Shallow pads','0.05 - 0.20 mm deep','Count the pads you can see or feel with a fingernail: the shallowest surface detail.','b',73.7,68.7,''],
 [11,'Narrow gaps','0.26 - 1.02 mm wide','After washing they should be empty to the bottom. Resin left inside: wash longer, or the resin is too thick for such gaps.','b',48.5,76.5,'b'],
 [12,'Leaning blades','15, 30, 45 and 60 degrees','Look at the underside of each. Rough or sagging from some angle on: that is how far this resin overhangs.','f',62.1,30.5,''],
 [13,'Lattice','0.38 mm bars, 0.89 mm gaps','Look through it from the back and from above. Gaps filled or skinned over: the time is too long. Bars broken: too short.','b',25.4,70.4,'ab']];

/* ---------- WHAT THE TESTS MEASURED ----------
   Always worked out from the answers, never stored: fixing an answer fixes the number. */
const nf=v=>{const n=parseFloat(String(v==null?'':v).replace(',','.'));return isFinite(n)?n:0};
const dens=()=>S.dens||(S.own.density||1.1).toFixed(2);
const densOk=()=>nf(dens())>=USE.density[0]&&nf(dens())<=USE.density[1];
/* Weighed prints: Fine details and one of another size. Rubber has no detail plate in its path. */
const second=()=>S.type==='flex'&&!S.sel.det?'pull':'det';
const weighs=id=>id==='town'||id===second();
const lastOf=id=>{if(id==='town')return S.prints.filter(p=>p.model==='town'&&p.w).at(-1);const r=S.res[id];return r&&(r.st==='wait'?r.cur:r)};
/* The vat filled to its line holds a known volume, so one weight gives the density. */
const lineDens=g=>(nf(g)-VAT.g)/VAT.ml,lineOk=g=>lineDens(g)>=USE.density[0]&&lineDens(g)<=USE.density[1];
const usedMl=c=>{const w=c&&c.w,b=w?nf(w.b):0,a=w?nf(w.a):0;return a&&b>a&&densOk()?(b-a)/nf(dens()):0};
const weighed=()=>['town',second()].map(id=>({id,c:lastOf(id)})).filter(x=>x.c&&x.c.w&&x.c.w.raw>0&&usedMl(x.c)&&!farOff(usedMl(x.c),x.c.w.raw)).map(x=>({id:x.id,raw:x.c.w.raw,used:usedMl(x.c)})).sort((x,y)=>x.raw-y.raw);
const calib=()=>calibrate(weighed(),VAT.ml);
/* One weighing is a rough number: it does not replace what the profile already has. */
const keepsOld=c=>!!c&&c.n!==2&&((S.own.cal_factor||1)!==1||!!S.own.cal_fixed_ml);
const measured=()=>{const o={},g=S.res.grey,r=S.res.rest,c=calib();if(r&&r.st==='done')o.pre_exposure_wait=+r.a.s;if(g&&g.st==='done')o.grey_threshold=g.a.no?255:greyOf(+g.a.m);
 if(densOk()&&(S.dens||weighed().length))o.density=nf(dens());if(c&&!keepsOld(c)){o.cal_factor=Math.round(c.k*1000)/1000;o.cal_fixed_ml=Math.round(c.f*100)/100}return o};
const props=()=>({...S.own,...measured()});
