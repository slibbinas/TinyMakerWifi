/* ===== Even light: calibration of the screen's light (Settings > Print > Even light) =====
   The screen is weaker near its edges. The light-zone test (EVEN_MODEL, parts/evenlight-model.js)
   prints 5 x 4 places of 8 squares, every square with less light than the one before it. From how
   many squares stand in each place this window works out how much of the exposure each place
   needs and stores that map in the printer (/api/evenlight); the printer does the evening itself.
   Two separate ways of three steps: calibrate (print, count, turn on) and check (print, count,
   result; the same test with even light on). The printer keeps the last calibrations: History.
   The job under way is kept in this browser: {k:'cal'|'chk', st:'print'|'count', a:counts, ...}. */
const EVEN_FLOOR=3;                                  // s: shorter squares do not hold on the plate
var evenInfo=null,evenUi={scr:'',k:'cal',a:null,z:0,top:0,stage:0,sel:0,ask:-1,note:'',work:''},evenSeq=0,evenAsked=false,evenReq=null;
const evenJob=v=>{try{if(v===undefined){const j=JSON.parse(localStorage.getItem('tmEvenCal')||'null');return j&&(j.k==='cal'||j.k==='chk')&&(j.st==='print'||j.st==='count')?j:null;}
  if(v===null)localStorage.removeItem('tmEvenCal');else localStorage.setItem('tmEvenCal',JSON.stringify(v));}catch(e){}return v||null;};
const evenNone=()=>Array(20).fill(null);
const evenCounts=a=>Array.isArray(a)&&a.length===20&&a.every(n=>n===null||(n>=0&&n<=8))?a:evenNone();
const evenSec=x=>x.toFixed(1)+' s';
const evenR=()=>{const c=connectConfig;return c&&+c.regularExposure||0;};   // s, the resin's regular exposure
const evenTimes=()=>(evenInfo&&evenInfo.steps||[]).map(p=>Math.round(evenUi.top*p)/100);   // s of each square
const evenPost=p=>api('/api/evenlight',{method:'POST',body:new URLSearchParams(p)},15000);
const evenName=k=>k==='chk'?'check':'calibration';
const evenNow=()=>{const d=new Date();return d.toLocaleDateString('sv')+' '+d.toLocaleTimeString('sv').slice(0,5);};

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
const evenUpload=blob=>new Promise((res,rej)=>{const x=evenReq=new XMLHttpRequest(),f=new FormData();
  f.append('action','replace');f.append('file',blob,EVEN_MODEL.name+'.zip');
  x.open('POST','/upload');x.setRequestHeader('X-TinyMaker','1');
  x.onload=()=>x.status<300?res():rej(new Error('The printer did not take the test ('+x.status+').'));
  x.onerror=x.onabort=()=>rej(new Error('Could not send the test to the printer.'));x.send(f);});
const evenWait=ms=>new Promise(r=>setTimeout(r,ms));

/* Puts the test on the card (only the first time) and stops at "Start the print": the dashboard
   must have seen the printer free again, or the start would be refused as busy. */
const evenSend=async()=>{const u=evenUi,seq=++evenSeq,mine=()=>seq===evenSeq,s0=statusData||{};
  const no=uiBusy()?'The printer is busy - wait until it finishes.':s0.webControl===false?'Web control is off. Turn it on at the printer: System, Advanced, Network.':
    s0.dryRun?'Dry run is on: the light stays off, so nothing would harden. Turn it off first.':s0.resinSet===false?'Pick a resin first.':
    /* At 0.10 mm the printer takes every second layer and no longer knows this model as the test. */
    connectConfig&&+connectConfig.layerHeight>0.06?'The test prints at 0.05 mm. Set Layer height to 0.05 in Settings, then come back.':'';
  if(no){u.note=no;return evenDraw();}
  u.scr='send';u.stage=0;u.note='';evenDraw();
  try{
    const r=await evenPost({measure:u.k==='cal'?1:0,top_ds:Math.round(u.top*10)});if(!mine())return;evenInfo=r;
    if(!await evenOnCard()){
      if(!mine())return;
      const fails=s=>s&&s.importFail?s.importFail.n:0,was=fails(await api('/api/status',null,8000).catch(()=>null));
      if(!mine())return;await evenUpload(evenZip());if(!mine())return;
      u.stage=1;evenDraw();let ok=false;
      for(let i=0;i<40&&!ok;i++){await evenWait(1500);if(!mine())return;
        const s=await api('/api/status',null,8000).catch(()=>null);if(!s||s.busy)continue;
        if(fails(s)>was)throw new Error('The printer could not unpack the test. Check the SD card and try again.');
        ok=await evenOnCard();}
      if(!ok)throw new Error('The printer has not unpacked the test. Look at its screen and try again.');}
    for(let i=0;i<20&&mine();i++){await refreshStatus();if(!uiBusy())break;await evenWait(1000);}
    if(!mine())return;if(uiBusy())throw new Error('The printer is still busy. Try again in a moment.');
    u.stage=2;evenDraw();
  }catch(e){if(!mine())return;u.scr='print';u.note=e.message||'Could not send the test.';evenDraw();}};

