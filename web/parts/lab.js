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
  if(!m){say(labCardKnown&&!labCard?'Resin lab is not on the printer. Install it in Settings > Update.':
    'Resin lab could not be read from the printer. If it is printing, open this again when the print ends: nothing is lost.');return null;}
  try{localStorage.setItem('tmLabRan',ver);}catch(e){}
  say('');
  return m.mount($('labHost'),{GHP,api,status:()=>statusData,files:()=>filesItems,loadFiles,refreshStatus,
    loadConfig,loadResinProfiles,openView,openLab:()=>openView('lab'),scrollTop:()=>window.scrollTo(0,0),
    slicerOpen,slicerLoadMod:async()=>{await slicerLoadMod();return !!slicerMod;}});
};
let labWant=null;
/* Open the wizard for one resin: {profile:'<name on the printer>'}, {slug:'<resin/queue.json>'}
   or {fresh:true}. A resin whose test has begun opens where it stopped. */
const labGo=want=>{labWant=want||null;if(!$('resinModal').classList.contains('hidden'))$('resinModalClose').click();openView('lab');};
/* The tests begun in this browser, written by the wizard: {id,name,from,slug,done,total,on};
   from = the profile on the printer, on = begun and not finished. */
const labRuns=()=>{try{const l=JSON.parse(localStorage.getItem('tmLabRuns')||'[]');return Array.isArray(l)?l.filter(r=>r&&typeof r==='object'):[];}catch(e){return[];}};
const labOpen=async()=>{
  if(!labUi){
    labLoading=labLoading||labLoad().finally(()=>{labLoading=null;});
    labUi=await labLoading;
  }
  const want=labWant;labWant=null;
  if(labUi)labUi.show(want);
};
/* A test print is under way (the printer uses the wizard's profile) but this page has not
   opened the wizard - a reload, another tab: load it quietly, so its strip shows the test. */
setInterval(()=>{if(!labUi&&!labLoading&&statusData&&statusData.busy&&resinSel==='tinymakerlab')
  (labLoading=labLoad().finally(()=>{labLoading=null;})).then(u=>{if(!labUi)labUi=u;});},3000);
document.querySelectorAll('[data-lab]').forEach(b=>b.addEventListener('click',e=>{
  e.preventDefault();labGo();}));
