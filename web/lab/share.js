/* ---------- SHARE: what the tests can add to a profile shared with TinyMaker Community ----------
   Only collected here. The dashboard's form shows it, lets the user take parts out and sends it.
   photos: up to 6, the prints the profile stands on first; notes: the user's own words;
   model: our cube, if the time was found with it;
   lab: the summary the community server keeps with the profile (its cleanLab() has the limits).
   name: the 0.10 mm profile (r.also), when it was printed too - its own photos then;
   null when there is no result, or the profile on the printer has other numbers by now. */
const plain=h=>unesc(String(h).replace(/<br>/g,'; ').replace(/<[^>]+>/g,'')).slice(0,160);
function sharePhotos(){const at=p=>Math.abs(p.t-S.found)<.05,l=[],add=c=>c&&l.push(...(c.ph||[]).map(p=>p.n));
 S.figs.filter(f=>f.a.ok==='yes').forEach(add);S.prints.filter(at).reverse().forEach(add);S.clr.filter(at).forEach(add);S.bases.filter(p=>p.base===S.base).forEach(add);
 route().filter(id=>st(id)==='done').forEach(id=>add(S.res[id]));
 return[...new Set(l)]}
const shareNotes=()=>JSON.parse(new TextDecoder().decode(contents().list.find(x=>x[0]==='tests.json')[1])).tests.filter(t=>t.note).map(t=>T[t.test].n+': '+t.note).join('\n').slice(0,600);
const shareLab=()=>{const v=verd(),l=a=>a.slice(0,8).map(plain);
 return{v:VER,good:l(v.good),limits:l(v.bad),tests:route().map(id=>{const done=st(id)==='done';return{key:id,name:T[id].n,done,...(done?{result:plain(res(id))}:{})}}),notes:null}};
async function share(id,name){const r=RECS[id];if(!r||!r.found||!r.from)return null;
 const high=!!name&&name===r.also,p=(await onPrinter()).find(x=>x.name===(high?r.also:r.from));
 if(!as(r,()=>high?tall().ok&&matches(p,tall()):matches(p,{t:r.found,base:r.base,bl:r.bl,lh:r.lh,own:props()})))return null;
 const o=as(r,()=>({names:high?((r.res.tall||{}).ph||[]).map(p=>p.n):sharePhotos().filter(n=>!r.also||!((r.res.tall||{}).ph||[]).some(p=>p.n===n)),notes:shareNotes(),lab:shareLab(),model:st('time')==='done'&&!SET.models.time?MODELS.time.file:''})),photos=[];
 for(const n of o.names){if(photos.length===6)break;try{photos.push(await photoBlob(n))}catch(e){}}   // on the card, not readable now
 return{photos,notes:o.notes,model:o.model,lab:o.lab}}