const evenStart=async()=>{const u=evenUi,last=statusData&&statusData.lastPrint?statusData.lastPrint.at:0;
  $('evenModal').classList.add('hidden');
  await startPrint(enc(EVEN_MODEL.name),false,true);
  if(statusData&&statusData.busy)evenJob({k:u.k,st:'print',a:null,top:u.top,t:Date.now(),last});
  else if(!evenJob()){u.note='The print has not started.';evenShow();}
  evenSettings();evenBanner();};

/* What each place needs, from the counts: the shortest square that still stands there. In the
   check the squares were already shortened by the map, so the map is part of the answer. */
const evenNeed=(counts,withMap)=>{const t=evenInfo.steps;return counts.map((n,i)=>n?t[n-1]*(withMap?evenInfo.pct[i]/100:1):null);};
const evenMap=need=>{const mx=Math.max(...need);return need.map(x=>Math.max(20,Math.min(100,Math.round(x/mx*100))));};
const evenSave=(need,done)=>evenStore({pct:evenMap(need).join(','),date:evenNow(),top_ds:Math.round(evenUi.top*10),enabled:1},done);
const evenStore=async(p,done)=>{const u=evenUi;
  u.work='Saving...';u.note='';evenDraw();
  try{evenInfo=await evenPost(p);
    u.work='';evenEnd();msg(done);}
  catch(e){u.work='';u.note=e.message||'Could not save.';evenDraw();}};
/* One change of the stored state from the settings block or the history. */
const evenSet=async p=>{try{evenInfo=await evenPost(p);}catch(e){msg(e.message||'Could not save.',true);await evenLoad();}evenSettings();};

const evenSq=n=>'<span class="evenSq">'+[0,1,2,3,4,5,6,7].map(i=>'<b class="'+(i<n?'f':'')+'"></b>').join('')+'</span>';
const evenGrid=()=>{const a=evenUi.a;
  return '<div class="evenUp">&#8593; arrow side</div><div class="evenMap">'+a.map((n,i)=>'<button type="button" class="evenZ'+(i===evenUi.z?' on':'')+(n===null?' none':'')+'" data-z="'+i+'">'+(n===null?'?':evenSq(n)+'<span>'+n+'</span>')+'</button>').join('')+
    '</div><div class="evenPick">'+[0,1,2,3,4,5,6,7,8].map(n=>'<button type="button" data-n="'+n+'">'+n+'</button>').join('')+'</div>';};
const evenBtn=(act,txt,sec,off)=>'<button type="button" data-a="'+act+'"'+(sec?' class="button secondary"':'')+(off?' disabled':'')+'>'+txt+'</button>';
const evenPlate='<div class="evenPic"><div class="evenPlate">'+Array(20).fill('<i>'+Array(8).fill('<b></b>').join('')+'</i>').join('')+'<u>&#8593;</u></div></div>';
/* A small picture of the light: the less of the exposure a place needs, the stronger its light. */
const evenMini=p=>'<span class="evenMini">'+p.map(x=>'<b style="background:rgba(232,114,12,'+Math.max(.18,Math.min(.95,.95-(x-50)*.0154)).toFixed(2)+')"></b>').join('')+'</span>';
const EVEN_FLAT=Array(20).fill(75);
const evenTimesMore=p=>(100/Math.min(...p)).toFixed(1)+'&times;';
const evenRow=b=>'<div class="evenRow">'+b+'</div>';

