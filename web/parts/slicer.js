/* ==== Sliceris: STL -> sluoksniai -> kortele (0.17 SL-mod) ==============
   Perkelta is experimental2, kur si grandine buvo isbandyta ant gelezies.
   Modulis PRISEGTAS prie slicer-0.9.0.js: judantis slicer.js jau yra
   2.0.1-dev ir nebeeksportuoja parseSTL/autoOrient/fitCheck/bounds/
   toSceneMesh/supportMesh - butent to, ka sitas blokas kviecia. */
/* ---- Slicer (B etapas): STL -> matmenys -> telpa/netelpa ---------------- */
let slicerMod=null, slicerRaw=null, slicerTr=null, slicerBudget=0;
/* Kamera persistato tik naujam failui: kitaip kiekvienas perpiesimas ja
   pertaikydavo, ir mastelio pokytis ekrane dingdavo (V 08-12). */
let slicerHome=true;
let slicerFileName='';
let slicerFileBytes=0;            // failo dydis - zmogui suprantamesnis uz trikampius
/* Kiek modelis dar imanomas. Skaiciai is matavimu (08-24): 300 tukst. trikampiu
   uzima 157 MB WASM atminties ir 13 s, 490 tukst. - 226 MB ir 22 s. Poreikis
   auga tiesiskai (~480 B trikampiui), o narsykles riba yra 2 GB. Virs SUNKU
   pjaustymas trunka minutemis; virs PER_DAUG variklis nukrinta su „Aborted()",
   ir tai vienintelis dalykas, kuri zmogus pamato - todel sakom is anksto. */
const TRI_SUNKU=600000, TRI_PER_DAUG=1500000;
const mbTeksto=b=>b?(' ('+(b/1048576).toFixed(0)+' MB)'):'';
/* Grazina paaiskinima, jei failas per didelis, arba '' jei viskas gerai. */
function slicerPerDidelis(){
  const tri=slicerRaw?slicerRaw.length/9:0;
  if(tri<=TRI_PER_DAUG)return '';
  return 'This file is too big for the browser slicer: '+tri.toLocaleString()+' triangles'
    +mbTeksto(slicerFileBytes)+'. It can handle about '+TRI_PER_DAUG.toLocaleString()
    +' - beyond that the slicer runs out of memory and stops. Simplify the mesh '
    +'(your CAD or MeshLab can reduce it) and load it again.';
}
/* Kol slicer'is piesia i perziuros kortele, ji yra JO. Be sios veliaveles
   busenos apklausa po sekundes padeda tuscia vietele ir vaizdas dingsta
   (V 08-12). Spaudinys vis tiek svarbesnis - zr. busyPrint saka. */
let slicerOwnsPreview=false;
const slicerSay=(id,t)=>{const e=$(id);if(e)e.textContent=t;};
const slicerBusyStop=()=>{
  if(statusData&&statusData.busy){
    /* Ne visada spausdinama: dazniausiai tuo metu printeris ISPAKUOJA ka tik ikelta
       faila. `busyBoxText` jau zino tikra darba, tad zinute nebemeluoja (V 08-20). */
    const kas=(typeof busyBoxText==='function'?busyBoxText():'').replace(/\u2026$/,'');
    msg(kas?('Not now - '+kas.charAt(0).toLowerCase()+kas.slice(1)+'.'):'Not while printing.',true);
    return true;}
  return false;
};
/* Kelias nuoseklus, tad oranzinis tik tas zingsnis, kuris einamas: kitaip
   visi trys atrodo vienodai svarbus (V 08-12). */
/* Pjaustymo eiga: deklaruota CIA, o ne prie paties mygtuko, nes `slicerStep`
   ja skaito, o jis kviečiamas anksciau. */
/* Kiekvienas pjaustymas turi savo numeri: sustabdytas darbas fone dar gali
   pasibaigti, ir jo atsakymas neturi nei pakeisti vaizdo, nei atsukti mygtuku,
   kuriuos zmogus jau mato (V 08-20). */
let sliceRunning=false, sliceRun=0;
/* Ar dabartinis modelis telpa. „Slice" tokio nepjauna (`fitCheck` sarga zemiau),
   tad juosta apie tai turi pasakyti PRIES paspaudima, o ne po jo (V 08-19:
   „neslicina bobos ir viskas" - biustas buvo +170 % per gilus, mygtukas atsakydavo
   raudona zinute, ir tai atrode kaip sugedes mygtukas). */
let slicerFits=true;
/* FIT BY ir SIZE (V sprendimas 2026-09-13). Jie nustato, kaip sliceris detale
   pastato PATS, kai zmogus ikonos nespaudzia: iskart ikelus STL ir oranziniu
   mygtuku, kai detale netelpa. Ikonos ant vaizdo nuo ju nepriklauso - kiekviena
   daro savo buda, kad abi padetis butu galima palyginti nepjaustant (V: be ju
   padeti pamatytum tik supjaustes).
   `function`, ne `const`: `slicerStep` jas kviecia, o jis gali suveikti anksciau,
   nei vykdymas pasiekia sio failo vidu. */
/* Nustatymu bloko jungikliai, kurie PJAUSTYMO nekeicia (zr. `slicerParamaiParasas`). */
const SLICER_NE_PJOVIMO=/^slicer(FitBy|Size)$/;
/* SL-nosup: su „no" atramu nera, tad ju stiprumas, vieta ir smaigalys nieko
   nebekeicia - uzrakinami visi kartu, ne po viena. Pasirinkimai lieka: grizus i
   regular ar tree jie vel galioja. Raftas lieka laisvas (V 09-19, variantas A):
   detalei ant plokstes jo gali reiketi ir be atramu. „off" - atvirksciai, galimas
   TIK su „no": atramos be pado neturi ant ko stoveti.
   Fit by irgi uzrakintas (V 09-19, variantas 1): su „no" detale spausdinama tokia,
   kokia yra - STL su savo atramomis pasuktas ar paguldytas sugestu. Sliceris tada
   tik suka ant plokstes (atramos lieka zemyn) ir keicia dydi pagal Size. */
const SLICER_ATRAMU_PARAM=/^slicer(SupDens|Place|Tip|FitBy)$/;
const slicerBeRaftoDraudziama=e=>e.name==='slicerRaft'&&e.value==='0'&&!slicerBeAtramu();
function slicerPasirinkta(vardas,numatyta){
  return (document.querySelector('input[name='+vardas+']:checked')||{}).value||numatyta;
}
function slicerFitBy(){return slicerPasirinkta('slicerFitBy','flat');}
function slicerSizeMode(){return slicerPasirinkta('slicerSize','keep');}
function slicerBeAtramu(){return slicerPasirinkta('slicerSupType','regular')==='no';}
/* Kortelės modulio versija nusveria `SV` (zr. `loadModule`), tad naujas pultas gali
   sukti sena moduli. Senas „no" nesupranta ir tyliai stato atramas, „off" paverčia
   numatytuoju raftu (auditas 09-19). Tada „no" neaktyvus - su paaiskinimu. */
const NO_MODULIS_NUO=[3,6,2];
/* Senas = uzsikroves, bet per senas. Neuzsikroves (dar kraunasi, nera interneto) -
   ne senas: tada „no" neaktyvus kartu su visais kitais, ir ragint atnaujinti klaidintu
   (printerio sesijos auditas 09-19). Tekstas matomas korteles eiluteje, ne tik `title`:
   telefone `title` nesimato. Perkrovimas butinas - senas modulis lieka atmintyje. */
const SUP_SENAS='Supports: no needs slicer module 3.6.2 - Settings > Update > Slicer module, then reload the page.';
function slicerModulisSenas(){return !!window.slicerLoadedVer&&!slicerModulisMokaNo();}
function slicerModulisMokaNo(){
  const v=String(window.slicerLoadedVer||'');
  if(!v||/^dev/.test(v))return !!v;              // dar neuzsikroves - neleidziam
  const d=v.split(/[.-]/).map(Number);
  for(let i=0;i<3;i++){if((d[i]||0)!==NO_MODULIS_NUO[i])return (d[i]||0)>NO_MODULIS_NUO[i];}
  return true;
}
/* SL-abort: ar siandien uzsikroves modulis moka tikrai nutraukti pjaustyma.
   Tikrinam PACIA funkcija, ne versijos numeri (kaip „no" virsuje): `abort` yra
   modulio eksportas, tad jo buvima galima pamatyti, o ne nuspeti. Senam moduliui
   „Stop" nerodomas visai - mygtukas lieka uzrakintas su suktuku, kaip iki 1.1. */
function slicerModulisMokaAbort(){
  return !!(slicerMod&&typeof slicerMod.abort==='function');
}
/* Pavadinimas sako REZULTATA, ne greiti (V 09-13): po ROT-par abu budai greiti,
   o skiriasi tuo, ar detale guli plokscia, ar pakreipta del atramu. */
function slicerFitVardas(budas){
  if(!budas&&slicerBeAtramu())return 'Fit size';
  return (budas||slicerFitBy())==='supports'?'Fit for supports':'Fit flat';
}
/* Oranzinis zingsnis ir juostos ikona seka FIT BY. */
function slicerFitNumatytas(){
  if(slicerBeAtramu()){slicerFitDydis();return;}
  const b=$(slicerFitBy()==='supports'?'slicerAutoFitPro':'slicerAutoFit');
  if(b&&!b.disabled)b.click();
}
/* Su „no": virsus lieka virsumi. Posukis tik apie vertikale (`fitOnPlate` - tas
   pats, kuriuo baigiasi ir kiti pastatymai), dydis - pagal Size. */
function slicerStatykKaipYra(){
  const s=slicerTr?slicerTr.scale:1;
  const kiti=slicerTr||{};
  const tr=slicerMod.fitOnPlate(slicerRaw,{rx:kiti.rx||0,ry:kiti.ry||0,rz:0,
    rxDeg:kiti.rxDeg||0,ryDeg:kiti.ryDeg||0,rzDeg:0,scale:1}).tr;
  tr.scale=s; return tr;
}
function slicerFitDydis(){
  if(!slicerRaw||!slicerMod||sliceRunning||slicerPrinting())return;
  slicerTr=slicerStatykKaipYra();
  slicerPlaceNote(null,null);
  slicerSizeNote('Fit size',slicerDydis(true));
  slicerNuimkNetelpa();
  slicerHome=true;
  slicerRender();
}
const slicerStep=()=>{
  /* Visi atramu tipo uzraktai - per sia viena vieta: ja kviecia ir perjungimas, ir
     Reset, ir kiekvienas busenos pasikeitimas. */
  slicerAutoFitUzraktas();
  {const l=$('slicerSupNoLab');
   if(l)l.title=slicerModulisSenas()?SUP_SENAS:'No supports - the part is printed as it is';}
  const set=(id,on)=>{const b=$(id);if(b)b.classList.toggle('step',!!on);};
  const loaded=!!slicerRaw, sliced=!!(typeof slicerOut!=='undefined'&&slicerOut);
  set('slicerChoose',!loaded);
  set('slicerGo',loaded&&!sliced&&slicerFits);
  set('slicerSave',sliced);
  /* Netelpa - tai oranzinis zingsnis yra „Auto fit", ne „Slice": kelias veda
     per ji, ir juosta rodo butent ta mygtuka, kuris dabar ka nors pakeis. */
  {const tools=$('gl3dTools');
   const pro=slicerFitBy()==='supports';
   const ft=tools&&tools.querySelector("[data-tool='fit']");
   if(ft)ft.classList.toggle('step',loaded&&!sliced&&!slicerFits);
   const go=$('slicerGo'), fitNow=$('slicerFitNow'), send=$('slicerSend'), save=$('slicerSave');
   const netelpa=loaded&&!sliced&&!slicerFits;
   if(fitNow){
     fitNow.textContent=slicerFitVardas();
     fitNow.title=slicerBeAtramu()?'Keeps the part as it is - only turns it on the plate and sizes it'
                 :pro?'Tilts the part so it needs the fewest supports, then scales it to fit'
                    :'Lays it on its widest side, then scales it to fit';
   }
   /* Tas pats vardas ir „Too large" eilutes mygtuke - jis gimsta piesiant, tad
      perjungus FIT BY be perpiesimo liktu senas. */
   {const fh=$('slicerFitHere'); if(fh)fh.textContent=slicerFitVardas();}
   /* Spausdinant sliceris nieko nedaro: pjaustymas piestu i vaizda, kuris priklauso
      spaudiniui, o „Send to printer" vis tiek grizdavo su 409 - printeris tuo metu SD
      neduoda (V 08-20: „spausdinimo metu leidzia slicint, nelogiska"). Failo pasirinkima
      ir nustatymus paliekam: pasiruosti kita modeli spausdinant - normalu. */
   /* Ne tik spaudinys: kol keliauja failas, printeris ji ispakuoja ar trina, rezultato
      vis tiek nebus kur deti - tad blokas uzrakintas VISAM tam laikui. Viena taisykle
      vietoj trijų isimciu, kurias reiktu atsiminti (V 08-20). */
   const spausdina=(typeof uiBusy==='function')?uiBusy()
                   :!!(typeof statusData!=='undefined'&&statusData&&statusData.busy);
   if(go&&!sliceRunning){
     go.disabled=!loaded||sliced||!slicerFits||spausdina;
     go.title=spausdina?'Not while the printer is working'
              :(netelpa?'Does not fit yet - '+slicerFitVardas()+', or turn it by hand':'');
     /* Vienas lizdas, trys pavidalai: netelpa -> „Fit it", telpa -> „Slice",
        supjaustyta -> „Send to printer". Mygtukas priesais akis visada yra tas,
        kuris daro kita zingsni (V 08-20). */
     go.style.display=(netelpa||(sliced&&!sliceRunning))?'none':'';
   }
   if(fitNow)fitNow.style.display=netelpa?'':'none';
   if(send){
     send.style.display=(sliced&&!sliceRunning)?'':'none';
     send.disabled=!!(save&&save.disabled)||spausdina;
     send.title=spausdina?'Not while the printer is working':'';
   }
   /* Varda galima irasyti, vos tik yra ka pavadinti - jis nustatymas, ne veiksmas. */
   {const nm=$('slicerName'); if(nm)nm.disabled=!loaded||spausdina;}
   /* Spausdinant uzrakinam VISA bloka, o ne tik atsakinejam „not while printing":
      mygtukas, kuris atrodo gyvas, bet tik issoka su atsisakymu, erzina labiau nei
      prigesintas (V 08-20). „Choose STL" yra <label>, tad `disabled` jam negalioja -
      uzrakinam klase. */
   {const ch=$('slicerChoose'); if(ch)ch.classList.toggle('locked',spausdina);}
   {const ft=$('slicerFitNow'); if(ft)ft.disabled=spausdina;}
   {const sv=$('slicerSave'); if(sv&&spausdina)sv.disabled=true;}
   {const d=$('slicerDiscardLink');
    if(d)d.style.pointerEvents=spausdina?'none':'';}
   /* VISI likusieji kortelės valdikliai - vienu ejimu per konteineri, o ne vardijant
      po viena: atramų jungikliai, glotninimas ir bet kas, kas atsiras veliau. Anksciau
      uzrakinom po mygtuka, ir kaskart likdavo neuzrakintas dar vienas (V 08-20). */
   {const card=$('slicerCard');
    if(card)card.querySelectorAll('input,select,textarea').forEach(e=>{
      if(e.id==='slicerName'||e.id==='slicerFile')return;   // ju busena skaiciuojama auksciau
      e.disabled=spausdina||(slicerBeAtramu()&&SLICER_ATRAMU_PARAM.test(e.name))
        ||slicerBeRaftoDraudziama(e)
        ||(e.name==='slicerSupType'&&e.value==='no'&&!slicerModulisMokaNo());
    });
    if(card&&spausdina)card.querySelectorAll('button').forEach(b=>{
      if(b.id==='slicerToggle')return;                      // akordeonas lieka gyvas
      /* Ir „Stop" lieka gyvas, kol pjaustoma: butent pjaustymas ir pakelia
         `uiBusy`, tad be sios islygos vienintelis mygtukas, kuriuo zmogus gali
         apsigalvoti, uzsirakintu pats save (SL-abort). */
      if(b.id==='slicerGo'&&sliceRunning&&slicerModulisMokaAbort())return;
      b.disabled=true;
    });
    /* „Reset“ yra NUORODA, tad i ejima per input/select/textarea ji nepatenka.
       Ta pati idioma, kaip `slicerDiscardLink` virsuje: klase ant konteinerio,
       o ne stilius ant elemento - kad prigesinimas ir pointer-events keliautu
       kartu ir nesiskirtu (V 09-02). */
    {const pr=$('slicerParams');
     if(pr)pr.classList.toggle('uzrakintas',!!spausdina);}
    /* Ir formos irankiai ant vaizdo - jie yra ta pati kortele, tik kitoje vietoje. */
    const t=$('gl3dTools');
    if(t&&spausdina)t.querySelectorAll('button').forEach(b=>{
      if(b.id!=='gl3dCage'&&b.id!=='gl3dV3'&&b.id!=='gl3dV2')b.disabled=true;
    });}}
  /* Formos irankiai turi prasme tik IKI pjovimo. Po jo jie keicia tai, kas jau
     supjaustyta: rezultatas tyliai issimeta, o zmogus to neprase - jis tiesiog
     paspaude ta, kas buvo ekrane (V 08-19). Grazina „Discard". */
  {const tools=$('gl3dTools');
   if(tools)['fit','flat','flip','face','tilt','rot','angle','scale'].forEach(k=>{
     const b=tools.querySelector("[data-tool='"+k+"']");
     if(b)b.style.display=sliced?'none':'';});
   /* Abi grupes - per vidury, tad jos negali stoveti ant tos pacios eilutes: formos
      irankiai VIRSUJE, vaizdo grupe - eilute po ju. Kai formos irankiu nera (po
      pjaustymo arba spausdinimo perziuroje), vaizdo grupe pakyla i ju vieta - kitaip
      liktu tuscia juosta (V 08-20; nuo 08-21 juostos gyvena virsuje). */
   const zoom=$('gl3dZoom');
   if(zoom){
     /* Pagal BUSENA, ne pagal `display`: uzdarius mastelio langeli irankiai dar
        akimirka buna paslepti, ir grupe atsistodavo ant ju (V 08-20). */
     /* Ir tik kai perziura MUSU: nuo #157 SD pusėje formos irankiu juosta paslepiama,
        o be sitos salygos vaizdo grupe likdavo nuleista po nebesamos eilutes - SD
        peržiūroje virs jos stovedavo tuscia juosta (V 09-15, „irankiai nusoko per
        eilute zemyn"). */
     const yraFormos=loaded&&!sliced&&!!slicerOwnsPreview;
     /* Atstumas imamas is TIKRO juostos aukscio, ne is skaiciaus: siaurame ekrane ji
        lauzoma i dvi eilutes (54 px), ir su ikaltais 44 px vaizdo grupe atsistodavo ant
        antros eilutes (ismatuota telefono kadre, 08-21). */
     const th=(tools&&tools.offsetHeight)||26;
     zoom.style.top=yraFormos?(th+12)+'px':'8px';
     zoom.style.bottom='auto';
   }
  }
};
window.slicerStep=slicerStep;   // apklausa perskaiciuoja zingsnius (V 08-20)
const slicerButtons=on=>{
  ['slicerAutoFit','slicerAutoFitPro','slicerFlat','slicerFlip','slicerRotX','slicerRotZ']
    .forEach(id=>{const b=$(id);if(b)b.disabled=!on;});
  slicerAutoFitUzraktas();
  /* Ta pati busena ir ant vaizdo esantiems - jie tik kita to paties veido puse. */
  const t=$('gl3dTools');
  /* Narvas ir kauke juostoje tik SVECIUOJASI (zr. `slicerBarMerge`) - jie ne apie
     daikto forma, o apie ziurejima, tad slicerio uzraktas ju neliecia. Be sios
     islygos jie uzsirakindavo kartu su formos irankiais ir tokie - negyvi - keliaudavo
     atgal i savo grupe: perziuroje narvas nebesispausdavo visai (V 08-20). */
  const svecias=id=>id==='gl3dCage'||id==='gl3dV3'||id==='gl3dV2';
  if(t){t.querySelectorAll('button').forEach(b=>{if(!svecias(b.id))b.disabled=!on;});
        t.style.display=on&&slicerOwnsPreview?'flex':'none';
    const pp=$('gl3dPop');
    if(pp&&pp.style.display!=='none'){
      if(t.style.display==='none')pp.style.display='none';   /* vaizdo nebera */
      else t.style.display='none';                            /* dar atidarytas */
    }}
  slicerStep();
};

/* Vienu metu reikalingas tik vienas is dvieju: SD sarasas atsako i klausima
   „ka spausdinti", slicer'is - „is ko padaryti". Todel atidarius viena, kitas
   susiskleidzia (V 08-12). Vietos rodiklis LIEKA matomas: kuriant modeli
   verta matyti, kiek kortelėje liko. */
const sdCollapse=on=>{
  ['filesFilter','filesList','uploadHint'].forEach(id=>{
    const e=$(id); if(e)e.style.display=on?'none':'';
  });
  /* Vietos juostele LIEKA ir suskleistame bloke: ji ir yra ta santrauka - kiek modeliu
     ir kiek vietos, - o sliceriui atsidarius apacioje vis tiek yra tuscios vietos
     (V 08-20). Tada tekstine eilute nebereikalinga: ji kartotu tuos pacius skaicius. */
  /* „Upload…" suskleistame bloke NESIMATO (V 2026-09-22; buvo 08-20 - liko): suskleista
     kortele - antraste ir vietos juostele. Slepia pulto CSS pagal `aria-expanded` zemiau. */
  const uz=$('sdUsageBox'), yraJuosta=!!(uz&&!uz.classList.contains('hidden'));
  const h=$('sdCollapsedHint');
  if(h){h.style.display=(on&&!yraJuosta)?'block':'none';
        if(on&&!yraJuosta)h.textContent=sdSantrauka();}
  const t=$('sdToggle'); if(t){t.textContent=AKORD_ZENKLAS(!on);
    t.classList.toggle('atidaryta',!on);
    t.title=on?'Open the model list':'Collapse the model list';
    t.setAttribute('aria-expanded',on?'false':'true');}
};
/* Ka pasako suskleistas SD blokas: kiek modeliu ir kiek vietos liko - abu skaiciai
   jau yra korteleje, tik giliau. Suskleistas blokas turi likti informatyvus, o ne
   virsti tuscia antraste (V 08-20). */
const sdSantrauka=()=>{
  const n=(typeof filesItems!=='undefined'&&filesItems)?filesItems.length:0;
  const laisva=($('sdUsageText')&&$('sdUsageText').textContent||'').trim();
  const kiek=n?(n+(n===1?' file':' files')):'No models yet';
  return laisva&&laisva!=='-'?kiek+' · '+laisva:kiek;
};
/* Uzdarymas - zenklas, ne zodis, ir TA PATI seima, kaip lango didinimas virs
   perziuros: tas pats remelis, dydis ir 13 px piesinys. Atidarymas lieka zodis -
   jo ieskai, tad jis turi kviesti; uzdarymo ieskoti nereikia, jis randamas ten,
   kur ka tik paspaudei (V 08-17). */
const ICON_SLICER_CLOSE="<svg viewBox='0 0 16 16' width='13' height='13' fill='none' stroke='currentColor' stroke-width='1.5' stroke-linecap='round'><path d='M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6'/></svg>";
/* Abu akordeono blokai turi TA PATI jungikli: tas pats mygtuko pavidalas (kaip
   „isdidinti" virs peržiūros) ir ta pati rodykle - zemyn, kai atidaryta, i desine, kai
   suskleista. Anksciau sliceris rodė zodi „Open" ir kryziuka, o SD - rodykle: du
   skirtingi zenklai tam paciam veiksmui (V 08-20). */
/* PILNI trikampiai, ne mazieji: ▸ savo eiluteje uzima gal trecdali, tad jo
   didinimas nieko neduoda - 13, 17 ir 20 px atrodo vienodai (V 08-24, palyginta
   renderiu). ▶ ties tuo paciu 13 px matomas is karto, o eilutes aukstis
   nesikeicia. */
