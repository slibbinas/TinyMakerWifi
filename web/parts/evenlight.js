/* ===== Even light: calibration of the screen's light (Settings > Printer > Even light) =====
   The screen is weaker near its edges. The light-zone test (EVEN_MODEL, parts/evenlight-model.js)
   prints 5 x 4 places of 8 squares, every square with less light than the one before it. From how
   many squares stand in each place this window works out how much of the exposure each place
   needs and stores that map in the printer (/api/evenlight); the printer does the evening itself.
   Steps: 1 print the test, 2 count, 3 result and turn on, 4 print the check (same test, even light
   on), 5 count. Counts are kept in this browser until the calibration is finished. */
const EVEN_FLOOR=3;                                  // s: shorter squares do not hold on the plate
var evenInfo=null,evenUi={s:1,v:null,w:null,z:0,top:0,rnd:0,note:'',work:''};
const evenLs=v=>{try{if(v===undefined)return JSON.parse(localStorage.getItem('tmEvenCal')||'null');
  if(v===null)localStorage.removeItem('tmEvenCal');else localStorage.setItem('tmEvenCal',JSON.stringify(v));}catch(e){}return null;};
const evenKeep=()=>evenLs({v:evenUi.v,w:evenUi.w,top:evenUi.top,rnd:evenUi.rnd});
const evenSec=x=>x.toFixed(1)+' s';
const evenR=()=>{const c=connectConfig;return c&&+c.regularExposure||0;};   // s, the resin's regular exposure
const evenTimes=()=>(evenInfo?evenInfo.steps:[]).map(p=>Math.round(evenUi.top*p)/100);   // s of each square
const evenPost=p=>api('/api/evenlight',{method:'POST',body:new URLSearchParams(p)},15000);

/* A stored (uncompressed) zip: the three pictures are tiny and the printer unpacks method 0. */
const evenCrcT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
const evenCrc=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=evenCrcT[(c^b[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;};
const evenZip=()=>{
  const bin=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),M=EVEN_MODEL,pics={},te=new TextEncoder();
  Object.keys(M.png).forEach(k=>{const d=bin(M.png[k]);pics[k]={d,crc:evenCrc(d)};});
  const files=[];for(let n=1;n<=M.layers;n++)files.push([n+'.png',pics[n<=M.plate?'plate':n<=M.arrow?'arrow':'squares']]);
  const cfg=te.encode(M.config);files.push(['config.ini',{d:cfg,crc:evenCrc(cfg)}]);
  const parts=[],dir=[];let at=0;
  const head=(sig,extra,name,f)=>{const n=te.encode(name),b=new Uint8Array((extra?46:30)+n.length),v=new DataView(b.buffer);let o=0;
    v.setUint32(o,sig,true);o+=4;if(extra){v.setUint16(o,20,true);o+=2;}
    v.setUint16(o,20,true);o+=2;o+=2;o+=2;o+=2;v.setUint16(o,0x21,true);o+=2;        // version, flags, method 0, time, date
    v.setUint32(o,f.crc,true);o+=4;v.setUint32(o,f.d.length,true);o+=4;v.setUint32(o,f.d.length,true);o+=4;
    v.setUint16(o,n.length,true);o+=2;o+=2;
    if(extra){o+=10;v.setUint32(o,extra.at,true);o+=4;}   // comment length, disk, attributes
    b.set(n,o);return b;};
  files.forEach(([name,f])=>{const h=head(0x04034b50,null,name,f);dir.push(head(0x02014b50,{at},name,f));parts.push(h,f.d);at+=h.length+f.d.length;});
  const dl=dir.reduce((a,b)=>a+b.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);
  v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,dl,true);v.setUint32(16,at,true);
  return new Blob([...parts,...dir,end],{type:'application/zip'});};

