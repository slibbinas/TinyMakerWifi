/* ---------- PACKAGE (a ZIP without compression) AND COPIES ---------- */
const CT=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^(n>>>1):n>>>1;return n>>>0});
const crc=u=>{let c=0xFFFFFFFF;for(const x of u)c=CT[(c^x)&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
function zip(files){const te=new TextEncoder(),o=[],cd=[];let off=0,cs=0;
 const h=(sig,a)=>{const v=new DataView(new ArrayBuffer(4+a.reduce((s,x)=>s+x[0],0)));v.setUint32(0,sig,true);let p=4;for(const[w,x]of a){w===2?v.setUint16(p,x,true):v.setUint32(p,x,true);p+=w}return new Uint8Array(v.buffer)};
 const d=new Date(),dt=(d.getFullYear()-1980)<<9|(d.getMonth()+1)<<5|d.getDate(),tm=d.getHours()<<11|d.getMinutes()<<5;
 for(const[n,u]of files){const nb=te.encode(n),c=crc(u),m=[[2,20],[2,0x800],[2,0],[2,tm],[2,dt],[4,c],[4,u.length],[4,u.length],[2,nb.length],[2,0]],l=h(0x04034b50,m),e=h(0x02014b50,[[2,20],...m,[2,0],[2,0],[2,0],[4,0],[4,off]]);o.push(l,nb,u);cd.push(e,nb);off+=l.length+nb.length+u.length;cs+=e.length+nb.length}
 return new Blob([...o,...cd,h(0x06054b50,[[2,0],[2,0],[2,files.length],[2,files.length],[4,cs],[4,off],[2,0]])],{type:'application/zip'})}
const slug=()=>nm(S).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'resin';
const download=(blob,name)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),9000)};
const unesc=s=>s.replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function contents(){const te=new TextEncoder(),J=o=>te.encode(JSON.stringify(o,null,1)),im=[],tests=[];
 const weight=p=>p.w&&p.w.raw>0&&usedMl(p)?{weighed:{before_g:nf(p.w.b),after_g:nf(p.w.a),used_ml:+usedMl(p).toFixed(2),counted_ml:p.w.raw}}:{};
 const add=(id,p)=>{const nr=tests.length+1;tests.push({nr,test:id,date:p.at?new Date(p.at).toISOString():null,model:p.a.fig?FIG[p.a.fig].n:id==='strip'?'Printer strip test':(MODELS[id]||{}).file||(MODELS[id]||{}).zip&&MODELS[id].card||T[id].n,layer_height:id==='tall'?.1:S.lh,regular_exposure:p.t,base_exposure:p.base,base_layers:id==='tall'?tall().bl:S.bl,answers:p.a,...weight(p),result:T[id].out&&id!=='rest'?T[id].out(p.a):id==='strip'?'strip no. '+p.a.bar:id==='base'?saidBase(p.a):id==='rest'?saidRest(p.a):said(p.a),note:p.note,photos:p.ph.map((x,k)=>{const n=`photos/${String(nr).padStart(2,'0')}-${id}-${p.t.toFixed(1)}s-${k+1}.jpg`;im.push([n,x.n]);return n})})};
  route().forEach(id=>{if(id==='base')S.bases.forEach(p=>add(id,p));else if(id==='rest')S.rests.forEach(p=>add(id,p));else if(T[id].model)S.prints.filter(p=>p.model===T[id].model).forEach(p=>add(id,p));else if(id==='mini')S.figs.forEach(p=>add(id,p));else if(id==='steps')S.clr.forEach(p=>add(id,p));else if(st(id)==='done')add(id,S.res[id])});const v=verd();
  return{im,list:[['profile.json',J({name:nm(S),layer_height:S.lh,regular_exposure:S.found,base_exposure:S.base,base_layers:S.bl,...measured()})],...(S.lh===.05&&S.found?[['profile-0.10mm.json',J({name:nm(S),layer_height:.1,regular_exposure:tall().t,base_exposure:S.base,base_layers:tall().bl,...measured(),status:tallNote(tall())})]]:[]),['tests.json',J({id:S.id,slug:S.slug,from:S.from,resin:nm(S),type:S.type,clear:S.clear,water_washable:S.ww,thick:S.thick,layer_height:S.lh,settings:{...REST_OF,...props()},result:S.found,verdict:v.h,good:v.good.map(unesc),limits:v.bad.map(unesc),decision:S.dec,tests,later:S.later.map(l=>({date:l.d,check:T[l.id].laterN}))})]]}}
async function pack(){const c=contents(),name='resin-test-'+slug()+'.zip';let lost=0;work('Packing...');
 for(const[n,src]of c.im)try{c.list.push([n,new Uint8Array(await(await photoBlob(src)).arrayBuffer())])}catch(e){lost++}
 done();download(zip(c.list),name);if(lost)note('Photos missing from the package: '+lost+'. They are on the printer and it is busy now. Download again when it is free.')}

/* One resin as a file: to move it to another printer, or to keep. */
async function exportRec(){const r=S,name='resin-lab-'+slug()+'.json',ph={};let lost=0;work('Preparing the copy...');
 for(const n of photosOf(r))try{const x=await photoBlob(n);ph[n]=await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(x)})}catch(e){lost++}
 done();download(new Blob([JSON.stringify({kind:'tinymakerlab',v:1,rec:r,photos:ph},null,1)],{type:'application/json'}),name);if(lost)note('Photos missing from the copy: '+lost+'. They are on the printer and it is busy now.')}
async function importRec(f){
 try{const j=JSON.parse(await f.text());if(j.kind!=='tinymakerlab'||!j.rec)throw new Error();
  const id='r-'+uid(),map={};for(const[n,d]of Object.entries(j.photos||{})){if(!PHN.test(n)||!/^data:image\/jpeg;base64,/.test(d))continue;const u=Uint8Array.from(atob(d.split(',')[1]),c=>c.charCodeAt(0));if(u.length>890000)continue;
   const m=map[n]=id+'-p'+uid()+'.jpg';PH[m]={name:m,blob:new Blob([u],{type:'image/jpeg'}),up:false};put('ph',PH[m])}
  const r=tidy({...j.rec,id,rev:0,run:null}),fix=c=>{if(c&&c.ph)c.ph=c.ph.filter(p=>map[p.n]).map(p=>({...p,n:map[p.n]}))};
  if(r.scr==='run')r.scr='path';if(r.state==='active')r.state='started';if(labs()&&atLimit(r))setState(r,'postponed','imported copy');r.bases.forEach(fix);r.rests.forEach(fix);r.prints.forEach(fix);r.figs.forEach(fix);r.clr.forEach(fix);fix(r.cur);Object.values(r.res).forEach(q=>{fix(q);fix(q.cur)});
  if(!Object.keys(r.sel).length){S=r;preset();S=null}mark(r);schedule();if(labs()){S=null;dropDraft();draw();B.openLabs()}else draw()}
 catch(e){note('This is not a Resin lab copy.')}}