const AKORD_ZENKLAS=on=>on?'▼':'▶';
const slicerToggleUI=open=>{
  const t=$('slicerToggle'); if(!t)return;
  /* Busena jau tokia - iseinam: si funkcija kvieciama ir is apklausos (1 Hz). */
  if(t.classList.contains('narrow')===open&&t.textContent===AKORD_ZENKLAS(open))return;
  t.classList.add('narrow');
  t.classList.toggle('atidaryta',open);
  t.textContent=AKORD_ZENKLAS(open);
  t.title=open?'Collapse the slicer':'Open the slicer';
  t.setAttribute('aria-expanded',open?'true':'false');
  t.setAttribute('aria-label',t.title);
};
window.slicerToggleUI=slicerToggleUI;   // refreshSlicerCard gyvena auksciau uz si bloka
/* Atidarymas ir uzdarymas - viena vieta. Ta pati seka reikalinga ne tik nuo
   paspaudimo: isjungus moduli printeryje atidaryta kortele turi uzsidaryti pati.
   Iki 08-17 seka gyveno TIK paspaudimo tvarkytuve, o busenos apklausa kviete
   `slicerOpen`, kurio niekas nebuvo apibrezes - `typeof` toki kvietima tyliai
   praryja, tad kortele likdavo atidaryta. Vienoda busena - tyliai iseinam: kitaip
   apklausa kas sekunde perpiestu perziura. */
/* Ar sliceris atidarytas - KLAUSIAM cia, o ne skaitom `style.display` po visa pulta:
   akordeonui si busena tampa dazna, o issibarste patikros tyliai atsilieka (V 08-20). */
const slicerIsOpen=()=>{const b=$('slicerBody'); return !!(b&&b.style.display!=='none');};
window.slicerIsOpen=slicerIsOpen;
/* Kuris blokas atidarytas - isimenam, kad po perkrovimo zmogus liktu ten, kur buvo.
   PRIVERSTINIS uzdarymas (isjungtas web control) i atminti NERASOMAS: kitaip vienas
   printerio nustatymas amziams perstatytu zmogaus pasirinkima (V 08-20). */
const AKORD_RAKTAS='tmAkordeonas';
const akordIrasyk=kuris=>{try{localStorage.setItem(AKORD_RAKTAS,kuris);}catch(e){}};
/* Pirma karta atidarius - SD (V 2026-09-22): naujam zmogui pirmas klausimas „ka spausdinti",
   ir Upload suskleistame bloke nesimato. */
window.akordPradinis=()=>{try{return localStorage.getItem(AKORD_RAKTAS)||'sd';}
                          catch(e){return 'sd';}};
/* Peržiūra perjungiant NIEKO neismeta: abu turiniai lieka atmintyje, o cia tik
   perpiesiam ta, kuris priklauso atidarytam blokui. Butent del sito is `slicerOpen`
   isimtas `slicerReset` - jis persikele ten, kur turinys tikrai keiciasi: i naujo STL
   ikelima ir „Discard" (V 08-20). */
const previewShowFor=()=>{
  /* Spausdinant perziura priklauso spaudiniui - jos neliecia niekas. */
  if(typeof statusData!=='undefined'&&statusData&&statusData.busy)return;
  if(slicerIsOpen()){
    slicerOwns(true);
    /* Grizus is SD kamera stovi ten, kur ja paliko SD modelis - didelio kupono kadre
       slicerio plokste uzpildydavo visa langa (V 09-15). Todel slicerio modelis
       kadruojamas is naujo: supjaustytas - per `slicerBuildView(true)` (3D vaizde
       kadras laukia ir atramu), sluoksniu vaizduose - tiesiogiai; nesupjaustytas -
       per `slicerHome`, kaip naujai ikeltas. */
    if(slicerOut){slicerBuildView(true);
      if(slicerView!==0&&window.gl3dFrameAll)gl3dFrameAll();
      /* Sluoksniu slankiklis gyvena su REZULTATU, ne su piesimu: be sios eilutes
         grizus is SD jis likdavo paslėptas, nors modelis jau vel ekrane. Kartu
         grazinam ir ta pati sluoksni - zmogus paliko ji tam tikroje vietoje. */
      slicerLayerUI(true);
      slicerShowLayer(slicerLayerN||slicerOut.layers); return;}
    if(slicerRaw){slicerHome=true; slicerRender();return;}
    slicerOwns(false); dashPreviewPlaceholder(); return;
  }
  slicerOwns(false);
  /* SD pusėje modelis grazinamas per ta pati kelia, kaip eilutes paspaudimas -
     jei pjuviai dar kese, jis atsako is karto ir nieko is printerio netraukia. */
  const n=typeof dashPreviewName!=='undefined'?dashPreviewName:'';
  if(n&&typeof pickModel==='function')pickModel(n);
  else dashPreviewPlaceholder();
};
window.previewShowFor=previewShowFor;
/* Klase pasako maketui, KURIS blokas dabar valgo likusi auksti (zr. #homeRight CSS).
   Kai slicerio kortelės apskritai nera (modulis neaktyvus), visa vieta atitenka SD -
   kitaip desiniojo stulpelio apacioje likti tuscia juosta (V 08-20). */
const akordSync=open=>{
  const sc=$('slicerCard'), sd=$('sdSection');
  const yraSl=!!(sc&&!sc.classList.contains('hidden'));
  const sl=yraSl&&(open===undefined?slicerIsOpen():open);
  if(sc)sc.classList.toggle('akordOpen',!!sl);
  if(sd)sd.classList.toggle('akordOpen',!sl);
  if(window.sdFitRows)setTimeout(sdFitRows,0);
};
window.akordSync=akordSync;
const slicerOpen=(open,tylus)=>{
  const body=$('slicerBody'); if(!body)return;
  if(slicerIsOpen()===open)return;
  /* Suskleidus kortele pele vel turi sukti vaizda - rezimas lieka tik tol, kol
     sienelės rinkimas yra matomas (SL-face). */
  if(!open&&window.slicerFaceOff)slicerFaceOff();
  body.style.display=open?'block':'none';
  akordSync(open);
  slicerToggleUI(open);
  sdCollapse(open);
  if(window.sdFitRows)setTimeout(sdFitRows,0);   // eiluciu skaicius seka likusi auksti
  if(!tylus)akordIrasyk(open?'slicer':'sd');
  previewShowFor();
};
window.slicerOpen=slicerOpen;
/* SD antrastes rodykle suka TA PATI jungikli: vienas atidarytas, kitas suskleistas. */
{const sd=$('sdToggle');
 if(sd)sd.addEventListener('click',()=>{const t=$('slicerToggle');
   if(t&&!t.disabled&&!slicerIsOpen())t.click(); else slicerOpen(!slicerIsOpen());});}
/* Modulio krovimas atskirai nuo mygtuko: nuo akordeono blokas gali buti atidarytas
   ir po perkrovimo, o 3,5 MB variklio traukti KIEKVIENAM puslapio atidarymui butu
   grubu. Todel busena atsistato tuoj pat, o variklis atkeliauja tada, kai jo tikrai
   prireikia - paspaudus jungikli arba pasirinkus faila (V 08-20). */
const slicerLoadMod=async()=>{
  if(slicerMod)return slicerMod;
  slicerSay('slicerInfo','Loading the slicer…');
  /* Kol kodas dar keiciasi, imam is musu gh-pages: SD kopija pririsama prie
     kontrolines sumos, tad kiekvienas pakeitimas reikstu perflasinima. */
  /* Versija abiejuose keliuose: be jos narsykle laiko sena kopija ir
     naujos funkcijos tiesiog neranda (taip ir nutiko, V 08-12). */
  /* 3.0.0 - tikras PrusaSlicer variklis (libslic3r), sukompiliuotas i
     WebAssembly ir sukamas atskiroje gijoje. Pultui keitesi TIK sis adresas:
     adapteris atiduoda ta pati API, kaip senasis modulis (parseSTL, autoOrient,
     place, bounds, fitCheck, toSceneMesh, detailBudget), o slice() grazina toki
     pati objekta.
     Prisegtas VISAS rinkinys: sis failas viduje rodo i slicer-core-<ver>.js,
     slicer-wasm-worker-<ver>.js ir sla-web-<ver>.js/.wasm, tad po juo niekas
     nebeplaukioja (3.0.0 dar plaukiojo).
     3.0.2 - rastro nulis: variklis dabar irgi skaiciuoja nuo ploksteles centro,
     kaip ir pultas (iki tol modelis nusesdavo i rastro kampa ir isspausdintum
     ketvirti). 3.0.3 - dramblio pedos kompensacija ir storesnis pirmas
     sluoksnis, kaip desktop PrusaSlicer. 3.0.5 - sluoksniai skaiciuojami nuo
     modelio apacios, tad po plokste nulindusi atrama nebevirsta pirmais
     sluoksniais. 3.0.6 - ta pati atrama nebematoma ir 3D vaizde, o `layers`
     imamas is paties failo (rodem 340, faile buvo 334). */
  /* ⚠️ Sita versija PRIVALO sutapti su ta, kuri paskelbta gh-pages ir gula i
     kortele: printeris naujausia rinkini persikelia i SD pats, o senojo
     nebelieka. 08-24 buvo atvirkscias atvejis - kortelej jau gulejo 3.2.0, o
     pultas vis dar prase 3.1.1, tad kiekvienas krovimas eidavo per interneta
     (1,1 MB) ir pazadas veikti be tinklo buvo sulauzytas. */
  /* 3.7.0 - `abort()`: pjaustyma galima tikrai nutraukti (SL-abort), tad grizo
     raudonas „Stop". 3.8.0 - `faceAt`/`faceDownTilt`: guldymas ant pasirinktos
     sienelės (SL-face). 3.8.1 - neuzsikroves darbininkas atsako klaida, o ne
     tyla. 3.8.2 - ir nepasikroves pats variklis (`.wasm`) nebelieka iki
     perkrovimo. Pats variklis (`sla-web`) nepakito nei karta - keitesi
     adapteris ir baze. */
  const SV='3.8.2';
  slicerMod=await loadModule('slicer-wasm-'+SV,SV,
      'https://slibbinas.github.io/TinyMakerWifi/lib/slicer-wasm-'+SV+'.js');
  /* Piliuleje - `slicerMod.VERSION`, t. y. ka atsakė PATS uzsikroves modulis, o ne
     `SV` konstanta. Skirtumas ne teorinis: modulis ateina is tinklo, narsykle gali
     turėti sena kese, ir is pulto iki siol nebuvo kaip pasakyti, kuris algoritmas
     veikia - sugaista du kartus per diena (V 08-18). */
  {const e=$('slicerVer');
   if(e)e.textContent=(slicerMod&&slicerMod.VERSION)?slicerMod.VERSION:'';
   /* Ta pati versija reikalinga ir Update skilciai (ji sedi kitame skripte):
      idiegus nauja moduli senasis lieka gyvas, kol puslapis neperkrautas, ir
      apie tai butina pasakyti (V 08-24). */
   window.slicerLoadedVer=(slicerMod&&slicerMod.VERSION)||'';
   /* „no" priklauso nuo sios versijos (`slicerModulisMokaNo`) - uzraktus ir
      atramu eilute perskaiciuojam, vos tik ji zinoma. */
   slicerStep();
   if(!(typeof slicerOut!=='undefined'&&slicerOut))slicerSupportFacts(null);}
  /* Nepavyko, o korteleje modulio nera - vadinasi, nepasieke ir interneto. Nuo 1.0.0
     sliceris ijungtas visiems (K9), tad taip atrodys pirmas atidarymas be tinklo:
     zmogui reikia pasakyti, kad uztenka karta prisijungti, o ne tik „neuzsikrove".
     Jei kortelej modulis yra, bet vis tiek neuzsikrove - lieka bendras pranesimas. */
  let kort='';
  if(!slicerMod&&window.slicerCardVer){try{kort=await window.slicerCardVer();}catch(e){}}
  slicerSay('slicerInfo',slicerMod?'Choose an STL file to begin.'
    :(kort?'The slicer module could not be loaded.'
          :'The slicer is not on the printer\'s card yet and the internet could not be reached. '
          +'Open this page once with internet - the slicer copies itself to the card and works offline after that.'));
  return slicerMod;
};
$('slicerToggle').addEventListener('click',()=>{
  const wasOpen=slicerIsOpen();
  slicerOpen(!wasOpen);
  if(!wasOpen)slicerLoadMod();
});

/* Bet koks pakeitimas panaikina supjaustyta rezultata: kitaip „Save"
   siulytu issaugoti tai, ko ekrane jau nebera (V 08-12). */
/* `tyliai` - nepiesti modelio: kvietejas ji perpies pats. Be sito `slicerRender`
   po pjaustymo dirbtu du kartus (du `place`, du `toSceneMesh`, du normalu
   skaiciavimai) - zieduje su 275 tukst. trikampiu tai matytusi kaip blyksnis. */
const slicerInvalidate=(tyliai)=>{
  if(typeof slicerOut==='undefined'||!slicerOut)return;
  slicerOut=null;
  /* Atramos priklauso TAM rezultatui: be sito senojo modelio atramos likdavo
     stovėti scenoje salia naujo (V 08-20 - ikelus kita modeli suportai liko seni). */
  if(window.gl3dSupports)gl3dSupports(null);
  /*
   * ⚠️ Ir PATS MODELIS grazinamas ant ploksces.
   *
   * Pakelima modeliui uzdeda `slicerGeomView` (zr. `slicerKelk`), o be naujo
   * pjaustymo tas kelias nebeivyksta - tad nuemus atramas scenoje likdavo
   * pakeltas modelis, kabantis ore be nieko po juo. Iki „lifted" jungiklio to
   * atvejo buti negalejo: modelis visada buvo piesiamas ant ploksces.
   * Pagavo V, 09-03, is karto po `Reset to defaults`.
   *
   * Cia pakelimo NEskaiciuojam: rezultato jau nebera, o be jo ir pakelimo nera -
   * detale grizta lygiai i ta busena, kurioje buvo pries pjaustyma.
   */
  if(!tyliai&&window.gl3dMesh&&slicerRaw&&slicerTr&&slicerMod&&slicerMod.place&&slicerMod.toSceneMesh){
    try{gl3dMesh(slicerMod.toSceneMesh(slicerMod.place(slicerRaw,slicerTr)),false);}catch(e){}
  }
  show('printPreviewBarFill',true);slicerLayerUI(false);slicerSupportFacts(null);
  $('slicerSave').disabled=true;
  $('slicerDiscardLink').style.visibility='hidden';
  $('slicerProg').textContent='Settings changed - slice again to save.';
  slicerStep();
};
/* Spaudinys uz sliceri svarbesnis - ir cia, ne tik ties trimis mygtukais, kurie
   klausia `slicerBusyStop()`. Sukiojimas, mastelis ir sluoksnio slankiklis eina
   TIESIAI i ta pacia perziuros kortele, kurioje spausdinant sukasi spaudinys:
   `gl3dMesh` uzdengia ji, o `paintPreviewProgress` kas sekunde nuima atgal - is
   ko gaunasi 1 Hz mirgejimas, o kai gyvu sluoksniu dar nera (`liveN==0`), slicerio
   vaizdas lieka virsuje visam seansui. Slankiklis dar ir apkarpo spaudinio 3D per
   gl3dClip - butent ta veiksma pjuvio mygtukas atskirai draudzia spausdinant.
   Tyliai, be zinutes: sios funkcijos kvieciamos ir savaime (perpiesimas), tad
   snakas cia lystu ir be zmogaus paspaudimo (auditas 08-17). */
/* Mastelio valdikliai seka TIKRA masteli, o ne atvirksciai.
   Kodel atskira funkcija: slankiklio riba buvo 10 %, o didelis modelis telpa tik
   ties 2,7 % - tada valdiklis rode 10 (naršyklė reiksme apkerpa pati), ir vos ji
   paliesdavai, modelis vel isaugdavo iki netelpancio. Zmogui tai atrode „autofit
   sumazino, o vis tiek sako per didelis" (V 08-17). Todel apacia nusileidzia iki
   to, ko reikia SIAM modeliui, o ne iki is anksto isspausto skaiciaus. */
const slicerScaleUI=b=>{
  const pr=$('popScaleRange'),pp=$('popScalePct'),pm=$('popScaleMm');
  const pct=slicerTr.scale*100;
  /* Po kablelio - tik ten, kur be jo skaicius meluotu (2,7 % vs „3 %").
     Apvalinam ZEMYN, ne i artimiausia: 30,5 % pavirtes „31 %" vel netilptu, tad
     vien valdiklio bakstelejimas modeli issprogdintu uz plokstes ribu. Zemyn
     apvalintas skaicius blogiausiu atveju sumazina plauko storiu. */
  const shown=pct<10?Math.floor(pct*10)/10:Math.floor(pct);
  /* Apacia - puse dabartinio mastelio, bet ne aukstesne uz iprastus 10 % ir ne
     zemesne uz absoliucia riba: taip slankiklyje visada lieka vietos ir i viena,
     ir i kita puse, o iprastu dydziu modeliams elgsena nesikeicia. */
  /* Desinys galas - „tiksliai telpa". Fiksuoti 300 % buvo is oro: drakonui
     telpa ~17 %, tad devyni desimtadaliai juostos vede tik i „netelpa" (V 08-20).
     `fitCheck().worst` yra blogiausios asies uzimta limito dalis, tad riba =
     dabartinis mastelis / worst. Kaire - desimt kartu maziau uz desine: juosta
     visada dengia ta pati santyki, nesvarbu, koks modelis. */
  const f=(slicerMod&&slicerMod.fitCheck)?slicerMod.fitCheck(b.size):null;
  const fitPct=(f&&f.worst>0)?pct/f.worst:300;
  const top=Math.max(1,Math.min(300,Math.floor(fitPct)));
  const floor=Math.max(SCALE_MIN_PCT,Math.min(top/10,shown));
  const step=(pct<10||top<20)?0.1:1;
  /* Kol PIRŠTAS ant slankiklio, jo ribos NEJUDINAM. Apacia yra puse dabartinio
     mastelio, tad tempiant kairen ji irgi slenka zemyn, ruozas ilgeja, ir slankiklis
     po pirstu bega desinen - iki 0,1 % reikedavo keliu tempimu (auditas 08-17).
     Reiksme irgi ne: ja ka tik pasake pats zmogus. */
  if(pr&&!scaleDragging){pr.min=floor; pr.max=top; pr.step=step; pr.value=shown;}
  /* Skaiciu laukelis lieka platesnis uz juosta: iraseiciau bet koki procenta, o
     „netelpa" sarga pasakys, jei perlenkta - juosta tik neveda ten uz rankos. */
  /* `min` turi guleti ant to paties tinklelio kaip `step`: narsykle rodykles
     zingsni skaiciuoja NUO `min`. Su min 0,1 ir zingsniu 1 leistinos reiksmes
     buvo 100,1 · 101,1…, tad rodykle aukstyn is 100 nesdavo i 100,1, o tas
     apvalinamas zemyn atgal i 100 - procentu rodykle aukstyn neveikdavo niekur,
     zemyn veikdavo (V 09-13). Rasyti ranka maziau uz min vis tiek galima. */
  if(pp){pp.min=step<1?SCALE_MIN_PCT:1; pp.step=step; pp.value=shown;}
  if(pm)pm.value=b.size[2].toFixed(1);
};
/* Tempimo zyme. `pointerup` ir `change` - abu: pirmas pagauna pele/pirsta, antras
   klaviatura ir atveji, kai pointer'is paleidziamas uz lango ribu.
   `slicerLastBounds` - paskutiniai piesimo matmenys, kad atleidus slankikli
   valdiklius butu galima atstatyti NEPERSKAICIUOJANT viso modelio. */
let scaleDragging=false, slicerLastBounds=null;
/* Perziuros kortele tikrai ne musu tik SPAUSDINANT - ten sukasi spaudinys.
   Korteles darbai (ispakavimas, trynimas) vaizdo neuzima, bet iki siol jie irgi
   blokavo slicerio piesima: ikelus modeli ir tuoj pat pasirinkus nauja STL,
   ekrane likdavo tuscias narvas, kol printeris baigs ispakuoti (V 08-20). */
const slicerPrinting=()=>!!(statusData&&statusData.busy&&!(statusData.sdJob||''));
/* Praleistas piesimas turi PATS sugrizti. Iki siol jis tiesiog nieko nedarydavo,
   ir vaizdas likdavo tuscias, kol zmogus paspausdavo bet kuri irankį - „Fit it"
   ji perpiesdavo, ir atrodydavo, kad kaltas failo ikelimas (V 08-20). */
let slicerRenderPending=false;
window.slicerRetryRender=()=>{
  if(!slicerRenderPending||slicerPrinting()||!slicerRaw)return;
  slicerRenderPending=false;
  slicerRender();
};
/* Matmenu eilute po failo vardu. Atskirai nuo `slicerRender`, nes ja reikia
   perrasyti ir po automatinio sumazinimo (FIT-real), o `slicerRender` ten kviesti
   negalima - jis ismeta ka tik supjaustyta rezultata. */
const slicerDimsLine=b=>{
  $('slicerDims').textContent=(slicerFileName?slicerFileName+'  ·  ':'')+
    b.size[0].toFixed(1)+' × '+b.size[1].toFixed(1)+' × '+b.size[2].toFixed(1)
    +' mm  ·  '+(slicerRaw.length/9).toLocaleString()+' triangles';
};
const slicerRender=()=>{
  if(slicerPrinting()){slicerRenderPending=true;return;}
  slicerInvalidate(true);          // modeli perpiesim zemiau, su ta pacia `place()` isvestimi
  const S=slicerMod;
  const placed=S.place(slicerRaw,slicerTr);
  const b=S.bounds(placed), f=S.fitCheck(b.size);
  {const n=slicerRaw.length/9;
   let vd,col;
   /* Didzioji raide, kaip visose kitose faktu eilutese - „fits" buvo vienintele
      is mazosios (V 08-20). */
   if(f.fits){vd='Fits the build volume';col='var(--muted)';}
   /* Verdiktas mini ir autofita: anksciau siule tik pasukti ar sumazinti
      ranka, nors mygtukas daro abu iskart (V 08-12). */
   /* Mygtukas STOVI pranesime. Anksciau pranesimas buvo desineje, o mygtukas,
      kuri jis liepia spausti, - kitame korteles gale; akis eina per visa
      kortele ir atgal (V 08-13). */
   else{vd='Too large - '+f.axis+' +'+Math.round((f.worst-1)*100)
        +'% · <button type="button" id="slicerFitHere" style="display:inline-flex;'
        +'width:auto;min-height:0;margin:0 0 0 4px;padding:2px 10px;border-radius:6px;'
        +'background:var(--accent);color:#fff;border:0;font-size:.85rem;cursor:pointer">'
        +slicerFitVardas()+'</button> or turn it by hand';col='var(--warncol)';}
   if(slicerBudget&&n>slicerBudget)vd+=' · more detail than the printer can show';
   /* Apatines ribos pjaustymas neturi, ir dabar, kai mastelis leidziasi iki 0,1 %,
      i viena sluoksni sumazinta detale supjaustoma bei issaugoma be nė zodzio
      (auditas 08-17). Nedraudziam - kartais mazyte detale ir yra tikslas, - bet
      pasakom, ka gausim: aukstis sluoksniais ir plotis printerio pikseliais
      (0,1275 mm, t. y. 40,8 mm / 320). */
   {const hMm=b.size[2], nL=Math.max(1,Math.round(hMm/0.05));
    const px=Math.min(b.size[0],b.size[1])/0.1275;
    if(hMm<1||px<8)
      vd+=' · very small: '+hMm.toFixed(2)+' mm tall ('+nL+' layer'+(nL===1?'':'s')
          +'), '+Math.max(1,Math.round(px))+' px across its smallest side';}
   /* #116 tesinys: dydzio tiesa nusveria visa kita. Failas, kurio variklis
      nepakels, gali puikiai „telpa i plokste" - ir butent tai buvo parasyta,
      kol pranesimas guleojo nematomame elemente (pagauta nuotraukoje 08-24). */
   {const didelis=slicerPerDidelis();
    /* Tekstui - NE `--danger`: jis skirtas mygtuko fonui ir tamsioje temoje
       duoda 1,56 kontrasta (ismatuota 08-24). `--dangertxt` skaitomas abiejose. */
    if(didelis){vd=didelis;col='var(--dangertxt)';}
    else if(n>TRI_SUNKU)
      vd+=' · heavy file: '+n.toLocaleString()+' triangles'+mbTeksto(slicerFileBytes)
          +', slicing will take a minute or more';}
   /* Virsuje - tik verdiktas; matmenys ir trikampiai nusileido prie kitos
      to paties pobudzio pastabos apie sluoksnius (V 08-12). */
   $('slicerInfo').innerHTML='<span style="color:'+col+'">'+vd+'</span>';
   {const fh=$('slicerFitHere');
    if(fh)fh.addEventListener('click',slicerFitNumatytas);}
   slicerDimsLine(b);}
  const fit=$('slicerFit');
  slicerFits=!!f.fits;
  if(f.fits){
    fit.textContent='Fits the build volume.';
    fit.style.color='var(--muted)';
    /* Masteli slėpti, kai jis pradeda tikti, - kaip tik atvirksciai, nei
       reikia: sumazinai iki telpancio ir pakoreguoti nebegali (V 08-12).
       Slepiamas tik ispejimas, ne valdiklis. */
  }else{
    fit.textContent='Too large - the '+f.axis+' is '+Math.round((f.worst-1)*100)
      +'% over. Turning it often solves this; scaling changes the part’s real size.';
    fit.style.color='var(--warncol)';
  }
  slicerLastBounds=b;
  slicerScaleUI(b);
  /* Detalumo biudzetas: virs jo printeris papildomu trikampiu parodyti nebegali. */
  const tri=slicerRaw.length/9;
  if(slicerBudget&&tri>slicerBudget)
    fit.textContent+='  This file holds more detail ('+tri.toLocaleString()+' triangles) than the '
      +'printer can show at this size (~'+slicerBudget.toLocaleString()+').';
  const home=slicerHome;
  if(window.gl3dMesh)gl3dMesh(S.toSceneMesh(placed),home);
  /* Kadruojam PATI MODELI, ne visa gamybos turi. `gl3dMesh` savo „home" atstuma
     skaiciuoja is modelio dydzio su atsarga (`size*2.6+28`), tad detale likdavo
     maza kazkur narvo viduryje - lygiai taip, kaip perziuroje atrodo vaizdas SU
     narvu. Ta pati perziura, narva nuemus, priartina prie paties daikto, ir
     sliceryje reikia to paties: cia narvo isvis nera ko ziureti, o svarbus tik
     daiktas (V 08-18). `gl3dFrameAll` skaiciuoja atstuma is lango proporciju,
     tad daiktas uzima kadra, o ne jo kampeli. */
  if(home&&window.gl3dFrameAll)gl3dFrameAll();
  slicerHome=false;
  slicerOwns(true);
  {const t=$('gl3dTools'); if(t)t.style.display='flex';}
  /* Mastelio langelis uzima visa eilute, tad kaimynines grupes tuo metu paslepiam
     (`popRow`). Bet `gl3dMesh` jas grazina kas perpiesima, o mastelio slankiklis
     perpiesia kas judesi - tad +/- issilisdavo ant paties langelio (V 08-20). */
  {const pp=$('gl3dPop');
   if(pp&&pp.style.display!=='none'){popRow(false);pp.style.display='flex';}}
  slicerStep();          // juostos turinys priklauso nuo to, ar jau supjaustyta
  $('printPreviewTitle').textContent='Slicer preview';
  show('printPreviewCard',true);
};