const evenOnCard=async()=>{const r=await api('/api/files',null,15000);return((r&&r.items)||[]).some(f=>f.name===EVEN_MODEL.name&&f.printable!==false);};
const evenUpload=blob=>new Promise((res,rej)=>{const x=new XMLHttpRequest(),f=new FormData();
  f.append('action','replace');f.append('file',blob,EVEN_MODEL.name+'.zip');
  x.open('POST','/upload');x.setRequestHeader('X-TinyMaker','1');
  x.onload=()=>x.status<300?res():rej(new Error('The printer did not take the test ('+x.status+').'));
  x.onerror=()=>rej(new Error('Could not send the test to the printer.'));x.send(f);});
const evenSend=async()=>{
  if(await evenOnCard())return;
  const fails=s=>s&&s.importFail?s.importFail.n:0,was=fails(await api('/api/status',null,8000).catch(()=>null));
  await evenUpload(evenZip());
  for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,1500));
    const s=await api('/api/status',null,8000).catch(()=>null);if(!s||s.busy)continue;
    if(fails(s)>was)throw new Error('The printer could not unpack the test. Check the SD card and try again.');
    if(await evenOnCard())return;}
  throw new Error('The printer has not unpacked the test. Look at its screen and try again.');};

/* The measuring print runs with even light off, the check with it on. */
const evenPrint=async check=>{
  if(uiBusy()){evenUi.note='The printer is busy - wait until it finishes.';return evenDraw();}
  /* At 0.10 mm the printer takes every second layer and no longer knows this model as the test. */
  if(connectConfig&&+connectConfig.layerHeight>0.06){evenUi.note='The test prints at 0.05 mm. Set Layer height to 0.05 in Settings, then come back.';return evenDraw();}
  evenUi.work='Sending the test to the printer...';evenUi.note='';evenDraw();
  const was=evenInfo.enabled;
  try{
    evenInfo=await evenPost(check?{enabled:1}:{enabled:0,top_ds:Math.round(evenUi.top*10)});
    await evenSend();
    evenUi.work='';evenUi.s=check?5:2;evenKeep();evenDraw();evenSettings();
    $('evenModal').classList.add('hidden');
    await startPrint(enc(EVEN_MODEL.name));
  }catch(e){
    /* nothing was printed: even light goes back to what it was */
    if(!check&&was)evenInfo=await evenPost({enabled:1}).catch(()=>evenInfo);
    evenUi.work='';evenUi.note=e.message||'Could not start the test.';evenDraw();evenSettings();}};

/* What each place needs, from the counts: the shortest square that still stands there. In the
   check the squares were already shortened by the map, so the map is part of the answer. */
const evenNeed=(counts,withMap)=>{const t=evenTimes();return counts.map((n,i)=>n?t[n-1]*(withMap?evenInfo.pct[i]/100:1):null);};
const evenMap=need=>{const mx=Math.max(...need);return need.map(x=>Math.max(20,Math.min(100,Math.round(x/mx*100))));};
const evenSave=async(need,next)=>{
  evenUi.work='Saving...';evenUi.note='';evenDraw();
  try{evenInfo=await evenPost({pct:evenMap(need).join(','),date:new Date().toLocaleDateString('sv'),top_ds:Math.round(evenUi.top*10),enabled:1});
    evenUi.work='';evenUi.s=next;evenUi.w=Array(20).fill(0);evenKeep();evenDraw();evenSettings();}
  catch(e){evenUi.work='';evenUi.note=e.message||'Could not save.';evenDraw();}};

const evenSq=n=>'<span class="evenSq">'+[0,1,2,3,4,5,6,7].map(i=>'<b class="'+(i<n?'f':'')+'"></b>').join('')+'</span>';
const evenGrid=key=>{const a=evenUi[key];
  return '<div class="evenUp">&#8593; arrow side</div><div class="evenMap">'+a.map((n,i)=>'<button type="button" class="evenZ'+(i===evenUi.z?' on':'')+'" data-z="'+i+'">'+evenSq(n)+'<span>'+n+'</span></button>').join('')+
    '</div><div class="evenPick">'+[0,1,2,3,4,5,6,7,8].map(n=>'<button type="button" class="'+(a[evenUi.z]===n?'on':'')+'" data-n="'+n+'" data-k="'+key+'">'+n+'</button>').join('')+'</div>';};
