  /* ---- Tiltelis sliceriui (0.17 SL-mod) --------------------------------------
     Visa scena, kamera, pjuvis ir three.js krovimas jau yra virsuje - sliceriui
     truksta tik keliu duru i ja. Modelio tinklelis ateina ne is SD sluoksniu, o
     tiesiai is naršyklėje supjaustyto STL, tad jam reikia savo iejimo.
     Perkelta is experimental2, kur ta grandine buvo isbandyta ant gelezies. */
  let supMesh=null;
  /* Mygtukai, kurie turi prasme TIK supjaustytiems duomenims. Sliceryje jie
     slepiami (nera ko pjauti, nera voksleliu), o gl3dShow juos grazina. */
  /* `gl3dCage` cia NEBERA: narvas sliceryje pagal nutylejima isjungtas, bet
     mygtukas turi likti - kitaip jo niekaip neijungsi (V 08-19). */
  const SLICER_HIDE=['gl3dDet','gl3dClip','gl3dRaw'];

  // Modelio tinklelis is slicerio (Float32Array pozicijos). home===false: tas pats
  // modelis, tik pakeistas - kameros neliesti.
  window.gl3dMesh=(positions,home)=>{
    try{
      if(!ren)init();
      const cv=$('printPreviewCanvas');
      host.style.display='block';          // PRIES matavima, kitaip clientWidth=0
      const w=host.clientWidth||cv.clientWidth||720,h=host.clientHeight||cv.clientHeight||420;
      ren.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();
      if(mesh){scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();}
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.BufferAttribute(positions,3));
      geo.computeVertexNormals();
      mesh=new T.Mesh(geo,new T.MeshStandardMaterial({color:0xe8720c,roughness:.55,
        metalness:.12,side:T.DoubleSide}));
      scene.add(mesh);
      /* Kesas privalo nusimusti: kitas iprastos perziuros piesimas kitaip parodytu
         SLICERIO tinkleli kaip jau paruosta modeli (tas pats raštas kaip build()). */
      key3d='';framedFor='';
      geo.computeBoundingBox();
      const bb=geo.boundingBox,ctr=new T.Vector3(),sz=new T.Vector3();
      bb.getCenter(ctr);bb.getSize(sz);
      if(home!==false&&typeof setHome==='function')setHome(ctr,Math.max(sz.x,sz.y,sz.z));
      /* Valdikliu grupes. Perkeldamas si gabala pirma karta juos PRALEIDAU, tad
         slicerio rezime likdavo tik apatine irankiu juosta, o sukimo, stumimo ir
         priartinimo padai nepasirodydavo - modelio nebuvo kaip pasukti (V 08-17).
         Kiekvienam savas display: zoom yra flex, pagalba block, padai grid. */
      const rodyk=id=>{const e=$(id);if(e)e.style.display=
        (id==='gl3dZoom'||id==='gl3dZoomCorner')?'flex':(id==='gl3dHelp'?'block':'grid');};
      rodyk('gl3dHelp');rodyk('gl3dPad');rodyk('gl3dRot');rodyk('gl3dZoom');rodyk('gl3dZoomCorner');
      /* ...bet plokscias vaizdas turi savo taisykles, ir jos - paskutines. */
      if(window.slicerViewChrome)window.slicerViewChrome();
      /* Priartinimo grupeje pas MUS gyvena ir narvas, pjuvis, vokseliai bei
         detalus vaizdas - experimental2 ju ten neturejo. Visi keturi turi prasme
         tik SUPJAUSTYTIEMS duomenims: sliceryje dar nera ka pjauti nei rodyti
         vokseliais, o „detalus vaizdas" dar ir maisosi su slicerio „minkstinimu"
         (panasi ikona, kitas dalykas). Be to su sesiais mygtukais grupe
         persidengia su irankiu juosta (V 08-17). Paliekam tik priartinima. */
      SLICER_HIDE.forEach(id=>{const e=$(id);if(e)e.style.display='none';});
      /* Pjuvio juosta priklauso ANKSTESNIAM modeliui: mygtuka sliceryje slepiam,
         o juosta likdavo gulėti skersai viso vaizdo (V 08-19). Ji rodoma per
         `on` klase, tad uztenka jos nuimti - inline `display` uzrakintu juosta
         visam laikui. Pati pjuvi irgi isjungiam: kito modelio aukstis su siuo
         neturi nieko bendro. */
      {const bar=$('gl3dClipBar'); if(bar)bar.classList.remove('on');
       const cb=$('gl3dClip'); if(cb)cb.classList.remove('on');
       if(typeof window.gl3dClip==='function')window.gl3dClip(null);}
      // Lango didinimas: sliceryje jis lygiai toks pat naudingas, kaip perziuroje.
      if(typeof setStageGrowUI==='function')setStageGrowUI(true);
      clipTaikyk();                        // medziaga nauja - pjuvis is naujo
      ren.render(scene,cam);
      return true;
    }catch(e){return false;}
  };

  /* Atramos - ATSKIRA medziaga ir spalva, ne to paties tinklelio dalis: V 08-16
     pastebejo, kad be to nesimato, kur baigiasi detale ir prasideda atrama. */
  /* Kur dabar pjaunama. `null` = nepjaunama. Ta pati plokstumos objekta duoda
     pultas (jos `constant` keiciasi velkant slankikli), tad cia laikom nuoroda. */
  let supPlanes=null;
  window.gl3dSupClip=pl=>{
    supPlanes=pl?[pl]:null;
    if(supMesh){
      supMesh.material.clippingPlanes=supPlanes;
      supMesh.material.needsUpdate=true;
      if(scene&&cam&&ren)ren.render(scene,cam);
    }
    return true;
  };
  window.gl3dSupports=positions=>{
    if(!ren)return false;
    if(supMesh){scene.remove(supMesh);supMesh.geometry.dispose();
                supMesh.material.dispose();supMesh=null;}
    if(!positions||!positions.length){if(scene&&cam)ren.render(scene,cam);return false;}
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(positions,3));
    geo.computeVertexNormals();
    supMesh=new T.Mesh(geo,new T.MeshStandardMaterial({color:0x8fa8c8,roughness:.75,
      metalness:.05,side:T.DoubleSide}));
    /* Tas pats pjuvis kaip modeliui - kitaip slankiklis pjautu tik detale.
       Anksciau plokstuma cia buvo NUSIRASOMA nuo modelio ir tik kurimo metu:
       jei atramos atsirasdavo iki pirmo pjovimo (o su WASM jos ateina veliau,
       atskiru atsakymu), jos likdavo neapkirptos visam laikui. Dabar ja laiko
       tiltas, o pultas tik praneša, kai ji keiciasi. */
    supMesh.material.clippingPlanes=supPlanes;
    scene.add(supMesh);
    if(scene&&cam)ren.render(scene,cam);
    return true;
  };

  // Kadruoja modeli KARTU su atramomis (gl3dFrameModel mato tik modeli).
  window.gl3dFrameAll=()=>{
    if(!ren||!scene||!cam)return false;
    const box=new T.Box3();
    for(const m of [mesh,supMesh]) if(m){
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox);
    }
    if(box.isEmpty())return false;
    const c=new T.Vector3(),s=new T.Vector3();
    box.getCenter(c);box.getSize(s);
    return frameBox(c,s.x/2,s.y/2,s.z/2);
  };

  // Sliceris pakeite tinkleli uz musu nugaros - kitas piesimas privalo persistatyti.
  window.key3dReset=()=>{key3d='';framedFor='';};

  /* ---- „Place on face" durys (SL-face) --------------------------------------
     Pultui reikia dvieju dalyku, kuriu is savo failo neprisieks: KURIS trikampis
     yra po kursoriumi ir kaip paryskinti rasta sienele. Abu gyvena cia, nes cia
     yra ir scena, ir `T`.
     Trikampio NUMERIS (ne normale) - samoningai: scenos tinklelis yra tie patys
     trikampiai ta pacia tvarka, tik kitomis asimis (`toSceneMesh`), tad pultas
     normalę susiskaiciuoja ZALIAME modelyje ir asiu vertimo niekur nebelieka. */
  let hiMesh=null, faceOn=false, faceCb=null, faceTri=-1, faceFrom=null, faceRay=null;
  /* Kadro koalescencijos busena - prie kitu, o ne prie savo klausytojo: `gl3dFaceMode`
     ja irgi nuleidzia, o kintamasis, deklaruotas uz ji faile, butu trapus. */
  let faceKadras=0, facePaskutinis=null;

  window.gl3dFacePick=(cx,cy)=>{
    if(!ren||!cam||!mesh)return null;
    const el=ren.domElement,r=el.getBoundingClientRect();
    if(!r.width||!r.height)return null;
    /* Savas raycaster'is, nors zymejimo irankis sale turi savo: jo busena
       nustatoma kiekvieno kvietimo metu, tad dalintis butu saugu, bet du irankiai
       viename objekte yra kaip tik tas bendrinimas, kuris veliau virsta klaida. */
    if(!faceRay)faceRay=new T.Raycaster();
    faceRay.setFromCamera(new T.Vector2(((cx-r.left)/r.width)*2-1,
                                        -(((cy-r.top)/r.height)*2-1)),cam);
    /* TIK modelis: atramu dar nera (pastatymas vyksta pries pjaustyma), o padas,
       narvas ir plokste nera daikto sienelės. */
    const hits=faceRay.intersectObject(mesh,false);
    if(!hits.length||hits[0].faceIndex===undefined)return null;
    return {tri:hits[0].faceIndex};
  };

  /* Paryskinimas. `null` nuima. Pozicijos - SCENOS koordinatemis (pultas verčia
     pats per `toSceneMesh`), tad cia nieko neperskaiciuojam. */
  window.gl3dFaceHi=positions=>{
    if(!ren||!scene)return false;
    if(hiMesh){scene.remove(hiMesh);hiMesh.geometry.dispose();
               hiMesh.material.dispose();hiMesh=null;}
    if(positions&&positions.length){
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.BufferAttribute(positions,3));
      hiMesh=new T.Mesh(geo,new T.MeshBasicMaterial({color:0x3ddc84,transparent:true,
        opacity:.62,side:T.DoubleSide,depthWrite:false,
        /* Sienele guli TIKSLIAI ant modelio pavirsiaus, tad be poslinkio ji
           mirgetu (z-fight) - su kameros judesiu issijungdama ir isijungdama. */
        polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
      scene.add(hiMesh);
    }
    if(scene&&cam)ren.render(scene,cam);
    return true;
  };

  /* Rezimas. Vaizdas SUKASI kaip visada - velkimas lieka velkimu, o sienelę renka
     tik bakstelejimas (judesys ≤6 px). Pirmas bandymas buvo kitoks: `pointerdown`
     stabdydavo orbita, kaip zymejimo irankyje. Stendas parode, kodel taip negalima -
     ant kronsteino is tos kameros puses buvo matomos TIK sienelės, ant kuriu stoveti
     negalima, o pasukti vaizdo nebuvo kaip: zmogus uzstringa rezime, kuriame
     nieko negali pasirinkti.
     Klausom `host` su `capture`: orbitos klausytojai sedi ant pacios drobes, tad
     tevo gaudymo fazeje mes esam pirmi - tiek, kad nuspresti, ar sis paspaudimas
     yra pasirinkimas. */
  window.gl3dFaceMode=(on,cb)=>{
    faceOn=!!on; faceCb=on?cb:null; faceTri=-1; faceFrom=null;
    /* Suplanuotas kadras isjungus butu paskutinis sauvalės gurkšnis: jis dar
       kviestu jau nuimta atgalini kvietima. */
    if(faceKadras){cancelAnimationFrame(faceKadras);faceKadras=0;}
    facePaskutinis=null;
    host.style.cursor=faceOn?'crosshair':'';
    if(!faceOn)window.gl3dFaceHi(null);
    return true;
  };

  /* Pelė duoda iki 60 judesiu per sekunde, o vienas pataikymas i 300 tukst.
     trikampiu modeli kainuoja ir raycast'a, ir sienelės paieska - tad per kadra
     darom ne daugiau vieno. Be sito eilė auga greiciau, nei spejam skaiciuoti, ir
     paryskinimas pradeda veluoti nuo kursoriaus. */
  host.addEventListener('pointermove',e=>{
    if(!faceOn||!faceCb)return;
    if(e.target.closest('button,input,a,#gl3dPop,#gl3dLayer'))return;
    facePaskutinis={x:e.clientX,y:e.clientY};
    if(faceKadras)return;
    faceKadras=requestAnimationFrame(()=>{
      faceKadras=0;
      if(!faceOn||!faceCb||!facePaskutinis)return;
      const h=window.gl3dFacePick(facePaskutinis.x,facePaskutinis.y);
      const tri=h?h.tri:-1;
      if(tri===faceTri)return;            // tas pats trikampis - nera ko skaiciuoti
      faceTri=tri;
      faceCb({ka:'virs',tri:tri});
    });
  },true);
  /* Pele isejo is vaizdo - paryskinimas nuimamas. Kitaip uzsidegusi sienele
     liktu sviesti tol, kol pele grizta, ir atrodytu kaip jau padarytas
     pasirinkimas. */
  host.addEventListener('pointerleave',()=>{
    if(!faceOn||!faceCb)return;
    if(faceTri===-1)return;
    faceTri=-1;
    faceCb({ka:'virs',tri:-1});
  },true);
  host.addEventListener('pointerdown',e=>{
    if(!faceOn||!faceCb)return;
    /* Renkasi tik kairys mygtukas arba VIENAS pirstas: desinys stumia vaizda, o
       antras pirstas reiskia stumima ar artinima - tada ir pirmojo bakstelejimas
       nebegalioja. */
    if(!e.isPrimary||e.button!==0){faceFrom=null;return;}
    if(e.target.closest('button,input,a,#gl3dPop,#gl3dLayer'))return;
    /* ⚠️ Jokio `stopPropagation`: orbitai paspaudimas PRIVALO ateiti, kitaip
       vaizdo nebeapsuksi (zr. komentara prie `gl3dFaceMode`). Mes tik
       uzsirasom, kur pirstas nusileido. */
    faceFrom={x:e.clientX,y:e.clientY};
  },true);
  host.addEventListener('pointerup',e=>{
    if(!faceOn||!faceCb||!faceFrom)return;
    const nuo=faceFrom; faceFrom=null;
    /* Velkimas - vaizdo sukimas, ne pasirinkimas: toks judesys reiskia „norejau
       pasukti", o ne „noriu si pavirsiu". */
    if(Math.abs(e.clientX-nuo.x)+Math.abs(e.clientY-nuo.y)>6)return;
    /* ⚠️ Ir cia jokio `stopPropagation`: orbita nuspaudima jau uzsirase, tad be
       `pointerup` ji liktu ta pirsta laikyti nuspausta - vaizdas suktusi paskui
       pele be mygtuko, o telefone vienas pirstas stumtu, uzuot sukes (3.8.1). */
    const h=window.gl3dFacePick(e.clientX,e.clientY);
    faceCb({ka:'imk',tri:h?h.tri:-1});
  },true);
  /* Narsykle gesta atsieme (slinkimas, skambutis) - pasirinkimo nebera. */
  host.addEventListener('pointercancel',()=>{faceFrom=null;},true);