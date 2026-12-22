/* TinyMakerLab: the resin test wizard (beta). Built by scripts/build_lab.py into one
   ES module, lab-X.Y.Z.js, which the dashboard loads like the slicer. */
const VER=/*VER*/'0.0.0';
const IMG=/*IMG*/{};
const r1=x=>Math.round(x*10)/10;
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pic=k=>`<img src="${IMG[k]}" alt="">`;
const val=x=>typeof x==='function'?x():x;
const pause=ms=>new Promise(r=>setTimeout(r,ms));

const f1=x=>r1(x).toFixed(1);
const day=iso=>new Date(iso+'T12:00:00').toLocaleDateString();

const link=(u,t)=>`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;
let B=null;                       // the dashboard's bridge (web/parts/lab.js)
/* A dashboard with the "Resin labs" page: it lists the tests (runs), draws the line above every
   page and says which resin is tested now. Older ones do not have these parts of the bridge. */
const labs=()=>!!B.openLabs;
/* No data-theme on the page = "System": the computer decides, as it does for the dashboard. */
const LIGHT=matchMedia('(prefers-color-scheme: light)');
const themeNow=()=>{const t=document.documentElement.dataset.theme;return t==='light'||t==='dark'?t:LIGHT.matches?'light':'dark'};
let root=null;                    // our shadow root
const $=s=>root.querySelector(s);