const evenHistory=()=>{const u=evenUi,h=evenInfo.history,cur=evenInfo.enabled?evenInfo.use:-1;
  const row=(i,p,t,m)=>i>=0&&i===u.ask?'<div class="evenAsk"><b>Delete '+t+'?</b>'+evenBtn('del','Delete')+evenBtn('keep','Keep',1)+'</div>':
    '<div class="evenHr"><button type="button" class="evenHb'+(i===u.sel?' on':'')+'" data-h="'+i+'">'+evenMini(p)+'<span><b>'+t+'</b><span class="hint">'+m+'</span>'+(i===cur?'<span class="evenOk">In use</span>':cur<0&&i===evenInfo.use?'<span class="hint">Last calibration</span>':'')+'</span></button>'+
    (i>=0&&i!==cur?'<button type="button" class="button secondary" data-d="'+i+'">Delete</button>':'')+'</div>';
  return '<h2>Calibration history</h2><p class="hint">Pick one to use it; nothing has to be printed. The last 5 calibrations are kept; the one in use cannot be deleted.</p>'+
    '<div class="evenLeg hint"><span>weak light</span><i></i><span>strong light</span></div>'+
    h.map((c,i)=>row(i,c.pct,esc(c.date||'No date'),'weakest place '+evenTimesMore(c.pct))).join('')+row(-1,EVEN_FLAT,'Default','the same light everywhere, no correction')+
    evenRow(evenBtn('use',u.sel<0?'Reset to default':'Use '+esc(h[u.sel].date||'this one'),0,u.sel===cur)+evenBtn('close','Close',1));};

const evenDraw=()=>{
  const u=evenUi,chk=u.k==='chk',R=evenR(),step={print:1,send:1,count:2,result:3}[u.scr],cancel=evenBtn('cancel','Cancel '+evenName(u.k),1);
  let h='<button type="button" class="evenX" data-a="close" title="Close" aria-label="Close">&times;</button>';
  if(u.scr==='hist')h+=evenHistory();
  else{
    h+='<h2>'+(chk?'Check even light':'Calibrate even light')+'</h2><div class="evenSt">'+['Print','Count',chk?'Result':'Turn on'].map((x,i)=>'<i class="'+(i<step?'on':'')+'">'+(i+1)+'. '+x+'</i>').join('')+'</div>';
    if(u.work)h+='<p>'+esc(u.work)+'</p>';
    else if(u.scr==='print')h+=(chk?'<p>Prints the test plate once more, now with even light on. If the calibration is right, every place grows about the same number of squares.</p>':
        '<p>The screen may be weaker near its edges. This print finds out where.</p>'+evenPlate+
        '<p>20 places, 8 squares in each. Every square gets less light than the one before it. Where the light is weak, fewer squares grow.</p>'+
        '<div class="evenTm"><span>Longest square</span><input id="evenTop" type="number" step="0.5" min="'+EVEN_FLOOR+'" max="60" value="'+u.top+'"><span>s</span><span class="hint">'+(R?'from your resin, usually leave it':'about 1.3 &times; the resin\'s exposure')+'</span></div>')+
      '<p class="hint">About 14 min, 1.1 ml of resin. Strain the resin afterwards: squares that did not grow can leave bits in the vat.'+(!chk&&evenInfo.calibrated?' Your present calibration stays until you turn the new one on.':'')+'</p>'+
      evenRow(evenBtn('send','Print the test')+evenBtn('have','I already have it',1)+evenBtn('cancel','Cancel',1));
    else if(u.scr==='send')h+=u.stage<2?'<p>'+(u.stage?'The printer is unpacking the test...':'Sending the test to the printer...')+'</p><div class="evenBar"><b></b></div><p class="hint">Only the first time, a few seconds. After that the test stays on the SD card.</p>'+evenRow(evenBtn('cancel','Cancel',1)):
      '<p><b>The test is on the printer.</b></p><p>Is the plate clean and enough resin in the VAT? The print takes about 14 min.</p><p class="hint">While the squares are lit the dashboard waits; Stop works between layers or at the printer.</p>'+evenRow(evenBtn('start','Start the print')+evenBtn('cancel','Cancel',1));
    else if(u.scr==='count'){const left=u.a.filter(n=>n===null).length;
      h+='<p>Hold the test with the arrow up. Tap how many squares stand in the marked place; the next one is marked by itself. 0 = none grew.</p>'+evenGrid()+
        '<div class="evenCnt"><b>'+(20-left)+' of 20 counted</b>'+(left<20?evenBtn('clear','Clear all',1):'')+'</div>'+evenRow(evenBtn('result','Next',0,left>0)+cancel)+
        '<p class="hint" style="margin-top:12px">Closing with &times; keeps the counts; you can continue later.</p>';}
    else h+=chk?evenCheckResult(cancel):evenCalResult(cancel);
  }
  if(u.note)h+='<p class="evenWarn" style="margin-top:12px">'+esc(u.note)+'</p>';
  $('evenBody').innerHTML=h;};