$('slicerFile').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0]; if(!f)return;
  /* Variklis gali buti dar neuzsikroves (busena atsistatė is atminties, o mygtuko
     niekas nespaude) - tada palaukiam jo cia, o ne tyliai nieko nedarom. */
  if(!slicerMod){await slicerLoadMod(); if(!slicerMod)return;}
  if(slicerBusyStop())return;
  slicerFaceOff();                 // kitas modelis - kitos sienelės
  slicerHome=true;                 // naujas failas - vaizda pastatom is naujo
  slicerSay('slicerInfo','Reading '+f.name+'…');slicerSay('slicerFit','');
  try{
    const buf=await f.arrayBuffer();
    const r=slicerMod.parseSTL(buf);
    /* Senas rezultatas nuvalomas PRIES nauja modeli: kitaip jo duomenys
       gali persideti ant naujo ir vaizdas atrodo istemptas (V 08-12). */
    slicerOut=null;
    if(window.gl3dSupports)gl3dSupports(null);   // naujas modelis - senos atramos ne jo
    /* Ir senos EILUTES ne jo. `slicerInvalidate()` cia neveikia - ji grizta
       nieko nedariusi, kai `slicerOut` jau nulis, o mes ji ka tik nunulinom.
       Be sito naujas failas paveldedavo praeito atsakyma: „Sliced in 1,7 s",
       atramu skaiciu ir net paaiskinima, kodel detale buvo pakelta (pagauta
       nuotraukoje 08-24 - failas 1,6 mln. trikampiu rode praeito puodelio
       atramas). */
    slicerSupportFacts(null);
    $('slicerProg').textContent='';
    slicerLayerUI(false);
    $('slicerSave').disabled=true;
    $('slicerDiscardLink').style.visibility='hidden';
    slicerRaw=r.positions; slicerFileName=f.name; slicerFileBytes=f.size||0;
    slicerBudget=slicerMod.detailBudget(slicerRaw);
    /* Su „no" detale nesukama ir neguldoma - lieka tokia, kokia faile (STL su savo
       atramomis kitaip sugestu); tik pasukama ant plokstes, kad tilptu. */
    slicerTr=slicerBeAtramu()?null:slicerMod.autoOrient(slicerRaw).tr;   // padedam ant plokstumos iskart
    if(!slicerTr)slicerTr=slicerStatykKaipYra();
    slicerScalePriesMax=null;
    /* FIT BY / SIZE ikeliant (V 09-13). Ploksciai - kaip iki siol, tik su `max`
       dydis iskart pritaikomas plokstei. Pakreipimas del atramu ateina zemiau, po
       pirmo piesimo: jis asinchroninis, o modelis tuo metu jau matosi. Netelpancio
       ikeliant nemazinam nei vienu keliu - tam lieka oranzinis mygtukas. */
    const pakreipti=!slicerBeAtramu()&&slicerFitBy()==='supports'&&!!slicerMod.autoOrientPro;
    slicerPlaceNote(null,null);
    if(!pakreipti)slicerSizeNote(slicerFitVardas(),slicerDydis(false));
    slicerButtons(true);
    /* Naujas failas - naujas siulymas: senas vardas likdavo ir modelis
       issisaugodavo ne tuo pavadinimu (V 08-12). */
      $('slicerName').value=f.name.replace(/\.stl$/i,'')
        .replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);   // tiek pat, kiek priima ikelimas is PrusaSlicer
        /* 14 raidziu buvo MUSU isgalvota riba: tiek matosi printerio ekrane. Bet
           is Prusos ateinantis vardas rezamas ties 40 (safeModelName), sarase
           matosi visas, o ekrane tiesiog nesitelpa - ir niekam tai netrukde.
           Sliceriui buti grieztesniam nera pagrindo (V 08-20). */
    $('slicerGo').disabled=false;
    slicerRender();
    if(pakreipti)slicerBusyPaint(FIT_PRO_UZRASAS,()=>slicerFitSupports(true));
  }catch(err){slicerSay('slicerInfo',err.message);slicerButtons(false);}
});

/* Autofit = pasuka + sumazina TIK jei netelpa, ir apie tai pasako. Mazinimas
   keicia tikra detales dydi, tad tylus jis nebuna niekada (V 08-12). */
/* Ilgas darbas VIENU gabalu (autofitas, guldymas): narsykle tuo metu nieko
   nepiesia, tad uzrasas turi atsirasti PRIES ji, o darbas - kitame kadre.
   Kitaip uzrasas pasirodytu jau po visko, ir zmogus kelias sekundes ziuretu i
   sustinguși vaizda (V 08-19: „reikia biski paukt, gal saldaini"). */
/* Nuima uzrasa, kuris buvo piestas ANT 3D: isvalo drobe ir grazina jai ta pacia
   vieta stiklu tvarkoje, kokia buvo. Be sito drobe liktu virs GPU sluoksnio ir
   uzdengtu modeli (V 08-19: „slicina - modelio nerodo"). */
/* Kol vyksta ilgas darbas, juostos nieko negali pakeisti - o ekrane tuo metu arba
   uzrasas ant modelio, arba vien uzrasas. Formos irankius pasleps `slicerButtons`,
   o vaizdo juosta - sitas. Kampiniai valdikliai (priartinimas, sukimas) lieka: jie
   yra apie ziurejima, ne apie daikta, ir dirbant praverčia (V 08-20). */
/* Kol vyksta ilgas darbas, ekrane lieka VIEN zinute. Nei sukti, nei priartinti,
   nei zymeti nera ko: daikto dar nera arba jis kaip tik gaminamas (V 08-20).
   Formos eilute pasitraukia per `slicerButtons(false)`, visa kita - cia. */
/* `tyliai` keliauja i `slicerLayerUI`: grazinam valdiklius, bet vaizdo neliesime. */
const slicerWorkUI=(dirba,paliktiAtramas,tyliai)=>{
  ['gl3dZoom','gl3dZoomCorner','gl3dMarkWrap','gl3dPad','gl3dRot','gl3dHelp']
    .forEach(id=>{const e=$(id); if(e&&dirba)e.style.display='none';});
  /* Ir sluoksniu slankiklis: kol pjaustoma, slinkti dar nera ko - o jis rodydavo
     „334 / 334" salia „Slicing 85 %" (V 08-20). */
  if(dirba)slicerLayerUI(false,paliktiAtramas);
  if(!dirba){
    /* Grazina tas pats, kas ir sprendzia, kas kuriame vaizde matoma. */
    slicerViewChrome();
    slicerMarkUI(!!slicerOwnsPreview);
    if(typeof slicerOut!=='undefined'&&slicerOut)slicerLayerUI(true,false,tyliai);
  }
};
/* Ar vaizdas DABAR musu. Darbas gali tesltis fone (pjaustymas trunka 26 s), bet jei
   zmogus tuo metu nuejo i SD ir atsidare kita modeli, mes i ta drobe nerasom nieko ir
   pabaige nieko neperpiesiam: peržiūra priklauso ATIDARYTAM blokui (V 08-20 - „paleidi
   slicinima, nueini i SD, o pasibaiges permusa vaizda"). Rezultatas niekur nedingsta -
   ji nupiesim, kai zmogus grizta (`previewShowFor`). */
const slicerVaizdasMusu=()=>slicerIsOpen()&&!slicerPrinting();
const slicerPaint=(uzrasas,frac)=>{
  if(!slicerVaizdasMusu())return;
  paintPreviewProgress($('printPreviewCanvas'),uzrasas,frac,true);
};
const slicerPaintIndet=uzrasas=>{
  if(!slicerVaizdasMusu()||!window.paintPreviewIndet)return;
  paintPreviewIndet($('printPreviewCanvas'),uzrasas);
};
const slicerOverlayOff=()=>{
  /* PIRMA sustabdom vaikstanti ruozeli. Jis sukasi laikmaciu ir perpiesia uzrasa kas
     60 ms - jei jo nesustabdytum, darbas seniai baigtusi, modelis butu pastatytas, o
     ekrane amzinai liktu „Turning the part to fit…" (V 08-20: „nesibaigia"). */
  if(window.paintPreviewIndetStop)paintPreviewIndetStop();
  const cv=$('printPreviewCanvas'); if(!cv)return;
  if(typeof pvFit==='function'){const c=pvFit(cv);c.clearRect(0,0,PREV_W,PREV_H);}
  cv.style.zIndex=''; cv.style.position=''; cv.style.visibility='';
};
/* Ar sliceris dabar dirba ilga darba (arba baige ne seniau kaip pries `ms`). Pultas
   pagal tai nerodo tylaus „Printer busy": ekrane tuo metu jau stovi slicerio uzrasas
   su eiga, o printeris pirmo pastatymo metu tikrai kelias sekundes tyli (ismatuota
   09-17 V printeryje: busenos apklausa kabojo 3-3,7 s, zinute issoko jau po darbo).
   Todel ir `ms` uodega - apklausa, issiusta darbo metu, gali nukristi jau po jo.
   Pjaustyma zymi pulto `slicerBusyNow`, tad jis irgi skaitomas. */
let slicerDarbai=0, slicerDarbasBaigtas=0;
window.slicerDirbo=ms=>slicerBusyNow||slicerDarbai>0||Date.now()-slicerDarbasBaigtas<(ms||0);
const slicerBusyPaint=(uzrasas,darbas)=>{
  slicerDarbai++;
  slicerPaint(uzrasas,null);
  slicerWorkUI(true);
  /* `await` cia butinas: kruopstusis pastatymas (`autoOrientPro`) sukasi variklio
     gijoje ir grazina pazada. Be jo uzrasas dingtu tuoj pat, o modelis pasisuktu
     po keliu sekundziu - tarpe ekranas atrodytu tuscias (V 08-20). Sinchroniniams
     darbams `await` nieko nekeicia. */
  /* Ne VIEN kadro: paslėptame ar uzdengtame lange narsykle kadru nepiesia is viso,
     tad `requestAnimationFrame` nesuveikia NIEKADA - „Auto fit" ir „Lay flat" tokiame
     lange tyliai nieko nedarydavo (rado stendas 08-20; ta pati pamoka jau buvo
     `paintStage` pulte, V 08-14). Laikmatis paleidzia darba ir fone. */
  /* Formos irankiai uzrakinami ir paslepiami visam darbui. Iki siol juosta likdavo
     ekrane ir spaudziama: apvertus modeli paieskos metu grizdavo valdikliai, o baigta
     paieska tyliai perrasydavo apvertima (ismatuota demo 09-17, taip pat ir 0.17.3).
     Atrakinam tik tai, ka uzrakinom patys: jei irankiai jau buvo uzrakinti (pjaustymas,
     spaudinys), ju nelieciam. */
  /* Ar irankiai atrakinti, sako `slicerFlat`, ne `slicerAutoFit`: su „no" Fit flat
     uzrakintas visada, ir tada darbo metu niekas nebuvo uzrakinama (auditas 09-19). */
  const fit=$('slicerFlat');
  const atrakinta=!!(fit&&!fit.disabled);
  if(atrakinta)slicerButtons(false);
  let paleista=false;
  const eik=async()=>{
    if(paleista)return; paleista=true;
    try{await darbas();}
    finally{
      slicerDarbai--; slicerDarbasBaigtas=Date.now();
      if(atrakinta&&slicerRaw&&!slicerPrinting())slicerButtons(true);
      slicerOverlayOff();slicerWorkUI(false);
    }
  };
  requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(eik,0)));
  setTimeout(eik,150);
};
/* Kokio dydzio detale telpa su tokiu pastatymu. `worst` yra blogiausios asies
   uzimta limito dalis, tad 1/worst - kiek karta ja dar galima auginti (arba kiek
   teks mazinti). Vienintelis skaicius, kuriuo du pastatymai palyginami sazininagai:
   ne „graziau", o „didesne detale telpa". */
const slicerTelpa=tr=>{
  const b=slicerMod.bounds(slicerMod.place(slicerRaw,Object.assign({},tr,{scale:1})));
  const f=slicerMod.fitCheck(b.size);
  return {kiek:f.worst?1/f.worst:0, h:b.size[2]};
};
/* Kruopstaus pastatymo verdiktas viena eilute. Be jo mygtukas butu tikejimo
   klausimas, o akis apgauna: drakonas ant sparno atrodo blogai pastatytas, nors
   kaip tik toks telpa 34 % didesnis (matuota 08-20). */
/* Eilute turi dvi dalis: palyginima (tik po „Fit for supports") ir dydzio
   pakeitima (SIZE). Laikomos atskirai, nes rankinis mastelis panaikina tik antraja -
   palyginimas nuo mastelio nepriklauso, o „scaled up to 148%" po rankinio
   pakeitimo jau meluotu. */
let slicerNoteCmp='', slicerNoteWarn=false, slicerNoteSize='', slicerNoteVardas='';
const slicerNotePaint=()=>{
  const e=$('slicerPlaceNote'); if(!e)return;
  /* Vardas priekyje tik viena karta: po palyginimo („Fit for supports: ...") dydis
     eina atskiru sakiniu, kitaip vardas kartotusi dukart vienoje eiluteje. */
  const dydis=!slicerNoteSize?'':(slicerNoteCmp
    ?slicerNoteSize.charAt(0).toUpperCase()+slicerNoteSize.slice(1)
    :slicerNoteVardas+': '+slicerNoteSize);
  e.textContent=[slicerNoteCmp,dydis].filter(Boolean).join(' ');
  e.style.color=slicerNoteWarn?'var(--warncol)':'';
};
/* `(null,null)` reiskia „pastatymas pasikeite": nuimamos abi dalys. */
const slicerPlaceNote=(pro,fast)=>{
  slicerNoteSize=''; slicerNoteCmp=''; slicerNoteWarn=false;
  if(pro&&fast){
    const sant=fast.kiek?pro.kiek/fast.kiek:1, proc=Math.round((sant-1)*100);
    const auksciai=' ('+pro.h.toFixed(1)+' mm vs '+fast.h.toFixed(1)+' mm tall)';
    slicerNoteWarn=proc<0;
    slicerNoteCmp=Math.abs(proc)<1
      ? 'Fit for supports: the same size as Fit flat'+auksciai+'.'
      : (proc>0 ? 'Fit for supports: the part can print '+proc+'% bigger than with Fit flat'+auksciai+'.'
                : 'Fit for supports: '+(-proc)+'% smaller than with Fit flat'+auksciai+
                  ' - Fit flat suits this model better.');
  }
  slicerNotePaint();
};
const slicerSizeNote=(vardas,t)=>{slicerNoteVardas=vardas||''; slicerNoteSize=t||''; slicerNotePaint();};
/* SIZE (V 09-13). `keep` - dydis toks, kokį nustatė zmogus; mazinama tik tada, kai
   netelpa, ir tik jei `mazinti` (ikeliant nemazinam - kaip iki siol, lieka oranzinis
   mygtukas). `max` - iki didziausio telpancio pagal kontura; kad atramos gal islys uz
   krasto, patikrins FIT-real po pjaustymo (V sprendimas: nespeti atsargos is anksto).
   Virsus 300 %, kaip slankiklio ir laukelio. Grazina sakini be vardo arba ''. */
const SIZE_MAX=3;
const slicerDydis=mazinti=>{
  const pries=slicerTr.scale, max=slicerSizeMode()==='max';
  const f=slicerMod.fitCheck(slicerMod.bounds(slicerMod.place(slicerRaw,slicerTr)).size);
  let lubos=false;
  if(max&&f.worst>0){
    const s=Math.floor(pries/f.worst*1000)/1000;
    lubos=s>SIZE_MAX; slicerTr.scale=Math.min(SIZE_MAX,s);
  }else if(!max&&!f.fits&&mazinti){
    slicerTr.scale=pries*f.scaleToFit;
  }
  if(Math.abs(slicerTr.scale-pries)<1e-9)return '';
  const pct=Math.round(slicerTr.scale*1000)/10;
  const kryptis=slicerTr.scale>pries?'up':'down';
  /* Didinimas toks pat garsus, kaip mazinimas (V 09-12): zmogus turi zinoti, kad
     detale jau ne tokio dydzio, kokia buvo faile. */
  return 'scaled '+kryptis+' to '+pct+'%'
    +(lubos?' - 300% is the most the slicer scales.'
      :(max?' - the largest size that fits the plate.':' so it fits the plate.'));
};
/* Kai modelis ka tik pradejo tilpti, nuimam skunda „does not fit": jis gyvena savo
   6 s ir atrodytu, kad mygtukas nesuveike (V 08-19). Svetimo pranesimo neliecam. */
const slicerNuimkNetelpa=()=>{
  const e=$('statusMsg');
  if(/does not fit/i.test(e.textContent||'')&&
     slicerMod.fitCheck(slicerMod.bounds(slicerMod.place(slicerRaw,slicerTr)).size).fits)
    msg('',false);
};
/* Greitasis pastatymas nuo 3.1.1 turi SAVO gija (`autoOrientFast`) - ta pati skaiciuote,
   tik ne pulto gijoje. Del to pagaliau juda ir juostele: anksciau drakonui 7 s naršykle
   nepiesdavo NE VIENO kadro, tad bet kokia animacija butu sustingusi (matuota 08-20).
   Senesnis modulis tokios funkcijos neturi - tada dirbam kaip anksciau, sinchroniskai. */
const slicerGreitas=async()=>(slicerMod.autoOrientFast
  ? await slicerMod.autoOrientFast(slicerRaw)
  : slicerMod.autoOrient(slicerRaw));
/* Fit flat (buvo „Fast fit"): paguldo ant placiausios plokstumos, tada dydis pagal SIZE.
   Be snacko: modelis vaizde pajuda, o korteles eilute pasako ir verdikta, ir masteli
   (V 08-17). */
const slicerFitFlat=async()=>{
  if(slicerMod.autoOrientFast)slicerPaintIndet('Turning the part to fit…');
  const s0=slicerTr.scale;
  slicerTr=(await slicerGreitas()).tr; slicerTr.scale=s0;
  slicerPlaceNote(null,null);   // pastatymas pasikeite - senas verdiktas nebegalioja
  slicerSizeNote('Fit flat',slicerDydis(true));
  slicerNuimkNetelpa();
  /* Po pastatymo vaizdas kadruojamas is naujo: modelis ka tik pasisuko ir galbut
     pakeite dydi, tad senas zvilgsnis jam nebetinka (V 08-18). Rankiniai posukiai
     kameros ir toliau neliecia. */
  slicerHome=true;
  slicerRender();
};
$('slicerAutoFit').addEventListener('click',()=>{
  if(!slicerRaw)return;
  slicerFaceOff();
  slicerBusyPaint('Turning the part to fit…',slicerFitFlat);
});

/* ---- „Place on face": guldymas ant pasirinktos sienelės (SL-face, 1.1) ------
   Ko truko (V 09-19): automatinis pastatymas renkasi PATS, o rankiniai mygtukai
   suka tik ketvirciais - tad padeti detale ant konkrecios sienelės (pvz.
   nuozulnios) nebuvo kaip. Dabar - kaip PrusaSlicer: vedi pele per modeli,
   uzsidega sienele, ant kurios detale gali stoveti, spusteli - ji ta sienele ir
   atsistoja.
   Trys dalys ir kur jos gyvena:
   · KURI sienele - `faceAt` bazeje: visa plokstuma, o ne gretimi trikampiai, nes
     detale gali stoveti ant keturiu atskiru kojeliu, ir zmogui reikia matyti visas;
   · AR ant jos stovetu - ten pat: visas kunas turi likti vienoje plokstumos
     puseje. Idubos dugnas ar kreivas pavirsius sito nepraeina, tad ir neuzsidega -
     butent to V ir prase („spausti galima tik ant paryskinamu");
   · PAPELS ir paryskinimas - 3D tiltelyje (`slicer-3d-bridge.js`), nes ten yra scena.
   Kampai skaiciuojami ZALIAME modelyje (`triNormal` + `faceDownTilt`), o sienele
   ieskoma PASTATYTAME: vienas trikampio numeris tinka abiem, nes `place` ir
   `toSceneMesh` trikampiu tvarkos nekeicia. Taip niekur nebelieka asiu vertimo. */
let faceOn=false, facePlaced=null;
const slicerFaceMoka=()=>!!(slicerMod&&slicerMod.faceAt&&slicerMod.faceDownTilt
                            &&window.gl3dFaceMode);
const slicerFaceBtn=()=>{const t=$('gl3dTools');
  return t&&t.querySelector("[data-tool='face']");};

function slicerFaceOff(){
  if(!faceOn)return;
  faceOn=false; facePlaced=null; faceKesas=null;
  if(window.gl3dFaceMode)window.gl3dFaceMode(false,null);
  const b=slicerFaceBtn(); if(b)b.classList.remove('on');
}
/* Pultui (kortele uzdaroma, modelis atimamas perziurai) - jam `faceOn` nematomas. */
window.slicerFaceOff=slicerFaceOff;

/* Sienelių kesas. `faceAt` pereina VISUS trikampius (300 tukst. modeliui - 10,2 ms,
   ismatuota stende), o pelė duoda iki 60 judesiu per sekunde: be kešo vedziojimas
   per detale sunaudotu po pusę sekundes procesoriaus kiekvienai sekundei. Kesas
   gyvena tik tol, kol ijungtas rezimas - jo pabaigoje modelis vis tiek pasisuka. */
let faceKesas=null;
function faceSienele(tri){
  if(tri<0)return null;
  if(faceKesas.has(tri))return faceKesas.get(tri);
  const f=slicerMod.faceAt(facePlaced,tri)||null;
  faceKesas.set(tri,f);
  return f;
}

function slicerFaceHover(tri){
  if(!faceOn||!facePlaced)return;
  const f=faceSienele(tri);
  /* Netinkama sienele NIEKO neuzdega. Tyla cia yra atsakymas: paryskinimas ir
     reiskia „ant sios galima", tad jo nebuvimas - „ant sios ne". */
  if(!f||!f.stovi){window.gl3dFaceHi(null);return;}
  window.gl3dFaceHi(slicerMod.toSceneMesh(slicerMod.faceMesh(facePlaced,f.tris)));
}

