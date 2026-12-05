/* #93: GPU peržiūra, kai pavyksta gauti three.js. Pakopos: SD -> CDN -> drobė.
   Tinklelis TAS PATS, kurį piešia drobė (smMesh) - taisyklė „vienas algoritmas"
   galioja: keičiasi tik piešėjas, ne geometrija. */
(async()=>{
  let T=null,src='';
  const tryLoad=async(u,label)=>{try{const m=await import(u);src=label;return m;}catch(e){return null;}};
  /* Bendras moduliu kroviklis (0.17 SL-mod). Pirma printerio kortele, tada musu
     gh-pages - tas pats kelias, kaip three.js: be interneto veikia, o su juo
     pasiima, jei kortelej dar nera.
     URL turi buti PRISEGTAS prie versijos, ne „slicer.js": 08-16 lygiagreti sesija
     po tuo pačiu vardu paskelbe 2.0.1-dev, kuris nebeeksportuoja parseSTL,
     autoOrient, fitCheck, bounds, toSceneMesh, supportMesh - t. y. butent to, ka
     pultas kviecia. `?v=` yra tik keso lauziklis, versijos jis NEparenka. */
  window.loadModule=async(name,ver,cdnUrl)=>{
    /* KORTELĖS versija nusveria i firmware iraSyta konstanta. Kortelėje telpa
       vienas rinkinys, tad jis ir yra pasirinkimas: idiegei 3.2.1 - suksi 3.2.1,
       gryzai i 3.2.0 - suksi 3.2.0, ir jokio „idiegta viena, sukama kita".
       Taikoma TIK sliceriui - three.js cia neliecia. */
    const pradinis={name:name,ver:ver,cdn:cdnUrl};
    let kortTuscia=false;
    if(name.indexOf('slicer-')===0&&window.slicerCardVer){
      const kort=await window.slicerCardVer();
      kortTuscia=!kort;
      if(kort&&kort!==ver&&name.indexOf(ver)>0){
        name=name.split(ver).join(kort);
        if(cdnUrl)cdnUrl=cdnUrl.split(ver).join(kort);
        ver=kort;
      }
    }
    const sdUrl='/lib/'+name+'.js?v='+ver;
    /* Kortele sako, kad modulio NERA, - tada pirma internetas. `/lib/*` naršyklė laiko
       savaite (`immutable`), tad is „kortelės" jis dar ilgai krautusi is savo podelio, net
       kai kortele pakeista ar suformatuota, ir kopijavimas atgal nepasileistu niekada
       (rado printerio sesija 09-17, modulis istrintas is SD). Be interneto podelis lieka
       atsarga: sliceris veikia, o kopijuos kita karta. */
    let used=cdnUrl, mod=null;
    if(kortTuscia&&cdnUrl)mod=await tryLoad(cdnUrl,'web');
    if(!mod){used=sdUrl;mod=await tryLoad(sdUrl,'SD');}
    if(!mod&&cdnUrl&&!kortTuscia){used=cdnUrl;mod=await tryLoad(cdnUrl,'web');}
    /* Kortelės versija neuzsikrove (senas pultas, naujas modulis, sugadintas
       rinkinys) - griztam prie tos, kuria zino firmware. Geriau sena veikianti
       nei jokia. */
    if(!mod&&pradinis.ver!==ver){
      name=pradinis.name; ver=pradinis.ver; cdnUrl=pradinis.cdn;
      used='/lib/'+name+'.js?v='+ver; mod=await tryLoad(used,'SD');
      if(!mod&&cdnUrl){used=cdnUrl;mod=await tryLoad(cdnUrl,'web');}
    }
    /* Pasiemem is interneto - vadinasi, kortelej jo nera. Idedam ta pati automata,
       kaip three.js: kitas kartas jau veiks ir be tinklo (V 08-21). Tyliai, fone,
       ir tik tada, kai printeris nespausdina - patikras daro `slicerCacheToSD`. */
    if(mod&&used===cdnUrl&&name.indexOf('slicer-')===0&&window.slicerCacheToSD)
      setTimeout(()=>{try{slicerCacheToSD(ver,false);}catch(e){}},1500);
    /* Kuris saltinis realiai laimejo. Defekto ataskaitai to reikia: „2.0.2" dar
       nepasako, ar tai kortelės kopija, ar gh-pages - o tai skirtingi failai. */
    try{window.__modUrl=window.__modUrl||{};window.__modUrl[name]=mod?used:'';}catch(e){}
    return mod;
  };
  /* Musu pačių paskelbta, prie versijos prisegta kopija - tas pats saltinis,
     kuriuo printeris jau pasitiki firmware atnaujinimams. Svetimas CDN
     nenaudojamas: pultas si faila importuoja kaip SAVO origin'o skripta,
     tad jo turinys turi keistis tik su musu release'u (V 08-12). */
  const LIB='https://slibbinas.github.io/TinyMakerWifi/lib/three-0.160.0.min.js';
  /* Suspausta kopija publikuojam MES: printeris tikrina jos SHA-256, tad
     narsykle turi persiusti butent siuos baitus. Anksciau spaude pati
     narsykle - rezultatas kaskart kitoks, jokia suma neimanoma. */
  const LIBGZ=LIB+'.gz';
  T=await tryLoad('/lib/three.js?v=0.160.0','SD');   // versija URL'e: immutable kesas
  if(!T)T=await tryLoad(LIB,'web');
  if(!T)return;                                  // lieka drobė - viskas veikia kaip veikė
  /* Paėmę iš interneto - įrašom į SD, kad kitą kartą veiktų ir be jo (V idėja).
     Spaudžiam naršyklėje: spausdintuvui lieka tik įrašyti ~170 KB. */
  if(src==='web')(async()=>{
    try{
      // CompressionStream nebereikia - imam jau suspausta musu faila.
      // Spausdinant printeris siuntini vis tiek atmes, bet KUNA perskaitys -
      // 170 KB uzblokuotu loop'a 1-2 s (auditas 08-12).
      // Fail-closed: kol statuso dar nezinom (pirmas atidarymas), NEsiunciam -
      // kitaip 170 KB kunas galetu nukristi vidury spaudinio (auditas 08-12).
      if(!statusData||statusData.busy)return;
      const r=await fetch(LIBGZ); if(!r.ok)return;
      const gz=await r.blob();
      if(gz.size<50000||gz.size>250000)return;   // ne tas failas - nesiunciam
      const fd=new FormData(); fd.append('file',gz,'three.js.gz');
      await fetch('/api/lib/three',{method:'POST',body:fd,headers:{'X-TinyMaker':'1'}});
    }catch(e){}                                  // nepavyko - kitą kartą vėl CDN
  })();
  const MX=40.8,MY=30.6,MZ=68;
  const host=$('gl3d');
  let ren,scene,cam,mesh,key3d='',framedFor='',setHome=null,setView=null,cage=null,plate=null,baseLine=null;
  /* Narvo busena issaugoma: tas, kuriam patinka svarus vaizdas, jo neperjunginetu
     kas atidaryma (V 08-13). */
  let CAGE_ON=(()=>{try{return localStorage.getItem('tmViewCage')!=='0';}catch(e){return true;}})();
  window.gl3dCageOn=()=>CAGE_ON;
  window.gl3dCage=on=>{CAGE_ON=!!on;try{localStorage.setItem('tmViewCage',on?'1':'0');}catch(e){}
    if(cage)cage.visible=CAGE_ON;
    if(window.gl3dFrameAuto)gl3dFrameAuto();   // kadras seka tai, kas liko matoma
    return CAGE_ON;};
  const init=()=>{
    ren=new T.WebGLRenderer({antialias:true,alpha:false});
    ren.setPixelRatio(Math.min(devicePixelRatio,2));
    host.appendChild(ren.domElement);
    scene=new T.Scene();
    scene.background=new T.Color(0x151517);   // tikroji reiksme - gl3dTheme() zemiau
    cam=new T.PerspectiveCamera(38,16/9,1,600);
    cam.position.set(62,-58,42);
    /* Savas orbitas: OrbitControls butu antra priklausomybe su bare
       specifier'iu, o mums reikia laisvai rinktis SD/CDN. */
    /* Kampas suderintas su musu pacio piesiniu (isoPt), kad kraunantis
       rodoma deze ir uzsikroves 3D ziuretu is TO PATIES kampo. Anksciau
       yaw buvo neigiamas - kamera stovejo prie priesingo dezes kampo, ir
       vaizdas persiversdavo uzsikrovus (V 08-12).
         yaw   +45 deg  - tas pats artimasis kampas kaip isoPt (x-y, x+y)
         pitch  - TAS PATS CAM_PITCH kaip 2D vaizde (vienas skaicius abiem, zr. ten). */
    const DEF={yaw:Math.PI/4,pitch:CAM_PITCH,dist:96,tgt:new T.Vector3(0,0,0)};
    let yaw=DEF.yaw,pitch=DEF.pitch,dist=DEF.dist;
    const tgt=new T.Vector3(0,0,0);
    /* Zvilgsnis sukasi apie TASKA, ne apie nuli: kitaip pastumus modelis
       nuplauktu uz kadro, o priartines matytum tik viena vieta (V 08-12). */
    const place=()=>{
      cam.position.set(tgt.x+dist*Math.cos(pitch)*Math.sin(yaw),
                       tgt.y+dist*Math.sin(pitch),
                       tgt.z+dist*Math.cos(pitch)*Math.cos(yaw));
      cam.lookAt(tgt);
    };
    place();
    /* Naujas modelis - naujas 'namu' taskas ir atstumas, kad viskas telptu. */
    setHome=(c,size)=>{
      DEF.tgt.copy(c); tgt.copy(c);
      DEF.dist=dist=Math.max(45,Math.min(220,size*2.6+28));
      yaw=DEF.yaw; pitch=DEF.pitch; place();
    };
    /* Tas pats, tik atstumas paduodamas tiesiai: turio kadravimui jis skaiciuojamas
       is lango proporcijos, o ne is modelio dydzio (zr. gl3dFrameVolume). */
    setView=(c,d)=>{
      DEF.tgt.copy(c); tgt.copy(c);
      DEF.dist=dist=Math.max(45,Math.min(400,d));
      yaw=DEF.yaw; pitch=DEF.pitch; place();
    };
    const el=ren.domElement;
    el.style.touchAction='none';el.style.cursor='grab';
    const pts=new Map();
    let mode='',last=null,lastGap=0;
    const mid=()=>{let x=0,y=0;pts.forEach(p=>{x+=p.x;y+=p.y;});return {x:x/pts.size,y:y/pts.size};};
    const gap=()=>{const a=[...pts.values()];return Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);};
    /* Pastumimas kameros plokstumoje: kiek pikselio, tiek ir milimetru pagal
       atstuma - artinant judesys darosi smulkesnis, kaip ir tikimasi. */
    const pan=(dx,dy)=>{
      const k=dist*0.0016;
      const r=new T.Vector3(), u=new T.Vector3();
      cam.matrixWorld.extractBasis(r,u,new T.Vector3());
      tgt.addScaledVector(r,-dx*k); tgt.addScaledVector(u,dy*k);
      place();
    };
    el.addEventListener('pointerdown',e=>{
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
      mode = pts.size>1 ? 'pan' : ((e.button===2||e.button===1||e.shiftKey)?'pan':'rot');
      last = pts.size>1 ? mid() : {x:e.clientX,y:e.clientY};
      if(pts.size>1)lastGap=gap();
      el.style.cursor = mode==='pan'?'move':'grabbing';
    });
    el.addEventListener('pointermove',e=>{
      if(!pts.has(e.pointerId))return;
      pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(pts.size>1){
        const m=mid(), g=gap();
        pan(m.x-last.x,m.y-last.y);
        // Suemimas artina i pirstu vidury esanti taska - kaip ratukas i zymekli.
        if(lastGap>0)zoomAt(lastGap/g,m.x,m.y);
        last=m;lastGap=g;place();return;
      }
      const dx=e.clientX-last.x, dy=e.clientY-last.y;
      if(mode==='pan')pan(dx,dy);
      else{yaw-=dx*0.008;pitch=Math.max(-1.4,Math.min(1.4,pitch+dy*0.006));place();}
      last={x:e.clientX,y:e.clientY};
    });
    const up=e=>{pts.delete(e.pointerId);
      if(pts.size===1)last=mid(); if(pts.size===0){mode='';el.style.cursor='grab';}};
    el.addEventListener('pointerup',up); el.addEventListener('pointercancel',up);
    el.addEventListener('contextmenu',e=>e.preventDefault());   // desine pele = pastumimas
    // 10 % zingsnis sokdavo nuo mazo iskart prie didelio - 4 % leidzia
    // artinti tolygiai (V 08-12).
    const zoomBy=f=>{dist=Math.max(30,Math.min(260,dist*f));place();};
    /* Artinimas I TA VIETA, kur rodo pele (V 08-13: „nutaikai i daikto viduri, o daiktas
       pakyla"). Be jokio susikirtimu skaiciavimo: taskas po zymekliu imamas TAIKINIO
       plokstumoje, ir taikinys pastumiamas tiek, kiek tas taskas butu pabeges pasikeitus
       atstumui. Pirsto suemimui - tas pats, tik vietoj zymeklio imamas dvieju pirstu
       vidurys. Ekrano centre elgsena nesikeicia. */
    const zoomAt=(f,cx,cy)=>{
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height)return zoomBy(f);
      const before=dist;
      dist=Math.max(30,Math.min(260,dist*f));
      const k=1-dist/before;                       // kiek „susitrauke" atstumas
      if(k){
        const ndcX=((cx-r.left)/r.width)*2-1, ndcY=-(((cy-r.top)/r.height)*2-1);
        const t=Math.tan(cam.fov*Math.PI/360)*before;
        const right=new T.Vector3(), up2=new T.Vector3();
        cam.matrixWorld.extractBasis(right,up2,new T.Vector3());
        tgt.addScaledVector(right, ndcX*t*cam.aspect*k);
        tgt.addScaledVector(up2,   ndcY*t*k);
      }
      place();
    };
    /* Ratukas skaiciuojamas PO IVYKI, o Logitech vienu pasukimu ju siuncia
       apie desimt - todel 4 % virsdavo ~50 %. Normalizuojam vienetus
       (pikseliai/eilutes/puslapiai), ribojam vieno ivykio poveiki ir
       paliekam ~3 %: pilnas pasukimas ~30 % (V praso x1.5, 08-12). */
    el.addEventListener('wheel',e=>{e.preventDefault();
      const unit=e.deltaMode===1?16:(e.deltaMode===2?400:1);
      const step=Math.max(-1,Math.min(1,(e.deltaY*unit)/120));
      zoomAt(Math.exp(step*0.033),e.clientX,e.clientY);},{passive:false});
    /* Telefone hover'io nera - bakstelejimas atidaro ir uzdaro. */
    const hp=$('gl3dHelp'), hb=$('gl3dHelpBtn');
    hb.addEventListener('pointerdown',e=>e.stopPropagation());
    hb.addEventListener('click',e=>{e.stopPropagation();hp.classList.toggle('on');});
    /* Bakstelejimas i PATI burbula ji uzdaro: telefone jis uzima beveik visa
       langa, ir ranka natūraliai keliauja i ji, o ne atgal i klaustuka. Iki
       tol vienintelis kelias buvo bakstelet kur nors salia (V 08-12). */
    const hbx=$('gl3dHelpBox');
    if(hbx){
      hbx.addEventListener('pointerdown',e=>e.stopPropagation());
      hbx.addEventListener('click',e=>{e.stopPropagation();hp.classList.remove('on');});
    }
    el.addEventListener('pointerdown',()=>hp.classList.remove('on'));

    /* Rodykliu kryzius: matomas valdymas tiems, kas nezino apie desine pele. */
    $('gl3dPad').addEventListener('pointerdown',e=>e.stopPropagation());
    /* Sukimas ir priartinimas mygtukais - tiems, kas nezino apie pele. */
    const rot=$('gl3dRot'), zm=$('gl3dZoom'), zc=$('gl3dZoomCorner');
    rot.addEventListener('pointerdown',e=>e.stopPropagation());
    zm.addEventListener('pointerdown',e=>e.stopPropagation());
    if(zc)zc.addEventListener('pointerdown',e=>e.stopPropagation());
    rot.addEventListener('click',e=>{
      const d=e.target&&e.target.dataset&&e.target.dataset.rot; if(!d)return;
      e.stopPropagation();
      if(d==='l')yaw+=0.26; else if(d==='r')yaw-=0.26;
      else if(d==='u')pitch=Math.min(1.4,pitch+0.2);
      else if(d==='d')pitch=Math.max(-1.4,pitch-0.2);
      place();
    });
    /* Klausom ABIEJU: mygtukai gyvena kampineje grupeje, o juosta liko vaizdo
       jungikliams. Perkeliant juos klausytojas buvo likes ant senos grupes, tad
       is SD ikeltoje perziuroje +/- nustojo veike (V 08-20). */
    const zoomKlik=e=>{
      const d=e.target&&e.target.dataset&&e.target.dataset.zoom; if(!d)return;
      e.stopPropagation(); zoomBy(d==='in'?1/1.08:1.08);
    };
    zm.addEventListener('click',zoomKlik);
    if(zc)zc.addEventListener('click',zoomKlik);
    $('gl3dPad').addEventListener('click',e=>{
      const d=e.target&&e.target.dataset&&e.target.dataset.pan; if(!d)return;
      e.stopPropagation();
      const step=40;
      /* Sliceryje kadras turi apimti ir ATRAMAS: be narvo `gl3dFrameAuto` mato tik
         paty modeli, tad supjaustytame vaizde mygtukas atrodydavo negyvas - vaizdas
         beveik nepasikeisdavo, o atramos likdavo uz kadro (V 08-20). */
      const kadras=()=>(window.slicerOwnsPreview&&!gl3dCageOn()&&window.gl3dFrameAll)
                       ?gl3dFrameAll():(window.gl3dFrameAuto&&gl3dFrameAuto());
      if(d==='c'){ if(!kadras()){
                     yaw=DEF.yaw;pitch=DEF.pitch;dist=DEF.dist;tgt.copy(DEF.tgt);place();} }
      else if(d==='u')pan(0,step); else if(d==='d')pan(0,-step);
      else if(d==='l')pan(step,0); else if(d==='r')pan(-step,0);
    });
    /* Svelnus, tolygus apsvietimas. Anksciau apacios sklaidos spalva buvo tamsiai ruda
       (0x201810), o pagrindinis sviestuvas - 1.5: zemyn ziurintys pavirsiai krisdavo i
       purvina rudi, o perejimai buvo aitrus ir demeti (V 08-13: „perejimai paprastai
       nebuna labai ryskus"). Dabar apacia neutrali, kryptiniai sviestuvai nuleisti, o
       bendra sviesa pakelta - sesėliai lieka, tik nustoja buti dėmės. */
    scene.add(new T.AmbientLight(0xffffff,0.26));
    scene.add(new T.HemisphereLight(0xd6e4ff,0x3a3a42,0.78));
    const k=new T.DirectionalLight(0xffffff,0.95);k.position.set(40,-60,70);scene.add(k);
    const r=new T.DirectionalLight(0x8ab4ff,0.42);r.position.set(-50,40,-30);scene.add(r);
    const f=new T.DirectionalLight(0xffb070,0.30);f.position.set(-30,-40,-50);scene.add(f);
    /* Ta pati dėžė kaip drobėje - kadravimas sutampa, mastelis matomas (V 08-11).
       Dvi dalys atskirai: PLOKŠTĖ (apatinis staciakampis) ir NARVAS (stovai + virsus).
       Narva galima paslepti - tada modelis stovi ant plokstes ir niekas jo nekerta
       (V 08-13). Plokste lieka visada: be jos dingtu mastelis ir atramos taskas. */
    const _pt=a=>a.map(p=>new T.Vector3(p[0]-MX/2,p[2]-MZ/2,p[1]-MY/2));
    const gBase=new T.BufferGeometry().setFromPoints(_pt([[0,0,0],[MX,0,0],[MX,0,0],[MX,MY,0],
      [MX,MY,0],[0,MY,0],[0,MY,0],[0,0,0]]));
    const gCage=new T.BufferGeometry().setFromPoints(_pt([[0,0,MZ],[MX,0,MZ],[MX,0,MZ],[MX,MY,MZ],
      [MX,MY,MZ],[0,MY,MZ],[0,MY,MZ],[0,0,MZ],[0,0,0],[0,0,MZ],[MX,0,0],[MX,0,MZ],
      [MX,MY,0],[MX,MY,MZ],[0,MY,0],[0,MY,MZ]]));
    /* Plokstes kontūras - tos pacios saltos spalvos kaip pati plokste. Buvo rusvai
       oranzinis ir liko vienintele oranzine plokstes vieta (V pastebejo 08-14). */
    baseLine=new T.LineSegments(gBase,new T.LineBasicMaterial({color:0x8ea4b8}));
    scene.add(baseLine);
    cage=new T.LineSegments(gCage,new T.LineBasicMaterial({color:0x4a4a52}));
    cage.visible=CAGE_ON; scene.add(cage);
    /* Permatoma plokstuma: vien kontūras neduoda „stalo" pojucio - modelis atrode
       kabantis ore. Silpnas pilkas atspalvis pasako, kur pavirsius, ir neuzstoja
       modelio (V 08-13). `depthWrite:false` - kad nekapotu uz jos esanciu detaliu. */
    /* Ta pati salta melsvai pilka kaip 2D vaizduose (V 08-14) - viena plokste visur. */
    plate=new T.Mesh(new T.PlaneGeometry(MX,MY),
      new T.MeshBasicMaterial({color:0x788ca0,transparent:true,opacity:0.22,
                               side:T.DoubleSide,depthWrite:false}));
    plate.rotation.x=-Math.PI/2; plate.position.set(0,-MZ/2,0);
    scene.add(plate);
    /* Vaizdo vidus seka puslapio tema: sviesioje temoje juodas langas atrode kaip
       skyle (V 08-13). Linijos ir plokste persidazo kartu, kad kontrastas isliktu. */
    window.gl3dTheme=()=>{
      if(!scene)return;
      const dark=document.documentElement.getAttribute('data-theme')!=='light';
      scene.background=new T.Color(dark?0x151517:0xe2e6ea);
      if(cage)cage.material.color.setHex(dark?0x4a4a52:0xa8aeb6);
      if(baseLine)baseLine.material.color.setHex(dark?0x8ea4b8:0x6f8ba6);
      // Tos pacios dvi plokstes spalvos kaip pvSkin() 2D vaizduose (V 08-14).
      if(plate){plate.material.color.setHex(dark?0x788ca0:0x4a6078);
                plate.material.opacity=dark?0.22:0.18;}
      // Kontūras kartu su plokste - kitaip cia jis tuoj pat uzrasydavo nauja salta
      // spalva senaja rusva, ir 3D nesutapdavo su 2D (auditas 08-14).
    };
    gl3dTheme();
    (function loop(){requestAnimationFrame(loop);
      if(host.style.display==='none'||host.offsetParent===null)return;   // paslepta (ir tevas) - nekaitinam GPU
      ren.render(scene,cam);})();
  };
  const build=()=>{
    const m=smMesh(),{verts,quads,Wi,Hi,Di}=m,mh=slicesCache.modelH;
    const k=slicesCache.name+':'+m.key;
    if(k===key3d)return true;
    key3d=k;
    /* Plokste - dezes apacioje. Apverstas vaizdas („as printed") isimtas 08-14, tad
       cia nebeliko ka sekti; tas pats 2D puseje per plateZFor(). */
    { if(plate)plate.position.y=-MZ/2;
      if(baseLine)baseLine.position.y=0; }
    if(mesh){scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();}
    const pos=new Float32Array(verts.length),idx=[];
    for(let i=0;i<verts.length;i+=3){
      const t=(verts[i+2]-1)/(Di-1);          // -1: lauko apvadas
      pos[i]=(verts[i]-1)/(Wi-1)*MX-MX/2;
      pos[i+1]=t*mh-MZ/2;
      pos[i+2]=(verts[i+1]-1)/(Hi-1)*MY-MY/2;
    }
    for(let q=0;q<quads.length;q+=4)idx.push(quads[q],quads[q+1],quads[q+2],quads[q],quads[q+2],quads[q+3]);
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setIndex(idx);geo.computeVertexNormals();
    /* Matine derva, ne metalas: 0.55/0.12 duodavo aitrius blizgesius ant laipteliuoto
       pavirsiaus - butent jie ir atrode kaip dėmės (V 08-13). */
    mesh=new T.Mesh(geo,new T.MeshStandardMaterial({color:0xe8720c,roughness:.92,
      metalness:0,side:T.DoubleSide}));
    scene.add(mesh);
    /* Zvilgsnis - i MODELI, ne i turio vidurį: (0,0,0) yra 68 mm dezes
       centras, kabantis tuscioje erdveje virs 24 mm kaukoles, tad artinant
       vaizdas lindo i niekur (V 08-12). Atstumas irgi pagal modelio dydi. */
    geo.computeBoundingBox();
    /* Kadras - VISAS spausdinimo turis, ne vien modelis (V 08-13). Anksciau kamera
       prilipdavo prie modelio, tad deze uzsikrovus buvo kito dydzio nei ta, kuri
       nupiesta krovimo metu ir miniatiuroje - vaizdas soktelėdavo. Dabar 2D ir 3D
       rodo ta pati kadra, o modelis stovi turyje tokio dydzio, koks yra is tikruju.
       Priartinti visada galima mygtukais (+ / -) arba ratuku. */
    if(!window.gl3dFrameAuto||!gl3dFrameAuto()){
      const bb=geo.boundingBox, ctr=new T.Vector3(); bb.getCenter(ctr);
      const sz=new T.Vector3(); bb.getSize(sz);
      if(typeof setHome==='function')setHome(ctr,Math.max(sz.x,sz.y,sz.z));
    }
    framedFor=key3d;
    fieldMesh=mesh;   // sitas tinklelis suvertas is sluoksniu - dangti piesti galima
    clipTaikyk();   // medziaga nauja - pjuvis uzdedamas is naujo
    return true;
  };
  /* drawIso pasako, kada rodyti GPU vaizda: tik perziura/baigtas spaudinys. */
  window.gl3dShow=on=>{
    /* Ši funkcija valdo TIK GPU sluoksnį ir drobės matomumą. Lango aukščio ji
       neliečia sąmoningai: ją kviečia kiekvienas krovimo procentų perpiešimas, tad
       anksčiau kiekvienas kadras nuimdavo aukštį ir kortelė šokinėjo per visą
       krovimą (auditas 08-13). Aukštį valdo dashPreview / dashPreviewPlaceholder. */
    const cvEl=document.getElementById('printPreviewCanvas');
    /* GPU perima vaizda - drobe grizta i savo vieta po juo. Be sito uzrasas,
       piestas ANT 3D, palikdavo ja pakelta, ir GPU modelio nesimatydavo. */
    if(cvEl&&on){cvEl.style.position='';cvEl.style.zIndex='';}
    const hide=()=>{host.style.display='none';if(cvEl)cvEl.style.visibility='';return false;};
    /* Drobe paslepiam, kol rodo GPU: auksta perziura ja centruoja, o sluoksnis lieka
       per visa ploti, ir permatomose vietose issilenda ANTRAS to paties modelio
       vaizdas (V 08-13). `visibility`, ne `display` - buferis reikalingas miniatiurai. */
    if(!on)return hide();
    /* Du 3D vaizdo saltiniai, ne vienas: SD sluoksniai IR sliceris. Sarga zinojo
       tik pirma, tad sliceryje paspaudus lango didinima ji nusprensdavo, kad
       rodyti nera ko, ir pasleptdavo GPU sluoksni - drobe virsdavo 0x0, modelis
       dingdavo, o sumazinus nebegrizdavo, nes kitas kvietimas atsimusdavo i ta
       pacia sarga (V 08-17). */
    const slicerHas=!!window.slicerOwnsPreview;
    if(!slicerHas&&(!slicesCache.slices||slicesCache.slices.length<3))return hide();   // ir issivalom, ne tik griztam
    try{
      if(!ren)init();
      const cv=$('printPreviewCanvas');
      host.style.display='block';   // PRIES matavima: paslepto elemento clientWidth = 0
      // Pailgintas blokas persiskaiciuoja PRIES matavima, kitaip GPU gautu senus matmenis.
      if(window.stageBoxSize)stageBoxSize();
      /* Matmenys imami is PACIO GPU sluoksnio, ne is drobes: iprastai jie sutampa
         (sluoksnis yra `inset:0` virs drobes), o isdidinus drobe letterbox'inama, o
         sluoksnis uzima visa ekrana - tada 3D pagaliau gauna auksti (V 08-13). */
      const w=host.clientWidth||cv.clientWidth||720,h=host.clientHeight||cv.clientHeight||420;
      ren.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();
      /* Slicerio tinklelio NEPERSTATOM: build() ji lipdo is slicesCache, tad
         slicerio modeli su atramomis tiesiog pakeistu SD sluoksniu tinkleliu (o
         tuscio keso atveju - nieku). Kadravimas irgi kitas: gl3dFrameAll mato ir
         atramas, o gl3dFrameAuto ziuri i tuos pacius sluoksnius. */
      if(!slicerHas)build();
      /* Isdidinta, bet dar nekadruota - kadruojam CIA, nes tik dabar 3D tikrai stovi.
         Zyma nuimama is karto: kitaip kiekvienas perpiesimas grazintu vaizda atgal ir
         isdidintame lange nebūtų imanoma nei pasukti, nei priartinti. */
      /* Kadras naujam modeliui: build() ji nustato tik tada, kai IS TIKRUJU perstato
         tinkleli. Jei modelis jau buvo paruostas anksciau, GPU parodydavom su senu
         kadru - be narvo modelis likdavo mazas ir necentruotas, kol nepaspaudei narvo
         mygtuko (V 08-14). */
      if(slicerHas){
        if(window.stageWantsVolume&&window.gl3dFrameAll&&gl3dFrameAll())window.stageWantsVolume=false;
      }else{
        if(framedFor!==key3d&&window.gl3dFrameAuto&&gl3dFrameAuto())framedFor=key3d;
        if(window.stageWantsVolume&&window.gl3dFrameAuto&&gl3dFrameAuto())window.stageWantsVolume=false;
      }
      host.style.display='block';
      if(cvEl)cvEl.style.visibility='hidden';   // vienas vaizdas, ne du (zr. auksciau)
      const hh=$('gl3dHelp'); if(hh)hh.style.display='block';
      const pb=$('gl3dPad'); if(pb)pb.style.display='grid';
      const rb=$('gl3dRot'); if(rb)rb.style.display='grid';
      const zb=$('gl3dZoom'); if(zb)zb.style.display='flex';
      const zc=$('gl3dZoomCorner'); if(zc)zc.style.display='flex';
      /* Grazinam tai, ka slicerio rezimas paslepia (zr. SLICER_HIDE gl3dMesh
         viduje): cia jau yra tikri sluoksniai, tad narvas, pjuvis, vokseliai ir
         detalus vaizdas vel turi prasme. Be sito jie liktu dinge visam seansui. */
      /* ...bet TIK tada, kai vaizdas is tikruju musu: sliceryje tie mygtukai neturi
         prasmes (nera ko pjauti, nera voksleliu), ir grazinti juos cia reikstu atsukti
         atgal tai, ka slepia gl3dMesh - jie uzlipdavo ant slicerio irankiu (V 08-17). */
      if(!slicerHas){
        SLICER_HIDE.forEach(id=>{const e=$(id);if(e)e.style.display='';});
        if(window.syncCageBtn)syncCageBtn();   // narvo jungiklis rodo isaugota busena
      }
      return true;
    }catch(e){host.style.display='none';if(stage)stage.classList.remove('stageTall');if(cvEl)cvEl.style.visibility='';return false;}
  };
  /* Isdidinus kadre turi buti VISAS spausdinimo turis, o ne vien modelis: dideliame
     lange ziuri, kaip daiktas stovi plokstėje, ne tik i jo veida (V 08-13). Dezes
     centras GL erdveje yra (0,0,0) - taip sudeliota build(). */
  /* Atstumas skaiciuojamas, o ne spejamas is „dydzio 68": kamera turi fiksuota 38
     laipsniu vertikalu kampa, tad siaurame lange (telefonas, pvz. nr.1) deze i ploti
     nebetilpdavo ir buvo nupjaunama. Suprojektuojam dezes kampus i kameros asis ir
     atsitraukiam tiek, kad tilptu IR i auksti, IR i ploti pagal esama proporcija. */
  /* Vienas kadravimas dviem atvejams: paduodi centra ir puses matmenis, o atstumas
     skaiciuojamas is esamos lango proporcijos (fiksuotas 38 laipsniu vertikalus kampas
     siaurame lange nupjaudavo krastus). */
  const frameBox=(c,hx,hy,hz)=>{
    if(typeof setView!=='function'||!cam)return false;
    const yaw=Math.PI/4,pitch=CAM_PITCH,tf=Math.tan(cam.fov*Math.PI/360),fill=0.86;
    const halfW=Math.abs(Math.cos(yaw))*hx+Math.abs(Math.sin(yaw))*hz;
    const halfH=Math.abs(Math.sin(pitch)*Math.sin(yaw))*hx+Math.cos(pitch)*hy
               +Math.abs(Math.sin(pitch)*Math.cos(yaw))*hz;
    setView(c,Math.max(halfH/fill,(halfW/fill)/(cam.aspect||1))/tf);
    return true;
  };
  /* Pjuvis: viena plokstuma, kertanti modeli tam tikrame AUKSTYJE. Skirta
     pamatyti, kas viduje - sienelu storis, vidines atramos, uzdaros ertmes
     (is isores ju nesimato). `dalis` - 0..1 modelio auksScio, null - nepjaunam. */
  let CLIP=null;
  /* VIENA plokstuma visam gyvenimui. Velkant slankikli keiciam tik jos
     `constant` - jis keliauja uniformu. `needsUpdate` liecia tik tada, kai
     keiciasi plokstumu SKAICIUS: kitaip three.js perkompiliuotu sederi kas
     kadra ir telefone matytusi trukciojimas (auditas 08-15). */
  const CLIP_PL=new T.Plane(new T.Vector3(0,-1,0),0);   // normale zemyn - paliekam, kas zemiau
  /* ---- Pjuvio DANGTIS (V 08-20) --------------------------------------------
     Musu 3D vaizdas yra PAVIRSIUS, ne turis: keturkampiai gimsta tik ten, kur pavirsius,
     o viduje geometrijos nera. Three.js pjuvio plokstuma modeli nukerta, bet pjuvio ploto
     neuzdengia - todel perpjautas daiktas atrodydavo tuscias, nors is dervos jis
     spausdinamas PILNAS. Melas buvo butent ten, kam pjuvis ir skirtas.
     Dangti piesiam is TO PACIO lauko, is kurio suvertas pavirsius, ir su ta pacia riba
     (0.5): krastas sutampa su modelio krastu, o tikros ertmes lieka ertmemis.
     `alphaTest`, ne `transparent`: permatomi pavirsiai reikalauja rusiavimo ir gadina
     gyli, o cia riba astri - arba derva, arba oras. */
  let capMesh=null,capTex=null,capW=0,capH=0;
  /* Ar `mesh` yra MUSU (suvertas is sluoksniu lauko). Sliceris i ta pati kintamaji ideda
     savo STL tinkleli, kuriam sis laukas neturi nieko bendro - tada dangcio nepiesim. */
  let fieldMesh=null;
  const capNuimk=()=>{ if(capMesh)capMesh.visible=false; return true; };
  const capAtnaujink=()=>{
    if(CLIP===null||!mesh||mesh!==fieldMesh||!SM.f)return capNuimk();
    /* Tinklelis gali buti musu, o kesas - jau kito savininko. Tada `mh` butu is vieno
       modelio, o laukas is kito. */
    if(SM.Wi!==slicesCache.gw||SM.Hi!==slicesCache.gh)return capNuimk();
    const f=SM.f,W=SM.W,H=SM.H,D=SM.D,Wi=SM.Wi,Hi=SM.Hi,Di=SM.Di;
    const mh=slicesCache.modelH;
    if(!mh||!(Wi>1)||!(Hi>1)||!(Di>1))return capNuimk();
    /* Kuris lauko sluoksnis guli pjuvio aukstyje - ta pati israiska, kaip build():
       aukstis = (z-1)/(Di-1)*mh - MZ/2. Auksti imam is pacios plokstumos, kad dangtis
       stotu tiksliai ten, kur pjauna. */
    const z=Math.round(1+(CLIP_PL.constant+MZ/2)/mh*(Di-1));
    if(z<0||z>D-1)return capNuimk();
    if(!capMesh||capW!==W||capH!==H){
      if(capMesh){scene.remove(capMesh);capMesh.geometry.dispose();capMesh.material.dispose();}
      if(capTex)capTex.dispose();
      capTex=new T.DataTexture(new Uint8Array(W*H*4),W,H,T.RGBAFormat);
      capMesh=new T.Mesh(new T.PlaneGeometry(1,1),
        new T.MeshBasicMaterial({map:capTex,alphaTest:0.5,side:T.DoubleSide,color:0xb85c08}));
      capMesh.rotation.x=Math.PI/2;   // plokstumos +Y -> pasaulio +Z, kaip lauko y
      scene.add(capMesh);
      capW=W;capH=H;
    }
    const px=capTex.image.data,off=z*W*H;
    for(let i=0,q=0;i<W*H;i++,q+=4){
      px[q]=255;px[q+1]=255;px[q+2]=255;            // atspalvi duoda medziagos spalva
      const v=f[off+i];
      px[q+3]=v<=0?0:(v>=1?255:Math.round(v*255));
    }
    capTex.needsUpdate=true;
    /* Plokste dengia VISA lauka su apvadu, tad tekselio centras sutampa su lauko
       langeliu: plotis W*dx, o vidurys - taske 0 (israsyta: -MX/2+dx*(Wi-1)/2 = 0). */
    const dx=MX/(Wi-1),dz=MY/(Hi-1);
    capMesh.scale.set(W*dx,H*dz,1);
    /* Plaukas zemiau pjuvio: lygiai plokstumoje dangtis su modelio krastu pradetu kovoti
       del to paties pikselio (z-fighting). */
    capMesh.position.set(0,CLIP_PL.constant-0.01,0);
    capMesh.visible=true;
    return true;
  };
  /* Durys is konsoles - ta pati seima, kaip `DBG3D`: dangtis gyvena GPU sluoksnyje,
     kurio nei ekrano kadras, nei stendas neparodo skaiciais. */
  window.DBGCAP=()=>capMesh?{vis:capMesh.visible,y:capMesh.position.y,w:capMesh.scale.x,
    d:capMesh.scale.y,tex:capW+'x'+capH,mine:mesh===fieldMesh}:null;
  /* ---- Slicerio pjuvio DANGTIS (GL-ondemand, V 2026-12-05) ------------------------
     Slicerio modelis yra STL pavirsius, tad pjuvio plokstuma ji nukerta, bet vidaus
     neuzdengia: perpjauta detale ir atramos atrodydavo tuscios. Dangtis cia - pats
     SLUOKSNIO PNG, kuris keliaus i printeri: rodomas tiksliai tas plotas, kuris bus
     apsviestas, su atramomis, be jokio savo skaiciavimo.
     Kaip PNG gula ant plokstes: 320 x 240 tasku dengia visa plokste 40,8 x 30,6 mm, ir
     ABI asys apverstos (variklio `display_mirror_x`): PNG kaire yra scenos +x, PNG virsus -
     plokstes tolimas (+z) kraštas. Ismatuota 2026-12-05 su nesimetrisku pjuviu (kuponas
     Test_02, pjuvio taskai -> PNG): taip pataiko 94-99 % tasku, be X apvertimo - 56-72 %.
     Pirmas matavimas (`cap_zondas.py`) lygino tik remus, o centruoto modelio remas X
     veidrodzio nemato - todel pirmame variante dangtis buvo nupiestas atbulai (V pastebejo
     gyvame pulte). `alphaMap` ima sviesuma: kas kietes,
     tas uzdengta, juoda - kiaura (tikros ertmes lieka ertmemis).
     Piesiamas tik tol, kol vaizdas slicerio ir pjuvis ijungtas. */
  let sliceCap=null,sliceTex=null,sliceSeq=0;
  const sliceCapNuimk=()=>{ if(sliceCap)sliceCap.visible=false; };
  window.gl3dSliceCap=async png=>{
    const mano=++sliceSeq;
    if(!png||CLIP===null||!ren||!scene||!window.slicerOwnsPreview){sliceCapNuimk();return false;}
    let bm=null;
    try{bm=await createImageBitmap(new Blob([png],{type:'image/png'}));}catch(e){sliceCapNuimk();return false;}
    /* Kol PNG issikodavo, slankiklis galejo nuslinkti kitur arba pjuvis issijungti. */
    if(mano!==sliceSeq||CLIP===null||!window.slicerOwnsPreview){if(bm.close)bm.close();return false;}
    if(!sliceCap){
      const g=new T.BufferGeometry(), x=MX/2, z=MY/2;
      g.setAttribute('position',new T.BufferAttribute(new Float32Array([-x,0,-z, x,0,-z, x,0,z, -x,0,z]),3));
      /* u=1 ties -x (PNG desinys kraštas - scenos -x), v=1 ties -z (PNG apatine eilute -
         plokstes artimas kraštas). */
      g.setAttribute('uv',new T.BufferAttribute(new Float32Array([1,1, 0,1, 0,0, 1,0]),2));
      g.setIndex([0,2,1, 0,3,2]);
      sliceCap=new T.Mesh(g,new T.MeshBasicMaterial({color:0xb85c08,alphaTest:0.5,side:T.DoubleSide}));
      scene.add(sliceCap);
    }
    /* `dispose` atlaisvina tik GPU teksturos kopija; dekoduotas paveikslas uzdaromas atskirai. */
    if(sliceTex){if(sliceTex.image&&sliceTex.image.close)sliceTex.image.close(); sliceTex.dispose();}
    sliceTex=new T.Texture(bm); sliceTex.flipY=false; sliceTex.needsUpdate=true;
    sliceCap.material.alphaMap=sliceTex; sliceCap.material.needsUpdate=true;
    /* Plaukas zemiau pjuvio - kaip SD dangtis: kitaip jis kovotu su modelio krastu del pikselio. */
    sliceCap.position.y=CLIP_PL.constant-0.01;
    sliceCap.visible=true;
    return true;
  };
  window.DBGSLICECAP=()=>sliceCap?{vis:sliceCap.visible,y:sliceCap.position.y,
    tex:sliceTex&&sliceTex.image?sliceTex.image.width+'x'+sliceTex.image.height:null}:null;
  const clipTaikyk=()=>{
    if(!ren||!mesh)return false;
    const buvo=(mesh.material.clippingPlanes||[]).length;
    if(CLIP===null){
      ren.localClippingEnabled=false;
      if(buvo){mesh.material.clippingPlanes=[];mesh.material.needsUpdate=true;}
      if(window.gl3dSupClip)gl3dSupClip(null);
      capNuimk();
      sliceCapNuimk(); sliceSeq++;      // ir dar kelyje esancio PNG nebepiesim
      return true;
    }
    /* Auksti gali nurodyti ir sliceris: jo modelis neturi nieko bendro su
       `slicesCache`, o rasydamas i ji jis sugadindavo kito modelio proporcijas
       (V 08-20: is Prusos ikeltas biustas suplokstejo). */
    CLIP_PL.constant=CLIP*(window.gl3dClipHeight||slicesCache.modelH||MZ)-MZ/2;
    ren.localClippingEnabled=true;
    if(buvo!==1){mesh.material.clippingPlanes=[CLIP_PL];mesh.material.needsUpdate=true;}
    if(window.gl3dSupClip)gl3dSupClip(CLIP_PL);
    capAtnaujink();
    return true;
  };
  window.gl3dClip=dalis=>{CLIP=dalis;return clipTaikyk();};
  window.gl3dFrameVolume=()=>frameBox(new T.Vector3(0,0,0),MX/2,MZ/2,MY/2);
  window.gl3dFrameModel=()=>{
    if(!mesh)return false;
    const g=mesh.geometry; if(!g.boundingBox)g.computeBoundingBox();
    const c=new T.Vector3(),sz=new T.Vector3();
    g.boundingBox.getCenter(c); g.boundingBox.getSize(sz);
    return frameBox(c,sz.x/2,sz.y/2,sz.z/2);
  };
  /* Centruojam TAI, KAS MATOMA: su narvu - visa turi, be narvo - pati modeli (V 08-13).
     Todel ir narvo perjungimas persicentruoja pats. */
  window.gl3dFrameAuto=()=>CAGE_ON?gl3dFrameVolume():gl3dFrameModel();
  /* „Preview" visada pradeda nuo numatytojo kampo. Kadravimas (kuris ir atstato yaw/pitch)
     praleidziamas, kai modelis jau paruostas - tad atidarius ta pati modeli antra karta
     likdavo anksciau pasuktas vaizdas, ir jis nesutapdavo su 2D piesiniu (V 08-14: „reikia
     to paties kampo ir tiek"). Sukioti po to galima kiek nori - tik startas vienodas. */
  window.gl3dResetView=()=>{framedFor='';CLIP=null;clipTaikyk();};

  /* ---- Durys zymejimo irankiui (dev) ---------------------------------------
     Raycast'o pulte iki siol nebuvo (artinimas i zymekli sasmoningai daromas be
     susikirtimu - zr. zoomAt). Cia jis reikalingas: „blogai stai CIA" turi virsti
     milimetrais, o ne rankos mostu. Pats irankis - atskirame bloke failo gale. */
  let markGroup=null,markRay=null;
  window.gl3dPick=(cx,cy)=>{
    if(!ren||!cam||!scene)return null;
    const el=ren.domElement,r=el.getBoundingClientRect();
    if(!r.width||!r.height)return null;
    if(!markRay)markRay=new T.Raycaster();
    markRay.setFromCamera(new T.Vector2(((cx-r.left)/r.width)*2-1,
                                        -(((cy-r.top)/r.height)*2-1)),cam);
    /* Kandidatai imami is scenos, o ne is vardu: atramu tinklelis gimsta slicerio
       tiltelyje, ir jo kintamojo cia geriau neminet. Plokste, narvas ir pacios
       zymes praleidziamos - i juos taikytis nera prasmes. */
    /* `capMesh` cia butinas: three.js raycast'as netikrina `visible`, tad paslėptas
       dangtis vis tiek gaudytu pele ir zyma nuseddavo ant plokstumos, ne ant modelio. */
    const skip=[cage,plate,baseLine,markGroup,capMesh];
    const cands=scene.children.filter(o=>o&&o.isMesh&&skip.indexOf(o)<0);
    if(!cands.length)return null;
    const hits=markRay.intersectObjects(cands,false);
    if(!hits.length)return null;
    const h=hits[0],p=h.point;
    let low=null;
    if(mesh){const g=mesh.geometry;if(!g.boundingBox)g.computeBoundingBox();
             if(g.boundingBox)low=g.boundingBox.min.y;}
    /* Auksti skaiciuojam nuo PACIO modelio apacios, o ne nuo scenos nulio: kur
       sliceris pastato tinkleli, priklauso nuo jo, o „2,4 mm nuo apacios" reiskia
       ta pati abiem pusem - ir is jo gaunasi sluoksnio numeris. */
    return {x:p.x,y:p.y,z:p.z,
            hMm:(low===null?null:p.y-low),
            on:(h.object===mesh?'model':'support')};
  };
  window.gl3dMarker=(n,p)=>{
    if(!ren||!scene)return false;
    if(!markGroup){markGroup=new T.Group();scene.add(markGroup);}
    const m=new T.Mesh(new T.SphereGeometry(0.75,12,10),
      new T.MeshBasicMaterial({color:0xff3b30,depthTest:false,transparent:true,opacity:.96}));
    m.position.set(p.x,p.y,p.z);
    m.renderOrder=999;          // matoma ir tada, kai taskas yra detales viduje
    m.userData.markN=n;
    markGroup.add(m);
    return true;
  };
  /* Iskarpa is vaizdo. Zymes scenoje isimtos samoningai (V 08-19): taskas 3D erdvej
     zymi PAVIRSIU, ne daikta, o deze apgaubia ora aplink ji - abu meluoja apie tai, ka
     zmogus mato. Tikroji zinia yra „ziurek stai i SITA vietos gabala", tad ji ir imam:
     staciakampi is to paties kadro, kuri zmogus mato. */
  /* Kuri drobe siuo metu MATOMA. Ploksciame (2D) vaizde sluoksnis piesiamas
   ATSKIROJE drobeje (`slicerMaskCv`), o three.js drobe tuo metu paslepta - tad
   iskarpa is jos rode 3D modeli, nors zmogus ziurejo i sluoksni (V patikrino
   08-27: „3D joje"). Ataskaita, kurios paveikslelis rodo ne ta, i ka ziurejai,
   yra blogiau nei jokios ataskaitos - todel imam ta drobe, kuri ekrane. */
  const matomaDrobe=()=>{
    try{
      const mb=document.getElementById('slicerMask');
      const mc=document.getElementById('slicerMaskCv');
      if(mb&&mc&&mb.style.display!=='none'&&mc.width&&mc.height){
        const r=mc.getBoundingClientRect();
        if(r.width&&r.height)return {el:mc, three:false};
      }
    }catch(e){}
    return (ren&&ren.domElement)?{el:ren.domElement, three:true}:null;
  };
  window.gl3dViewNow=()=>{const d=matomaDrobe();return d&&!d.three?'2D':'3D';};
  window.gl3dCropCanvas=()=>{const d=matomaDrobe();return d?d.el:null;};

  window.gl3dCrop=(x0,y0,x1,y1)=>{
    let pr0=null;
    const d=matomaDrobe();
    if(!d)return '';
    const three=d.three;
    try{
      const el=d.el,r0=el.getBoundingClientRect();
      if(!r0.width||!r0.height)return '';
      /* Piesiam TRIS kartus tankiau tik siam kadrui. Ekrano raiska iskarpai per
         menka: 7 % vaizdo plocio duoda ~50 px, ir nuotraukoje nesimato NIEKO -
         butent tai ir atsitiko pirmoje V ataskaitoje (08-19). Priartinimas nepadeda,
         nes priartina ir raiska nedideja. Po kadro viska grazinam atgal. */
      if(three){
        pr0=ren.getPixelRatio();
        ren.setPixelRatio(Math.min(4,pr0*3));
        ren.render(scene,cam);        // preserveDrawingBuffer nera - imam is karto
      }
      const r=el.getBoundingClientRect();
      const kx=el.width/r.width, ky=el.height/r.height;
      const sx=Math.max(0,(Math.min(x0,x1)-r.left)*kx), sy=Math.max(0,(Math.min(y0,y1)-r.top)*ky);
      const sw=Math.max(8,Math.abs(x1-x0)*kx), sh=Math.max(8,Math.abs(y1-y0)*ky);
      const cw=Math.round(Math.min(sw,el.width-sx)),ch=Math.round(Math.min(sh,el.height-sy));
      const c=document.createElement('canvas');
      c.width=cw;c.height=ch;
      c.getContext('2d').drawImage(el,sx,sy,cw,ch,0,0,cw,ch);
      return c.toDataURL('image/png');
    }catch(e){return '';}
    finally{ if(pr0!==null){try{ren.setPixelRatio(pr0);ren.render(scene,cam);}catch(e2){}} }
  };
  window.gl3dCamInfo=()=>{
    if(!cam)return null;
    const d=new T.Vector3();cam.getWorldDirection(d);
    const r2=v=>Math.round(v*100)/100;
    return {pos:{x:r2(cam.position.x),y:r2(cam.position.y),z:r2(cam.position.z)},
            dir:{x:r2(d.x),y:r2(d.y),z:r2(d.z)},fov:cam.fov};
  };
  window.gl3dModelBox=()=>{
    if(!mesh)return null;
    const g=mesh.geometry;if(!g.boundingBox)g.computeBoundingBox();
    if(!g.boundingBox)return null;
    const s=new T.Vector3();g.boundingBox.getSize(s);
    const r2=v=>Math.round(v*100)/100;
    /* `minY` - modelio apacia scenoje. Be jos zonos aukstis buvo skaiciuojamas nuo
       atsitiktinio taško po pirštu, o tempiant pradedama SALIA daikto - tad bazes
       nebudavo ir sluoksnio numeris likdavo „?" (stendas, 08-19). */
    return {w:r2(s.x),h:r2(s.y),d:r2(s.z),minY:g.boundingBox.min.y};
  };

/*#include parts/slicer-3d-bridge.js*/

  window.DBG3D=src;   // is konsoles matyti, kuri pakopa suveike
})();