/* ===== TinyMakerLab: the resin test wizard (experimental) ======================
   Only the door lives in the firmware. The wizard itself is a module, lab-X.Y.Z.js
   (source: web/lab/), published on gh-pages and copied to the SD card like the slicer -
   checked by the printer against a signed sum (/api/lib/lab). */
let labUi=null,labLoading=null;
const labImport=async u=>{try{return await import(u);}catch(e){return null;}};
/* The newest published version goes to the card first and runs from there. What is on the
   card was checked against our signature, so nothing from the web ever runs instead of it;
   gh-pages is used directly only while the card is empty, and never after the printer
   itself refused the files. While it prints the card cannot be read: then the version that
   ran here last is imported from the same address, out of the browser's own cache. */
const labLoad=async()=>{
  const say=t=>{$('labMsg').textContent=t;};
  say('Loading TinyMakerLab...');
  let card='',web='',known=false;
  try{card=(await api('/api/lib/lab',null,8000)).version||'';known=true;}catch(e){}
  try{const c=new AbortController(),t=setTimeout(()=>c.abort(),4000);
      const r=await fetch(GHP+'lab-version.txt',{cache:'no-store',signal:c.signal});clearTimeout(t);
      const v=r.ok?(await r.text()).trim():'';if(/^\d+\.\d+\.\d+$/.test(v))web=v;}catch(e){}
  if(known&&web&&web!==card&&statusData&&!statusData.busy&&statusData.sdReady&&!slicerLibBusy){
    say('Copying TinyMakerLab '+web+' to the printer...');
    slicerLibBusy=true;                       // our own upload: no "printer not answering"
    try{
      const f=((await api('/api/lib/lab/check',{method:'POST',body:new URLSearchParams({ver:web})},20000)).files||[]).filter(x=>!x.onCard);
      for(const x of f){
        const r=await fetch(GHP+'lib/'+x.name,{cache:'no-store'});if(!r.ok)throw 0;
        const b=new FormData();b.append('file',await r.blob(),x.name);
        await api('/api/lib/lab',{method:'POST',body:b},120000);}
      card=web;
    }catch(e){if(/sign|match/.test(e&&e.message))web='';}finally{slicerLibBusy=false;}
  }
  if(!known)try{const v=localStorage.getItem('tmLabVer')||'';if(/^\d+\.\d+\.\d+$/.test(v))card=v;}catch(e){}
  let m=null;
  if(card)m=await labImport('/lib/lab-'+card+'.js');
  if(known&&!card&&web)m=await labImport(GHP+'lib/lab-'+web+'.js');
  if(!m){say(known&&!card?'TinyMakerLab is not on the printer yet and could not be downloaded. Connect to the internet and open it again.':
    'TinyMakerLab could not be read from the printer. If it is printing, open this again when the print ends: nothing is lost.');return null;}
  if(card)try{localStorage.setItem('tmLabVer',card);}catch(e){}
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
document.querySelectorAll('[data-lab]').forEach(b=>b.addEventListener('click',e=>{
  e.preventDefault();labGo();}));