const evenBtn=(act,txt,sec)=>'<button type="button" data-a="'+act+'"'+(sec?' class="button secondary"':'')+'>'+txt+'</button>';
const evenPlate='<div class="evenPic"><div class="evenPlate">'+Array(20).fill('<i>'+Array(8).fill('<b></b>').join('')+'</i>').join('')+'<u>&#8593;</u></div></div>';

const evenDraw=()=>{
  const u=evenUi,t=evenTimes(),R=evenR();
  let h='<h2>Even light</h2><div class="evenSt">'+['Print','Count','Turn on','Check','Count'].map((x,i)=>'<i class="'+(i<({6:5,7:4}[u.s]||u.s)?'on':'')+'">'+(i+1)+'. '+x+'</i>').join('')+'</div>';
  if(u.work)h+='<p>'+esc(u.work)+'</p>';
  else if(u.s===1)h+='<p>The screen may be weaker near its edges. This print finds out where.</p>'+evenPlate+
    '<p>20 places on the screen, 8 squares in each. Every square gets less light than the one before it. Where the light is weak, fewer squares grow.</p>'+
    '<div class="evenTm"><span>Longest square</span><input id="evenTop" type="number" step="0.5" min="'+EVEN_FLOOR+'" max="60" value="'+u.top+'"><span>s</span><span class="hint">shortest '+evenSec(t[7])+'</span></div>'+
    '<p class="hint">'+(R?'Suggested from your resin: 1.3 &times; its '+evenSec(R)+'. ':'')+'Change it only if you know this resin needs more or less. The result screen tells you if it was too short or too long.</p>'+
    '<p class="hint">About 14 min, 1.1 ml of resin. Strain the resin afterwards: squares that did not grow can leave bits in the vat. While the squares are lit the dashboard waits; Stop works between layers or at the printer.</p>'+
    '<div class="evenRow">'+evenBtn('print','Print the test')+evenBtn('have','I have the print',1)+evenBtn('close','Close',1)+'</div>';
  else if(u.s===2)h+='<p>Hold the part with the arrow pointing up. Tap a place and pick how many squares stand there.</p>'+evenGrid('v')+
    '<div class="evenRow">'+evenBtn('result','Next')+evenBtn('back1','Back',1)+evenBtn('close','Close',1)+'</div>';
  else if(u.s===3){const zero=u.v.filter(n=>n===0).length,full=u.v.filter(n=>n===8).length,need=evenNeed(u.v);
    if(zero){const nt=Math.min(60,Math.round(u.top*3)/2);
      h+='<p><b class="evenWarn">'+zero+(zero===1?' place has':' places have')+' no squares at all.</b></p><p>'+evenSec(u.top)+' was not enough there, so the weakest light could not be measured. Print the test again with a longer time.</p><p class="hint">If the plate or the film was dirty in those places, clean them first.</p>'+
        '<div class="evenRow">'+evenBtn('again:'+nt,'Print again at '+evenSec(nt))+evenBtn('back2','Fix the counts',1)+'</div>';}
    else if(full&&u.top>EVEN_FLOOR){const nt=Math.max(EVEN_FLOOR,Math.round(u.top*1.4)/2);
      h+='<p><b class="evenWarn">In '+full+(full===1?' place':' places')+' all 8 squares grew.</b></p><p>Even '+evenSec(t[7])+' was enough there, so the strongest light could not be measured. Print the test again with a shorter time.</p><p class="hint">The test never goes below '+evenSec(EVEN_FLOOR)+' for the longest square: shorter than that the squares do not hold on the plate.</p>'+
        '<div class="evenRow">'+evenBtn('again:'+nt,'Print again at '+evenSec(nt))+evenBtn('back2','Fix the counts',1)+'</div>';}
    else{const mn=Math.min(...need),mx=Math.max(...need),k=mx/mn;
      h+=k<1.25?'<p><b class="evenOk">The light is even.</b> Nothing to correct.</p><div class="evenRow">'+evenBtn('close','Close')+evenBtn('back2','Fix the counts',1)+'</div>':
        '<p><b>The weakest place needs '+k.toFixed(1)+'&times; more light than the strongest.</b></p><div class="evenUp">&#8593; arrow side</div><div class="evenMap">'+need.map(x=>'<div class="evenZ" style="background:rgba(232,114,12,'+(.12+.68*mn/x*(mn/x)).toFixed(2)+')">'+(x/mn).toFixed(1)+'&times;</div>').join('')+'</div>'+
        (R?'<div class="evenTwo"><div>Weakest place<b>'+evenSec(R)+'</b><span class="hint">as in your resin profile</span></div><div>Strongest place<b>'+evenSec(R/k)+'</b><span class="hint">goes dark earlier</span></div></div>':'')+
        '<p class="hint">The strong places go dark first, the weak ones stay lit to the end. Your resin settings stay the same and a print takes as long as before.</p>'+
        '<div class="evenRow">'+evenBtn('on','Turn on even light')+evenBtn('back2','Fix the counts',1)+'</div>';}}
  else if(u.s===4)h+='<p><b class="evenOk">Even light is on.</b></p><p>To make sure, print the same test once more. This time every place should show the same number of squares.</p>'+
    '<p class="hint">About 14 min, same time setting ('+evenSec(u.top)+'). You can skip this and check later from Settings.</p>'+
    '<div class="evenRow">'+evenBtn('check','Print the check')+evenBtn('have2','I have the print',1)+evenBtn('done','Skip',1)+'</div>';
  else if(u.s===5){const zero=u.w.some(n=>n===0),d=Math.max(...u.w)-Math.min(...u.w);
    h+='<p>Count the squares again, arrow pointing up.</p>'+evenGrid('w')+'<p style="margin-top:12px">'+
      (zero?'<b class="evenWarn">Some places have no squares.</b> The map cannot be corrected from that. Print the check with a longer time (Measure again in Settings).':
       d<=1?'<b class="evenOk">Even: all places within one square.</b>':'<b class="evenWarn">Places still differ by '+d+' squares.</b> The map can be corrected from these counts.')+'</p>'+
      '<div class="evenRow">'+(zero?evenBtn('done','Close'):d<=1?evenBtn('done','Done'):evenBtn('fix','Correct the map')+evenBtn('done','Keep as it is',1))+'</div>';}
  else if(u.s===7)h+='<p><b class="evenOk">Map corrected.</b></p><p>Where more squares grew than elsewhere, the light now goes dark a little earlier. Print the check once more to see the result.</p>'+
    '<p class="hint">Round '+u.rnd+' of correcting. One or two rounds are usually enough; when the places are within one square you are done.</p>'+
    '<div class="evenRow">'+evenBtn('check','Print the check')+evenBtn('have2','I have the print',1)+evenBtn('done','Later',1)+'</div>';
  else h+='<p><b class="evenOk">Even light is on for every print.</b></p><p class="hint">Settings &rarr; Printer &rarr; Even light: turn it off, run the check or measure again, for example after changing the screen or the light.</p><div class="evenRow">'+evenBtn('close','Close')+'</div>';
  if(u.note)h+='<p class="evenWarn" style="margin-top:12px">'+esc(u.note)+'</p>';
  $('evenBody').innerHTML=h;};

