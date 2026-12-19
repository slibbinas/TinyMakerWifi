/* TinyMakerLab: the resin test wizard (beta). Built by scripts/build_lab.py into one
   ES module, lab-X.Y.Z.js, which the dashboard loads like the slicer. */
const VER=/*VER*/'0.0.0';
const IMG=/*IMG*/{};
const r1=x=>Math.round(x*10)/10;
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pic=k=>`<img src="${IMG[k]}" alt="">`;
const val=x=>typeof x==='function'?x():x;
const pause=ms=>new Promise(r=>setTimeout(r,ms));

/* Two languages, one source: L(english, lithuanian). */
let LANG='en';
const L=(e,l)=>LANG==='lt'?l:e;
const dot=s=>LANG==='lt'?String(s).replace('.',','):String(s);   // 0.5 -> 0,5
const f1=x=>dot(r1(x).toFixed(1));
const day=iso=>new Date(iso+'T12:00:00').toLocaleDateString(LANG==='lt'?'lt-LT':undefined);

let B=null;                       // the dashboard's bridge (web/parts/lab.js)
let root=null;                    // our shadow root
const $=s=>root.querySelector(s);
