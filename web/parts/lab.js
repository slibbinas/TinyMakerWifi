/* ===== TinyMakerLab: the resin test wizard (experimental) ======================
   Only the door lives in the firmware. The wizard itself is a module, lab-X.Y.Z.js
   (source: web/lab/), published on gh-pages and installed to the SD card like the slicer -
   checked by the printer against a signed sum (/api/lib/lab). */
let labUi=null,labLoading=null;
const labImport=async u=>{try{return await import(u);}catch(e){return null;}};
/* Only the copy on the card runs: the printer checked it against our signature when it was
   installed (Settings > Update). While it prints the card cannot be read: then the version
   that ran here last is imported from the same address, out of the browser's own cache. */
const labLoad=async()=>{
  const say=t=>{$('labMsg').textContent=t;};
  say('Loading Resin lab...');
  await readLabCard();
  let ver=labCard;
  if(!labCardKnown)try{ver=localStorage.getItem('tmLabRan')||ver;}catch(e){}
  const m=/^\d+\.\d+\.\d+$/.test(ver)?await labImport('/lib/lab-'+ver+'.js'):null;
  if(!m){say(labCardKnown&&!labCard?'Resin lab is not on the printer. Open Resins and press Test it to install it.':
    'Resin lab could not be read from the printer. If it is printing, open this again when the print ends: nothing is lost.');return null;}
  try{localStorage.setItem('tmLabRan',ver);}catch(e){}
  say('');
  return m.mount($('labHost'),{GHP,api,status:()=>statusData,files:()=>filesItems,loadFiles,refreshStatus,
    loadConfig,loadResinProfiles,openView,openLab:()=>openView('lab'),
    openResins:resinsGoRun,resin:()=>({name:resinSel,display:resinTitle(resinSel)}),resinsChanged:()=>resinsDraw(),dryRunOff:()=>dryRunSet(false),scrollTop:()=>window.scrollTo(0,0),
    slicerOpen,slicerLoadMod:async()=>{await slicerLoadMod();return !!slicerMod;}});
};
let labWant=null;
/* Open the wizard: {id:'<a test>'}, {profile:'<name on the printer>'}, {slug:'<resin/queue.json>'}
   or {fresh:true,name}. A resin whose test has begun opens where it stopped. */
const labGo=want=>{labWant=want||null;closeResinModal();openView('lab');};
/* The tests begun in this browser, written by the wizard: {id,name,from,slug,done,total,on};
   from = the profile on the printer, on = begun and not finished. */
const labRuns=()=>{try{const l=JSON.parse(localStorage.getItem('tmLabRuns')||'[]');return Array.isArray(l)?l.filter(r=>r&&typeof r==='object'):[];}catch(e){return[];}};
const labEnsure=async()=>{
  if(!labUi){
    labLoading=labLoading||labLoad().finally(()=>{labLoading=null;});
    labUi=await labLoading||labUi;
    if(labUi)resinsDraw();
  }
  return labUi;
};
const labOpen=async()=>{
  await labEnsure();
  let want=labWant;labWant=null;
  if(want&&want.id&&labUi&&!labUi.runs){         // a module older than the Resins page: it opens by resin
    const r=labRuns().find(x=>x.id===want.id);want=r&&r.from?{profile:r.from}:r&&r.slug?{slug:r.slug}:null;}
  if(labUi)labUi.show(want);
};
/* A begun test, or a test print under way (the printer uses the wizard's profile), on a page
   that has not opened the wizard: load it quietly, so the strip on the dashboard shows it.
   A test may be begun on another phone: the card is asked for it once, when the Resins page
   is opened (labAsk) - not by every dashboard, each record is a request to the printer.
   And the wizard's profile still selected after the print: only the wizard can put the
   user's own resin back, whichever device or test left it so. */
let labAsk=false,labNext=0;
const labQuiet=async()=>{
  if(labUi||labLoading||!statusData||Date.now()<labNext)return;
  const busy=!!statusData.busy;
  if(busy?resinSel!==RZ_LAB:!labCard)return;
  if(!busy&&resinSel!==RZ_LAB&&!labRuns().some(r=>r.on)){if(!labAsk)return;labAsk=false;}
  labNext=Date.now()+60000;                     // could not be read: not again for a minute
  const u=await labEnsure();
  if(u&&u.pull&&!statusData.busy)try{await u.pull();resinsDraw();}catch(e){}
};
setInterval(labQuiet,3000);