const evenCalResult=cancel=>{const u=evenUi,t=evenTimes(),zero=u.a.filter(n=>n===0).length,full=u.a.filter(n=>n===8).length,back=evenBtn('count','Change counts',1);
  if(zero){const nt=Math.min(60,Math.round(u.top*3)/2);
    return '<p><b class="evenWarn">'+zero+(zero===1?' place has':' places have')+' no squares at all.</b></p><p>'+evenSec(u.top)+' was not enough there, so the weakest light could not be measured. Print the test again with a longer time.</p><p class="hint">If the plate or the film was dirty in those places, clean them first.</p>'+
      evenRow(evenBtn('again:'+nt,'Print again at '+evenSec(nt))+back+cancel);}
  if(full&&u.top>EVEN_FLOOR){const nt=Math.max(EVEN_FLOOR,Math.round(u.top*1.4)/2);
    return '<p><b class="evenWarn">In '+full+(full===1?' place':' places')+' all 8 squares grew.</b></p><p>Even '+evenSec(t[7])+' was enough there, so the strongest light could not be measured. Print the test again with a shorter time.</p>'+
      evenRow(evenBtn('again:'+nt,'Print again at '+evenSec(nt))+back+cancel);}
  const need=evenNeed(u.a),mn=Math.min(...need),k=Math.max(...need)/mn;
  /* An earlier calibration that is still on would keep dimming places that no longer need it. */
  if(k<1.25&&evenInfo.enabled)return '<p><b class="evenOk">The light is even.</b> No correction is needed.</p><p>Your calibration'+(evenInfo.date?' from '+esc(evenInfo.date):'')+' is still on and would dim places that no longer need it. Turn it off; it stays in History.</p>'+
    evenRow(evenBtn('off','Turn even light off')+back+cancel);
  if(k<1.25)return '<p><b class="evenOk">The light is even.</b> Nothing to correct.</p>'+evenRow(evenBtn('cancel','Done')+back);
  return '<p><b>The weakest place needs '+k.toFixed(1)+'&times; more light than the strongest.</b></p><div class="evenUp">&#8593; arrow side</div><div class="evenMap">'+need.map(x=>'<div class="evenZ" style="background:rgba(232,114,12,'+(.12+.68*mn/x*(mn/x)).toFixed(2)+')">'+(x/mn).toFixed(1)+'&times;</div>').join('')+'</div>'+
    '<p class="hint">Strong places go dark earlier, weak ones stay lit to the end. Your resin settings stay the same and a print takes as long as before.</p>'+evenRow(evenBtn('on','Turn on')+back+cancel);};
const evenCheckResult=cancel=>{const a=evenUi.a,d=Math.max(...a)-Math.min(...a),back=evenBtn('count','Change counts',1);
  if(a.includes(0))return '<p><b class="evenWarn">Some places have no squares.</b></p><p>The calibration cannot be corrected from that. If the plate was clean, redo the calibration with a longer time.</p>'+evenRow(back+cancel);
  if(d<=1)return '<p><b class="evenOk">Even: every place is within one square.</b></p><p>The calibration is right, nothing to change.</p>'+evenRow(evenBtn('cancel','Done')+back);
  return '<p><b class="evenWarn">The places still differ by '+d+' squares.</b></p><p>The calibration can be corrected from these counts. It is worth checking once more afterwards.</p>'+evenRow(evenBtn('fix','Correct it')+evenBtn('cancel','Keep as it is',1)+back);};

/* The block in Settings > Print. Its switch is not a field of the settings form: it acts at once,
   as the rest of the block does. Whether it may be used comes with the settings (evenFromConfig),
   the calibrations themselves with the /api/evenlight answer that follows. */
const evenFromConfig=c=>{evenInfo=Object.assign(evenInfo||{},{calibrated:!!c.evenLightCalibrated,enabled:!!c.evenLight,date:c.evenLightDate||''});
  if(evenInfo.history&&evenInfo.calibrated!==evenInfo.history.length>0)delete evenInfo.history;   // changed elsewhere: wait for the fresh list
  evenSettings();};