function slicerFaceTake(tri){
  if(!faceOn||!facePlaced)return;
  const f=faceSienele(tri);
  if(!f||!f.stovi){
    /* Cia zinute BUTINA: paspaudimas yra klausimas, ir i ji reikia atsakyti.
       Paryskinimo nebuvimas atsako tik tam, kas ji jau pastebejo. */
    msg(tri<0?'Click on the part itself.'
             :'The part would not stand on that face - pick one that lights up.',true);
    return;}
  const n=slicerMod.triNormal(slicerRaw,tri);
  if(!n){msg('That face is too small to measure.',true);return;}
  const tilt=slicerMod.faceDownTilt(n);
  /* Ketvirciai ir posukis - is naujo: pakrypimas taikomas ZALIAM modeliui, tad
     senieji ketvirciai butu uzdeti ant jau pasuktos detales. Masteli paliekam -
     zmogus jo neprase keisti. */
  const tr=Object.assign(slicerMod.makeTransform(),tilt,{scale:slicerTr.scale});
  /* Posuki ant plokstes ir istriza talpinima sprendziam taip pat, kaip po
     Rotfinder pakrypimo (`autoOrientPro`) - viena uodega abiem keliams. */
  slicerTr=slicerMod.fitOnPlate(slicerRaw,tr).tr;
  slicerPlaceNote(null,null);          // pastatymas pasikeite - verdiktas nebegalioja
  /* `false` - NEMAZINAM: zmogus pasirinko puse, ne dydi. Jei po pasukimo netelpa,
     verdiktas tai pasako ir pasiulo „Fit"; tylus mazinimas butu atsakymas i
     klausima, kurio niekas neuzdave (`max` rezimas savo darba padaro pats). */
  slicerSizeNote('Place on face',slicerDydis(false));
  slicerNuimkNetelpa();
  slicerHome=true;                     // detale pasisuko - zvilgsnis statomas is naujo
  slicerFaceOff();
  slicerRender();
}

function slicerFaceToggle(){
  if(faceOn){slicerFaceOff();return;}
  if(!slicerRaw||!slicerMod)return;
  if(!slicerFaceMoka()){
    msg('Place on face needs a newer slicer module - Settings > Update > Slicer module, '
        +'then reload the page.',true);
    return;}
  if(slicerBusyStop())return;
  /* Vaizde turi stoveti PATS modelis: po pjaustymo ten modelis su atramomis, ir
     pakeltu padu jis dar ir pakeltas - sienelę paryskintume ne ten, kur ji
     matoma. Pastatymo irankis rezultata vis tiek panaikina (kaip Flip ar Lay
     flat), tad perpiesiam is karto, o ne tyliai vidury pasirinkimo. */
  if(typeof slicerOut!=='undefined'&&slicerOut)slicerRender();
  facePlaced=slicerMod.place(slicerRaw,slicerTr);
  faceKesas=new Map();
  faceOn=true;
  const b=slicerFaceBtn(); if(b)b.classList.add('on');
  window.gl3dFaceMode(true,z=>{
    if(z.ka==='virs')slicerFaceHover(z.tri); else slicerFaceTake(z.tri);});
  msg('Place on face: move over the part - the faces it can stand on light up. '
      +'Click one to stand the part on it; drag still turns the view, Esc leaves.');
}
/* Esc - toks pat isejimas, kaip antras paspaudimas ant mygtuko. Be jo vienintelis
   kelias atgal butu rasti ta pati mygtuka, o pele tuo metu vaizdo nebesuka. */
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&faceOn){slicerFaceOff();msg('');}
});
/* Kruopstusis kelias (modulis 3.1.0): PAKRYPIMA - kuria puse guldyti - parenka
   tikras PrusaSlicer Rotfinder, sukamas variklio gijoje, o posuki ant plokstes,
   talpinima ir masteli toliau sprendziam mes (Prusa apie vertikale nesuka visai,
   o musu ploksté pailga). Atskiras mygtukas, nes trunka 10-15 s ir laimi ne
   visada. Drakonui jo atsakymas ATRODO keistas (detale atsistoja ant sparno) ir
   yra auksciau - 138,9 vs 100,5 mm, - bet plokste 40,8 x 30,6 mm, tad butent
   siauresnis pastatymas leidzia spausdinti 34 % didesne detale. Todel verdikta
   apacioje rodo skaicius, o ne akis (V 08-20).
   Eiga: nuo 3.1.1 variklis atiduoda tikrus 1..100 (`Rotfinder statuscb`). Kol
   ateina pirmas skaicius, sukasi vaikstantis ruozelis - ji sustabdo pati juostele,
   vos tik gauna skaiciu. Sustabdyti paieskos negalima: variklio gija viso
   skaiciavimo metu blokuota, tad musu zinute jos nepasiektu (slicerio sesija, #108). */
/* Uzrasas be „may take long": po ROT-par (3.5.0) sunkiausias bandytas modelis
   kompiuteryje pastatomas per ~1,5 s. `ikelimas` - kvieciama iskart ikelus STL
   (FIT BY: supports): tada, kaip ir plokscio kelio, netelpancio nemazinam. */
const FIT_PRO_UZRASAS='Finding the tilt with the fewest supports…';
const slicerFitSupports=async(ikelimas)=>{
    /* Variklis sukasi savo gijoje, tad pulto gija laisva ir ruozelis tikrai juda.
       Skaiciaus nera - variklis jo neatiduoda (vienas nedalomas kvietimas), tad
       juostele nieko nematuoja, tik sako „dirbama" (V 08-20). */
    slicerPaintIndet(FIT_PRO_UZRASAS);
    const s0=slicerTr.scale;
    const fast=slicerTelpa((await slicerGreitas()).tr);
    let pro=null;
    try{
      /* Nuo 3.1.1 variklis atiduoda TIKRUS 1..100, tad ruozelis pasitraukia, vos
         ateina pirmas skaicius: `paintPreviewProgress` su skaitine dalimi laikmati
         sustabdo pati. Be sio kabliuko juostele butu likusi vaikstanti visas 17 s. */
      const r=await slicerMod.autoOrientPro(slicerRaw,(done,total)=>{
        const f=total?done/total:null;
        /* Skaicius - PRIE uzraso, kaip pjaustant („Slicing 85 %"): vien juosta
           nesako, ar liko sekunde, ar dvylika (V 08-20). */
        slicerPaint(FIT_PRO_UZRASAS+(f!==null?' '+Math.round(f*100)+'%':''),f);
      });
      /* Modulis variklio klaidos nemeta: jis grazina greitojo pastatymo atsakyma su
         `atsargin`. Tai tas pats „variklis neatsake", tad ir kelias tas pats, kaip
         zemiau - kitaip „Fit for supports" tyliai pastatytu ne taip, kaip prasyta
         (pakartotinis auditas, 3.8.2). */
      if(r.atsargin)throw new Error(r.atsargin);
      slicerTr=r.tr; pro=slicerTelpa(r.tr);
    }catch(e){
      /* Variklis neatsake - paliekam, kas buvo, ir pasakom: tyliai grizti prie
         greitojo butu apgaule, nes zmogus praso butent sito. */
      msg('The engine did not answer - the position is unchanged.',true);
      /* Ikeliant dydzio eilute rasoma tik po sio pastatymo - be jos liktu tuscia.
         SIZE max cia keicia masteli, tad vaizdas ir matmenys perpiesiami, kaip
         sekmes kelyje - kitaip rodytu sena dydi, o pjaustytu nauja (auditas, 3.8.2). */
      if(ikelimas){
        slicerSizeNote(slicerFitVardas('flat'),slicerDydis(false));
        slicerNuimkNetelpa();
        slicerHome=true;               // dydis pasikeite - kadras statomas is naujo
        slicerRender();
      }
      return;
    }
    slicerTr.scale=s0;
    slicerPlaceNote(pro,fast);
    slicerSizeNote('Fit for supports',slicerDydis(!ikelimas));
    slicerNuimkNetelpa();
    slicerHome=true;
    slicerRender();
};
$('slicerAutoFitPro').addEventListener('click',()=>{
  if(!slicerRaw||!slicerMod.autoOrientPro)return;
  slicerBusyPaint(FIT_PRO_UZRASAS,()=>slicerFitSupports(false));
});
$('slicerFlat').addEventListener('click',()=>{
  if(!slicerRaw)return;
  slicerBusyPaint('Laying it flat…',async()=>{
    if(slicerMod.autoOrientFast)slicerPaintIndet('Laying it flat…');
    slicerPlaceNote(null,null);
    const s=slicerTr.scale;
    slicerTr=(await slicerGreitas()).tr; slicerTr.scale=s; slicerRender();});});
$('slicerFlip').addEventListener('click',()=>{if(slicerRaw){slicerPlaceNote(null,null);slicerTr.rx+=2;slicerRender();}});
$('slicerRotX').addEventListener('click',()=>{if(slicerRaw){slicerPlaceNote(null,null);slicerTr.rx++;slicerRender();}});
$('slicerRotZ').addEventListener('click',()=>{if(slicerRaw){slicerPlaceNote(null,null);slicerTr.rz++;slicerRender();}});
/* Pjaustymas ir issaugojimas. Archyvas keliauja ESAMU ikelimo keliu - tuo
   paciu, kuriuo ateina PrusaSlicer siuntiniai; printeriui naujo kodo nereikia. */
let slicerOut=null;   // supjaustytas rezultatas, laukiantis sprendimo

/* Tikra sluoksnio kauke. 3D vaizdas glotnina pavirsiu, tad plona 0.4 mm supporto
   gija jame tiesiog dingsta - o butent ja ir reikia patikrinti. Cia rodoma ta
   pati PNG, kuri keliauja i archyva: nedidinta, be glotninimo. Nieko naujo
   neskaiciuojam - failai jau atmintyje (V 08-13). */
let slicerMaskOn=false, slicerView=0;
/* Ar plokscias vaizdas rodomas taip, kaip sviecia ekranas: detale ir atramos
   viena spalva. Pasirinkimas isliekantis - kas ji ijunge, kito atidarymo
   nejunginetu is naujo. Numatytoji busena - senoji (atramos melynos): 08-13 V
   pasake, kad matyti, KUR atrama, yra butina, ir tas sprendimas galioja. */
const slicerUvOn=()=>{try{return localStorage.getItem('tmUvView')==='1';}catch(e){return false;}};
/* ~405 nm pro dangti. Sviesesnis vidus - ne pagrazinimas: sluoksnio nuotrauka
   turi pilkus krastus (antialiasing), o jie reiskia MAZESNE ekspozicija, tad ta
   pati informacija lieka matoma ir perdazius. */
const UV_DIM=[139,92,246], UV_HOT=[196,181,253];
/* Einamas sluoksnis. Iki 08-17 ji laike paslepto lauko `value` - elementas buvo
   nematomas, bet kodas ji skaite kaip busena. Dabar busena yra busena, o vienintelis
   slankiklis (`#gl3dLayerRange`) tik ja rodo. */
let slicerLayerN=1;
function slicerMaskDraw(n){
  const box=$('slicerMask'), cv=$('slicerMaskCv');
  if(!box||!cv||!slicerMaskOn||!slicerOut||!slicerOut.files)return;
  const i=Math.max(1,Math.min(slicerOut.layers,n||1))-1;
  const f=slicerOut.files[i];
  if(!f||!f.data)return;
  const url=URL.createObjectURL(new Blob([f.data],{type:'image/png'}));
  const im=new Image();
  im.onload=()=>{
    const ctx=cv.getContext('2d');
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(im,0,0);
    /* „Kaip sviecia“: jokio atskyrimo - viskas, kas kietėja, yra vienas plotas, ir
       butent ji zmogus turi ivertinti. Atramu kauke cia NEPIESIAMA (V 08-22). */
    if(slicerUvOn()){
      const px=ctx.getImageData(0,0,cv.width,cv.height);
      for(let p=0;p<px.data.length;p+=4){
        const v=px.data[p];
        if(v<24){px.data[p]=px.data[p+1]=px.data[p+2]=0;px.data[p+3]=255;continue;}
        const w=(v/255)*0.55;
        for(let q=0;q<3;q++)px.data[p+q]=Math.round(UV_DIM[q]+(UV_HOT[q]-UV_DIM[q])*w);
        px.data[p+3]=255;
      }
      ctx.putImageData(px,0,0);
      URL.revokeObjectURL(url);
      return;
    }
    /* Supportai perpiesiami KITA spalva. Sluoksnio nuotrauka juoda-balta -
       is jos neatskirsi, kur detale, o kur atrama; o butent tai ir reikia
       matyti (V 08-13, butina). Spalva tik ekrane - i archyva keliauja
       nepaliesta nuotrauka. */
    const pv=slicerOut.preview, s=slicerOut.supports;
    if(pv&&pv.supportSlices&&pv.supportSlices.length){
      /* Tikra atramu kauke: variklis grazina ta pati rastra, kaip sluoksni, tik
         su vienetais ten, kur atrama ar raftas. Anksciau cia buvo apytiksliai
         diskai, piesti is atramu saraso - jie sake „maždaug cia", o ne „stai".
         Kauke retesne uz sluoksnius (iki 160 per visa auksti), tad imam
         artimiausia pagal auksti. */
      const K=pv.supportSlices.length;
      const k=Math.min(K-1,Math.round(i/Math.max(1,slicerOut.layers-1)*(K-1)));
      const m=pv.supportSlices[k], gw=pv.gw||320, gh=pv.gh||240;
      if(m&&m.length>=gw*gh){
        const off=document.createElement('canvas');
        off.width=gw; off.height=gh;
        const id=off.getContext('2d').createImageData(gw,gh);
        for(let q=0,t=0;q<gw*gh;q++,t+=4){
          if(m[q]===1){id.data[t]=126;id.data[t+1]=166;id.data[t+2]=216;id.data[t+3]=255;}
        }
        off.getContext('2d').putImageData(id,0,0);
        ctx.drawImage(off,0,0,cv.width,cv.height);
      }
    }else if(s&&s.list&&s.list.length&&slicerMod&&slicerMod.pillarDiscs){
      /* Senasis modulis kaukes negrazina - jam lieka diskai. */
      const z=(i+0.5)*0.05, pad=slicerMod.SUP?slicerMod.SUP.padMm:1.5;
      let d=slicerMod.pillarDiscs(s.list,z);
      if(z>=pad&&s.braceList&&slicerMod.braceDiscs)
        d=d.concat(slicerMod.braceDiscs(s.braceList,z));
      const P=slicerMod.PLATE, sx=cv.width/P.x, sy=cv.height/P.y;
      ctx.fillStyle='#7ea6d8';
      for(const c of d){
        ctx.beginPath();
        ctx.arc((c.x+P.x/2)*sx,(c.y+P.y/2)*sy,Math.max(0.8,c.r*sx),0,6.2832);
        ctx.fill();
      }
    }
    URL.revokeObjectURL(url);
  };
  im.onerror=()=>URL.revokeObjectURL(url);
  im.src=url;
  box.style.display='flex';   // drobe centruojama: juodas staciakampis IR yra plokste
}
window.slicerMaskDraw=slicerMaskDraw;   // jungiklis perpiesia ta pati sluoksni
/* Plokscias vaizdas nebekeicia bloko auksčio (V 08-22). Iki tol jis perstatydavo
   `#previewStage` i 320:240, kad aplink juoda staciakampi neliktu tuscio krasto -
   bet tada perjungiant 3D <-> 2D blokas paaukstedavo ir visas puslapis soktelėdavo.
   Dabar plokste tiesiog susitraukia savo proporcija i TA PATI bloka (drobe yra
   `height:100%; width:auto`), o jos krasta pazymi kadro kampai - zr. `#plateFrame`
   pulte. Ismatuota stende: blokas 486x283 ir isdidintas 1023x702 abiem vaizdais,
   plokste 4:3 abiejuose. */
/* Langui pasikeitus (taip pat ir paspaudus „didinima") plokscio vaizdo taisykles
   turi praeiti is naujo: dydzio keitimas eina per `gl3dShow`, o tas grazina visas
   3D grupes, ir be sito valdikliai issibarstytu per kauke (V 08-20). */
window.addEventListener('resize',()=>{
  if(!(slicerMaskOn&&slicerView===2))return;
  slicerViewChrome();
});
/* Darbo metu lango pokytis grazindavo 3D irankius ant eigos uzraso: pultas savo
   „resize" perpiesia GPU vaizda (`gl3dShow(true)`), o tas parodo visas grupes ir
   paslepia drobe. Telefone langas keiciasi vien nuo slinkimo (adreso juosta), tad
   irankiai islysdavo vidury pjaustymo (V 09-17, ismatuota: 0 -> 4 grupes). Pulto
   klausytojas uzregistruotas anksciau, tad cia darbo busena atstatoma PO jo. */
window.addEventListener('resize',()=>{
  if(!slicerDirbo(0)||!slicerVaizdasMusu())return;
  slicerWorkUI(true);
  const cv=$('printPreviewCanvas');
  if(cv&&lastPreviewMsg)paintPreviewProgress(cv,lastPreviewMsg.label,lastPreviewMsg.frac,true);
});
/* „Lango didinimas" savo auksti nustato pats ir „resize" nesukelia, tad chrome
   po jo persistatom rankomis. */
{const g=$('stageOpen');
 if(g)g.addEventListener('click',()=>setTimeout(()=>{
   if(!(slicerMaskOn&&slicerView===2))return;
   slicerViewChrome();},0));}
let slicer3dLayer=null;      // kur stovejo slankiklis 3D vaizde
function slicerMaskSet(on){
  slicerMaskOn=!!on&&!!slicerOut&&!!slicerOut.files;
  /* Spalva ir piesinys pareina nuo rezimo (`slicerSetView`), ne nuo kaukes. */
  const box=$('slicerMask'), cv=$('slicerMaskCv');
  if(!slicerMaskOn){
    if(box)box.style.display='none';
    /* Grizom i 3D - atstatom auksti, kuri kauke buvo pakeitusi. */
    if(slicer3dLayer!==null&&slicerOut){
      const n=Math.max(1,Math.min(slicerOut.layers,slicer3dLayer));
      slicer3dLayer=null;
      slicerLayerN=n;
      const R=$('gl3dLayerRange'); if(R)R.value=n;
      if(gl3dUp())gl3dClip(n>=slicerOut.layers||!slicerModelH()?null
                           :Math.max(0,Math.min(1,n*0.05/slicerModelH())));
    }
    /* Drobe isvaloma: kitaip kitas ijungimas trumpam parodytu sena sluoksni. */
    if(cv){const c=cv.getContext('2d'); c&&c.clearRect(0,0,cv.width,cv.height);}
    return;
  }
  /* Slankiklio prasme dviejuose rezimuose skiriasi: 3D jis sako „kiek aukscio
     rodyti" (gale - visas daiktas), kaukeje - „kuri sluoksni rodyti" (gale -
     pati virsune, dazniausiai juodas kvadratas). Todel ijungiant kauke ties
     pabaiga persistojam i vidury: kitaip mygtukas atrodo negyvas (V 08-13). */
  /* Iseinant is kaukes grazinam ta pacia vieta, kurioje buvo 3D: vidurys yra
     kaukes reikalas, o 3D nuo to likdavo perpjautas per puse (V 08-20). */
  if(slicer3dLayer===null)slicer3dLayer=slicerLayerN||slicerOut.layers;
  let n=slicerLayerN||slicerOut.layers;
  if(n>=slicerOut.layers)n=Math.max(1,Math.round(slicerOut.layers/2));
  slicerShowLayer(n);
}
/* Supportai atsiranda patys, tad kortelei lieka tik pasakyti, kas gavosi -
   jokiu nustatymu neatsiranda (V 08-12). */
/* Vienoje eiluteje (V 09-08): ilgesnis sakinys lauzdavosi i dvi, o kortele ir taip
   auga zemyn labiau uz kaireje esancia perziura. */
const SUP_IDLE='Supports and a raft are added where the part hangs.';
const SUP_OFF=()=>slicerRaftasIsjungtas()
  ?'Supports off - the part is printed as it is, with no raft.'
  :'Supports off - a raft rings the base of the part.';
function slicerRaftasIsjungtas(){return slicerPasirinkta('slicerRaft','')==='0';}
function slicerSupportFacts(s){
  const a=$('slicerSupports'), b=$('slicerIslands');
  if(!a||!b)return;
  b.textContent='';
  if(s===null){a.textContent=slicerBeAtramu()?SUP_OFF()
                 :slicerModulisSenas()?SUP_SENAS:SUP_IDLE;return;}   // dar nepjaustyta
  /* Modulis be supportu (senas, is narsykles keso). Tyleti negalima: zmogus
     matytu „pridedami patys" ir manytu, kad jie yra (auditor find, 08-13). */
  if(!s){a.textContent='This page is running an older slicer module, so NO supports were added. Reload with Ctrl+F5 and slice again.';return;}
  /* #116: „atramu nereikia" galima sakyti TIK tada, kai niekas nekabo. Jei
     modulis atsiuntė ispejima, jis jau zino, kad kabo - tada si eilute neturi
     tvirtinti, kad viskas gerai. */
  a.textContent=s.tipas==='no'?SUP_OFF()
    :s.pillars
    ?'Supports: '+s.pillars+(s.pillars===1?' pillar':' pillars')
      +(s.onModel?' ('+s.onModel+' standing on the part itself)':'')
      +(s.raft?' · raft on':'')
      +(s.pakelta?' · part lifted so they would fit':'')
    :s.perspejimas
      ?'No supports were built.'
      :'No supports needed - nothing on this part hangs in the air.'+(s.raft?' · raft on':'');
  /* Supportai patys pasitikrina: suslicinus SU jais dar kartą ieškoma kabanciu
     vietu. Jei atsirado nauju - tai MUSU pacio klaida, ir apie ja butina
     pasakyti, o ne tyliai issaugoti (V 08-13). */
  /* #116: modulio ispejimas eina PIRMAS - jei kazkas spausdintusi ore be
     atramos, tai svarbiausias dalykas kortelėje. Pakelimo atveju ta pati eilute
     yra ne pavojus, o paaiskinimas, kodel spaudinys pailgo. */
  b.textContent=s.perspejimas
    ?(s.pakelta?'':'⚠ ')+s.perspejimas
    :s.hanging
      ?'⚠ '+s.hanging+' support'+(s.hanging===1?'':'s')+' would print hanging in the air - do not save this, tell the maintainer.'
      :s.islands
        ?s.islands+(s.islands===1?' spot starts':' spots start')+' in mid-air (the lowest at layer '
          +s.firstIsland+') - all held by supports.'
        :'';
  b.style.color=(s.hanging||(s.perspejimas&&!s.pakelta))?'#e8a020':'';
}
/* Sluoksnio valdikliai gimsta ir dingsta kartu: slankiklis, kaukes mygtukas ir
   pati kauke. Anksciau trys vietos slepe tik slankikli. */
/* `paliktiAtramas` - tik siuntimo keliui. Slepiant valdiklius atramos is scenos
   ISIMAMOS, ir tai teisinga visur, kur rezultato nebeliko: naujas STL, „Discard",
   isejimas is slicerio. Bet siunciant rezultatas NIEKUR nedingsta, tad ju isemimas
   nieko neduoda - tik atima is zmogaus ta, ka jis ka tik pasidare (V 09-08).
   Ka jis matydavo iki 09-08: paspaudus „Save", visa siuntimo ir ispakavimo laika
   (~40 s prie 800 sluoksniu) - detale BE ATRAMU ir KABANCIA ORE, nes `slicerGeomView`
   piesia ja pakelta per atramu auksti (ta pati yda aprasyta auksciau, prie
   `slicerKelk`). Ir butent tuo metu patikrinti nieko negali.
   ⚠️ Ko si veliavele NEISPRENDZIA, ir tai zinoma:
     * jei pries „Save" zmogus buvo uzsukes i SLUOKSNIU ar kaukes vaizda, atramu
       scenoje jau nebera - jas isima `slicerBuildView`, ir tai atskiras kelias;
     * uodegoje, po ispakavimo, drobe vis tiek buna tuscia ~6-10 s: atramos
       nuimamos, paskui `dashPreviewPlaceholder`, iki 6 s laukiama `uiBusy`, tada
       `loadFiles` ir tik po to `pickModel`. Pataisa uzdengia ILGAJA dali, ne visa. */
/* `tyliai` (V 09-10): grazina valdiklius, BET vaizdo neperpiesia. Reikalinga
   atsaukus siuntima - siunciant ant drobes nieko neuzdedama (eiga eina i korteles
   eilute ir i snacka), tad piesinys tebestovi toks, koks buvo. `slicerSetView` cia
   tik nuvestu kamera i pradine padeti ir sunaikintu zmogaus pasukta ir priartinta
   vaizda - o jo niekas neprase keisti. */
