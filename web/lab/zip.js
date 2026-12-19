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
/* People and scripts everywhere read the package, so it is always in English. */
function contents(){const te=new TextEncoder(),J=o=>te.encode(JSON.stringify(o,null,1)),im=[],tests=[],was=LANG;LANG='en';texts();
 try{const add=(id,p)=>{const nr=tests.length+1;tests.push({nr,test:id,model:p.a.fig?FIG[p.a.fig].n:id==='strip'?'Printer strip test':MODELS[id].file||T[id].n,regular_exposure:p.t,base_exposure:p.base,base_layers:S.bl,answers:p.a,result:T[id].out?T[id].out(p.a):undefined,note:p.note,photos:p.ph.map((x,k)=>{const n=`photos/${String(nr).padStart(2,'0')}-${id}-${p.t.toFixed(1)}s-${k+1}.jpg`;im.push([n,x.n]);return n})})};
  route().forEach(id=>{if(st(id)!=='done')return;if(T[id].model)S.prints.filter(p=>p.model===T[id].model).forEach(p=>add(id,p));else if(id==='mini')S.figs.forEach(p=>add(id,p));else add(id,S.res[id])});const v=verd();
  return{im,list:[['profile.json',J({name:nm(S),layer_height:S.lh,regular_exposure:S.found,base_exposure:S.base,base_layers:S.bl})],['tests.json',J({resin:nm(S),type:S.type,water_washable:S.ww,layer_height:S.lh,result:S.found,verdict:v.h,good:v.good.map(unesc),limits:v.bad.map(unesc),decision:S.dec,tests,later:S.later.map(l=>({date:l.d,check:T[l.id].laterN}))})]]}}
 finally{LANG=was;texts()}}
async function pack(){const c=contents(),name='resin-test-'+slug()+'.zip';let lost=0;work(L('Packing...','Ruošiamas paketas...'));
 for(const[n,src]of c.im)try{c.list.push([n,new Uint8Array(await(await photoBlob(src)).arrayBuffer())])}catch(e){lost++}
 done();download(zip(c.list),name);if(lost)note(L('Photos missing from the package: '+lost+'. They are on the printer and it is busy now. Download again when it is free.','Pakete trūksta nuotraukų: '+lost+'. Jos printeryje, o jis dabar užimtas. Atsisiųsk dar kartą, kai bus laisvas.'))}

/* One resin as a file: to move it to another printer, or to keep. */
async function exportRec(){const r=S,name='tinymakerlab-'+slug()+'.json',ph={};let lost=0;work(L('Preparing the copy...','Ruošiama kopija...'));
 for(const n of photosOf(r))try{const x=await photoBlob(n);ph[n]=await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(x)})}catch(e){lost++}
 done();download(new Blob([JSON.stringify({kind:'tinymakerlab',v:1,rec:r,photos:ph},null,1)],{type:'application/json'}),name);if(lost)note(L('Photos missing from the copy: '+lost+'. They are on the printer and it is busy now.','Kopijoje trūksta nuotraukų: '+lost+'. Jos printeryje, o jis dabar užimtas.'))}
async function importRec(f){
 try{const j=JSON.parse(await f.text());if(j.kind!=='tinymakerlab'||!j.rec)throw new Error();
  const id='r-'+uid(),map={};for(const[n,d]of Object.entries(j.photos||{})){if(!PHN.test(n)||!/^data:image\/jpeg;base64,/.test(d))continue;const u=Uint8Array.from(atob(d.split(',')[1]),c=>c.charCodeAt(0));if(u.length>890000)continue;
   const m=map[n]=id+'-p'+uid()+'.jpg';PH[m]={name:m,blob:new Blob([u],{type:'image/jpeg'}),up:false};put('ph',PH[m])}
  const r=tidy({...j.rec,id,rev:0,run:null}),fix=c=>{if(c&&c.ph)c.ph=c.ph.filter(p=>map[p.n]).map(p=>({...p,n:map[p.n]}))};
  if(r.scr==='run')r.scr='path';r.prints.forEach(fix);r.figs.forEach(fix);fix(r.cur);Object.values(r.res).forEach(q=>{fix(q);fix(q.cur)});
  if(!Object.keys(r.sel).length){S=r;preset();S=null}mark(r);schedule();draw()}
 catch(e){note(L('This is not a TinyMakerLab copy.','Tai ne TinyMakerLab kopija.'))}}