const evenLocked=()=>!(evenInfo&&evenInfo.calibrated&&evenInfo.history)||!!evenJob();
const evenSettings=()=>{const i=evenInfo,box=$('evenState');if(!box||!i)return;
  const j=evenJob(),cb=$('cfgEvenLight'),off=cb.form.querySelector('button[type=submit]').disabled,h=i.history,on=i.enabled;
  const b=(act,txt,sec)=>'<button type="button"'+(sec?' class="button secondary"':'')+(off?' disabled':'')+' data-ev="'+act+'">'+txt+'</button>';
  cb.disabled=off||evenLocked();cb.checked=!!on;
  const pic=h&&i.calibrated&&!j?evenMini(on?i.pct:EVEN_FLAT):'';let t,bt='';
  if(j){t=(j.k==='chk'?'Check':'Calibration')+' in progress: '+(j.st==='print'?'the test is printing.':'count the squares on the test.');if(j.st==='count')bt=b('count','Continue')+b('cancel','Cancel '+evenName(j.k),1);}
  else if(!i.calibrated){t='Not calibrated. The screen may be weaker near its edges; one 14 min test print measures it.';bt=b('cal','Calibrate');}
  else if(!h)t='Calibrated'+(i.date?' '+esc(i.date):'')+'.';
  else if(on){t='<span class="evenOk">Calibrated'+(i.date?' '+esc(i.date):'')+'.</span> Weakest place needs '+evenTimesMore(i.pct)+' more light than the strongest.';bt=b('chk','Check calibration',1)+b('cal','Redo calibration',1)+b('hist','History',1);}
  /* Last = the one that was on until it was turned off; with others in the history it need not be the newest. */
  else{t='<b>Default: the same light everywhere.</b><br>Your calibrations are kept in History.';bt=b('last','Restore last calibration'+(i.date?' ('+esc(i.date)+')':''))+b('hist','History',1);}
  box.innerHTML=pic+'<span>'+t+'</span>';$('evenBtns').innerHTML=bt;};
const evenLoad=async()=>{try{evenInfo=await api('/api/evenlight',null,8000);evenSettings();return true;}catch(e){return false;}};

/* The yellow notice, on every page: while the test prints, and when it is time to count. */
const evenBanner=()=>{const j=evenJob(),s=statusData||{},el=$('evenBanner'),show=!!j&&(j.st==='count'?!s.busy:!!s.busy&&s.model===EVEN_MODEL.name);let h='';
  if(show){const n=evenName(j.k);h=j.st==='print'?'<strong>Even light '+n+' print.</strong><div>'+(j.k==='chk'?'Even light is on for this print, to see if it is right.':'Even light is left out of this print, so the bare screen is measured.')+'</div>':
    '<strong>Even light '+n+': the test is printed.</strong><div>Wash it, then count the squares.</div><div class="rzA"><button type="button" class="button narrow" data-ev="count">Count the squares</button><button type="button" class="button secondary narrow" data-ev="cancel">Cancel '+n+'</button></div>';}
  if(el.dataset.h!==h){el.dataset.h=h;el.innerHTML=h;}el.classList.toggle('hidden',!show);};
/* Every status: a test that starts (from here, from another browser or from the SD list) becomes a
   job, and its end asks for the counts. A stopped test ends the job. */
const evenOwn=s=>!!s&&!!s.busy&&!s.dryRun&&s.model===EVEN_MODEL.name;
const evenAdopt=async last=>{if(evenAsked)return;evenAsked=true;const ok=await evenLoad();evenAsked=false;const j=evenJob(),i=evenInfo;
  if(!ok||!evenOwn(statusData)||j&&j.st==='print')return;
  /* With even light off the test measures the bare screen, whatever it was sent for. */
  evenJob({k:i.enabled&&!i.measure?'chk':'cal',st:'print',a:null,top:i.topDs/10,t:Date.now(),last});evenSettings();evenBanner();};
const evenStatus=s=>{const j=evenJob();
  if(evenOwn(s)&&(!j||j.st==='count'))evenAdopt(s.lastPrint?s.lastPrint.at:0);
  else if(j&&j.st==='print'&&!s.busy&&!s.resumePending){
    const p=s.lastPrint,late=Date.now()-j.t>15000;   // right after the start an old answer may still say idle
    if((p&&p.name===EVEN_MODEL.name&&p.at!==j.last)||late){
      const bad=p&&p.name===EVEN_MODEL.name&&p.result!=='finished';
      evenJob(bad?null:Object.assign(j,{st:'count',a:evenNone()}));evenSettings();}}
  evenBanner();};