/* The block in Settings > Print. The switch is a field of the settings form, and a disabled field
   reads there as "off": so whether it may be used comes with the settings themselves
   (evenFromConfig), not only from the separate /api/evenlight answer that follows. */
const evenFromConfig=c=>{if(!evenInfo||!evenInfo.pct)evenInfo={calibrated:!!c.evenLightCalibrated,enabled:!!c.evenLight,date:c.evenLightDate||'',pct:null};
  else{evenInfo.calibrated=!!c.evenLightCalibrated;evenInfo.enabled=!!c.evenLight;}evenSettings();};
const evenSettings=()=>{const i=evenInfo,box=$('evenState');if(!box||!i)return;
  const cb=$('cfgEvenLight');cb.disabled=!i.calibrated||cb.form.querySelector('button[type=submit]').disabled;cb.checked=!!i.enabled;
  box.innerHTML=!i.calibrated?'Not calibrated. The screen may be weaker near its edges; one 14 min test print measures it.':
    '<span class="evenOk">Calibrated'+(i.date?' '+esc(i.date):'')+'.</span>'+(i.pct?' Weakest place needs '+(100/Math.min(...i.pct)).toFixed(1)+'&times; more light than the strongest.':'')+(i.enabled?'':' Turned off: prints use the same light everywhere.');
  $('evenBtns').innerHTML=!i.calibrated?'<button type="button" data-ev="1">Calibrate</button>':
    '<button type="button" class="button secondary" data-ev="4">Check</button><button type="button" class="button secondary" data-ev="1">Measure again</button>';};
