// TinyMakerWiFi demo shim: a fake printer behind the real dashboard UI.
// Injected by build_demo.py before the app scripts. Intercepts fetch()
// (JSON API), XMLHttpRequest (/upload) and <img src> (layer/preview PNGs),
// so the extracted dashboard runs fully offline - "try without installing".
// Demo data below started as REAL captures from a live printer (2026-07-15,
// fw 0.15.0) with every secret/token replaced by fakes.
(function(){
'use strict';

// --- storage guard: sandboxed iframes (claude.ai artifacts) may block
// localStorage; fall back to an in-memory stand-in so the app never throws.
try{window.localStorage.getItem('x');}catch(e){
  var mem={};
  var fake={getItem:function(k){return k in mem?mem[k]:null;},
            setItem:function(k,v){mem[k]=String(v);},
            removeItem:function(k){delete mem[k];},clear:function(){mem={};}};
  try{Object.defineProperty(window,'localStorage',{value:fake});}catch(e2){}
}

// ---------------------------------------------------------------- demo data
// 'ok' is the browser's integrity mark since 0.15.3: api() rejects any 200
// whose JSON lacks it as a truncated body, so a shim without it fails the
// whole demo at the first poll.
var STATUS={ok:true,firmwareVersion:'0.15.4',firmwareBuild:'demo',busy:false,paused:false,
  pausing:false,resuming:false,stopping:false,dryRun:false,canPause:false,
  canResume:false,canStop:false,state:'Idle',stateCode:0,layerHeight:0.10,
  wifiRssi:-47,wifiText:'-47 dBm',ip:'tinymaker.demo',sdReady:true,sdText:'Ready',
  lifetimePrintSecs:15936,lifetimePrintTime:'4h 25m',uvLedSecs:252,uvLedTime:'4m 12s',
  model:'',currentLayer:0,totalLayers:0,layerText:'0 / 0',resinUsedMl:0,
  resinText:'0.0 ml',runSecs:0,runTime:'0m 0s',remainingSecs:0,remainingTime:'0m 0s',
  webControl:true,askRefill:true,vatRemainingMl:15.0,vatText:'15.0 ml',vatLow:false,
  freeHeap:181080,minFreeHeap:126952,maxAllocHeap:110580,uptimeSecs:33,
  // 0.17 SL-mod: the slicer card only exists while the printer says the module
  // is on. A real printer ships with it off; the demo shows it on, since the
  // landing page promises slicing in the browser.
  slicerOn:true,
  sdRev:0};   // the firmware bumps it on every SD change; the dashboard reloads the list and marks what is New

// Test scenarios (tests/e2e): a state a visitor cannot reach by clicking, set
// before the page loads through localStorage. The public demo never sets it.
var SCENARIO='';try{SCENARIO=localStorage.getItem('tmDemoScenario')||'';}catch(e){}
// The printer booted after a power loss and asks on its screen whether to resume.
if(SCENARIO==='resume')STATUS.resumePending={model:'alienBust',layer:42,total:118};

// Print values = the selected profile 'fast' (RESIN below), as on a real printer:
// any difference makes the resin picker ask to save it before switching.
var CONFIG={ok:true,locked:false,layerHeight:0.05,baseExposure:18,regularExposure:8.0,
  prevRegularExposure:0,baseLayers:4,transitionLayers:5,slowLiftDistance:1,
  fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,dropBackFeedrate:50,
  vatMl:15,lowResinPause:true,lowResinMl:4,askRefill:true,uiTimeoutSecs:300,
  dryRun:false,uvLedEnabled:true,wifiEnabled:true,webDashboardEnabled:true,
  bootUpdateCheck:true,statsPing:true,mqttEnabled:false,mqttConfigured:false,
  mqttHost:'',mqttPort:1883,mqttUser:'',mqttPasswordSet:false,mqttTopic:'TinyMaker',
  sdBackupPresent:true,sdBackupEpoch:1784025065,
  connectEnabled:false,connectConfigured:false,connectBaseUrl:'https://connect.tinymakerwifi.com',
  connectPrinterName:'TinyMaker demo',connectLeaderboardOptIn:false,connectAutoBackup:false,
  connectBackupEpoch:0,connectReclaimRequired:false,connectPrinterPublicId:'',
  connectTokenSet:false,connectRecoveryCodeSet:false,connectTokenTail:'',
  connectPublishToken:'',connectLastStatus:'',
  tgEnabled:false,tgTokenSet:false,tgTokenTail:'',tgChat:'',
  waEnabled:false,waKeySet:false,waKeyTail:'',waPhone:'',
  dcEnabled:false,dcHookSet:false,dcHookTail:'',
  resinProfile:'fast',vatEmptyG:56.56,resinDensity:1.157,   // 0.17 0-16
  slicerOn:true};                                          // 0.17 SL-mod

// name -> [printLayers, heightMm, estSecs, resinMl, shape]
// Every preset model shows the SAME real model: a 12 mm ball with supports and
// raft, sliced by our WASM slicer in the browser (models/demo_model.sl1). The
// made-up silhouettes looked like blobs, and "it is only a demo" (V 09-11), so
// the numbers below are the ball's own: 235 layers, 11.75 mm, ~0.9 ml.
var DEMO_SRC=235;
var MODELS={
  alienBust:[118,11.75,2714,0.9,'demo'],
  dragonHead:[118,11.75,2714,0.9,'demo'],
  Predator:[118,11.75,2714,0.9,'demo'],
  ScreamingEvil:[118,11.75,2714,0.9,'demo'],
  Tooth:[118,11.75,2714,0.9,'demo'],
  Xenomorph3:[118,11.75,2714,0.9,'demo']};

var BOOTANIM={ok:true,selected:'rippleboot',animations:[
  {name:'rippleboot',display:'Rippleboot',sizeBytes:768012},
  {name:'bunny',display:'Bunny',sizeBytes:537612},
  {name:'malfunction',display:'Malfunction',sizeBytes:1433612},
  {name:'resin-drip',display:'Resin Drip',sizeBytes:588812}]};

// 0.17 0-16: the built-in profiles plus one saved by "the user", so the
// demo shows all three row shapes (built-in, edited built-in, own profile).
var RESIN={ok:true,selected:'fast',profiles:[
  // Visi keturi isiuti profiliai - svarus (edited:false, overlay:false), kaip po
  // pirmo paleidimo; redaguoto profilio pavyzdys demo nebereikalingas (08-16).
  {name:'fast',display:'Fast fine',builtin:true,edited:false,overlay:false,layerHeight:0.05,
   baseExposure:18,regularExposure:8.0,baseLayers:4,transitionLayers:5,greyThreshold:144,preExposureWait:0,
   slowLiftDistance:1,fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,
   dropBackFeedrate:50,density:1.157,calFactor:1.010,calFixedMl:0.63,calSamples:0},
  {name:'fast-draft',display:'Fast draft',builtin:true,edited:false,overlay:false,layerHeight:0.10,
   baseExposure:18,regularExposure:8.0,baseLayers:2,transitionLayers:5,greyThreshold:144,preExposureWait:0,
   slowLiftDistance:1,fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,
   dropBackFeedrate:50,density:1.157,calFactor:1.010,calFixedMl:0.63,calSamples:0},
  {name:'slow',display:'Slow draft',builtin:true,edited:false,overlay:false,layerHeight:0.10,
   baseExposure:35,regularExposure:14.0,baseLayers:2,transitionLayers:5,greyThreshold:144,preExposureWait:0,
   slowLiftDistance:1,fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,
   dropBackFeedrate:50,density:1.100,calFactor:1.0,calFixedMl:0.0,calSamples:0},
  {name:'slow-fine',display:'Slow fine',builtin:true,edited:false,overlay:false,layerHeight:0.05,
   baseExposure:35,regularExposure:14.0,baseLayers:4,transitionLayers:5,greyThreshold:144,preExposureWait:0,
   slowLiftDistance:1,fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,
   dropBackFeedrate:50,density:1.100,calFactor:1.0,calFixedMl:0.0,calSamples:0},
  {name:'anycubic-ww-clear',display:'Anycubic WW Clear',builtin:false,edited:false,overlay:true,layerHeight:0.10,testedBy:'TinyMakerWiFi',testedOn:'2026-08',
   baseExposure:30,regularExposure:11.5,baseLayers:3,transitionLayers:5,greyThreshold:144,preExposureWait:0,
   slowLiftDistance:1,fastLiftDistance:2,slowLiftFeedrate:40,fastLiftFeedrate:50,
   dropBackFeedrate:50,density:1.100,calFactor:1.0,calFixedMl:0.0,calSamples:2}]};

var UPDATE={ok:true,installed:'0.15.4',latest:'0.15.4',state:0,hasUpdate:false,allowed:true};

var uploadedSeq=0;
var LAB={};    // TinyMakerLab files: name -> File
var REAL={};   // uploaded model name -> object URLs of its layer PNGs, in order
var DEMO_URLS=null,demoLoad=null;   // the preset models' layers, fetched once
function demoReady(){
  if(!demoLoad)demoLoad=realFetch('models/demo_model.sl1')
    .then(function(r){return r.ok?r.blob():null;})
    .then(function(b){return b?zipLayers(b):null;})
    .then(function(u){DEMO_URLS=u;},function(){});
  return demoLoad;}
var sim=null; // {name,total,startMs,pausedAt,pausedTotal,secsPerLayer,ml}

// ------------------------------------------------------------- tiny helpers
function q(url,key){var m=url.match(new RegExp('[?&]'+key+'=([^&]*)'));return m?decodeURIComponent(m[1].replace(/\+/g,' ')):'';}
function fmtDur(s){s=Math.max(0,Math.round(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60);
  if(h)return h+'h '+(m<10?'0':'')+m+'m';return m+'m '+(s%60<10?'0':'')+(s%60)+'s';}
function estTime(secs){var h=Math.floor(secs/3600),m=Math.round(secs%3600/60);return h?h+'h '+(m<10?'0':'')+m+'m':m+'m';}
function jresp(obj,code){return new Response(JSON.stringify(obj),{status:code||200,headers:{'Content-Type':'application/json'}});}
var IMPORT_SEQ={};
function modelMeta(name){var m=MODELS[name];if(!m)return null;
  var src=REAL[name]?REAL[name].length:(m[4]==='demo'?DEMO_SRC:m[0]*2);   // real layer counts
  return {ok:true,name:name,sourceLayers:src,layers:src,printLayers:m[0],
    heightMm:m[1],estimatedSecs:m[2],estimatedTime:estTime(m[2]),
    preview:false,preview05:false,preview1:false,resinEstimated:true,resinMl:m[3]};}
function filesPayload(){
  // estimatedSecs: 0.17 EST-model - the per-model time the SD list shows.
  var items=Object.keys(MODELS).map(function(n){
    return {name:n,type:'model',printable:true,sizeBytes:'0',estimatedSecs:MODELS[n][2],
      folderBytes:String(MODELS[n][0]*46000),   // ~46 KB per layer, as measured
      importSeq:IMPORT_SEQ[n]||0};});           // uploads only: the same name sent again gets a new number
  return {ok:true,sdReady:true,usageKnown:true,totalBytes:'248512512',
    freeBytes:'218304512',usedBytes:'30208000',usagePct:12,items:items,hiddenCount:4,
    // SD-hidden: what the list leaves out and why, as the firmware reports it.
    hidden:[{name:'old-model',dir:true,reason:'no-layer1'},{name:'System Volume Information',dir:true,reason:'system'},
            {name:'resin',dir:true,reason:'printer'},{name:'notes.txt',dir:false,reason:'not-model'}],
    // SD-trash: deleted models wait here until the trash is emptied.
    trashCount:Object.keys(TRASH).length,
    trashBytes:String(Object.keys(TRASH).reduce(function(a,k){return a+TRASH[k].m[0]*46000;},0)),
    trash:Object.keys(TRASH).map(function(k){return {id:k,name:TRASH[k].name,dir:true,bytes:String(TRASH[k].m[0]*46000)};})};}
/* SD-trash: id -> {name, model row}. Delete moves a model here at once (one rename on
   the real printer); emptying runs as an SD job, like the real one. */
var TRASH={},trashSeq=0;

// -------------------------------------------------------- print simulation
function startSim(name,dry){
  var m=MODELS[name];if(!m)return false;
  sim={name:name,total:m[0],startMs:Date.now(),pausedAt:0,pausedTotal:0,
       secsPerLayer:0.45,ml:m[3],dry:!!dry}; // ~0.45 s/layer: a demo print finishes in minutes
  return true;}
function simUsedMl(){return sim&&!sim.dry?Math.min(simElapsed()/(sim.total*sim.secsPerLayer),1)*sim.ml:0;}
// A print that ends (finished or stopped) leaves its resin used.
function endSim(result){STATUS.vatRemainingMl=Math.max(0,STATUS.vatRemainingMl-simUsedMl());
  // SD-last: the list marks the last real print and how it ended.
  if(sim&&!sim.dry)STATUS.lastPrint={name:sim.name,result:result||'stopped',at:Math.round(Date.now()/1000)};
  sim=null;}
function simElapsed(){if(!sim)return 0;
  var end=sim.pausedAt||Date.now();return (end-sim.startMs-sim.pausedTotal)/1000;}
/* Siuksliadezes istustinimas eileje (zr. /api/trash/empty). Trys tarpsniai, kaip pas
   tikra printeri: skaiciuojam dalis, paskui „done==total" su vaikstancia juostele,
   paskui darbas dingsta ir pultas taria pabaigos zodi. */
var del=null;
var DEL_COUNT_MS=4000, DEL_TAIL_MS=1500;
function delStatus(s){
  if(!del)return;
  var el=Date.now()-del.startMs;
  if(el>DEL_COUNT_MS+DEL_TAIL_MS){
    // DEMO_STUCK: an item the printer cannot delete (read-only, a name SdFat cannot spell)
    if(!window.DEMO_STUCK)TRASH={};
    del=null;STATUS.sdRev++;return;}
  s.sdJob='empty';s.sdJobName='trash';s.sdJobTotal=del.total;
  s.sdJobDone=Math.min(del.total,Math.floor(del.total*el/DEL_COUNT_MS));
  s.sdText='Busy';}
/* Test hook (tests/e2e/test_busenos.py): printer states no click can reach -
   Web control off, no SD card, a resin-refill pause, a stop or an unpack in progress.
   tmDemo.force fields overwrite the status the demo printer reports; offline makes it stop
   answering; finish() ends the running print as finished. The public demo never touches it. */
window.tmDemo={force:{},offline:false,finish:function(){if(sim)sim.startMs-=1e9;},
  even:{calibrated:false,enabled:false,measure:false,use:0,history:[],date:'',topDs:100,steps:[100,84,71,60,50,42,36,30],pct:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}};
function forced(s){var f=window.tmDemo.force;for(var k in f)s[k]=f[k];return s;}
function currentStatus(){
  var s=Object.assign({},STATUS);
  s.dryRun=CONFIG.dryRun;   // the firmware reports it in every status, idle too
  s.uptimeSecs=Math.round(performance.now()/1000)+33;
  delStatus(s);
  // What is in the vat (STATUS: refill, weighing, finished prints) minus the running print.
  s.vatRemainingMl=Math.max(0,STATUS.vatRemainingMl-simUsedMl());
  s.vatText=s.vatRemainingMl.toFixed(1)+' ml';
  if(!sim)return forced(s);
  var el=simElapsed(),cur=Math.min(sim.total,Math.floor(el/sim.secsPerLayer));
  if(cur>=sim.total){ // finished
    STATUS.lifetimePrintSecs+=Math.round(el);
    STATUS.lifetimePrintTime=fmtDur(STATUS.lifetimePrintSecs);
    endSim('finished');return currentStatus();}
  var remain=(sim.total-cur)*sim.secsPerLayer;
  var paused=!!sim.pausedAt;
  s.busy=true;s.dryRun=sim.dry;s.model=sim.name;
  s.state=paused?'Paused':(cur<1?'Homing':'Printing');
  s.stateCode=paused?2:1;
  s.paused=paused;s.canPause=!paused;s.canResume=paused;s.canStop=true;
  s.currentLayer=cur;s.totalLayers=sim.total;s.layerText=cur+' / '+sim.total;
  s.runSecs=Math.round(el);s.runTime=fmtDur(el);
  s.remainingSecs=Math.round(remain);s.remainingTime=fmtDur(remain);
  s.resinUsedMl=sim.dry?0:+(sim.ml*cur/sim.total).toFixed(1);
  s.resinText=s.resinUsedMl.toFixed(1)+' ml';
  s.sdText='Locked';
  return forced(s);}

// -------------------------------------------------- procedural layer slices
// White silhouette on black, like a real sliced PNG. Radius profile by shape.
function profileR(shape,t){
  // an upload we could not read, or the demo model before its layers arrived:
  // draw nothing rather than a made-up shape
  if(shape==='none'||shape==='demo')return 0;
  if(shape==='spike')return 0.85-0.65*t;
  if(shape==='bust2')return t<0.12?0.9:(t<0.55?0.45+0.25*Math.sin(t*9):(t<0.8?0.62:0.62*Math.sqrt(Math.max(0,1-((t-0.8)/0.2)*((t-0.8)/0.2)))));
  // 'bust': pedestal, neck, head
  return t<0.10?0.92:(t<0.5?0.4+0.12*Math.cos(t*14):(t<0.85?0.66:0.66*Math.sqrt(Math.max(0,1-((t-0.85)/0.15)*((t-0.85)/0.15)))));}
var sliceCanvas=null;
function sliceDataURI(name,i,total){
  var m=MODELS[name]||[400,40,9000,12,'bust'];
  var shape=m[4],t=Math.max(0,Math.min(1,total>1?(i-1)/(total-1):0));
  if(!sliceCanvas){sliceCanvas=document.createElement('canvas');sliceCanvas.width=160;sliceCanvas.height=120;}
  var cv=sliceCanvas,ctx=cv.getContext('2d');
  ctx.fillStyle='#000';ctx.fillRect(0,0,cv.width,cv.height);
  var r=profileR(shape,t);
  ctx.fillStyle='#fff';
  ctx.save();ctx.translate(cv.width/2,cv.height/2);
  ctx.beginPath();
  // slightly lumpy ellipse so renders look organic, seeded by name+layer
  var seed=0;for(var k=0;k<name.length;k++)seed=(seed*31+name.charCodeAt(k))|0;
  for(var a=0;a<=32;a++){
    var ang=a/32*Math.PI*2;
    var wob=1+0.10*Math.sin(ang*3+seed)+0.06*Math.sin(ang*5+t*10+seed);
    var rx=r*70*wob,ry=r*52*wob;
    var x=Math.cos(ang)*rx,y=Math.sin(ang)*ry;
    if(a===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
  ctx.closePath();ctx.fill();ctx.restore();
  return cv.toDataURL('image/png');}

// <img src> interception for layer/preview requests
var srcDesc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
Object.defineProperty(HTMLImageElement.prototype,'src',{
  configurable:true,
  get:function(){return srcDesc.get.call(this);},
  set:function(v){
    try{
      if(typeof v==='string'&&v.indexOf('/api/files/layer')===0){
        var name=q(v,'name'),i=parseInt(q(v,'i'))||1;
        if(REAL[name]){
          // source=1 counts the layers as sliced; without it, print layers (every second one)
          var r=REAL[name],k=q(v,'source')?i-1:(i-1)*2;
          v=r[Math.max(0,Math.min(r.length-1,k))];
        }else if(DEMO_URLS&&MODELS[name]&&MODELS[name][4]==='demo'){
          // the file may hold fewer layers than the slice had: pick the nearest one
          var d=DEMO_URLS,ks=q(v,'source')?i-1:(i-1)*2;
          v=d[Math.max(0,Math.min(d.length-1,Math.round(ks*(d.length-1)/(DEMO_SRC-1))))];
        }else{var m=MODELS[name];var total=m?m[0]:400;v=sliceDataURI(name,i,total);}
      }else if(typeof v==='string'&&v.indexOf('/api/files/model/preview')===0){
        v='data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; // never used: preview flags are off
      }
    }catch(e){}
    return srcDesc.set.call(this,v);
  }});

// --------------------------------------------------------------- fetch mock
var realFetch=window.fetch.bind(window);
window.fetch=function(path,opt){
  if(typeof path!=='string'||path.indexOf('/api/')!==0&&path.indexOf('/upload')!==0)
    return realFetch(path,opt);
  if(window.tmDemo.offline)return Promise.reject(new TypeError('Failed to fetch'));   // printer gone
  var delay=120+Math.random()*180;
  // A preview asks for the model first and its layers right after, so the demo
  // model's layers must be in hand before that answer goes out.
  var wait=path.indexOf('/api/files/model')===0?demoReady():Promise.resolve();
  return new Promise(function(resolve){
    wait.then(function(){setTimeout(function(){resolve(route(path,opt||{}));},delay);});
  });};

function route(path,opt){
  // The app posts URLSearchParams, not strings - without toString() every
  // bodyVal() below read an empty body and POSTs silently lost their arguments.
  var body=typeof opt.body==='string'?opt.body
          :(opt.body&&typeof opt.body.toString==='function'?opt.body.toString():'');
  function bodyVal(key){var m=body.match(new RegExp('(?:^|&)'+key+'=([^&]*)'));return m?decodeURIComponent(m[1].replace(/\+/g,' ')):'';}

  if(path.indexOf('/api/status')===0)return jresp(currentStatus());
  // The dashboard sends it in the address (?enabled=0); the body was read only.
  if(path.indexOf('/api/config/dry-run')===0){var en=q(path,'enabled')||bodyVal('enabled');CONFIG.dryRun=en!=='0'&&en!=='false';return jresp({ok:true,dryRun:CONFIG.dryRun});}
  // Backup / restore in memory, in the firmware's shape (buildConfigBackupJson,
  // handleApiConfigRestore): a backup file holds backupVersion and the settings.
  if(path.indexOf('/api/config/backup/sd')===0)return jresp({ok:true,message:'Backup saved to SD (tinymaker-backup.json).'});
  if(path.indexOf('/api/config/backup')===0)
    return jresp(Object.assign({backupVersion:1,firmware:STATUS.firmwareVersion,savedAtEpoch:0},CONFIG,{ok:undefined,locked:undefined}));
  if(path.indexOf('/api/config/restore/sd')===0)return jresp(Object.assign({},CONFIG));
  if(path.indexOf('/api/config/restore')===0){
    var bk=null;try{bk=JSON.parse(body);}catch(e){}
    if(!bk||!(bk.backupVersion>=1))return jresp({ok:false,error:'not a TinyMaker backup file'},400);
    Object.keys(bk).forEach(function(k){if(k in CONFIG&&k!=='ok'&&typeof bk[k]===typeof CONFIG[k])CONFIG[k]=bk[k];});
    return jresp(Object.assign({},CONFIG));}
  if(path.indexOf('/api/config')===0){
    if((opt.method||'GET')==='GET')return jresp(CONFIG);
    // save: merge posted urlencoded values over CONFIG where keys match
    body.split('&').forEach(function(kv){
      var p=kv.split('=');if(p.length!==2)return;
      var k=decodeURIComponent(p[0]),v=decodeURIComponent(p[1].replace(/\+/g,' '));
      if(!(k in CONFIG))return;
      if(typeof CONFIG[k]==='number')CONFIG[k]=parseFloat(v)||0;
      else if(typeof CONFIG[k]==='boolean')CONFIG[k]=(v==='1'||v==='true'||v==='on');
      else CONFIG[k]=v;});
    if(bodyVal('vat_ml'))CONFIG.vatMl=Number(bodyVal('vat_ml'));
    if(bodyVal('regular_exposure')){var nv=parseFloat(bodyVal('regular_exposure'));
      if(nv&&nv!==CONFIG.regularExposure){CONFIG.prevRegularExposure=CONFIG.regularExposure;CONFIG.regularExposure=nv;}}
    return jresp({ok:true});}
  if(path.indexOf('/api/files/model/metadata')===0)return jresp({ok:true});
  if(path.indexOf('/api/files/model/preview')===0)return jresp({ok:true});
  if(path.indexOf('/api/files/model')===0){
    var meta=modelMeta(q(path,'name'));
    return meta?jresp(meta):jresp({ok:false,error:'model not found'},404);}
  if(path.indexOf('/api/files/delete')===0){
    var dn=q(path,'name');
    if(!MODELS[dn])return jresp({ok:false,error:'sd item not found'},404);
    // Full card: no room for the rename, so the printer deletes for good as a queued job -
    // here one that ends before the dashboard's next poll.
    if(window.DEMO_CARD_FULL){delete MODELS[dn];STATUS.sdRev++;return jresp({ok:true,queued:true,trash:false});}
    TRASH['.tm_trash_'+(++trashSeq)+'_'+dn]={name:dn,m:MODELS[dn]};delete MODELS[dn];STATUS.sdRev++;
    return jresp({ok:true,deleted:true,trash:true});}
  if(path.indexOf('/api/trash/restore')===0){
    var ti=q(path,'id'),te=TRASH[ti];
    if(!te)return jresp({ok:false,error:'not in the trash'},404);
    if(MODELS[te.name])return jresp({ok:false,error:'an item with this name is on the card'},409);
    MODELS[te.name]=te.m;delete TRASH[ti];STATUS.sdRev++;return jresp({ok:true,restored:true});}
  if(path.indexOf('/api/trash/empty')===0){
    /* Tikras printeris trina is savo laisvo ciklo, o pultas eiga mato per busena (sdJob). */
    if(!Object.keys(TRASH).length)return jresp({ok:true,queued:false});
    del={total:40,startMs:Date.now()};
    return jresp({ok:true,queued:true});}
  if(path.indexOf('/api/files')===0)return jresp(filesPayload());
  if(path.indexOf('/api/print/start')===0){
    var pn=q(path,'name');
    if(sim)return jresp({ok:false,error:'printer busy'},409);
    return startSim(pn,CONFIG.dryRun)?jresp({ok:true}):jresp({ok:false,error:'model not found'},404);}
  if(path.indexOf('/api/print/pause')===0){if(sim&&!sim.pausedAt)sim.pausedAt=Date.now();return jresp({ok:true});}
  if(path.indexOf('/api/print/resume')===0){if(sim&&sim.pausedAt){sim.pausedTotal+=Date.now()-sim.pausedAt;sim.pausedAt=0;}return jresp({ok:true});}
  if(path.indexOf('/api/print/stop')===0){if(sim)endSim();return jresp({ok:true});}
  if(path.indexOf('/api/resume/')===0){
    // Like the firmware: valid only while the resume prompt is up (else 409).
    var rp=STATUS.resumePending;
    if(!rp)return jresp({ok:false,error:'no resume prompt on the printer'},409);
    delete STATUS.resumePending;
    if(path.indexOf('/api/resume/accept')===0&&startSim(rp.model,CONFIG.dryRun))
      sim.startMs-=rp.layer*sim.secsPerLayer*1000;   // carries on from the finished layers
    return jresp({ok:true});}
  if(path.indexOf('/api/evenlight')===0){
    var ev=window.tmDemo.even,evh=ev.history,bad=function(c,e){return jresp({ok:false,error:e},c);};
    if((opt.method||'GET')!=='GET'){
      if(sim)return bad(409,'printer busy');
      var ep=bodyVal('pct'),et=bodyVal('top_ds'),en2=bodyVal('enabled'),em2=bodyVal('measure'),ed=bodyVal('delete'),eu=bodyVal('use'),eDate=bodyVal('date')||'';
      var ei=ed||eu?+(ed||eu):-1,em=ep?ep.split(',').map(Number):null;
      if(em&&(em.length!==20||em.some(function(x){return !(x>=20&&x<=100);})||em.indexOf(100)<0))return bad(400,'pct: 20 numbers of 20..100, the weakest place 100');
      if(en2==='1'&&!em&&!evh.length)return bad(409,'not calibrated');
      if((ed||eu)&&(!evh[ei]||evh[ei].date!==eDate))return bad(409,'the calibration history has changed');
      if(ed&&ev.enabled&&ei===ev.use)return bad(409,'this calibration is in use');
      if(et)ev.topDs=+et;
      if(em){if(evh.length===5){var ex=ev.use===4?3:4;evh.splice(ex,1);}evh.unshift({date:eDate,topDs:ev.topDs,pct:em});ev.use=0;}
      else if(ed){evh.splice(ei,1);if(ev.use>ei)ev.use--;if(ev.use>=evh.length)ev.use=0;}
      else if(eu){ev.use=ei;ev.enabled=true;}
      if(em2)ev.measure=em2==='1';
      if(en2)ev.enabled=en2==='1';
      ev.calibrated=evh.length>0;if(!ev.calibrated)ev.enabled=false;
      ev.date=ev.calibrated?evh[ev.use].date:'';ev.pct=ev.calibrated?evh[ev.use].pct:ev.pct.map(function(){return 0;});
      CONFIG.evenLight=STATUS.evenLight=ev.enabled;CONFIG.evenLightCalibrated=ev.calibrated;CONFIG.evenLightDate=ev.date;}
    return jresp(Object.assign({ok:true},ev));}
  if(path.indexOf('/api/vat/refilled')===0){STATUS.vatRemainingMl=CONFIG.vatMl;return jresp({ok:true,vatRemainingMl:CONFIG.vatMl});}
  if(path.indexOf('/api/update/install')===0)return jresp({ok:false,error:'Demo mode: the update flow needs a real printer'},400);
  if(path.indexOf('/api/update')===0)return jresp(UPDATE);
  if(path.indexOf('/api/boot-anim/select')===0){BOOTANIM.selected=bodyVal('name');return jresp({ok:true});}
  if(path.indexOf('/api/boot-anim/delete')===0){
    var bn=bodyVal('name');
    BOOTANIM.animations=BOOTANIM.animations.filter(function(a){return a.name!==bn;});
    if(BOOTANIM.selected===bn)BOOTANIM.selected='';
    return jresp({ok:true});}
  if(path.indexOf('/api/boot-anim/preview')===0)return jresp({ok:true,note:'demo: pretend the printer screen just played it'});
  if(path.indexOf('/api/boot-anim/install')===0)return jresp({ok:false,error:'Demo mode: no SD card to install to'},400);
  if(path.indexOf('/api/boot-anim')===0)return jresp(BOOTANIM);
  // 0.17 0-16: resin profiles. Selecting one rewrites the config the same way
  // the firmware does, so the Print fields visibly follow the pick.
  if(path.indexOf('/api/resin-profile/select')===0){
    var pick=null,nm=bodyVal('name');
    for(var pi=0;pi<RESIN.profiles.length;pi++)if(RESIN.profiles[pi].name===nm)pick=RESIN.profiles[pi];
    if(!pick)return jresp({ok:false,error:'profile not found'},404);
    RESIN.selected=nm;CONFIG.resinProfile=nm;
    CONFIG.baseExposure=pick.baseExposure;CONFIG.regularExposure=pick.regularExposure;
    CONFIG.baseLayers=pick.baseLayers;CONFIG.transitionLayers=pick.transitionLayers;
    CONFIG.slowLiftDistance=pick.slowLiftDistance;CONFIG.fastLiftDistance=pick.fastLiftDistance;
    CONFIG.slowLiftFeedrate=pick.slowLiftFeedrate;CONFIG.fastLiftFeedrate=pick.fastLiftFeedrate;
    CONFIG.dropBackFeedrate=pick.dropBackFeedrate;CONFIG.resinDensity=pick.density;
    CONFIG.layerHeight=pick.layerHeight;
    return jresp({ok:true,selected:nm});}
  // Profiles kept in memory: save writes the print values now in force into the
  // named profile (mode=new: a new one), rename moves an own profile.
  if(path.indexOf('/api/resin-profile/save')===0){
    var sn=bodyVal('name'),cur=null;
    for(var si=0;si<RESIN.profiles.length;si++)if(RESIN.profiles[si].name===sn)cur=RESIN.profiles[si];
    if(bodyVal('mode')==='new'){
      if(cur)return jresp({ok:false,error:'a profile with that name exists'},409);
      cur={name:sn,builtin:false,edited:false,overlay:false,density:CONFIG.resinDensity,calFactor:1.0,calFixedMl:0.0,calSamples:0};
      RESIN.profiles.push(cur);}
    // Values in the request (a library profile, TinyMakerLab): stored as sent, not applied.
    if(bodyVal('base_exposure')){
      if(!cur){cur={name:sn,builtin:false,edited:false,overlay:false,calSamples:0};RESIN.profiles.push(cur);}
      cur.display=bodyVal('display')||cur.display||sn;
      var F={layer_height:'layerHeight',base_exposure:'baseExposure',regular_exposure:'regularExposure',base_layers:'baseLayers',
        transition_layers:'transitionLayers',slow_lift_distance:'slowLiftDistance',fast_lift_distance:'fastLiftDistance',
        slow_lift_feedrate:'slowLiftFeedrate',fast_lift_feedrate:'fastLiftFeedrate',drop_back_feedrate:'dropBackFeedrate',grey_threshold:'greyThreshold',pre_exposure_wait:'preExposureWait',
        density:'density',cal_factor:'calFactor',cal_fixed_ml:'calFixedMl'};
      for(var fk in F)if(bodyVal(fk)!=='')cur[F[fk]]=Number(bodyVal(fk));
      if(bodyVal('mode')!=='edit'){if(bodyVal('tested_by'))cur.testedBy=bodyVal('tested_by');if(bodyVal('tested_on'))cur.testedOn=bodyVal('tested_on');if(bodyVal('buy_url'))cur.buyUrl=bodyVal('buy_url');}
      if(sn===RESIN.selected)for(var fk2 in F)if(CONFIG[F[fk2]]!==undefined)CONFIG[F[fk2]]=cur[F[fk2]];
      return jresp({ok:true,selected:RESIN.selected});}
    if(!cur)return jresp({ok:false,error:'profile not found'},404);
    cur.display=bodyVal('display')||cur.display||sn;
    ['layerHeight','baseExposure','regularExposure','baseLayers','transitionLayers','slowLiftDistance',
     'fastLiftDistance','slowLiftFeedrate','fastLiftFeedrate','dropBackFeedrate'].forEach(function(k){cur[k]=CONFIG[k];});
    if(cur.builtin)cur.edited=cur.overlay=true;
    RESIN.selected=sn;CONFIG.resinProfile=sn;
    return jresp({ok:true,name:sn});}
  if(path.indexOf('/api/resin-profile/rename')===0){
    var from=bodyVal('name'),to=bodyVal('to'),rp2=null;
    for(var ri=0;ri<RESIN.profiles.length;ri++)if(RESIN.profiles[ri].name===from)rp2=RESIN.profiles[ri];
    if(!rp2||rp2.builtin)return jresp({ok:false,error:'only an own profile can be renamed'},400);
    rp2.name=to;rp2.display=bodyVal('display')||to;
    if(RESIN.selected===from){RESIN.selected=to;CONFIG.resinProfile=to;}
    return jresp({ok:true,name:to});}
  if(path.indexOf('/api/resin-profile/delete')===0){
    var dn=bodyVal('name'),dl=RESIN.profiles.length;
    RESIN.profiles=RESIN.profiles.filter(function(p){return p.builtin||p.name!==dn;});
    if(RESIN.profiles.length===dl)return jresp({ok:false,error:'profile not found'},404);
    if(RESIN.selected===dn)RESIN.selected=CONFIG.resinProfile='';
    return jresp({ok:true,selected:RESIN.selected});}
  if(path.indexOf('/api/resin-profile')===0)return jresp(RESIN);
  if(path.indexOf('/api/vat/weight')===0){
    var g=Number(bodyVal('grams'))||0,empty=Number(CONFIG.vatEmptyG)||0;
    if(!(g>0)||g<empty)return jresp({ok:false,error:'that is lighter than the empty vat'},400);
    STATUS.vatRemainingMl=Math.min(CONFIG.vatMl,(g-empty)/(CONFIG.resinDensity||1.1));
    STATUS.vatText=STATUS.vatRemainingMl.toFixed(1)+' ml';
    return jresp({ok:true,vatRemainingMl:STATUS.vatRemainingMl.toFixed(1)});}
  if(path.indexOf('/api/telegram/test')===0||path.indexOf('/api/whatsapp/test')===0||path.indexOf('/api/discord/test')===0)
    return jresp({ok:true});
  if(path.indexOf('/api/connect')===0)return jresp({ok:false,error:'Demo mode: TinyMaker Connect needs a real printer'},400);
  // 0.17 SL-mod: no module on the "card", so the page loads it from gh-pages.
  // The copy-to-SD that follows must fail quietly, not pretend it worked.
  if(path.indexOf('/api/lib/slicer/check')===0||
     (path.indexOf('/api/lib/slicer')===0&&(opt.method||'GET')!=='GET'))
    return jresp({ok:false,error:'Demo mode: no SD card to copy the slicer to'},400);
  // TinyMakerLab: "installed" in the published version (build_demo.py points its address
  // at gh-pages), its records live until the page is closed.
  if(path.indexOf('/api/lib/lab/check')===0)return jresp({ok:false,error:'Demo mode: no SD card to copy to'},400);
  if(path.indexOf('/api/lib/lab')===0)return realFetch(GHP+'lab-version.txt').then(function(r){return r.ok?r.text():'';})
    .then(function(v){return jresp({ok:true,version:v.trim()});});
  if(path.indexOf('/api/lab/files')===0)return jresp({ok:true,files:Object.keys(LAB).filter(function(n){return /json$/.test(n);})
    .map(function(n){return {name:n,bytes:LAB[n].size};})});
  if(path.indexOf('/api/lab/delete')===0){delete LAB[bodyVal('name')];return jresp({ok:true,deleted:true});}
  if(path.indexOf('/api/lab/file')===0){
    if(opt.method==='POST'){var lf=opt.body.get('file');LAB[lf.name]=lf;return jresp({ok:true,bytes:lf.size});}
    var lg=LAB[q(path,'name')];return lg?new Response(lg):jresp({ok:false,error:'not found'},404);}
  if(path.indexOf('/api/lib/slicer')===0)return jresp({ok:true,complete:false,version:''});
  if(path.indexOf('/api/version')===0)return jresp({api:'0.1',server:'1.5.0',text:'Prusa SLA (TinyMaker demo)'});
  return jresp({ok:true});}

// Layer PNGs out of an uploaded .zip/.sl1. The central directory is read, not
// the local headers: a writer may leave sizes blank there. Stored entries (our
// slicer) are copied, deflated ones (PrusaSlicer) go through
// DecompressionStream. Resolves to object URLs in layer order, or null.
function zipLayers(file){
  if(!file||!file.arrayBuffer)return Promise.resolve(null);
  return file.arrayBuffer().then(function(buf){
    var dv=new DataView(buf),u8=new Uint8Array(buf),eocd=-1,p;
    for(p=buf.byteLength-22;p>=Math.max(0,buf.byteLength-65557);p--)
      if(dv.getUint32(p,true)===0x06054b50){eocd=p;break;}
    if(eocd<0)return null;
    var cnt=dv.getUint16(eocd+10,true),cd=dv.getUint32(eocd+16,true),
        dec=new TextDecoder(),ents=[];
    for(var k=0;k<cnt&&dv.getUint32(cd,true)===0x02014b50;k++){
      var meth=dv.getUint16(cd+10,true),csz=dv.getUint32(cd+20,true),
          nl=dv.getUint16(cd+28,true),xl=dv.getUint16(cd+30,true),cl=dv.getUint16(cd+32,true),
          lo=dv.getUint32(cd+42,true),nm=dec.decode(u8.subarray(cd+46,cd+46+nl));
      cd+=46+nl+xl+cl;
      // Layers only. Our WASM slicer puts them in a folder (name/00001.png),
      // PrusaSlicer at the root (name00000.png) next to thumbnail/*.png.
      var num=nm.match(/^(?:[^\/]*\/)?[^\/]*?(\d+)\.png$/i);
      if(!num||/^thumbnail/i.test(nm))continue;
      var st=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true);
      ents.push({n:parseInt(num[1],10),meth:meth,data:u8.subarray(st,st+csz)});
    }
    ents.sort(function(a,b){return a.n-b.n;});
    return Promise.all(ents.map(function(e){
      if(e.meth===0)return new Blob([e.data],{type:'image/png'});
      if(e.meth!==8||typeof DecompressionStream==='undefined')throw new Error('unsupported');
      return new Response(new Blob([e.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')))
        .arrayBuffer().then(function(b){return new Blob([b],{type:'image/png'});});
    })).then(function(blobs){
      return blobs.length?blobs.map(function(b){return URL.createObjectURL(b);}):null;});
  }).catch(function(){return null;});
}

// ------------------------------------------------------- XHR mock (/upload)
var RealXHR=window.XMLHttpRequest;
window.XMLHttpRequest=function(){
  var real=new RealXHR(),self=this,fakeUrl=null;
  this.upload={};
  ['status','responseText','response','readyState'].forEach(function(k){
    Object.defineProperty(self,k,{get:function(){return fakeUrl?self['_'+k]:real[k];}});});
  this.open=function(method,url){fakeUrl=(url==='/upload')?url:null;
    if(!fakeUrl)real.open(method,url);};
  this.setRequestHeader=function(a,b){if(!fakeUrl)real.setRequestHeader(a,b);};
  this.abort=function(){if(!fakeUrl)real.abort();};
  this.send=function(data){
    if(!fakeUrl){
      ['onload','onerror','onabort','onprogress'].forEach(function(k){real[k]=self[k];});
      if(self.upload.onprogress)real.upload.onprogress=self.upload.onprogress;
      if(self.upload.onload)real.upload.onload=self.upload.onload;
      return real.send(data);}
    // simulated upload: ~2.5 s of progress, then ~2 s "unpacking", then OK
    var total=(data&&data.get&&data.get('file')&&data.get('file').size)||3200000;
    var t0=Date.now(),D=2500;
    var iv=setInterval(function(){
      var f=Math.min(1,(Date.now()-t0)/D);
      if(self.upload.onprogress)self.upload.onprogress({loaded:Math.round(total*f),total:total,lengthComputable:true});
      if(f>=1){
        clearInterval(iv);
        if(self.upload.onload)self.upload.onload({});
        setTimeout(function(){
          // Keep the name that was sent, like the real printer: the slicer opens
          // the saved model by that name (slicer.js openName), and "MyUpload"
          // answered it with "model not found".
          var sent=(data&&data.get&&data.get('file')&&data.get('file').name)||'';
          sent=sent.replace(/\.(zip|sl1)$/i,'').replace(/[^A-Za-z0-9_-]/g,'');
          // A file the printer cannot unpack: the upload itself is accepted, and the
          // failure only shows in the status (importFail) - as on the real printer.
          // "sugadintas-ilgai" is seen unpacking for a while first, the other fails at once.
          if(/^sugadintas/.test(sent)){
            var fail=function(){delete STATUS.sdJob;delete STATUS.sdJobName;STATUS.busy=false;
              STATUS.importFail={n:((STATUS.importFail||{}).n||0)+1,name:sent};};
            if(/ilgai/.test(sent)){STATUS.sdJob='import';STATUS.sdJobName=sent;STATUS.busy=true;setTimeout(fail,5000);}
            else fail();
            self._status=201;self._responseText=JSON.stringify({ok:true,queued:true,name:sent});
            if(self.onload)self.onload({});return;}
          var ml=parseFloat(data&&data.get&&data.get('resin_ml'))||0;
          uploadedSeq++;
          var name=sent||('MyUpload'+(uploadedSeq>1?uploadedSeq:''));
          zipLayers(data&&data.get&&data.get('file')).then(function(urls){
            // The preview shows the layers that were really sent - the model the
            // visitor sliced or uploaded, not a made-up shape (V 09-11).
            var src=urls?urls.length:480,pl=Math.ceil(src/2);
            if(urls)REAL[name]=urls;else delete REAL[name];
            MODELS[name]=[pl,+(src*0.05).toFixed(2),Math.round(pl*23),ml||6.5,'none'];
            IMPORT_SEQ[name]=uploadedSeq;
            STATUS.sdRev++;
            self._status=200;
            self._responseText=JSON.stringify({ok:true,queued:/^greitas/.test(name),name:name,layers:src,printLayers:pl,sourceLayers:src,heightMm:MODELS[name][1]});
            if(self.onload)self.onload({});
          });
        },2000);}
    },120);};
};

// ---------------------------------------------------------------- demo chrome
document.addEventListener('DOMContentLoaded',function(){
  var b=document.createElement('div');
  b.innerHTML='DEMO &middot; simulated printer &nbsp;<a href="#" id="demoReset" style="color:inherit;text-decoration:underline">reset</a>';
  b.style.cssText='position:fixed;right:10px;bottom:10px;z-index:9999;background:#e8720c;color:#fff;'+
    'font:600 12px/1 -apple-system,Segoe UI,sans-serif;padding:7px 11px;border-radius:8px;opacity:.92';
  document.body.appendChild(b);
  b.querySelector('#demoReset').addEventListener('click',function(ev){
    ev.preventDefault();try{localStorage.clear();}catch(e){}location.reload();});
});
})();