function slicerLayerUI(on,paliktiAtramas,tyliai){
  /* Rodyti slankikli ant svetimo vaizdo nera prasmes: jis valdo MUSU rezultata. */
  if(on&&!slicerIsOpen())return;
  const L=$('gl3dLayer'); if(L)L.style.display=on?'flex':'none';
  ['gl3dV3','gl3dV2'].forEach(id=>{const b=$(id); if(b)b.style.display=on?'':'none';});
  /* Piesinys ir aktyvi puse perskaiciuojami CIA PAT: valdikliai pasirodo anksciau,
     nei ivyksta pirmas vaizdo perjungimas, ir be sitos eilutes mygtukai mirktelėdavo
     tusti (ismatuota stende 08-22). */
  if(on)slicerViewButtons();
  /* Sluoksnio NUMERIS cia NEBENULINAMAS: valdikliai dingsta ir grizta kaskart
     perjungiant akordeona, o zmogaus vieta sluoksniuose priklauso REZULTATUI -
     ji nulinama tik ten, kur rezultatas keiciasi (`slicerReset`, „Discard"). */
  /* Siunciant (`paliktiAtramas`) NIEKO nesugriaunam: kauke tik pasislepia, o jos drobe,
     sluoksnio numeris, atramos ir `slicerView` lieka tokie patys. Taip „Cancel" grazina
     zmogu tiksliai i ta vieta, is kurios jis isejo, ir grazina ja NIEKO nepiesdamas.
     Visais kitais atvejais (akordeonas, „Discard", pabaigtas siuntimas) rezultatas is
     tikruju paliekamas - tada valom viska (V 09-10). */
  if(!on){
    if(paliktiAtramas){const mb=$('slicerMask'); if(mb)mb.style.display='none';}
    else{slicerMaskSet(false); slicerView=0;
         if(window.gl3dSupports)gl3dSupports(null);}
  }
  else if(tyliai){
    slicerViewChrome();
    if(slicerView===2&&slicerMaskOn){const mb=$('slicerMask'); if(mb)mb.style.display='flex';}
  }
  else slicerSetView(slicerView);
}
/* Kurioje 3D poros pusėje zmogus buvo paskutini karta. Be sios atminties
   grizimas is 2D visada mestu i „su atramomis“, nors zmogus zurejo be ju. */
let slicer3dSub=0;
/* Abieju mygtuku isvaizda vienoje vietoje: kuris piesinys, kuris aktyvus, koks
   uzrasas. Kvieciama is `slicerSetView` ir verciant UV puse. */
function slicerViewButtons(){
  const uv=slicerUvOn(), flat=slicerView===2;
  if(!flat)slicer3dSub=slicerView;
  const b3=$('gl3dV3');
  if(b3){const s=flat?slicer3dSub:slicerView;
    b3.classList.remove('s0','s1'); b3.classList.add('s'+s);
    b3.classList.toggle('act',!flat);
    b3.title=(flat?'Back to 3D - ':'3D - ')+
      (s===0?'the model with its supports. Click for the model alone.'
            :'the model alone. Click to bring the supports back.');}
  const b2=$('gl3dV2');
  if(b2){b2.classList.remove('f0','f1'); b2.classList.add(uv?'f1':'f0');
    b2.classList.toggle('act',flat);
    b2.title=(flat?'':'Flat layer - ')+
      (uv?'as the screen lights it: the part and its supports in one colour. Click for the supports marked.'
         :'the true layer with its supports marked. Click to see it as the screen lights it.');}
}
const VIEW_TITLES=[
  '3D with supports - shapes, not pictures. Click for the printed layers.',
  'Printed layers - exactly what the printer builds. Click for one true layer.',
  'True layer - one picture, no smoothing. Click to go back to 3D.'];
/* Kas rodoma PLOKSCIAME vaizde. Atskira funkcija, nes kiekvienas 3D perpiesimas
   grazina visas grupes atgal (`gl3dMesh` -> `rodyk`), tad po jo si turi praeiti
   dar karta - kitaip padidinus langa valdikliai vel issibarstydavo per kauke
   (V 08-20). Plokscioje kaukeje prasminga tik: perjungti vaizda, slinkti
   sluoksnius. Sukimas, stumdymas, pagalba, narvas ir priartinimas - 3D reikalai. */
function slicerViewChrome(){
  const plokscia=!!window.slicerFlatView;
  /* Zyme pultui: rodomas PLOKSCIAS vaizdas. Pultas pagal ja atiduoda sluoksniu
     slankikliui beveik visa auksti - 3D valdikliu, kuriems tie tarpai buvo
     palikti, cia nebera (V 08-22). Zyme sako TIK „koks vaizdas rodomas", ne
     „kas valdo auksti" - senoji `stageFlat` reiske antra, ir butent del to
     abi puses raše ta pati stiliu. */
  {const st=$('previewStage'); if(st)st.classList.toggle('flatView',plokscia);}
  const cg=$('gl3dCage'); if(cg)cg.style.display=plokscia?'none':'';
  const zc=$('gl3dZoomCorner'); if(zc)zc.style.display=plokscia?'none':'flex';
  [['gl3dPad','grid'],['gl3dRot','grid'],['gl3dHelp','block']].forEach(([id,d])=>{
    const e=$(id); if(e)e.style.display=plokscia?'none':d;});
  slicerTopLeft();
}
window.slicerViewChrome=slicerViewChrome;
function slicerSetView(v){
  slicerView=((v%3)+3)%3;
  slicerViewButtons();
  slicerMaskSet(slicerView===2);
  /* Tikro sluoksnio vaizde priartinimas ir narvas nieko nedaro: tai plokscia
     kauke, pikselis prie pikselio, ir tokia ji turi likti (tam ji ir yra).
     Mygtukai slepiami, o ne uzrakinami - valdiklis, kuris nieko nekeicia, meluoja
     labiau uz nesancio mygtuko nebuvima (V 08-19). */
  window.slicerFlatView=(slicerView===2);
  slicerViewChrome();
  if(slicerView!==2)slicerBuildView();
  if(slicerOut)slicerShowLayer(slicerLayerN||slicerOut.layers);
}

/* Slankiklis valdo AUKSTI, ne rodo atskira pjuvi: tas pats pieseejas, kuris
   piesia spausdinimo progresa, tik frakcija ateina is slankiklio, o ne is
   printerio. Vienas algoritmas visur (V 08-12). */
/* Tinklelis sulipdomas VIENA karta (visas daiktas), o slankiklis tik judina
   pjovimo plokstuma. Anksciau iki 100 % piese vienas pieseejas, o ties 100 %
   perjungdavo i kita - vaizdas soktelėdavo (V 08-12). */
/* Trys vaizdai to paties rezultato, ir slankiklis veikia visuose:
   0 - tikra geometrija: modelis ir supportai kaip daiktai, ne kaip nuotrauku
       krūva. Cia matosi, kokios formos supportas ir kur jis liečia detale.
   1 - suslicinti sluoksniai: ka spausdintuvas TIKRAI padarys, su visais
       laipteliais.
   2 - viena tikra kauke: vieno sluoksnio nuotrauka be jokio glotninimo.
   (V 08-13: „matom 3D su suportais, 2d slicinta ir 3d slicinta".) */
/* Kelios STL dalys - vienas tinklas. `geometrija()` atiduoda atramas ir rafta
   atskirai, o vaizdui jie yra tas pats „ne detale". */
const slicerJoin=(bufs)=>{
  const parts=[];
  for(const b of bufs){
    if(!b||b.length<=84)continue;              // tuscias STL: vien antraste
    const r=slicerMod.parseSTL(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));
    const pos=r&&(r.positions||r);
    if(pos&&pos.length)parts.push(pos);
  }
  if(!parts.length)return null;
  if(parts.length===1)return parts[0];
  let n=0;parts.forEach(a=>n+=a.length);
  const out=new Float32Array(n);
  let o=0;parts.forEach(a=>{out.set(a,o);o+=a.length;});
  return out;
};
/*
 * Kiek variklis PAKELE modeli virs pado. Nulis - kai nekele.
 *
 * Reiksme imama is paties rezultato (`wasm.z.modelis[0]`), o ne is konstantos:
 * pakelimo dydis gyvena variklyje (`bridge.cpp` PAKELIMAS_MM), ir antra jo
 * kopija pulte issiskirtu tyliai - vaizdas nuslinktu, o niekas nezinotu kodel.
 */
const slicerPakelimas=()=>{
  const w=slicerOut&&slicerOut.wasm;
  return (w&&w.pakelta&&w.z&&w.z.modelis&&w.z.modelis[0])||0;
};
const slicerKelk=(pos,dz)=>{
  if(!dz)return pos;
  const o=new Float32Array(pos);
  for(let i=2;i<o.length;i+=3)o[i]+=dz;
  return o;
};

const slicerGeomView=(home)=>{
  if(!slicerRaw||!slicerTr||!slicerMod)return false;
  if(!slicerMod.geometrija&&!slicerMod.supportMesh)return false;
  const placed=slicerMod.place(slicerRaw,slicerTr);
  /*
   * ⚠️ Pakeltame rezime modelis vaizde turi buti PAKELTAS.
   *
   * Atramos ir padas ateina is variklio jo koordinatemis, o `placed` yra musu
   * kopija, gulinti ant ploksces. Kol pakelimo nebuvo, abi sutapo (zr. komentara
   * zemiau), bet ijungus „lifted" jos issiskiria per 5 mm: vaizde matosi ilgos
   * atramos, tarpas po detale - ir pati detale, gulinti pade. V pastebejo
   * 09-03: „supportai gerai, kaip pakeltam objektui, o pats objektas nepakeltas".
   * Faile viskas buvo teisinga (ismatuota: modelis z 5..11, atramos 0..10,3) -
   * klaida buvo tik piesinyje, bet zmogus sprendzia pagal ji.
   */
  const kelk=slicerPakelimas();
  if(window.gl3dMesh)gl3dMesh(slicerMod.toSceneMesh(slicerKelk(placed,kelk)),false);
  /* Pjuvio aukstis - PER SAVO lauka, ne per bendra `slicesCache`: i ji rasant
     kito modelio perziura likdavo su musu aukščiu ir suplokstedavo (V 08-20). */
  {const H=slicerModelH(); window.gl3dClipHeight=H||null;}
  const s=slicerOut&&slicerOut.supports;
  if(slicerMod.geometrija&&slicerOut){
    /* WASM variklis atramu saraso nebeduoda - jos ateina kaip tikra geometrija
       (STL), tomis paciomis koordinatemis, kaip `place()` rezultatas. Tad
       vaizdas rodo ne musu spejima apie atramas, o tas pacias atramas, kurios
       ir isspausdinamos. */
    const mine=slicerOut;                      // per ta laika gali buti supjaustyta is naujo
    slicerMod.geometrija().then(g=>{
      if(slicerOut!==mine||!window.gl3dSupports)return;
      const pos=g?slicerJoin([g.supports,g.pad]):null;
      gl3dSupports(pos?slicerMod.toSceneMesh(pos):null);
      if(home&&window.gl3dFrameAll)gl3dFrameAll();
    }).catch(()=>{});
  }else if(window.gl3dSupports)
    gl3dSupports(s&&s.list&&s.list.length&&slicerMod.supportMesh
      ?slicerMod.toSceneMesh(slicerMod.supportMesh(s.list,s.braceList)):null);
  /* Ka tik suslicinta - vaizdas pastatomas taip, kad DAIKTAS SU SUPPORTAIS
     tilptu visas. Anksciau kamera likdavo ten, kur buvo, ir modelis atsirasdavo
     kazkur lango apacioje (V 08-13). Perjungiant rezimus kameros neliecia -
     zmogus ka tik pats prisitaike zvilgsni. */
  if(home&&window.gl3dFrameAll)gl3dFrameAll();
  return gl3dUp();
};
const slicerBuildView=(home)=>{
  if(!slicerOut)return false;
  /* Uzdarytas blokas vaizdo nebeima: pjaustymas galejo baigtis jau tada, kai zmogus
     ziuri SD modeli (V 08-20). Rezultatas lieka atmintyje, o nupiesim ji, kai grizta. */
  if(!slicerIsOpen())return false;
  /* Ta pati priezastis, kaip slicerRender: si funkcija perima perziuros kortele ir
     perrasoma globalu `slicesCache`, tad spausdinant ji ismestu gyva sluoksniu
     srauta ir jis butu traukiamas is naujo (auditas 08-17). */
  if(slicerPrinting())return false;
  if(slicerView===0){slicerOwns(true);
    if(window.key3dReset)key3dReset();
    return slicerGeomView(home);}
  if(window.gl3dSupports)gl3dSupports(null);
  if(!slicerOut.preview)return false;
  const p=slicerOut.preview;
  slicesCache={name:'‹slicer›:'+(slicerFileName||'?')+':'+slicerOut.layers+':'+p.modelH.toFixed(2),mode:'current',slices:p.slices,
               gw:p.gw,gh:p.gh,modelH:p.modelH,layers:slicerOut.layers};
  /* Naujas pjaustymas privalo persipiesti nuo nulio, nesvarbu, ka kesas
     mano: vien vardo uzteko, kad antras modelis pakliutu ant pirmojo
     geometrijos ir atrodytu istemptas (V 08-12). */
  if(window.key3dReset)key3dReset();
  lastPrevFrac=-1;
  slicerOwns(true);
  drawIso($('printPreviewCanvas'),1);   // visas daiktas + GPU
  return gl3dUp();
};
/* Modelio auksčio VIENAS saltinis: perziura, o jos nesant - sluoksniu skaicius.
   Ta pati reiksme turi guleti ir `slicesCache.modelH`, nes is jos `gl3dClip`
   dali paverčia milimetrais. */
const slicerModelH=()=>{
  if(!slicerOut)return 0;
  const pv=slicerOut.preview;
  return (pv&&pv.modelH)||slicerOut.layers*0.05;
};
const slicerShowLayer=n=>{
  if(!slicerOut)return;
  if(slicerPrinting())return;   // ta pati priezastis, kaip slicerRender
  slicerLayerN=n;
  /* `gl3dClip` laukia DALIES (0..1), ne milimetru: viduje ji dauginama is
     modelio auksčio. Cia keliavo milimetrai, tad plokstuma nuskrisdavo virs
     modelio ir slankiklis atrodydavo nieko nedarantis (V 08-19). */
  const H=slicerModelH();
  if(gl3dUp())gl3dClip(n>=slicerOut.layers||!H?null:Math.max(0,Math.min(1,n*0.05/H)));
  /* Pjuvio dangtis - to paties sluoksnio PNG (GL-ondemand). Iki virsaus pjuvio nera,
     tad ir dangcio nereikia; `gl3dClip(null)` ji nuima pats. */
  /* Kaukes rodinyje 3D nematyti - PNG nedekoduojam; grizus perpies `slicerSetView`. */
  if(window.gl3dSliceCap&&!slicerMaskOn&&n<slicerOut.layers&&H){
    const f=slicerOut.files&&slicerOut.files[n-1];
    gl3dSliceCap(f&&f.data?f.data:null);
  }
  if(slicerMaskOn)slicerMaskDraw(n);
  /* Sluoksnio numeris PRIE paties slankiklio - taip daro visi slicer'iai. */
  {const N=$('gl3dLayerNo'); if(N)N.textContent=n+' / '+slicerOut.layers;}
  {const R=$('gl3dLayerRange'); if(R&&Number(R.value)!==n)R.value=n;}
};

/* Pjaustymas trunka minutemis, o iki 08-17 is jo nebuvo isejimo: mygtukai
   uzrakinti, ir apsigalvojus liko tik perkrauti puslapi (V klausimas).
   ⚠️ Zenklas eigos funkcijoje (ismesta klaida) cia nebeveiktu: variklis ilgus
   tarpsnius - paskutini praejima ir .sl1 surinkima - dirba visai be eigos
   kvietimu, tad „Stopping…" likdavo kabeti iki darbo pabaigos (V 08-20). Todel
   stabdoma gija, ne ciklas. */
/* „Stop" GRIZO (SL-abort, 1.1). Trumpa istorija, kad nebutu apsukta atgal:
   iki 08-22 jis buvo ir MELAVO - paspaudus pultas tik nustodavo laukti atsakymo,
   o darbas fone likdavo suktis, ir kitas „Slice" atsistodavo to paties darbininko
   EILEN (juosta stovedavo ties nuliu, kol senasis baigsis - kaip pakibimas).
   Todel jis buvo isimtas, o mygtukas liko uzrakintas su suktuku.
   Dabar modulis atiduoda `abort()`, kuris uzmusa pacias gijas ir pasidaro naujas,
   tad fone nebelieka nieko - ir „Stop" vel gali buti rodomas, jau nemeluojantis.
   Senam moduliui (be `abort`) viskas lieka kaip buvo: `slicerModulisMokaAbort`. */