const evenShow=()=>{evenDraw();$('evenModal').classList.remove('hidden');};
const evenHide=()=>{evenSeq++;if(evenReq){evenReq.abort();evenReq=null;}$('evenModal').classList.add('hidden');evenSettings();evenBanner();};
const evenEnd=()=>{evenJob(null);evenHide();};                       // finished or canceled
const evenNext=()=>{const u=evenUi,i=u.a.indexOf(null);u.z=i<0?0:i;};
const evenOpen=async act=>{
  if(!await evenLoad())return msg('Could not read the printer.',true);
  const j=evenJob(),R=evenR(),i=evenInfo;
  if(act==='hist'&&!i.history.length)return;
  evenUi={scr:act,k:act==='chk'?'chk':'cal',a:evenNone(),z:0,top:i.topDs/10,stage:0,sel:i.enabled?i.use:-1,ask:-1,note:'',work:''};
  if(act==='count'){if(!j)return;Object.assign(evenUi,{k:j.k,a:evenCounts(j.a),top:+j.top||i.topDs/10});evenNext();}
  else if(act!=='hist'){evenUi.scr='print';
    evenUi.top=act==='chk'?i.history[i.use].topDs/10:R?Math.min(60,Math.max(EVEN_FLOOR,Math.round(R*2.6)/2)):i.topDs/10;}
  evenShow();};

const evenAct=e=>{const b=e.target.closest('[data-ev]');if(!b)return;const a=b.dataset.ev;
  if(a==='cancel')evenEnd();
  else if(a==='last')evenSet({use:evenInfo.use,date:evenInfo.date});
  else evenOpen(a);};
$('evenBtns').addEventListener('click',evenAct);
$('evenBanner').addEventListener('click',evenAct);
$('cfgEvenLight').addEventListener('change',e=>evenSet({enabled:e.target.checked?1:0}));
$('evenBody').addEventListener('change',e=>{if(e.target.id==='evenTop'){evenUi.top=Math.min(60,Math.max(EVEN_FLOOR,Math.round((+e.target.value||EVEN_FLOOR)*2)/2));e.target.value=evenUi.top;}});
$('evenBody').addEventListener('click',async e=>{
  const g=x=>e.target.closest(x),z=g('[data-z]'),n=g('[data-n]'),hr=g('[data-h]'),d=g('[data-d]'),b=g('[data-a]'),u=evenUi;
  const keep=()=>evenJob({k:u.k,st:'count',a:u.a,top:u.top});
  if(z){u.z=+z.dataset.z;return evenDraw();}
  if(n){u.a[u.z]=+n.dataset.n;keep();for(let k=1;k<20;k++){const j=(u.z+k)%20;if(u.a[j]===null){u.z=j;break;}}return evenDraw();}
  if(hr){u.sel=+hr.dataset.h;return evenDraw();}
  if(d){u.ask=+d.dataset.d;return evenDraw();}
  if(!b)return;const a=b.dataset.a;u.note='';
  if(a==='close')return evenHide();
  if(a==='cancel')return evenEnd();
  if(a==='send')return evenSend();
  if(a==='start')return evenStart();
  if(a==='on')return evenSave(evenNeed(u.a),'Even light is on.');
  if(a==='off')return evenStore({enabled:0},'Even light is off.');
  if(a==='fix')return evenSave(evenNeed(u.a,true),'Calibration corrected. Check it once more.');
  if(a==='use'){evenHide();return evenSet(u.sel<0?{enabled:0}:{use:u.sel,date:evenInfo.history[u.sel].date});}
  if(a==='del'){const i=u.ask;if(i<0)return;u.ask=-1;await evenSet({delete:i,date:evenInfo.history[i].date});
    if(!evenInfo.history.length)return evenHide();u.sel=evenInfo.enabled?evenInfo.use:-1;}
  else if(a==='keep')u.ask=-1;
  else if(a==='have'){u.scr='count';keep();}
  else if(a==='clear'){u.a=evenNone();u.z=0;keep();}
  else if(a==='count'||a==='result')u.scr=a;
  else if(a.startsWith('again:')){evenJob(null);u.top=+a.slice(6);u.a=evenNone();u.z=0;u.scr='print';}
  evenDraw();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('evenModal').classList.contains('hidden')&&!evenUi.work)evenHide();});
