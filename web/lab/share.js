/* ---------- SHARE: what the tests can add to a profile shared with TinyMaker Community ----------
   Only collected here. The dashboard's form shows it, lets the user take parts out and sends it.
   photos: up to 3, of the prints the profile stands on; missing: photos the printer could not
   hand over now; notes: the user's own words; model: our cube, if the time was found with it;
   lab: the summary the community server keeps with the profile (its cleanLab() has the limits). */
const plain=h=>unesc(String(h).replace(/<br>/g,'; ').replace(/<[^>]+>/g,'')).slice(0,160);
function sharePhotos(){const at=p=>Math.abs(p.t-S.found)<.05,l=[],add=c=>c&&l.push(...(c.ph||[]).map(p=>p.n));
 S.figs.filter(f=>f.a.ok==='yes').forEach(add);S.prints.filter(at).reverse().forEach(add);S.clr.filter(at).forEach(add);S.bases.filter(p=>p.base===S.base).forEach(add);
 route().filter(id=>st(id)==='done').forEach(id=>add(S.res[id]));
 return[...new Set(l)]}
const shareNotes=()=>JSON.parse(new TextDecoder().decode(contents().list.find(x=>x[0]==='tests.json')[1])).tests.filter(t=>t.note).map(t=>T[t.test].n+': '+t.note).join('\n').slice(0,600);
const shareLab=()=>{const v=verd(),l=a=>a.slice(0,8).map(plain);
 return{v:VER,good:l(v.good),limits:l(v.bad),tests:route().map(id=>{const done=st(id)==='done';return{key:id,name:T[id].n,done,...(done?{result:plain(res(id))}:{})}})}};
async function share(id){const r=RECS[id];if(!r||!r.found)throw new Error('This test has no result yet.');
 const o=as(r,()=>({names:sharePhotos(),notes:shareNotes(),lab:shareLab(),model:st('time')==='done'&&!SET.models.time?MODELS.time.file:''}));
 const photos=[];let missing=0;for(const n of o.names){if(photos.length===3)break;try{photos.push(await photoBlob(n))}catch(e){missing++}}
 return{photos,missing,notes:o.notes,model:o.model,lab:o.lab}}