$('slicerGo').addEventListener('click',async()=>{
  if(sliceRunning){
    /* Tas pats mygtukas, kuris pradejo, ir sustabdo: kito ieskoti nereikia, o
       eilute lieka dvieju mygtuku plocio. Su senu moduliu cia neatsirandam -
       mygtukas tada uzrakintas. */
    if(!slicerModulisMokaAbort())return;
    slicerMod.abort();
    /* Numeri keiciam CIA: nutraukto darbo uodega (eigos zinute, kuri jau buvo
       kelyje) neturi liesti nei vaizdo, nei mygtuku. Del to `finally` iseis
       anksti, tad spalva ir uzraktus nuimam patys - 08-21 butent to ir pritruko
       (mygtukas likdavo raudonas su uzrasu „Slice"). */
    sliceRun++;
    sliceRunning=false;
    slicerBusyNow=false;
    if(typeof syncActionLocks==='function')syncActionLocks();
    slicerOverlayOff(); slicerWorkUI(false);
    {const go=$('slicerGo');
     btnBusy(go,false);
     go.textContent='Slice'; go.disabled=false; go.classList.remove('danger');}
    slicerButtons(true);
    if(window.slicerResRowSync)window.slicerResRowSync();
    /* Snacko cia nebera (V 08-21): ta pati zinia jau stovi korteleje, o mygtukas
       grizes i „Slice" - trecias pranesimas apie ta pati tik uzstoja vaizda. */
    slicerRender();          // vaizde vel modelis, ne eigos uzrasas
    /* Uzrasas - PO perpiesimo: `slicerRender` per `slicerInvalidate` uzrasytu
       „Settings changed - slice again to save.", ir sustabdymas atrodytu kaip
       nustatymu pakeitimas (auditas 08-17). */
    $('slicerProg').textContent='Slicing stopped. Nothing was changed.';
    return;}
  if(!slicerRaw||!slicerMod)return;
  if(slicerBusyStop())return;
  /* Dydzio sarga PRIES darba: kitaip vienintelis atsakymas butu „Aborted()"
     po kelių minuciu, ir dar su mirusiu moduliu (po jo reikia perkrauti
     puslapi). Zr. `slicerPerDidelis`. */
  const perDidelis=slicerPerDidelis();
  if(perDidelis){msg(perDidelis,true);return;}
  /* Pjaustant sienelės nebesirenkam: juosta uzrakinama, o kryzelis ir uzblokuota
     pelė ant vaizdo liktu kaboti be jokio irankio (SL-face). */
  slicerFaceOff();
  const placed=slicerMod.place(slicerRaw,slicerTr);
  const f=slicerMod.fitCheck(slicerMod.bounds(placed).size);
  if(!f.fits){msg('It does not fit yet - turn or scale it first.',true);return;}
  const go=$('slicerGo'), prog=$('slicerProg');
  const myRun=++sliceRun;
  sliceRunning=true;
  /* Eilute lieka issiskleidusi visa pjaustyma, nors `slicerProg` tuscias -
     kitaip ji issitiestu tik pabaigoje ir pastumtu viska zemiau butent tada,
     kai zmogus ziuri i rezultata. Kviesti PO `sliceRunning=true`: pries ji
     patikra dar mato `false` (pirmas bandymas 09-03 tuo ir sukluppo). */
  if(window.slicerResRowSync)window.slicerResRowSync();
  /* Modulis moka nutraukti -> raudonas „Stop", kaip spausdinimo „Stop" (V 08-21:
     tas pats zodis ir ta pati prasme, tad ir spalva ta pati), ir jis vienintelis
     gyvas mygtukas. Nemoka -> lieka „Slice", uzrakintas ir su suktuku (`btnBusy`
     - ta pati idioma, kaip „Start" laukiant perziuros). */
  const galiStoti=slicerModulisMokaAbort();
  if(galiStoti){go.textContent='Stop'; go.disabled=false; go.classList.add('danger');}
  else btnBusy(go,true);
  /* Ir visas pultas uzsirakina, kaip per printerio darba: uzraktai skaito `uiBusy`,
     tad uztenka pakelti zyme ir paprasyti ju persiskaiciuoti dabar pat - apklausa
     tai padarytu tik po dvieju sekundziu (V 08-22). */
  slicerBusyNow=true;
  if(typeof syncActionLocks==='function')syncActionLocks();
  slicerButtons(false);
  slicerWorkUI(true);
  /* Laikrodis gyvena UZ `try`, nes ji sustabdo `finally`. */
  let tiksi=null;
  try{
    prog.textContent='';
    slicerPaint('Slicing\u2026',0);
    const t0=performance.now();
    /* Laikrodis. Variklis apie ilgiausia etapa nepranesa nieko (ismatuota:
       9,9 s tylos 700 tukst. trikampiu modeliui), tad be sito juostele stovi ir
       atrodo mirusi. Tiksi PATS, is paskutinio zinomo teksto - o teksta atnaujina
       eigos kvietimai. */
    let paskutinis={ka:'Looking for overhangs',dalis:0};
    const laikas=()=>{const s=Math.round((performance.now()-t0)/1000);
      return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
    const piesk=()=>slicerPaint(paskutinis.ka+' \u00b7 '+laikas()
      +(paskutinis.eilute?'\n'+paskutinis.eilute:''),paskutinis.dalis);
    piesk();
    tiksi=setInterval(()=>{ if(sliceRun===myRun)piesk(); },500);
    /* Du praejimai, viena juosta: pirma ieskoma, kur daiktas kabo (pirmas
       trecdalis), tada piesiami sluoksniai. Kitaip juosta nueitu iki galo ir
       pradetu is naujo - atrodytu, kad kazkas uzstrigo. */
    const supType=(document.querySelector('input[name=slicerSupType]:checked')||{}).value||'regular';
    const pad=slicerParamai();
    /* Variklis gali pjauti ta pati modeli kelis kartus: kai atramoms nera vietos -
       pakelia detale, kai atramos islenda uz ploksces - sumazina (ir tada vel gali
       pakelti). Juosta kaskart grizta atgal, ir be paaiskinimo tai atrodo kaip
       strigimas (V 09-17: telefone „varė kokius 4 kartus"). Ratai atpazistami is
       variklio etapo pavadinimo; pirmas ratas nevardijamas. */
    const RATO_PRIEZASTIS={
      'atramoms nera vietos - keliam detale':'raising the part for supports',
      'per didelis - pjaunam is naujo':'scaled down to fit the plate'};
    let ratas=1, ratoPriezastis='';
    const r=await slicerMod.slice(placed,{antialias:$('slicerAA').checked,
      supportType:supType,name:(slicerFileName||'print').replace(/\.stl$/i,''),
      pakelta:pad.pakelta,autoPakelti:pad.autoPakelti,parametrai:pad.parametrai,
      nemazinti:slicerSizeMode()==='keep'},
      (done,total,phase,etapas)=>{
        if(RATO_PRIEZASTIS[etapas]){ratas++;ratoPriezastis=RATO_PRIEZASTIS[etapas];}
        /* `btnBusy` turi 60 s isleidimo voztuva (kad negyva uzklausa nepaliktu
           mygtuko amzinai suktis). Didelis modelis pjaustomas ilgiau, tad zyme
           gali nukristi vidury darbo - uzdedam atgal. Su „Stop" suktuko nera ir
           buti negali: mygtukas turi likti paspaudziamas. */
        if(!galiStoti&&!go.classList.contains('btnBusy'))btnBusy(go,true);
        const f=phase==='scan'?done/total*0.3
               :phase==='draw'?0.3+done/total*0.7
               :done/total;                      // senas modulis - viena faze
        const pct=Math.round(f*100);
        const what=phase==='scan'?'Looking for overhangs':'Slicing';
        /* Sluoksniu skaiciaus NERODOM, kol ju dar nera: WASM variklis eiga duoda
           savo dirbtine 0..1000 skale, tad „300 / 1000 layers" buvo procentai su
           sluoksniu kauke, o pabaigoje skaicius virsdavo 316 (V 08-20). */
        const tikri=total&&total!==1000;
        /* VIENA vieta, ir ta vieta - vaizdas. Ta pati eilute stovejo ir korteleje,
           ir ant drobes; SD ikelimo atveju sis dubliavimas jau isnaikintas, tad ir
           cia elgiames vienodai (V 08-17). Sluoksniu skaicius keliauja kartu su
           uzrasu - be jo vaizde nebesimatytu, kiek ju is viso.
           Skaiciai - ANTROJE eiluteje (`\n`), kaip visur kitur pulte: vienoje
           eiluteje „Looking for overhangs 28% (161 / 173 layers)" issitempdavo per
           visa drobe ir `fitFont` dar sumazindavo srifta, kad tilptu (V 08-17). */
        prog.textContent='';
        /* Ne piesiam tiesiogiai: atiduodam laikrodziui, kad procentas ir laikas
           visada eitu kartu ir viena neistrintu kito. */
        const eilute=[tikri?(done+' / '+total+' layers'):'',
                      ratas>1?('Pass '+ratas+' - '+ratoPriezastis):''].filter(Boolean).join(' · ');
        paskutinis={ka:what+' '+pct+'%', dalis:f, eilute:eilute};
        piesk();
      });
    /* Ir dar viena patikra: sustabdytas darbas gali sugrizti su gatavu rezultatu,
       o jo niekas nebelaukia - net „stop" zenklas jau nuvalytas (V 08-20). */
    if(sliceRun!==myRun)return;
    /* Dervos ivertis - PRINTERIO matematika, ne mano: koeficientas ir priedas
       imami is jo nustatymu, tad rodomas skaicius yra tas, kuri jis ir duos. */
    const c=connectConfig||{};
    const ml=(r.rawMl*(Number(c.resinCalFactor)||1)+(Number(c.resinFixedMl)||0));
    /* Nesaugom is karto: pirma parodom, ka gavom. Issaugojimas - atskiras
       sprendimas, kai sluoksniai atrodo teisingai (V 08-12). */
    if(!r.files){slicerOut=null;
      prog.textContent='The slicer module is out of date - reload the page (Ctrl+F5).';
      return;}
    slicerOut=r; slicerOut.ml=ml;
    slicerSupportFacts(r.supports);
    /* FIT-real (modulis nuo 3.4): tilpimas sprendziamas PO atramu, ir jei tikras
       pedsakas islindo uz plokstes, variklis pats perpjove sumazinta. Pultui lieka
       du dalykai. Pirma - PASAKYTI: tylus mazinimas yra tas pats, del ko zmogus
       anksciau pykdavo („sumazino, o nepasake kodel"). Antra - PASITRAUKTI mastelis,
       nes kitaip slankiklis rodytu 100 %, o faile gultu 96 %: valdiklis meluotu, ir
       kitas jo bakstelejimas modeli issprogdintu atgal uz plokstes. */
    let mazNote='';
    /* SL-keep: su Size keep modulis nemazina, o grazina `uzKrasto` - ta pati
       pranesimo forma, tik mastelis lieka 1. Toliau abu keliai eina kartu: kortele
       ispeja, o issaugojus - snackbaras (`done.sumazinta`). */
    if(r.uzKrasto&&!r.sumazinta)r.sumazinta=r.uzKrasto;
    if(r.sumazinta&&r.sumazinta.mastelis>0&&r.sumazinta.mastelis<=1){
      slicerTr.scale*=r.sumazinta.mastelis;
      /* Ne `\n`: eilute gyvena `<span class='hint'>` be `white-space: pre-line`,
         tad naujos eilutes nesimatytu ir frazes sulipty (auditas, 09-12). */
      mazNote=' \u00b7 '+r.sumazinta.tekstas;
      /* Pastatymo verdiktas („spausdinsis 23 % didesnis nei Fast fit") kalba apie
         dydi, kurio faile jau nebera - variklis ka tik sumazino. Nuimam, kaip ir
         prie kiekvieno kito transformacijos pakeitimo. Su keep (`uzKrasto`) dydis
         nepasikeite, tad verdiktas lieka teisingas. */
      if(r.sumazinta.mastelis<1)slicerPlaceNote(null,null);
      /* Kai NET ir po sumazinimo netelpa, spaudinys bus nupjautas ties krastu -
         tai ne smulkmena, o sugadintas failas. `#slicerProg` tokiam pranesimui
         netinka: pirmas „Save" ta eilute perrašo, ir vienintelis ispejimas dingsta.
         Todel einam tuo paciu kanalu, kaip #116 ispejimas - `#slicerIslands`.
         ⚠ IR ZENKLAS, IR SPALVA kaip visu kitu to elemento pranesimu: rimciausia
         eilute korteleje neturi atrodyti kaip eilinis paaiskinimas.
         SVARBU: ne perrašom, o PRIKABINAM. Ten jau gali stoveti #116 ispejimas
         („spausdintusi ore"), ir vienas pavojus neturi uzrasyti kito - zmogus
         pamatytu viena is dvieju ir nezinotu, kad buvo du (auditas, 09-12). */
      if(r.sumazinta.telpa===false){
        const isl=$('slicerIslands');
        if(isl){
          const senas=(isl.textContent||'').trim();
          isl.textContent=(senas?senas+' \u00b7 ':'')+'\u26a0 '+r.sumazinta.tekstas;
          isl.style.color='#e8a020';
        }
      }
      /* Ribos perskaiciuojamos is naujo mastelio, o ne imamos senos: `slicerScaleUI`
         is ju skaiciuoja ir slankiklio galus, ir aukscio laukeli. Matmenu eilute
         irgi: kitaip po failo vardu likdavo dydis PRIES sumazinima, ir zmogus,
         kuriam dydis svarbus, spausdindavo mazesne detale, nei mato (V 09-12). */
      if(slicerRaw&&slicerMod&&slicerMod.place&&slicerMod.bounds){
        slicerLastBounds=slicerMod.bounds(slicerMod.place(slicerRaw,slicerTr));
        slicerScaleUI(slicerLastBounds);
        slicerDimsLine(slicerLastBounds);
      }
    }
    prog.textContent='Sliced in '+((performance.now()-t0)/1000).toFixed(1)+' s \u00b7 '
      +r.layers+' layers \u00b7 ~'+ml.toFixed(1)+' ml'+mazNote;
    slicerLayerN=r.layers;                          // pradzioj - visas daiktas
    show('printPreviewBarFill',false);
    {const R=$('gl3dLayerRange');
     if(R){R.min=1;R.max=r.layers;R.value=r.layers;}
     slicerLayerUI(true);}
    slicerBuildView(true);        // ka tik suslicinta -> parodyti visa
    $('slicerName').disabled=false;
    /* Uzraktai nusiimami CIA - kai darbas tikrai baigtas, o ne `finally` bloke.
       Tvarka svarbi: zemiau atrakinam „Save“, o po jo eina `slicerStep()`, kuris
       darbo metu ta pati mygtuka VeL uzrakina. Palikus zyme pakelta, ka tik
       atrakintas mygtukas tuoj pat uzsirakindavo, ir „Send to printer“ likdavo
       pilkas iki kito veiksmo (V rado 08-22). `finally` zyme nusiima dar karta -
       ji ten lieka kaip saugiklis klaidos keliui. */
    slicerBusyNow=false;
    if(typeof syncActionLocks==='function')syncActionLocks();
    /* Tas pats modelis du kartus nepjaunamas: mygtukas atsirakina tik kai
       kas nors pasikeicia arba ikeliamas naujas failas (V 08-12). */
    $('slicerGo').disabled=true;
    /* Vienintelis dalykas, kuri dar reikia irasyti, - tad kursorius ten. */
    $('slicerName').focus();
    $('slicerSave').disabled=false;
    $('slicerDiscardLink').style.visibility='visible';
    slicerStep();
    slicerShowLayer(slicerLayerN);
  }catch(e){
    /* Nutraukimas nera klaida. Modulis `abort()` metu atmeta laukianti pazada su
       zyme `nutraukta` - kitaip `await slice()` niekada nebegristu ir pultas
       liktu uzrakintas, bet kelias cia yra tas pats, kaip tikrai klaidai. Todel
       nei raudono snako, nei „kazkas nutiko": zinute apie sustojima jau parasyta
       stabdymo sakoje virsuje, ir ji perrasyti butu meluoti antra karta.
       `sliceRun` tikrinam irgi: taip atpazintume ir nutraukima, kuris ateitu be
       zymes (senas modulis, kito kelio klaida). */
    if(e&&(e.nutraukta||sliceRun!==myRun))return;
    prog.textContent=e.message;
    msg(e.message,true);
  }finally{
    clearInterval(tiksi);
    /* Sustabdyto (arba pakeisto nauju) pjaustymo uodega neturi liesti nieko, ir
       VELIAVOS taip pat: pultas jau grizes i darbine busena, o gal jau pjausto
       kita - nuleidus `sliceRunning` cia, dirbantis naujas pjaustymas atrodytu
       nedirbantis ir jo „Stop“ paleistu dar viena (3.8.1). Amziams pakelta ji
       nelieka: numeri keicia tik „Stop“, kuris ja nuleidzia pats, ir naujas
       pjaustymas, kuriam ji ir priklauso. */
    if(sliceRun!==myRun)return;
    sliceRunning=false;
    if(window.slicerResRowSync)window.slicerResRowSync();
    slicerOverlayOff();
    slicerWorkUI(false);
    btnBusy(go,false);
    slicerBusyNow=false;
    if(typeof syncActionLocks==='function')syncActionLocks();
    go.textContent='Slice'; go.classList.remove('danger');
    /* Mygtukas atrakinamas VISADA, ir tai ne aplaidumas: virsuje (po sekmingo
       pjaustymo) jis uzrakinamas, bet atrakinti ji paskui butu nebe kam -
       `slicerInvalidate` (pasukus, pakeitus masteli) prie sio mygtuko neprieina,
       tad likes uzrakintas jis uzrakintu ir pakeisto modelio pjaustyma. Ta pati
       eilute stovejo cia ir iki 08-17. */
    go.disabled=false;
    slicerButtons(true);
  }
});

$('slicerAA').addEventListener('change',()=>slicerInvalidate());
/* Pakeitus BET KURI parametra, ankstesnis rezultatas nebegalioja - kitaip „Save"
   issaugotu tai, ko ekrane jau nebera, o zmogus i printeri issiustu spaudini,
   supjaustyta su kitais nustatymais.
   Klausom VISO bloko, o ne kiekvieno jungiklio atskirai: iki 09-03 cia kabejo
   tik `slicerSupType`, ir penki nauji parametrai si sarga apejo - o pridejus
   septinta jungikli istorija kartotusi (V 09-03). */
{const pr=document.getElementById('slicerParams');
 if(pr)pr.addEventListener('change',e=>{
   /* FIT BY ir SIZE patys pjaustymo nekeicia, tad rezultato del ju neismetam. Bet
      jau ikeltam modeliui jie pritaikomi ISKART (V 09-15: perjungei max, supjaustei -
      ir nieko neistempe). Jei tai pakeicia pastatyma ar dydi, rezultata ismes pats
      `slicerRender`, kaip ir po bet kurio kito pastatymo pakeitimo. */
   if(e.target&&SLICER_NE_PJOVIMO.test(e.target.name||'')){
     slicerStep(); slicerPerjungtas(e.target.name); return;
   }
   slicerInvalidate();
   /* „no" uzrakina atramu jungiklius, o tai daro `slicerStep`; ir kortelės
      eilute „Supports..." turi pasakyti, kas bus, dar pries pjaustyma. */
   if(e.target&&e.target.name==='slicerSupType'){
     slicerRaftasPagalAtramas();
     slicerStep();
   }
   /* Eilute „Supports..." pasako, kas bus, dar pries pjaustyma - ir atramu, ir
      rafto pasirinkimas ja keicia. */
   if(e.target&&/^slicer(SupType|Raft)$/.test(e.target.name||'')
      &&!(typeof slicerOut!=='undefined'&&slicerOut))slicerSupportFacts(null);
 });}
/* Dydis PRIES `max`, kad grizus i `keep` modelis grizti i savo dydi, o ne liktu
   istemptas. Pamirstamas, kai dydi pakeicia pats zmogus ar ikeliamas kitas failas -
   tada „savo dydis" jau kitas. */
let slicerScalePriesMax=null;
function slicerPerjungtas(vardas){
  if(!slicerRaw||!slicerMod||sliceRunning)return;
  if(vardas==='slicerFitBy'){slicerFitNumatytas();return;}
  const pries=slicerTr.scale, max=slicerSizeMode()==='max';
  let t;
  if(max){
    slicerScalePriesMax=pries;
    t=slicerDydis(true);
  }else{
    if(slicerScalePriesMax!==null)slicerTr.scale=slicerScalePriesMax;
    slicerScalePriesMax=null;
    /* SL-keep (V 09-19): grizus i keep dydis lieka toks, koks buvo pries max, ir
       daugiau nekeiciamas. Jei jis netelpa, pjaustyti neleis „It does not fit yet". */
    const pct=Math.round(slicerTr.scale*1000)/10;
    t=Math.abs(slicerTr.scale-pries)<1e-9?'':'back to '+pct+'%.';
  }
  slicerSizeNote(max?'Size max':'Size keep',t);
  slicerNuimkNetelpa();
  slicerHome=true;
  slicerRender();
}
/* Uzdarymas VIENOJE vietoje: varnele, bakstelėjimas i vaizda ir modelio
   pasikeitimas visi grazina irankiu juosta - kitaip ji dingtu visam. */
/* Slicer'io vaizdas VISADA detalus, tad mygtukas rodo busena, o ne
   pasirinkima. Uzraktas budavo dedamas tik PO slicinimo, todel su ikeltu
   modeliu mygtukas vis dar persijungdavo ir gadindavo vaizda (V 08-12). */
const slicerDetLock=on=>{
  const b=$('gl3dDet'); if(!b)return;
  if(on){b.classList.add('on');b.disabled=true;
         b.title='Slicer preview is always detailed';}
  else{b.disabled=false;b.title='Detailed view';
       b.classList.toggle('on',VIEW_DETAIL);}
};
/* Apatineje juostoje trys grupes: sukimas (kaireje), irankiai (viduryje),
   detalumas+priartinimas (desineje). Scale eilutei reikia VISO plocio -
   kitaip patvirtinimo varnele uzlipa ant kaimynu (V 08-12). */
/* Ka slepia mastelio eilute. `gl3dRot` cia NEBERA (V 08-21): vartymas gyvena apacioje
   kaireje, o eilute - virsuje, tad jie nebesikerta ir slepti ji nebera del ko. */
const POP_ROW={gl3dTools:'flex',gl3dZoom:'flex',gl3dZoomCorner:'flex'};
const popRow=show=>Object.keys(POP_ROW).forEach(id=>{
  const e=$(id); if(e)e.style.display=show?POP_ROW[id]:'none';});
/* Vaizdo savininkas ir detalumo uzraktas keiciasi KARTU. Anksciau uzraktas
   buvo dedamas rankomis, ir is penkiu vietu, kur vaizdas pereina kitam,
   atrakinimas buvo tik vienoje - todel po spausdinimo ar uzdarius sliceri
   mygtukas likdavo uzrakintas (V 08-12). */
/* Ta pati veliavele ir ant `window`: 3D scena gyvena ATSKIRAME modulyje, o jai
   butina zinoti, kad tinklelis dabar ne is SD sluoksniu, o slicerio (V 08-17). */
/* Narvas sliceryje: pagal nutylejima isjungtas (cia svarbus daiktas, ne turis),
   bet mygtukas lieka - anksciau narvas buvo rodomas ir jokio budo ji nuimti
   nebuvo (V 08-19). Perziuros pasirinkima grazinam isejus, kad slicerio apsilan-
   kymas neperrasytu zmogaus nustatymo. */
/* O jei zmogus narva sliceryje PATS ijungia ar isjungia - tai jau jo pasirinkimas,
   ne musu numatytoji busena: iseinant nieko nebegrazinam, kitaip jungiklis atrodytu
   pats atsisukantis atgal (V 08-20). */
let slicerCageWas=null, slicerCageTouched=false;
{const b=$('gl3dCage');
 if(b)b.addEventListener('click',()=>{if(slicerOwnsPreview)slicerCageTouched=true;});}
const slicerCage=enter=>{
  if(!window.gl3dCage||!window.gl3dCageOn)return;
  if(enter){
    if(slicerCageWas!==null)return;
    slicerCageTouched=false;
    slicerCageWas=gl3dCageOn();
    if(slicerCageWas)gl3dCage(false);
  }else{
    if(slicerCageWas===null)return;
    if(!slicerCageTouched)gl3dCage(slicerCageWas);
    slicerCageWas=null; slicerCageTouched=false;
  }
  if(typeof syncCageBtn==='function')syncCageBtn();
};
const slicerOwns=v=>{slicerOwnsPreview=v; window.slicerOwnsPreview=v;
                     /* Drobe ne musu - paryskinta sienele liktu gulėti ant kito
                        modelio, o pele toje drobeje nebesisuktu (SL-face). */
                     if(!v&&window.slicerFaceOff)slicerFaceOff();
                     /* Isdidinimo mygtukas klausia TURINIO, o turinys ka tik pasikeite. */
                     if(window.setStageGrowUI)
                       setStageGrowUI(!(typeof statusData!=='undefined'&&statusData&&
                                        statusData.busy&&!(statusData.sdJob||'')));
                     if(!v)window.gl3dClipHeight=null;   // aukstis buvo musu, ne kito modelio
                     slicerBarUI(v);
                     slicerDetLock(v); slicerCage(v); slicerMarkUI(v); slicerBarMerge(v);
                     if(!v)slicerLayerUI(false);
                     slicerToolsFollow(v);
                     /* Antraste - kartu su perziura. Iki 09-15 ja rase tik `slicerRender`,
                        tad grizus is SD su SUPJAUSTYTU modeliu (kelias per `slicerBuildView`)
                        virs slicerio rezultato likdavo SD modelio vardas (printerio sesija). */
                     if(v){const pt=$('printPreviewTitle');
                           if(pt&&pt.textContent!=='Slicer preview')pt.textContent='Slicer preview';}};
/* Formos irankiu juosta priklauso TAM, KAS VALDO PERZIURA, ne vien tam, ar sliceryje
   yra modelis. Iki 09-15 ji buvo rodoma pastatant, o slepiama tik po issaugojimo -
   perjungus i SD ji likdavo ant SD modelio, ir paspaudus bet kuri jos mygtuka
   atsidarydavo slicerio vaizdas, nors atidarytas SD blokas (V 09-15, atkartojo
   printerio sesija). Grizus i sliceri ji grazinama, jei yra modelis ir irankiai nera
   uzrakinti (`slicerButtons(false)` - darbas ar spausdinimas). Mastelio langelis
   gyvena ant tos pacios juostos, tad uzsidaro kartu. */
function slicerToolsFollow(musu){
  const t=$('gl3dTools'); if(!t)return;
  const fit=$('slicerFlat');          // ne slicerAutoFit - zr. `slicerBusyPaint`
  if(musu){
    if(slicerRaw&&fit&&!fit.disabled&&t.style.display==='none')t.style.display='flex';
    return;
  }
  t.style.display='none';
  /* Atviras mastelio langelis buvo paslepes kaimynes (`popRow(false)`). `popClose`
     cia netinka - jis grazintu ir pacia juosta. Grazinam tik kampo grupe;
     `#gl3dZoom` jau grazino `slicerBarMerge(false)`. */
  const pp=$('gl3dPop');
  if(pp&&pp.style.display!=='none'){
    pp.style.display='none';
    const zc=$('gl3dZoomCorner'); if(zc)zc.style.display='flex';
  }
  slicerStep();          // vaizdo grupe pakyla i paslepto juostos vieta
}
/* Sliceryje is vaizdo grupes lieka du mygtukai - narvas ir vaizdo jungiklis, - o
   del dvieju mygtuku laikyti atskira centruota eilute per daug (V 08-20). Tad
   sliceryje jie stoja i ta pacia eilute su formos irankiais, o iseinant grizta
   ten, kur gyvena. Kartu tai reiskia, kad darbo metu jie dingsta kartu su ja. */
/* Spausdinimo progreso juostele po vaizdu: sliceryje ji tuscia ir niekada
   nepasipildo - spaudinio dar nera (V 08-20). Slepiam kartu su vaizdu. */
function slicerBarUI(on){
  /* Juostele valdo pultas (`previewBarShow`): ji matoma tik spausdinant. Sliceriui
     lieka pasakyti, kad jo rezime jos tikrai nera. */
  if(on&&window.previewBarShow)previewBarShow(false);
}
function slicerBarMerge(on){
  const tools=$('gl3dTools'), zoom=$('gl3dZoom');
  if(!tools||!zoom)return;
  /* ABU vaizdo mygtukai CIA (V 08-22). Zymes vieta nieko nelemia: sliceriui
     peremus perziura visas `#gl3dZoom` paslepiamas, o jo turinys, kuris turi likti
     matomas, perkeliamas i irankiu juosta. Praleidus si sarasa mygtukas buvo
     „rodomas“ nematomoje dezeje - V du kartus jo nerado, ir teisingai. */
  ['gl3dCage','gl3dV3','gl3dV2'].forEach(id=>{
    const b=$(id); if(!b)return;
    const kur=on?tools:zoom;
    if(b.parentElement!==kur)kur.appendChild(b);
    b.disabled=false;   // svecias niekada nelieka uzrakintas seimininko uzraktu
  });
  zoom.style.display=on?'none':'flex';
}
/* Zymeklis - slicerio irankis: spausdinimo perziuroje zymeti nera ko, o mygtukas
   ten tik kabojo (V 08-20). Rodom tik kai vaizdas priklauso sliceriui IR kai pats
   irankis apskritai ijungtas (jis dev'inis - be ?dev=1 jo mygtukas lieka „none"). */
function slicerMarkUI(on){
  const w=$('gl3dMarkWrap'), b=$('gl3dMark');
  if(!w||!b)return;
  w.style.display=(on&&b.style.display!=='none')?'flex':'none';
  /* Mygtuko paslepimo neuztenka: pats irankis lieka ijungtas, ir jo remelis su defektu
     bloku persikelia ant SD perziuros (V 08-20). Isjungiam ji patį. */
  if(!on&&typeof window.gl3dMarkOff==='function')window.gl3dMarkOff();
  slicerTopLeft();
}
/* Du virsutiniai kaireje. „?" VISADA pirmas (V 09-15: „tada visada jis ten ir bus,
   o dingines uz jo esantis zymejimo irankis, ir nereiks sukt galvos"); zymeklis
   stoja uz jo. Bet plokscioje kaukeje „?" paslepiamas (`slicerViewChrome`) - tada
   zymeklis pasislenka i pirma vieta, kad kaireje neliktu tuscios skyles (ta pati
   V 08-20 priezastis, del kurios anksciau pirmas buvo zymeklis). */
function slicerTopLeft(){
  const w=$('gl3dMarkWrap'), h=$('gl3dHelp');
  if(h)h.style.left='10px';
  if(!w)return;
  const pagalba=!!(h&&h.style.display&&h.style.display!=='none');
  w.style.left=pagalba?'44px':'10px';
}
/* Blokas atsidaro ir uzsidaro svarus: senas modelis, jo vardas ir vaizdas
   negali persekioti tarp atidarymu (V 08-12). */
const slicerReset=()=>{
  slicerOut=null; slicerRaw=null; slicerTr=null; slicerBudget=0;
  slicerLayerN=1; slicer3dLayer=null;
  slicerFileName=''; slicerHome=true;
  slicerButtons(false);
  $('slicerGo').disabled=true; $('slicerSave').disabled=true;
  $('slicerName').value=''; $('slicerName').disabled=true;
  $('slicerFile').value='';
  $('slicerDims').textContent=''; $('slicerProg').textContent='';
  slicerPlaceNote(null,null);
  $('slicerInfo').textContent='Choose an STL file to begin.';
  $('slicerDiscardLink').style.visibility='hidden';
  slicerSupportFacts(null);
  if(gl3dUp())gl3dClip(null);
};
const popClose=()=>{
  const p=$('gl3dPop'); if(!p||p.style.display==='none')return;
  p.style.display='none'; popRow(true);
  slicerStep();          // grupes grizo - eiluciu tvarka perskaiciuojama
};

/* Irankiu juostos ant vaizdo valdiklis. Perkeldamas ji pirma karta praleidau -
   mygtukai matesi, bet nieko nedare (V 08-17: „toolsai yra bet neveiksnus").
   Jie nieko neskaiciuoja patys: kiekvienas tik paspaudzia atitinkama korteles
   mygtuka, kuris CSS'e pasleptas (#slicerTools{display:none}). Viena logika, du
   pavidalai - kortele lieka vieninteliu tikruoju saltiniu.
   Kabinam PAGRINDINEJE srityje, ne 3D IIFE viduje: ten popRow/popClose dar
   nebutu inicializuoti tuo metu, kai trys.js baigia kroviesi. */
{
  const tls=document.getElementById('gl3dTools');
  if(tls)tls.addEventListener('click',e=>{
    /* `closest`, ne pats taikinys: ikonos viduje gali gulėti piesinys, ir nors
       jam nustatytas `pointer-events:none`, remtis vien tuo trapu - uztenka
       vienos naujos ikonos be tos taisykles, ir mygtukas nustotu veikes tyliai
       (V 08-20: „tik nesugadink ikonu ir ju rezimu"). */
    const kur=e.target&&e.target.closest&&e.target.closest('[data-tool]');
    const t=kur&&kur.dataset.tool; if(!t)return;
    e.stopPropagation();
    /* Scale ir Angle - tas pats langelis virs juostos, tik kita jo eilute. Kol jis
       atidarytas, juosta paslepta, tad perjungti tarp ju galima tik uzdarius. */
    if(t==='scale'||t==='angle'){
      const p=$('gl3dPop'); if(!p)return;
      if(p.style.display!=='none'){popClose();return;}
      if(t==='angle')slicerFaceOff();
      $('gl3dPopScale').style.display=t==='scale'?'':'none';
      $('gl3dPopAngle').style.display=t==='angle'?'':'none';
      if(t==='angle')slicerAngleFill();
      p.style.display='flex';popRow(false);
      return;
    }
    /* Viena „Fit" ikona (V 09-15): perjungikliai jau perstato modeli iskart, tad dvi
       ikonos dubliavo „Fit by". Ikona lieka tam, kad po rankiniu posukiu ar mastelio
       pastatyma butu galima grazinti vienu paspaudimu - pazymeto radijo mygtuko
       paspaudimas nieko nedaro. */
    /* SL-face: vienintelis irankis, kuris ne atlieka veiksma, o ijungia rezima -
       tad ir jungiamas atskirai, pries bendra „paspausk ta pati, ka kortelej". */
    if(t==='face'){slicerFaceToggle();return;}
    /* Bet kuris kitas irankis reiskia, kad sienelės rinkimas baigtas: kitaip
       pasuktum detale, o po kursoriumi paryskinta liktu sienele, kurios ten jau
       nebera. */
    slicerFaceOff();
    if(t==='fit'){slicerFitNumatytas();return;}
    const id={flat:'slicerFlat',flip:'slicerFlip',tilt:'slicerRotX',rot:'slicerRotZ'}[t];
    const b=id&&$(id); if(b&&!b.disabled)b.click();
  });
  const pd=document.getElementById('popDone');
  if(pd)pd.addEventListener('click',e=>{e.stopPropagation();popClose();});
}
/* ---- SL-rotate: bet koks kampas (V 2026-12-04) -------------------------------
   Ko truko: pastatymas ir „Place on face" visada paguldo detale ant plokstumos, o
   rankiniai mygtukai suka tik ketvirciais - kubo ant virsunes pastatyti nebuvo kaip,
   ir dervu testu modelius teko sukti kita programa.
   Laukeliai rodo DABARTINE padeti kaip tris posukius nuo failo padeties: pirma X,
   tada Y, tada Z (apie vertikale). Ivedus kampus jie virsta lygiai tokia transformacija
   (`rxDeg`, `ryDeg`, `rzDeg`, be ketvirciu), tad atidarius langeli ir nieko nekeitus
   detale nepajuda (zr. apvalinima zemiau).
   Padeti skaiciuojam PACIU `place()`: per ji perleidziam koordinaciu asis ir skaitom,
   kur jos atsidure - taip langelis negali nesutapti su tuo, kas pjaustoma. */
const ANG_DEG=180/Math.PI;
function slicerAngleNow(){
  const m=slicerMod.place(new Float32Array([0,0,0, 1,0,0, 0,1,0, 0,0,1]),
                          Object.assign({},slicerTr,{scale:1}));
  /* `place()` dar pastumia, kad gulėtu ant plokstes - asis gaunam atimdami pradzia. */
  const asis=i=>[m[3*i+3]-m[0],m[3*i+4]-m[1],m[3*i+5]-m[2]];
  const ex=asis(0),ey=asis(1),ez=asis(2);
  /* M = Rz(c)·Ry(b)·Rx(a) - ta pati tvarka, kuria `place()` taiko rxDeg, ryDeg, rzDeg. */
  const s=Math.max(-1,Math.min(1,-ex[2]));
  const b=Math.asin(s);
  let a,c;
  if(Math.abs(s)<0.99999){a=Math.atan2(ey[2],ez[2]);c=Math.atan2(ex[1],ex[0]);}
  else{a=0;c=Math.atan2(-ey[0],ey[1]);}   // statmenai - X ir Z sutampa, viska atiduodam Z
  /* Simtosios laipsnio: atidarius ir patvirtinus nieko nekeitus, 10 mm detale pasislenka
     maziau nei per mikrona (desimtosios duodavo ~5 mikronus). */
  const r=v=>{const x=Math.round(v*ANG_DEG*100)/100;return x===0?0:x;};   // be „-0"
  return {a:r(a),b:r(b),c:r(c)};
}
function slicerAngleFill(){
  if(!slicerRaw||!slicerMod)return;
  const k=slicerAngleNow();
  $('popAngX').value=k.a; $('popAngY').value=k.b; $('popAngZ').value=k.c;
  /* „On a corner" naudoja modulio `faceDownTilt` (nuo 3.8.0); su senesniu tiesiog
     neveikia, o laukeliai veikia su bet kuriuo. */
  $('popAngCorner').disabled=!slicerMod.faceDownTilt;
}
const angNorm=v=>{v=Number(v); if(!isFinite(v))v=0; v=((v+180)%360+360)%360-180; return v===-180?180:v;};
/* Po pasukimo - ta pati uodega, kaip po „Place on face": verdiktas apie pastatyma
   nebegalioja, dydzio eilute perrasoma, netelpancio zyme nuimama. Ant plokstes
   NEsukam (`fitOnPlate`): Z kampa ka tik ivede pats zmogus. */
function slicerAngleDone(vardas){
  slicerPlaceNote(null,null);
  slicerSizeNote(vardas,slicerDydis(false));
  slicerNuimkNetelpa();
  slicerRender();
  slicerAngleFill();
}
function slicerAngleApply(){
  if(!slicerRaw||!slicerMod||slicerBusyStop())return;
  slicerTr=Object.assign(slicerMod.makeTransform(),{
    rxDeg:angNorm($('popAngX').value),ryDeg:angNorm($('popAngY').value),
    rzDeg:angNorm($('popAngZ').value),scale:slicerTr.scale});
  slicerAngleDone('Angle');
}
['popAngX','popAngY','popAngZ'].forEach(id=>$(id).addEventListener('change',slicerAngleApply));
/* Ant virsunes: kubo kuno istrizaine (failo asimis [1,1,1]) - vertikaliai, kampas
   zemyn. Kampus duoda tas pats `faceDownTilt`, kaip „Place on face", o posuki ant
   plokstes cia jau renkasi `fitOnPlate`: zmogus prase „ant kampo", ne konkretaus Z. */
$('popAngCorner').addEventListener('click',e=>{
  e.stopPropagation();
  if(!slicerRaw||!slicerMod||!slicerMod.faceDownTilt||slicerBusyStop())return;
  const tilt=slicerMod.faceDownTilt([1,1,1]);
  slicerTr=slicerMod.fitOnPlate(slicerRaw,
    Object.assign(slicerMod.makeTransform(),tilt,{scale:slicerTr.scale})).tr;
  slicerHome=true;                     // detale pasisuko - zvilgsnis statomas is naujo
  slicerAngleDone('On a corner');
});
/* Popup'ai NIEKO neskaiciuoja patys - tik persiuncia i esamus laukus. */
/* Apatine riba - 0,1 %, ne 10 %: plokste 40,8 x 30,6 mm, tad zaislo dydzio STL
   (o tokiu internete pilna) telpa tik ties keliais procentais, ir sena riba
   tyliai grazindavo ji atgal i netelpanti (V 08-17). Virsutine lieka 300 %. */
const SCALE_MIN_PCT=0.1;
const popScaleApply=pct=>{
  if(!slicerRaw)return;
  const v=Math.max(SCALE_MIN_PCT/100,Math.min(3,pct/100));
  /* Dydi nustate zmogus - „scaled up to 148%" nuo sios akimirkos meluotu. */
  slicerTr.scale=v; slicerSizeNote('',''); slicerScalePriesMax=null; slicerRender();
};
{const pr=$('popScaleRange');
 /* Zyme uzsideda PRIES `input`, tad pirmas pat perpiesimas jau zino, kad vyksta
    tempimas, ir slankiklio ribu nebejudina. Nuimam ir per `pointercancel`
    (pirstas nuslydo) bei `keyup` (Escape ar raide, kuri reiksmes nekeicia -
    antras auditas 08-17: be jo zyme galejo likti uzstrigusi). */
 ['pointerdown','keydown'].forEach(ev=>pr.addEventListener(ev,()=>{scaleDragging=true;}));
 ['pointerup','pointercancel','keyup','change','blur'].forEach(ev=>
   pr.addEventListener(ev,()=>{
     if(!scaleDragging)return;
     scaleDragging=false;
     /* NE `slicerRender()`: jis pirmu veiksmu kviecia `slicerInvalidate()`, tad
        vien bakstelejimas i slankikli (be jokio judesio) issviestu ka tik
        supjaustyta rezultata ir uzrakintu „Save" - mano paties regresija, pagauta
        antro audito. Ribas grazinam TIESIOGIAI, is paskutinio piesimo matmenu:
        jokio `place()` per visas virsunes. */
     if(slicerRaw&&slicerLastBounds)slicerScaleUI(slicerLastBounds);
   }));
 pr.addEventListener('input',e=>popScaleApply(Number(e.target.value)));}
$('popScalePct').addEventListener('change',e=>popScaleApply(Number(e.target.value)));
/* Aukstis milimetrais: zmogus dazniau zino, kokio dydzio nori daiktas, nei
   kiek procentu tam reikia (V 08-12). */
$('popScaleMm').addEventListener('change',e=>{
  if(!slicerRaw)return;
  const want=Number(e.target.value); if(!(want>0))return;
  const now=slicerMod.bounds(slicerMod.place(slicerRaw,slicerTr)).size[2];
  if(now>0)popScaleApply(slicerTr.scale*(want/now)*100);
});
/* Du vaizdo mygtukai. Kiekvienas junginėja SAVO pora, o paspaustas is svetimos
   poros pirma parsiveda i save - i ta puse, kurioje zmogus buvo paskutini karta.
   Del to pirmas paspaudimas niekada nenustebina: atidaro tai, ka mygtukas rodo. */
{const b3=$('gl3dV3');
 if(b3){b3.addEventListener('click',e=>{e.stopPropagation();
   if(slicerView===2)slicerSetView(slicer3dSub);
   else{slicer3dSub=slicerView?0:1; slicerSetView(slicer3dSub);}
 });
 b3.addEventListener('pointerdown',e=>e.stopPropagation());}}
{const b2=$('gl3dV2');
 if(b2){b2.addEventListener('click',e=>{e.stopPropagation();
   if(slicerView!==2){slicerSetView(2);return;}
   /* Jau plokščiame - vercia UV puse. Sluoksnis perpiesiamas TAS PATS: slankiklis
      nejuda, keiciasi tik dazymas. */
   const on=!slicerUvOn();
   try{localStorage.setItem('tmUvView',on?'1':'0');}catch(err){}
   slicerViewButtons();
   if(window.slicerMaskDraw&&typeof slicerOut!=='undefined'&&slicerOut)
     slicerMaskDraw(slicerLayerN||slicerOut.layers);
 });
 b2.addEventListener('pointerdown',e=>e.stopPropagation());}}
$('gl3dLayerRange').addEventListener('input',e=>slicerShowLayer(Number(e.target.value)));
$('gl3dLayerRange').addEventListener('pointerdown',e=>e.stopPropagation());

/* Issaugoto modelio vardas keliauja UZ try/finally: pats `finally` baigia
   slicerio darba (nuima jo vaizda, pastato tuscia perziura), tad ka tik padaryto
   modelio atidarymas turi vykti PO jo - kitaip valymas ji cia pat ir nutrintu. */
$('slicerSave').addEventListener('click',async()=>{
  if(!slicerOut)return;
  if(slicerBusyStop())return;
  let savedName='', renamed=false, namesWere=[], cancelled=false;
  /* Ar issaugotas failas buvo nupjautas ties krastu, ir kuo tai paaiskinti.
     Zyme imama PRIES valyma: `slicerOut` nunulinamas vos issaugojus, o
     pervadinimo kelias vykdomas veliau - tad ten jis jau tuscias ir salyga
     visada butu neteisinga. Taip ir buvo: ketvirto rato pataisa atrode teisinga,
     bet TYLIAI atsakydavo `false`, ir zmogus butu gaves sugadinta faila be jokio
     ispejimo (printerio sesijos auditas, penktas ratas, 09-12). */
  let nupjZyme=false, nupjTekstas='';
  const nm=($('slicerName').value||'').trim().replace(/[^A-Za-z0-9_-]/g,'');
  if(!nm){msg('Give the model a name first.',true);$('slicerName').focus();return;}
  slicerOut.name=nm;
  const btn=$('slicerSave'), prog=$('slicerProg');
  /* Ka kortele rase pries siuntima: „Sliced in 13.4 s · 172 layers · ~1.5 ml".
     Atsaukus ta eilute grazinam - zr. `finally`. Vaizdo puses (`slicerView`) isiminti
     nebereikia: siunciant ji nebenulinama, tad Cancel lieka ten, kur zmogus buvo. */
  const progWas=prog.textContent;
  btn.disabled=true;
  /* Ikeliant ir ispakuojant ekrane - uzrasas, o ne daiktas, kuri butu galima
     sukioti ar pjaustyti sluoksniais. Tad tos pacios juostos, kaip ir pjaustant:
     formos irankiai, vaizdo jungiklis ir sluoksniu slankiklis pasitraukia
     (V 08-20: „uploading ir unpacking rodo zoom ir toolus - ne i tema"). */
  /* `true` abiem: siunciant atramos lieka scenoje (zr. `slicerLayerUI`). */
  slicerButtons(false); slicerWorkUI(true,true); slicerLayerUI(false,true);
  /* Pasisakom, kad printeri uzimam MES. Be sito pultas per savo apklausa raso
     „Printer not answering - an upload, share or other background job..." tame
     paciame lange, kuris ka tik paspaude „Save": eiga sukasi korteleje, o virsuje
     geltonas skundas pačiam ant saves (V 08-18, pasikartojo 2 kartus is 3).
     `uploadBusy` nuimam, kai tik baigiasi BAITAI - toliau snacka teisetai perima
     printerio ispakavimas su tikrais sluoksniu skaiciais. `bgJob` lieka iki galo:
     jei apklausa vis delto prakalbtu, ji pasakys darbo VARDA, ne bendra spėjima. */
  if(typeof uploadBusy!=='undefined')uploadBusy=true;
  if(typeof bgJob!=='undefined')bgJob='Saving to the printer';
  if(typeof syncActionLocks==='function')syncActionLocks();
  try{
    const MB=b=>(b/1048576).toFixed(1);
    /* Dydi zinom iki baito - archyva pagaminom patys, tad eiga tikra, ne
       apsimestine. XHR, nes fetch nepranesa, kiek isejo (V 08-12).
       Grazina konflikto duomenis, jei toks vardas jau yra, arba null. */
    const send=action=>new Promise((res,rej)=>{
      const fd=new FormData();
      if(action)fd.append('action',action);
      fd.append('source','slicer');
      /* ZALIA reiksme, ne `slicerOut.ml`: kalibracija (`resinCalFactor`,
         `resinFixedMl`) pritaikoma printeryje ISDUODANT (R-cal, Network.ino),
         tad atsiuntus jau kalibruota ji suveiktu du kartus. Be sio lauko
         printeris veliau pats perskaito visus sluoksnius nuo korteles ir
         suskaiciuoja ta pati, ka narsykle jau zino (auditas 08-17). */
      if(slicerOut.rawMl>0)fd.append('resin_ml',String(slicerOut.rawMl));
      fd.append('file',slicerOut.blob,slicerOut.name+'.zip');
      const x=new XMLHttpRequest();
      /* `/upload`, o ne `/api/files/local`: pastarasis su tusciu veiksmu
         SAMONINGAI reiskia \u201eperrasyk" - tuo keliu eina PrusaSlicer, kuris i
         klausima atsakyti negaletu. Sliceris yra pulto dalis, tad jam priklauso
         tas pats kelias ir tas pats klausimas, kaip pulto ikelimui: kitaip tas
         pats daiktas, suslicintas antra karta, nutrindavo sena modeli tylomis
         (auditas 08-17). */
      /* Pazymim, kad tai MUSU siuntinys: printeris `receiving` laiko dar kelias
         sekundes po uzklausos pabaigos, ir be sito pultas apie ji pasakytu „is kito
         irenginio" (V 08-20). */
      if(window.ownRxSet)ownRxSet(slicerOut.name||'');
      x.open('POST','/upload');
      x.setRequestHeader('X-TinyMaker','1');
      /* Vaizde - vaikstantis ruozelis, ne procentai. `upload.onprogress` rodo, kiek
         baitu prarijo SIO kompiuterio siuntimo buferis, o ne kiek priem\u0117 printeris:
         drobeje akimirksniu atsirasdavo \u201eUploading 100 %", ir toliau tas pilnas
         ruozas kabodavo, kol printeris is tikruju \u0117m\u0117 fail\u0105 (V 08-20; tas pats
         melas jau buvo gaudytas pulto ikelime, 08-18). Korteles eiluteje skaicius
         lieka - ten jis skaitomas kaip \u201eissiusta", ne \u201epadaryta". */
      /* Ikelimas i kortele rodomas SNACKE, ne ant vaizdo (V 08-20): darbas su SD nera
         perziuros dalykas, o pulto ikelimas jau seniai taip ir daro. Tas pats uzrasas ir
         ta pati „makaronine" juostele - dvi vietos nebeturi atrodyti skirtingai. */
      try{ snackProgress(jobText('Uploading ',shortName(slicerOut.name||'the model'),
                                 'Progress shows on the printer screen'),
                         -1,-1,'',null,'indet'); }catch(e){}
      x.upload.onprogress=e=>{
        if(!e.lengthComputable){prog.textContent='Uploading \u2026';return;}
        const p=Math.round(e.loaded/e.total*100);
        prog.textContent='Uploading '+p+'%  ('+MB(e.loaded)+' / '+MB(e.total)+' MB)';
      };
      x.onload=()=>{
        if(x.status<400){res(null);return;}
        let d=null; try{d=JSON.parse(x.responseText);}catch(err){}
        if(x.status===409&&d&&d.conflict){res(d);return;}
        rej(new Error('upload failed ('+x.status+')'));
      };
      x.onerror=()=>rej(new Error('upload failed - connection lost'));
      x.ontimeout=()=>rej(new Error('upload timed out'));
      x.timeout=300000;
      x.send(fd);
    });
    /* Sarasas PRIES ikelima: is jo veliau atpazistam, kokiu vardu modelis is tikro
       atsirado. Butina del „rename" - zr. `renamed` zemiau. */
    const namesBefore=(typeof filesItems!=='undefined'&&filesItems)
      ? filesItems.filter(i=>i.type==='model').map(i=>i.name) : [];
    /* Atskaita pries pat kiekviena siuntima, is SVIEZIOS busenos: kiek importu printeris
       jau atmetes ir kiek laiko veikia. Daugiau atmestu - atmestas sitas; maziau
       sekundziu - printeris per ispakavima persikrove. */
    let failN=0, upS=0;
    const atskaita=async()=>{
      let st=statusData; try{st=await api('/api/status',null,8000);}catch(e){}
      failN=(st&&st.importFail&&st.importFail.n)||0; upS=(st&&st.uptimeSecs)||0;
    };
    await atskaita();
    {const conflict=await send('');
     if(conflict){
       /* Tas pats langelis, kaip pulto ikelimui - su abieju modeliu palyginimu. */
       const choice=await uploadConflictChoice(conflict);
       if(choice!=='replace'&&choice!=='rename'){cancelled=true;throw new Error('Save cancelled');}
       renamed=choice==='rename';
       await atskaita();
       await send(choice);
     }}
    /* Ikelta dar nereiskia paruosta: printeris dabar ISPAKUOJA archyva ir tuo
       metu SD priklauso jam. Laukiam, kol atsileis - kitaip pasakytume
       „issaugota", o modelio sarase dar nebutu (V 08-12). */
    /* Baitai suejo. Nuo cia snacka valdo printerio busena (`sdJob`), tad savo
       zyme nuimam - kitaip ispakavimo pranesimas su sluoksniais butu nuslopintas
       (ta sarga sedi `renderSdJob`: „kol MUSU ikelimas siuncia, jo neliesk"). */
    if(typeof uploadBusy!=='undefined')uploadBusy=false;
    if(typeof syncActionLocks==='function')syncActionLocks();
    /* Korteleje apie ispakavima NERASOM (V 08-20): ta pati zinia jau stovi snacke, ir
       ten ji tikslesne - vardas ir sluoksniai. SD puseje sitas dublis isimtas seniau;
       sliceris elgiasi taip pat. */
    prog.textContent='';
    /* Ant DROBES nieko nerasom (V 08-20): ispakavima jau rodo snackas, ir jis sako
       daugiau - varda ir sluoksnius („Unpacking Ziedas 94/167 · 56 %"). Du pranesimai
       apie ta pati darba yra vienas per daug.
       BET perdanga butina NUIMTI: ikelimo ruozelis („Uploading…") sukasi laikmaciu, o
       perrasydavo ji butent sitas uzrasas - be jo drobeje liktu kabeti „Uploading…",
       kol printeris jau seniai ispakuoja (V 08-20). Nuemus lieka matomas pats slicerio
       modelis, o eiga - snacke. */
    if(typeof slicerOverlayOff==='function')slicerOverlayOff();
    let atmesta=false;
    for(let i=0;i<180;i++){
      await new Promise(r=>setTimeout(r,1000));
      try{
        const st=await api('/api/status',null,8000);
        if(!st.busy||st.sdJob!=='import'){
          atmesta=((st.importFail&&st.importFail.n)||0)>failN||(st.uptimeSecs||0)<upS; break;
        }
      }catch(e){}
    }
    // Printeris failo neispakavo: modelio korteleje nera, tad darbas sliceryje lieka.
    if(atmesta)throw new Error('The printer could not unpack the model - try sending it again.');
    const done=slicerOut;
    /* Pervadinimo atveju TYLIM: prasytas vardas cia dar neteisingas, o blyksnis su
       netikru vardu blogiau nei sekundes tyla - tikra zinute ateina zemiau, kai
       pamatom, kuris modelis atsirado (antras auditas 08-17). */
    /* Issaugojus kortele uzsidaro ir `#slicerIslands` isvalomas, o failas su
       nupjautu krastu jau guli kortelėje - tad tas vienas atvejis pasakomas ir
       snackbaru. VIENAS pranesimas, ne du: du `msg()` is eiles ta pacia
       milisekunde vienas kita perrašo, ir zmogus netektu patvirtinimo, kad failas
       apskritai nukeliavo (pulto taisykle: vienas laukimas - vienas pranesimas;
       ketvirtas auditas, 09-12). */
    const nupjautas=!!(done&&done.sumazinta&&done.sumazinta.telpa===false);
    nupjZyme=nupjautas; nupjTekstas=nupjautas?done.sumazinta.tekstas:'';
    /* Be `sticky` (V 09-12): lipnus pranesimas pulte neturi savininko, kuris ji
       nuimtu - busenos apklausa lipniu sаmoningai neliecia, tad telefone jie kabetu
       per visa virsu ir dar gaudytu paspaudimus. O netelpancia detale zmogus MATO
       ekrane slicindamas, tad pranesimo pergyvenimas per kelis pulto kelius yra ne
       apsauga, o musu pacit susikurta pareiga. */
    if(!renamed)
      msg('\u201c'+done.name+'\u201d is on the printer.'
          +(nupjautas?' \u00b7 '+done.sumazinta.tekstas:''), nupjautas);
    prog.textContent='Saved as \u201c'+done.name+'\u201d \u00b7 '+done.layers
      +' layers \u00b7 ~'+done.ml.toFixed(1)+' ml';
    /* Issaugojimas UZBAIGIA darba: modelis lieka atmintyje, o „Slice" ijungtas
       reikstu, kad atidarius is naujo slicer'is pamena sena STL ir supjaustytu
       ji antra karta (V 08-12). Uzdarymas - kas kita, ten darbas lieka. */
    slicerOut=null; slicerRaw=null; slicerTr=null; slicerBudget=0;
    slicerButtons(false);
    $('slicerGo').disabled=true;
    $('slicerName').value=''; $('slicerName').disabled=true;
    $('slicerFile').value='';
    $('slicerInfo').textContent='Choose an STL file to begin.';
    $('slicerFit').textContent='';
    show('printPreviewBarFill',true);slicerLayerUI(false);slicerSupportFacts(null);
    $('slicerSave').disabled=true;
    $('slicerDiscardLink').style.visibility='hidden';
    /* Padarei modeli - dabar reikia saraso, ne slicer'io (V 08-12). */
    $('slicerBody').style.display='none';
    slicerToggleUI(false);
    sdCollapse(false);
    savedName=done.name;
    namesWere=namesBefore;
  /* Atsaukimas nera klaida, tad ir snackas ne raudonas: raudona spalva cia sakytu,
     kad kazkas nepavyko, o nepavykti neturejo ko - zmogus pats taip pasirinko. */
  }catch(e){ prog.textContent=e.message; msg(e.message,!cancelled); }
  finally{
    btn.disabled=false;
    if(typeof uploadBusy!=='undefined')uploadBusy=false;
    if(typeof bgJob!=='undefined')bgJob='';
    if(typeof syncActionLocks==='function')syncActionLocks();
    /* ATSAUKIMAS NERA PABAIGA. Radus toki pati varda printeryje klausiama, ka daryti,
       ir „Cancel" reiskia tik tiek, kad siuntimo nebuvo: suslicintas modelis liko
       atmintyje, „Send to printer" veikia toliau. Tad ir vaizdas turi likti toks, koks
       buvo pries paspaudziant - grazinam tik paslėptus valdiklius.
       Be sitos sakos zmogus paspaudes Cancel likdavo su tuscia drobe („Choose an STL
       file to slice"), be formos mygtuku ir be vaizdo juostos, nors modelis niekur
       nedingo - o antras „Send" tada siusdavo daikta, kurio ekrane nebesimato
       (V 09-10). `slicerOwnsPreview` cia NEnuimam, tad `slicerButtons(true)` grazina
       ir juostele ant vaizdo. */
    /* NEPAVYKO (SL-failview, V 2026-12-05): dingo WiFi, printeris ar uzsiverte
       nesiojamojo dangtis. Modelis ir rezultatas lieka atmintyje (`slicerOut`
       nuvalomas tik pavykus), tad elgiames kaip po „Cancel": vaizdas lieka slicerio,
       grazinami paslėpti irankiai, o kortelėje lieka klaidos tekstas - „Send" galima
       spausti is naujo. Anksciau vaizdas buvo atiduodamas niekam ir drobeje stovedavo
       „Choose an STL file", nors darbas nebuvo pražuvęs. */
    const nepavyko=!cancelled&&!savedName&&!!slicerOut;
    if(cancelled||nepavyko){
      /* NIEKO NEPIESIAM (V 09-10). Siunciant ant drobes neuzdedama jokia perdanga -
         eiga rodoma korteles eiluteje ir snacke, - tad piesinys visa laika stovejo
         nepaliestas. Belieka grazinti tai, kas buvo PASLEPTA: formos irankius, vaizdo
         juosta, sluoksniu slankikli ir kaukes dėžę. `tyliai` sarga neleidzia niekam
         is to kelio nuklysti i `slicerSetView` - o butent jis persistato kamera ir
         sunaikina zmogaus pasukta bei priartinta vaizda.
         ⚠️ `slicerOverlayOff()` cia kviesti NEGALIMA: jis valo `printPreviewCanvas`,
         o „Printed layers" vaizdas gyvena kaip tik toje drobeje - Cancel ji istrindavo. */
      slicerButtons(true); slicerWorkUI(false,false,true);
      if(cancelled)prog.textContent=progWas;   // nepavykus lieka klaidos tekstas
    }else{
    /* Kad ir kaip baigesi - „Unpacking..." nebeturi likti kaboti drobeje
       (V 08-12: pranesimas liko, nors failas seniai suejo). */
    slicerOwns(false);
    if(gl3dUp())gl3dClip(null);   // kitas vaizdas neturi likti nupjautas
    {const t=$('gl3dTools'); if(t)t.style.display='none';}
    slicerDetLock(false);
    /* „Pasirink modeli" deze - TIK nepavykus. Pavykus po sios vietos dar eina
       uodega: iki 6 s laukiama, kol printeris atsileis, tada `loadFiles`, ir tik
       tada `pickModel` atidaro ka tik issaugota modeli. Piesiant deze cia, ta
       6-10 s zmogus ziuretu i tuscia drobe su uzrasu „Tap a model in the SD
       manager" - nors modelis jau printeryje ir tuoj atsidarys pats (V 09-08).
       Nepavykus - atvirksciai: dezes reikia, nes daugiau nieko nebus.
       ⚠️ Perdavimo (`slicerOwns(false)`) cia ATIDETI NEGALIMA - bandyta 09-08,
       ir `dashPreviewPlaceholder()` po `pickModel` isvalydavo `dashPreviewName`,
       o besikraunanti perziura nutrukdavo ties savo sarga. Atideta tik deze. */
    if(!savedName)dashPreviewPlaceholder();
    }
  }
  if(!savedName){loadFiles&&loadFiles();return;}
  /* Uodega irgi yra MUSU darbas: `loadFiles` perskaito korteles sarasa, po jo
     atsidaro perziura - printeris tuo metu vel neatsakineja, ir geltonas issokdavo
     kaip tik po „... is on the printer." (V 08-18). Ta pati zyme, kaip perziuros
     siurbimui: apklausa tyli, kol dirbam. */
  if(typeof setPreviewBusy==='function')setPreviewBusy(true);
  /* Ar perziura tikrai peremė drobe. Zemiau yra keliu, kur uodega baigiasi nieko
     neatidariusi, ir tada deze reikalinga - zr. `finally`. */
  let perimta=false;
  try{
  /* PIRMA palaukiam, kol busena atsileis, ir tik TADA imam sarasa. Atvirksciai
     buvo bergzdzia: `loadFiles` pati turi ankstyva isejima „spausdinant SD
     neskaitom", tad su dar nenuvalyta `statusData.busy` ji grizdavo nieko
     neatnaujinusi - ir „rename" salyga visada kristu i atsargini varianta,
     butent tada, kai jos labiausiai reikia (antras auditas 08-17).
     Riba - LAIKRODIS, ne zingsniai: viena apklausa gali uztrukti iki 4 s, tad
     „20 x 300 ms" blogiausiu atveju butu virtes puse minutes (trecias auditas). */
  /* Riba tikrinama ir PO kreipinio: viena apklausa gali uztrukti iki 4 s, tad
     tikrinant tik pries ji 6 s biudzetas virsdavo ~10 s (ketvirtas auditas). */
  {const until=Date.now()+6000;
   while(Date.now()<until&&typeof uiBusy==='function'&&uiBusy()){
     try{ if(typeof refreshStatus==='function')await refreshStatus(); }catch(e){}
     if(typeof uiBusy==='function'&&!uiBusy())break;
     /* Ne po kvietimo, o PRIES ji: viena apklausa turi 4 s riba, tad pradejus
        nauja rata ties 5,9 s biudzetas vis tiek virstu ~10 s (penktas auditas). */
     if(until-Date.now()<800)break;
     await new Promise(r=>setTimeout(r,300));
   }}
  try{ if(loadFiles)await loadFiles(); }catch(e){}
  /* KURIS modelis atsirado. Prasytas vardas NETINKA, jei ejom „rename" keliu:
     printeris tada issaugo kitu vardu (`uniqueModelName`, Import.ino), o `/upload`
     atsakymas grazina TA PATI prasyta varda - pervadinimas ivyksta veliau, eileje.
     Todel atidaryti pagal prasyta varda reikstu atidaryti SENA modeli, del kurio
     ir kilo konfliktas, ir dar duoti jam „Start" (auditas 08-17, kritinis). */
  let openName=savedName;
  if(renamed){
    /* Ta pati sarga, kaip renkant `namesWere`: jei viena vieta laiko `filesItems`
       galinti neegzistuoti, kita negali to paties kintamojo liesti plika ranka. */
    const now=(typeof filesItems!=='undefined'&&filesItems)?filesItems:[];
    const added=now.filter(i=>i.type==='model'&&namesWere.indexOf(i.name)<0)
                   .map(i=>i.name);
    if(added.length===1){
      openName=added[0];
      /* Ir cia prikabinam ispejima: kortele jau uzdaryta, `#slicerIslands`
         isvalytas, tad be sito paskutinis dalykas, kuri zmogus mato, butu
         „issaugota", o apie nupjauta krasta neliktu nieko (auditas, 09-12). */
      /* Skaiciuojam is `slicerOut`, o ne is toliau esancio `nupjautas`: ta eilute
         gyvena kitoje funkcijoje, ir `node --check` tokios klaidos nepagautu -
         ji issilietu tik naršykleje, kaip tik tame kelyje, kuri retai matom. */
      msg('Saved as “'+openName+'” - that name was taken.'
          +(nupjZyme?' · '+nupjTekstas:''), nupjZyme);
      prog.textContent='Saved as “'+openName+'” (the name was taken).';
    }else{
      /* Neaisku, kuris naujas - geriau nieko neatidaryti, nei atidaryti ne ta. */
      openName='';
      prog.textContent='Saved under a new name - pick it from the list.';
      msg('Saved under a new name - pick it from the list.'
          +(nupjZyme?' · '+nupjTekstas:''), nupjZyme);
    }
  }
  if(!openName)return;   // zyme nuima `finally` zemiau
  /* `typeof`, ne `window.…`: sitas failas sulipdomas i TA PATI pulto <script>, o
     ten viskas paskelbta per `const` - i `window` tokie vardai nepatenka. */
  if(typeof filesShowName==='function')filesShowName(openName);
  /* Ka tik pagamintas modelis atsidaro perziuroje pats: zmogus vis tiek spaustu ta
     pacia eilute, o be perziuros eiluteje neatsiranda ir „Start" - tad be sito
     „issaugota" baigiasi dar dviem paspaudimais iki spausdinimo (V 08-17). */
  /* Darbas pereina i kita bloka, tad ir akordeonas pereina su juo: modelis jau
     printeryje, o kitas zingsnis - „Start" SD sarase. Slicerio turinys niekur
     nedingsta, jis tik susiskleidzia (V 08-20). */
  slicerOpen(false);
  if(typeof pickModel==='function')pickModel(openName);
  /* Ar perziura is tikruju atsidare. `pickModel` ir `dashPreview` turi tylius
     ankstyvus isejimus (printeris dar dirba, web valdymas isjungtas, vyksta
     dalijimasis), o varda jie uzsiraso PRIES pirma `await` - tad iskart po
     kvietimo si eilute jau sako tiesa. */
  perimta=(typeof dashPreviewName!=='undefined'&&dashPreviewName===openName);
  }finally{
    if(typeof setPreviewBusy==='function')setPreviewBusy(false);
    slicerWorkUI(false); slicerButtons(true);
    if(slicerOut)slicerLayerUI(true);
    /* Deze kaip atsarginis variantas. Pirmajame `finally` ji piesiama tik nepavykus,
       nes pavykus uodega modeli atidaro pati - bet uodegoje yra trys keliai, kur tai
       neivyksta: neaisku, kuris modelis naujas (`openName` tuscias); `pickModel`
       tyliai grizo, nes printeris dar dirba; `filesShowName` mete. Be sios eilutes
       drobeje tada liktu kaboti senas slicerio vaizdas be irankiu, ir jo niekas
       nebeperimtu - apklausos sarga irgi tyli, kol `slicerOwnsPreview` nuimtas, o
       `dashPreviewName` tuscias (printerio sesijos vartai 09-08). */
    if(!perimta)dashPreviewPlaceholder();
  }
});

{const b=$('slicerFitNow');
 if(b)b.addEventListener('click',slicerFitNumatytas);}
{const b=$('slicerSend');
 if(b)b.addEventListener('click',()=>{const sv=$('slicerSave'); if(sv&&!sv.disabled)sv.click();});}
$('slicerDiscardLink').addEventListener('click',e=>{
  e.preventDefault(); slicerOut=null;
  /* Atramas nuimam CIA, ne per `slicerInvalidate`: rezultatas jau isvalytas eilute
     auksciau, tad ji ties `if(!slicerOut)return` grizta nieko nedariusi. Modelis
     nukrenta teisingai (ji perpiesia `slicerRender`), o atramos butu likusios
     stoveti ore aplink tuscia vieta - antroji tos pacios ydos puse, kaip po
     „Reset“ (pagavo printerio sesijos vartai 09-03). */
  if(window.gl3dSupports)gl3dSupports(null);
  slicerLayerN=1; slicer3dLayer=null;   // rezultato nebera - nebera ir vietos jame
  show('printPreviewBarFill',true);slicerLayerUI(false);slicerSupportFacts(null);
  $('slicerSave').disabled=true;
  $('slicerDiscardLink').style.visibility='hidden';
  $('slicerProg').textContent='Discarded. Adjust and slice again.';
  slicerRender();
  slicerStep();          // formos irankiai grizta: vel yra ka formuoti
});

/* Akordeono busena atsistato pati: zmogus paliko atidaryta sliceri - toks ir randa.
   Kortelės dar gali nebuti (modulis neaktyvus) - tada viska pasiima SD, o `akordSync`
   tvarkosi pats. Modulio cia netraukiam (zr. `slicerLoadMod`). */
setTimeout(()=>{
  const sc=$('slicerCard');
  const yra=!!(sc&&!sc.classList.contains('hidden'));
  if(yra&&window.akordPradinis&&akordPradinis()==='slicer'&&!slicerIsOpen())slicerOpen(true,true);
  else akordSync();
},0);

/*
 * SL-params (V 09-02). Surenka valdiklius i tai, ko laukia modulis.
 *
 * Siunciami VISI keturi laukai kiekviena karta; nulis juose reiskia „palik
 * varikliui numatytaji". Tuo ir remiasi pazadas, kad nieko nesukant elgsena
 * nesikeicia - NE tuo, kad laukas praleidziamas (taip klaidingai sake sitas
 * komentaras; pagavo printerio sesija 09-02). Isimtis - RAFTAS: jo numatytoji
 * skaiciuojama is `RAFT_MM`, siekiant 0,30 mm FIZINIO pado. Nuo 09-06 tai
 * 3 sluoksniai (buvo 6): ismatuota, kad atspausdintas padas iseina ~0,15 mm
 * storesnis uz nominala, tad nominalus 0,15 ir duoda tuos 0,30. Zemiau prie
 * `RAFT_MM` - pilna matavimo lentele ir salygos.
 */
/*
 * Sluoksnio aukstis, kuriuo pjausto NARSYKLE.
 *
 * ✅ 0,05 cia stovi SAMONINGAI (V 09-06) - tai ne trukumas ir netaisytina.
 * Failas pjaustomas smulkiai VIENA karta, o greiti ir kokybe zmogus renkasi jau
 * prie printerio: nustacius 0,1 mm firmware ima KAS ANTRA paveiksleli ir zengia
 * 0,1 (`PNG.ino:229`; tas pats `Import.ino:112`, `Resume.ino:173`,
 * `Network.ino:984`, `Network.ino:1465`). Jei narsykle pjaustytu pagal profili,
 * to pasirinkimo nebeliktu - persigalvojus reiketu pjaustyti is naujo.
 *
 * ⚠️ Todel NEPADUOK cia tikrosios profilio reiksmes „pataisydamas" - sulauzytum
 * ta pasirinkima. Plane buves punktas `SL-lh` aprase tai kaip yda; jis isimtas
 * 09-06 V nurodymu (zr. atminties `sprendimu-registras`).
 *
 * Rafto pasekme, del kurios formules keisti NEREIKIA: raftas yra pirmi failo
 * sluoksniai, tad spausdinant 0,1 mm is triju atspausdinami du - 0,20 mm vietoj
 * 0,15. Abu V ruoze. (Jei kada sita konstanta vis delto taptu kintama: dalyba
 * duotu 1, nes `0.15/0.1` kompiuteriui yra 1,4999999999999998 - iki 2 pakelia
 * tik `Math.max` grindys zemiau. Pagavo printerio sesija 09-06.)
 */
const SLICER_LH=0.05;
/* Rafto storis, kurio siekiam. Tikslas nepakito - vis dar 0,3 mm fizinio pado,
   toks pat, koki duoda PrusaSlicer, ir V praktikos etalonas. Pakito supratimas:
   ATSPAUSDINTAS padas iseina ~0,15 mm storesnis uz nominala, tad nominalus 0,15
   praktikoje ir duoda tuos 0,3 mm. Iki 09-06 cia stovejo 0,30, t. y. sesi
   sluoksniai, ir fiziskai isejo 0,50 mm.
   Ismatuota ant gelezies (V 09-06, kuponas `raftai.zip`): 0,15 nominalo -> 0,30
   fiziskai, nusiimo BE JEGOS; 0,30 -> 0,50, reikejo jegos; 0,60 -> 0,75 ir
   1,00 -> 1,10, abu su jega. Visi keturi laikesi spausdinant, nei vienas neliko
   ant pleveles - tad plonesnis nieko nepraranda.
   ⚠️ SALYGOS, kuriomis tai matuota: sluoksnis 0,05 mm, greitoji derva,
   ekspozicija 18 s / 8 s. Priedo priezastis NEISMATUOTA (itariam kietejimo gyli,
   o jis priklauso nuo dervos ir ekspozicijos) - kita derva gali duoti kita prieda.
   ✅ Skirtingi sluoksniu aukstai issitvarko PATYS, formules keisti nereikia.
   Narsykle pjausto 0,05 SAMONINGAI (V 09-06): failas pjaustomas smulkiai viena
   karta, o greiti/kokybe zmogus renkasi prie printerio - nustacius 0,1 firmware
   ima kas antra paveiksleli (`PNG.ino:229`). Tad is triju rafto sluoksniu tada
   atspausdinami du: 0,20 mm vietoj 0,15. Abu V ruoze. Neismatuota tik viena -
   ar +0,15 priedas toks pat prie 0,1 mm.
   ⚠️ Naudojama TIK numatytajai reiksmei apskaiciuoti. Zmogui milimetrai
   NERODOMI (V 09-03): jie butu teisingi tik prie 0,05, nes `SLICER_LH` yra
   konstanta - o sluoksniu skaicius teisingas prie bet kurio profilio. */
const RAFT_MM=0.15;
/* Grindys 2, ne 1: prie VIENO sluoksnio raftas prie detales nepriauga - padas ir
   detale lieka atskiri kunai (ismatuota 09-03). Todel „1" 09-06 isimtas ir is
   korteles mygtuku (liko 2 · 3 · 6). */
const raftoNumatytas=()=>Math.max(2,Math.round(RAFT_MM/SLICER_LH));

function slicerParamai(){
  const r=n=>(document.querySelector('input[name='+n+']:checked')||{}).value;
  /* Su „no" vietos jungiklis uzrakintas, bet jo reiksme lieka - be sito „lifted"
     pakeltu detale 5 mm, o atramu po ja nebutu (SL-nosup). */
  const vieta=slicerBeAtramu()?'pad':(r('slicerPlace')||'auto');
  return {
    pakelta:vieta==='lift',
    /* „auto“ palieka #116 automatika (perpjauna pakelta, jei kitaip atramu
       nulis); „on pad“ ir „lifted“ reiskia, kad zmogus nusprende pats. */
    autoPakelti:vieta==='auto',
    parametrai:{
      tankis:parseFloat(r('slicerSupDens')||'1')||1,
      smaigalys:parseFloat(r('slicerTip')||'0')||0,
      /* „off" (0) keliauja kaip -1: variklyje nulis reiskia „numatytasis". */
      raftoSluoksniai:r('slicerRaft')==='0'?-1
                      :parseInt(r('slicerRaft')||String(raftoNumatytas()),10)
                       ||raftoNumatytas(),
      glotninimas:(r('slicerSmooth')||'on')!=='off'
    }
  };
}

/* „Reset“ - viena vieta, kur surasyta, kas yra numatytoji. Be jos zmogus,
   pasukiojes kelis jungiklius, nebeturetu kaip grizti, o „kaip buvo“ atmintinai
   neatsimenamas. */
/*
 * Tuscia rezultato eilute suskleidziama. Steta per stebetoja, o ne kiekvienoje
 * vietoje, kur rasomas `slicerProg`: tu vietu yra sesios, ir septinta kada nors
 * atsirastu be sitos eilutes (taip jau buvo su uzrakinimu - V 08-20).
 */
(function(){
  const pr=document.getElementById('slicerProg');
  const eil=pr&&pr.closest('.calRow');
  if(!pr||!eil)return;
  /* Pjaustant `slicerProg` istustinamas (eiga piesiama drobeje), tad be
     `sliceRunning` salygos eilute susiskleistu visam pjaustymui, o pabaigoje
     staiga issitiestu ir pastumtu parametrus bei faktus - butent tada, kai
     zmogus ziuri i rezultata (pagavo printerio sesija 09-03). */
  const tikrink=()=>eil.classList.toggle('tuscia',
    !(pr.textContent||'').trim() && !sliceRunning);
  window.slicerResRowSync=tikrink;
  tikrink();
  new MutationObserver(tikrink).observe(pr,{childList:true,characterData:true,subtree:true});
})();

(function(){
  const a=document.getElementById('slicerParamsReset');
  if(a)a.addEventListener('click',e=>{e.preventDefault();slicerParamaiReset();});
  /* Numatytosios statomos cia, o ne zymeje: rafto reiksme skaiciuojama is
     sluoksnio aukscio, tad markup'e jos ir negali buti. */
  slicerParamaiReset();
})();

/* Kokie parametrai nustatyti dabar - vienu tekstu. Reikia tik palyginimui:
   „Reset“ turi panaikinti rezultata TIK tada, kai jis is tikro ka nors pakeite,
   o ne kaskart, kai i ji paspaudziama.
   Vardai imami IS PACIO bloko, o ne surasomi ranka: ranka surasytas sarasas yra
   tas pats spastas, kaip klausytojas ties vienu jungikliu - septintas parametras
   i parasa nepatektu, „Reset“ jo nepamatytu, ir „Send to printer“ liktu gyvas su
   failu, supjaustytu kitais nustatymais (pagavo printerio sesija 09-03). */
/* Isimtis viena - tie, kurie pjaustymo nekeicia (FIT BY, SIZE). Jie is parašo
   iskerpami VARDU, o ne atrenkami i sarasa, tad naujas pjaustymo parametras vis tiek
   pateks i parasa pats. */
/* Automatinis gulimas (Fit flat, Fit for supports) su „no" neaktyvus; rankiniai
   irankiai lieka. Busena imama is kaimyno `slicerFlat`: jis rodo, ar irankiai siuo
   metu apskritai atrakinti (modelis ikeltas, niekas nesisuka). */
function slicerAutoFitUzraktas(){
  const ref=$('slicerFlat');
  ['slicerAutoFit','slicerAutoFitPro'].forEach(id=>{const b=$(id);
    if(b&&ref)b.disabled=ref.disabled||slicerBeAtramu();});
}
/* Su „no" numatytoji - be rafto (V 09-19: „jei suportu nera - nieko nera"), bet
   pasirinkti galima. Grizus i regular / tree „off" nebegalimas, tad grazinamas
   raftas, kuris buvo pries „no". */
let slicerRaftasPriesNo=null;
function slicerRaftasPagalAtramas(){
  const pasirink=v=>{const el=document.querySelector('input[name=slicerRaft][value="'+v+'"]');
                     if(el)el.checked=true;};
  if(slicerBeAtramu()){
    slicerRaftasPriesNo=slicerPasirinkta('slicerRaft',String(raftoNumatytas()));
    pasirink('0');
  }else if(slicerRaftasIsjungtas()){
    pasirink(slicerRaftasPriesNo&&slicerRaftasPriesNo!=='0'?slicerRaftasPriesNo:String(raftoNumatytas()));
  }
}
function slicerParamaiParasas(){
  return [...document.querySelectorAll('#slicerParams input:checked')]
    .filter(e=>!SLICER_NE_PJOVIMO.test(e.name))
    .map(e=>e.name+'='+e.value).join('|');
}

function slicerParamaiReset(){
  const pries=slicerParamaiParasas();
  const buvoFit=slicerFitBy(), buvoSize=slicerSizeMode();
  const zym={slicerSupType:'regular',slicerSupDens:'1',slicerPlace:'auto',
             slicerTip:'0',slicerRaft:String(raftoNumatytas()),slicerSmooth:'on',
             slicerFitBy:'flat',slicerSize:'keep'};
  Object.keys(zym).forEach(n=>{
    const el=document.querySelector('input[name='+n+'][value="'+zym[n]+'"]');
    if(el)el.checked=true;
  });
  if(pries!==slicerParamaiParasas())slicerInvalidate();
  slicerStep();
  if(!(typeof slicerOut!=='undefined'&&slicerOut))slicerSupportFacts(null);
  /* Radijo zymejimas is kodo `change` ivykio nesukelia - tad Reset turi pritaikyti
     FIT BY / SIZE pats, kaip ir rankinis perjungimas. Pradzioje (`slicerRaw` dar nera)
     `slicerPerjungtas` tiesiog nieko nedaro. */
  if(buvoSize!==slicerSizeMode())slicerPerjungtas('slicerSize');
  if(buvoFit!==slicerFitBy())slicerPerjungtas('slicerFitBy');
}