const evenLoad=async()=>{try{evenInfo=await api('/api/evenlight',null,8000);evenSettings();return true;}catch(e){return false;}};

const evenOpen=async step=>{
  if(!await evenLoad())return msg('Could not read the printer.',true);
  const k=evenLs()||{},R=evenR();
  const ok=a=>Array.isArray(a)&&a.length===20&&a.every(n=>n>=0&&n<=8)?a:null;
  evenUi={s:step,v:ok(k.v)||Array(20).fill(0),w:ok(k.w)||Array(20).fill(0),z:0,rnd:+k.rnd||0,note:'',work:'',
    top:step===1?Math.min(60,Math.max(EVEN_FLOOR,Math.round((R?R*1.3:evenInfo.topDs/10)*2)/2)):evenInfo.topDs/10};
  evenDraw();$('evenModal').classList.remove('hidden');};

$('evenBtns').addEventListener('click',e=>{const b=e.target.closest('[data-ev]');if(b)evenOpen(+b.dataset.ev);});
$('evenBody').addEventListener('change',e=>{if(e.target.id==='evenTop'){evenUi.top=Math.min(60,Math.max(EVEN_FLOOR,Math.round((+e.target.value||EVEN_FLOOR)*2)/2));evenDraw();}});
$('evenBody').addEventListener('click',e=>{
  const z=e.target.closest('[data-z]'),n=e.target.closest('[data-n]'),b=e.target.closest('[data-a]'),u=evenUi;
  if(z){u.z=+z.dataset.z;return evenDraw();}
  if(n){u[n.dataset.k][u.z]=+n.dataset.n;evenKeep();return evenDraw();}
  if(!b)return;const a=b.dataset.a;u.note='';
  if(a==='close'){$('evenModal').classList.add('hidden');return;}
  if(a==='done'){evenLs(null);u.s=6;return evenDraw();}
  if(a==='print')return evenPrint(false);
  if(a==='check')return evenPrint(true);
  if(a==='have'||a==='back2'){u.s=2;u.z=0;}
  else if(a==='have2'){u.s=5;u.z=0;}
  else if(a==='back1')u.s=1;
  else if(a==='result')u.s=3;
  else if(a.startsWith('again:')){u.top=+a.slice(6);u.s=1;u.v=Array(20).fill(0);evenKeep();}
  else if(a==='on')return evenSave(evenNeed(u.v),4);
  else if(a==='fix'){u.rnd++;return evenSave(evenNeed(u.w,true),7);}
  evenDraw();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('evenModal').classList.contains('hidden')&&!evenUi.work)$('evenModal').classList.add('hidden');});
