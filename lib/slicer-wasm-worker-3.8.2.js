/*
 * Darbininkas pulto sliceriui (`slicer-wasm.js`).
 *
 * Skiriasi nuo `worker.js` (demo) tuo, kad modelis ateina TRIKAMPIAIS - pultas
 * ji jau pasuko ir pastate, tad WASM pusėje nieko nebecentruojam. Zinutes turi
 * `id`, kad kelis kvietimus butu galima skirti vieną nuo kito.
 */
/* Baze paduoda uzkrovejas (zr. `slicer-wasm.js`): sis darbininkas gali buti
   pakrautas is blob URL, o tada reliatyvus kelias vestu i niekur. */
const BAZE = self.SLA_BAZE || './';
importScripts(BAZE + 'sla-web-3.8.2.js');

let M = null, sliceMeshFn = null, sl1Fn = null, previewFn = null, rotFn = null, rotRuozasFn = null, vardas = 'spaudinys';
let setParamsFn = null;
let dabartinisId = 0;

/*
 * #116: ar kas nors spausdintusi ORE?
 *
 * Nulis atramu turi DU atsakymus, ir juos butina atskirti: detale ju
 * nereikalauja (viskas remiasi i plokste arba i pacia save) arba reikalauja, o
 * variklis nepastate. Atsakymas imamas is perziuros kaukiu: pikselis, kuris
 * sluoksnyje yra, o po juo nera nei modelio, nei atramos, kabo ore.
 *
 * ⚠️ Praplatinimas. Perziura retinta, tad tarp dvieju kadru nuozulni siena
 * „paauga". Apacia praplecia tiek, kiek paaugtu 45 laipsniu siena - tas pats
 * kriterijus, kaip variklio `support_critical_angle`: stačiau nei 45 laiko save.
 *
 * Skaiciuojam TIK kai atramu nulis: didele nuokaba, laikoma stulpu, kaukese vis
 * tiek atrodo „ore" (puodelis 25 mm su atramomis duoda 12 176 tokiu pikseliu, ir
 * viskas su juo gerai).
 */
const PLOKSTE_X_MM = 40.8;        // toks pat, kaip variklio PLOKSTE_X_MM
const ORE_RIBA_PX = 20;           // maziau = trianguliacijos dulkes
/* Virs sitos ribos antro ejimo NEBANDOM. Antras pjaustymas kainuoja tiek pat,
   kiek pirmas, o atminties poreikis auga tiesiskai su trikampiais (ismatuota
   2026-08-24: 300 tukst. = 157 MB ir 13 s, 490 tukst. = 226 MB ir 22 s). Sunkiam
   modeliui tai butu antras zingsnis link tos pacios sienos, kuri narsykleje
   baigiasi „Aborted()". Geriau pasakyti, kad nepavyko, nei nukristi bandant. */
const AUTO_PAKELTI_MAX_TRI = 600000;

/* SL-nosup: su „no" klausimas kitas - ne „kiek kabo", o ar kas nors PRASIDEDA
 * ore. `oreLiktu` skaiciuoja ir nuokabas, o STL su savo atramomis jų turi daug
 * (kiekviena nuokaba ant smaigalio), tad jis sauktu ten, kur viskas gerai. Sala -
 * sujungta sluoksnio dalis, kuri NEI VIENU pikseliu neliecia sluoksnio zemiau:
 * modelis su savo atramomis tokiu neturi (viskas nueina iki ploksces), o modelis
 * be atramu tose vietose tikrai nepavyks. */
function salosOre(buferis, sluoksniuViso, sluoksnisMm) {
  const dv = new DataView(buferis);
  const n = dv.getUint32(0, true), w = dv.getUint32(4, true), h = dv.getUint32(8, true);
  if (n < 2 || !w || !h) return null;
  const baitai = new Uint8Array(buferis);
  const kadras = w * h;
  const mmPx = PLOKSTE_X_MM / w;
  /* Kadrai imami ne kiekvienam sluoksniui (perziura ~160 kadru), tad pasvirusi
     atramos galvute tarp dvieju kadru pasislenka sonu. Leidziam atsiremti tiek,
     kiek per tarpa leidzia 45° nuokaba - kaip `oreLiktu`. */
  const zingsnis = Math.max(1, (sluoksniuViso || n) / n);
  const auga = Math.max(1, Math.ceil(zingsnis * (sluoksnisMm || 0.05) / mmPx));
  const zyme = new Int32Array(kadras), eile = new Int32Array(kadras);
  const apacia = new Uint8Array(kadras), platus = new Uint8Array(kadras);
  let salu = 0, px = 0, pirmas = -1;
  for (let i = 1; i < n; i++) {
    const oPrev = 16 + (i - 1) * 2 * kadras, oSis = 16 + i * 2 * kadras;
    const yra = q => baitai[oSis + q] || baitai[oSis + kadras + q];
    for (let q = 0; q < kadras; q++)
      apacia[q] = (baitai[oPrev + q] || baitai[oPrev + kadras + q]) ? 1 : 0;
    for (let k = 0; k < auga; k++) {
      platus.set(apacia);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!platus[y * w + x]) continue;
        if (x) apacia[y * w + x - 1] = 1;
        if (y) apacia[(y - 1) * w + x] = 1;
        if (x + 1 < w) apacia[y * w + x + 1] = 1;
        if (y + 1 < h) apacia[(y + 1) * w + x] = 1;
      }
    }
    const buvo = q => apacia[q];
    zyme.fill(0);
    for (let q0 = 0; q0 < kadras; q0++) {
      if (zyme[q0] || !yra(q0)) continue;
      /* Viena dalis - paieska plociu; atmintis tik du masyvai visam kadrui. */
      let g = 0, d = 0, dydis = 0, remiasi = false;
      eile[d++] = q0; zyme[q0] = 1;
      while (g < d) {
        const q = eile[g++]; dydis++;
        if (!remiasi && buvo(q)) remiasi = true;
        const x = q % w, y = (q - x) / w;
        if (x > 0 && !zyme[q - 1] && yra(q - 1)) { zyme[q - 1] = 1; eile[d++] = q - 1; }
        if (x + 1 < w && !zyme[q + 1] && yra(q + 1)) { zyme[q + 1] = 1; eile[d++] = q + 1; }
        if (y > 0 && !zyme[q - w] && yra(q - w)) { zyme[q - w] = 1; eile[d++] = q - w; }
        if (y + 1 < h && !zyme[q + w] && yra(q + w)) { zyme[q + w] = 1; eile[d++] = q + w; }
      }
      if (!remiasi && dydis > 1) {
        salu++; px += dydis;
        if (pirmas < 0) pirmas = i;
      }
    }
  }
  if (!salu || px <= ORE_RIBA_PX) return null;
  return { salu, mm2: px * mmPx * mmPx,
           sluoksnis: Math.round(pirmas * (sluoksniuViso || n) / n) };
}

function oreLiktu(buferis, sluoksniuViso, sluoksnisMm) {
  const dv = new DataView(buferis);
  const n = dv.getUint32(0, true), w = dv.getUint32(4, true), h = dv.getUint32(8, true);
  if (n < 2 || !w || !h) return null;
  const baitai = new Uint8Array(buferis);
  const kadras = w * h;
  const mmPx = PLOKSTE_X_MM / w;
  const zingsnis = Math.max(1, (sluoksniuViso || n) / n);
  const auga = Math.max(1, Math.ceil(zingsnis * (sluoksnisMm || 0.05) / mmPx));

  const apacia = new Uint8Array(kadras), platus = new Uint8Array(kadras);
  let viso = 0, blogiausias = 0, kur = 0;
  for (let i = 1; i < n; i++) {
    const oPrev = 16 + (i - 1) * 2 * kadras, oSis = 16 + i * 2 * kadras;
    for (let q = 0; q < kadras; q++)
      apacia[q] = (baitai[oPrev + q] || baitai[oPrev + kadras + q]) ? 1 : 0;
    for (let k = 0; k < auga; k++) {
      platus.set(apacia);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!platus[y * w + x]) continue;
        if (x) apacia[y * w + x - 1] = 1;
        if (y) apacia[(y - 1) * w + x] = 1;
        if (x + 1 < w) apacia[y * w + x + 1] = 1;
        if (y + 1 < h) apacia[(y + 1) * w + x] = 1;
      }
    }
    let kabo = 0;
    for (let q = 0; q < kadras; q++) if (baitai[oSis + q] && !apacia[q]) kabo++;
    viso += kabo;
    if (kabo > blogiausias) { blogiausias = kabo; kur = i; }
  }
  if (viso <= ORE_RIBA_PX) return null;
  return { px: viso, mm2: viso * mmPx * mmPx,
           sluoksnis: Math.round(kur * (sluoksniuViso || n) / n) };
}

/* Vienas pilnas ejimas: pjaustymas, `.sl1` ir perziuros kaukes. Isskirta i
   funkcija, nes #116 automatika ta pati kelia gali praeiti du kartus. */
/* `medis` - atramu tipas variklio kalba: 0 regular, 1 tree, 2 be atramu (SL-nosup). */
function pjaustymas(pos, sluoksnis, medis, pakelta, perziuros) {
  const ptr = M._malloc(pos.byteLength);
  M.HEAPF32.set(pos, ptr >> 2);
  let atsakymas;
  try {
    atsakymas = sliceMeshFn(ptr, pos.length / 9, sluoksnis, medis, pakelta ? 1 : 0);
  } finally {
    M._free(ptr);
  }
  const d = JSON.parse(atsakymas);
  if (d.klaida) return { klaida: d.klaida };

  const info = JSON.parse(sl1Fn('/isvestis.sl1', vardas));
  if (info.klaida) return { klaida: info.klaida };
  const sl1 = M.FS.readFile('/isvestis.sl1');
  try { M.FS.unlink('/isvestis.sl1'); } catch (e) {}

  let preview = null, previewInfo = null;
  try {
    previewInfo = JSON.parse(previewFn('/preview.bin', perziuros));
    if (!previewInfo.klaida) {
      const pv = M.FS.readFile('/preview.bin');
      preview = pv.buffer;
      try { M.FS.unlink('/preview.bin'); } catch (e) {}
    }
  } catch (e) { previewInfo = { klaida: String(e && e.message || e) }; }

  /* Pedsakas imamas CIA, o ne gale: `/out_*.stl` priklauso PASKUTINIAM ejimui,
     o #116 automatika gali antra ejima atmesti ir grazinti pirmojo rezultata.
     Tada gale isMatuotume pakeltos detales atramas, nors spausdinamas ploksScias
     variantas - ir pilnai telpantis daiktas butu sumazintas be priezasties
     (printerio sesijos auditas, 09-12). */
  return { d: d, info: info, sl1: sl1, preview: preview, previewInfo: previewInfo,
           pedsakas: pedsakasXY() };
}

/* FIT-real: TIKRAS pedsakas, kai atramos jau pastatytos.
 *
 * Iki siol „telpa ar ne" buvo sprendziama PRIES pjaustyma, is blogiausio atvejo:
 * nuo kiekvienos puses atimta po 3,1 mm (atramos pedos spindulys 1,5 + pado
 * apvadas 1,6), ir detalei likdavo 68 % ploksces. Bet tiek vietos reikia tik ten,
 * kur atrama tikrai stovi - dazniausiai ne aplink visa siluetta.
 *
 * Cia matuojam, kiek vietos uzima tai, kas REALIAI pastatyta: modelis, atramos
 * ir padas. Skaitom pacius STL baitus is variklio failu sistemos - tie patys
 * failai, kuriuos atiduoda `geometrija()`, tik ju niekur neperduodam: didelio
 * modelio atramos yra keliolika megabaitu, o mums reikia keturiu skaiciu.
 *
 * Koordinates - variklio, t. y. ploksces CENTRAS yra nulis.
 */
function pedsakasXY() {
  try {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, rasta = false;
    /* Padas skaiciuojamas TIK kai yra atramu. Be ju raftas yra ziedas aplink
       pagrinda (3.6.1, `everywhere`) - jis tik nuimti, ir plokstes krastas ji gali
       nukirpti. Iskaicius ji, plokscia detale su Size max buvo sumazinama 15,4 %
       su zinute apie atramas, kuriu nera (bareljefas, auditas 09-19). */
    let atramu = false;
    try { const a = M.FS.readFile('/out_supports.stl');
          atramu = a && a.length >= 84 && new DataView(a.buffer, a.byteOffset, a.byteLength).getUint32(80, true) > 0;
    } catch (e) {}
    for (const kelias of atramu ? ['/out_model.stl', '/out_supports.stl', '/out_pad.stl']
                                : ['/out_model.stl']) {
      let b;
      try { b = M.FS.readFile(kelias); } catch (e) { continue; }
      if (!b || b.length < 84) continue;
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const n = dv.getUint32(80, true);
      if (!n) continue;                            // tuscias STL - ne matavimas
      if (84 + n * 50 > b.length) continue;        // sugadintas ar nepilnas
      for (let t = 0; t < n; t++) {
        const p0 = 84 + t * 50 + 12;               // normale praleidziama
        for (let v = 0; v < 3; v++) {
          const x = dv.getFloat32(p0 + v * 12, true);
          const y = dv.getFloat32(p0 + v * 12 + 4, true);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      rasta = true;
    }
    /* Be `isFinite` tuscias rinkinys duotu Infinity, o is jo - mastelis 0,05:
       modelis butu sutrauktas iki 5 % vietoj „nezinau" (auditas 09-12). */
    if (!rasta || !isFinite(x0) || !isFinite(y0)) return null;
    return { x0: x0, x1: x1, y0: y0, y1: y1 };
  } catch (e) {
    /* Pedsakas yra priedas, o ne rezultatas: klaida cia neturi nuzudyti jau
       pagaminto .sl1. Be pedsako adapteris tiesiog nieko nemazina. */
    return null;
  }
}

/* Tilto `praneskEiga` kviecia butent sita. */
self.slaProgress = function (etapas, proc) {
  self.postMessage({ tipas: 'eiga', id: dabartinisId, etapas: etapas, proc: proc });
};

/* `locateFile` butinas del tos pacios priezasties: be jo Emscripten ieskotu
   `sla-web.wasm` salia blob URL, o ne salia modulio. */
const paruostas = createSLA({ locateFile: function (p) { return BAZE + p.replace('sla-web.wasm', 'sla-web-3.8.2.wasm'); } }).then(function (m) {
  M = m;
  /* Penki argumentai, ne keturi: paskutinis - pakeltas padas (#116). */
  sliceMeshFn = m.cwrap('sla_slice_mesh', 'string',
                        ['number', 'number', 'number', 'number', 'number']);
  sl1Fn = m.cwrap('sla_export_sl1', 'string', ['string', 'string']);
  /* SL-params: nekviesta - modulis elgiasi kaip iki 3.3.0. */
  setParamsFn = m.cwrap('sla_set_params', null,
                        ['number', 'number', 'number', 'number']);
  previewFn = m.cwrap('sla_preview', 'string', ['string', 'number']);
  /* Taip pat visi penki: `tikslumas` ir `max_trikampiu` anksciau likdavo
     nepaduoti, ir viskas laikesi ant C pusės sargu (SL-args). */
  rotFn = m.cwrap('sla_rotfind', 'string',
                  ['number', 'number', 'number', 'number', 'number']);
  /* ROT-par: tas pats pastatymas, tik kandidatu ruozas (dalis is daliu). Senas
     variklis to iejimo neturi - tada `cwrap` grazina funkcija, kuri luztu
     kviečiama, tad tikrinam, ar simbolis apskritai yra. */
  rotRuozasFn = m._sla_rotfind_ruozas
    ? m.cwrap('sla_rotfind_ruozas', 'string',
              ['number', 'number', 'number', 'number', 'number', 'number'])
    : null;
  return m;
});

/*
 * SL-params. Nuliai reiskia „palik numatytaji", tad pultas gali paduoti tik
 * tuos laukus, kuriuos zmogus lietė, o nepaliestas jungiklis nieko nekeicia.
 * Kvieciam PRIES kiekviena pjaustyma, ne karta uzsikrovus: modulis gyvas visa
 * sesija, ir kitas modelis kitaip nepaveldetu naujo pasirinkimo.
 */
function paduokParametrus(p) {
  if (!setParamsFn) return;
  p = p || {};
  setParamsFn(Number(p.tankis) > 0 ? Number(p.tankis) : 0,
              Number(p.smaigalys) > 0 ? Number(p.smaigalys) : 0,
              /* Neigiamas = be rafto (3.6.1); nulis = numatytasis. */
              Number(p.raftoSluoksniai) || 0,
              p.glotninimas === false ? 0 : 1);
}

self.onmessage = async function (ev) {
  const z = ev.data || {};
  dabartinisId = z.id;
  try {
    await paruostas;

    if (z.tipas === 'pjaustyk') {
      vardas = (z.vardas || 'spaudinys')
        .replace(/\.stl$/i, '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 24) || 'spaudinys';

      const pos = new Float32Array(z.pos);
      const sluoksnis = z.sluoksnis || 0.05;
      const perziuros = z.perziuros || 160;

      paduokParametrus(z.parametrai);
      const tipas = z.beAtramu ? 2 : z.medis ? 1 : 0;

      /* Pirmas ejimas - taip, kaip visada: detale ant ploksces. */
      let r = pjaustymas(pos, sluoksnis, tipas, z.pakelta ? 1 : 0, perziuros);
      if (r.klaida) { self.postMessage({ tipas: 'klaida', id: z.id, tekstas: r.klaida }); return; }

      /*
       * #116 automatika. Jei atramu nulis, o kazkas kabo - perpjaunam pakelta
       * detale. Kaina reali (+18…43 % dervos ir apie pusantro karto sluoksniu),
       * todel kelia TIK cia, o ne kiekvienam spaudiniui.
       *
       * Neuzsispiria: jei ir pakeltas variantas atramu neduoda, griztam prie
       * plokscio ir tik ispejam - blogesnio uz bloga nesiulom.
       */
      let auto = null;
      /* Su „no" automatika neveikia: zmogus pats pasake, kad atramu nereikia, o
         pakelimas butent ir prideda atramas (SL-nosup). Bet ISPEJAM, jei kas nors
         prasideda ore - rinktis gali, nezinoti neturi (V 09-19). */
      if (z.beAtramu && r.preview) {
        const sala = salosOre(r.preview, (r.previewInfo || {}).sluoksniu_is_viso, sluoksnis);
        if (sala) auto = { beAtramu: true, salu: sala.salu, mm2: sala.mm2,
                           sluoksnis: sala.sluoksnis };
      }
      if (z.autoPakelti !== false && !z.pakelta && !z.beAtramu
          && !r.d.atramu_trikampiu && r.preview) {
        const ore = oreLiktu(r.preview, (r.previewInfo || {}).sluoksniu_is_viso, sluoksnis);
        if (ore && pos.length / 9 > AUTO_PAKELTI_MAX_TRI) {
          /* Sunkus modelis: pasakom, kad kabo, bet antro ejimo nedarom. */
          auto = { pakelta: false, perDidelis: true, trikampiu: Math.round(pos.length / 9),
                   mm2: ore.mm2, sluoksnis: ore.sluoksnis };
        } else if (ore) {
          self.postMessage({ tipas: 'eiga', id: z.id,
                             etapas: 'atramoms nera vietos - keliam detale', proc: 60 });
          const plokscia = { ml: r.d.turis.viso_ml, sluoksniu: r.info.sluoksniu };
          const antras = pjaustymas(pos, sluoksnis, tipas, 1, perziuros);
          if (!antras.klaida && antras.d.atramu_trikampiu) {
            r = antras;
            auto = { pakelta: true, mm2: ore.mm2, sluoksnis: ore.sluoksnis, plokscia: plokscia,
                     pakeltas: { ml: r.d.turis.viso_ml, sluoksniu: r.info.sluoksniu } };
          } else {
            auto = { pakelta: false, nepadejo: true, mm2: ore.mm2, sluoksnis: ore.sluoksnis };
          }
        }
      }

      const perduoti = r.preview ? [r.sl1.buffer, r.preview] : [r.sl1.buffer];
      self.postMessage({ tipas: 'atsakymas', id: z.id, duomenys: r.d, sl1info: r.info,
                         sl1: r.sl1.buffer, preview: r.preview, previewInfo: r.previewInfo,
                         auto: auto,
                         /* FIT-real: imam TO ejimo pedsaka, kuris ir grazinamas. */
                         pedsakas: r.pedsakas || null },
                       perduoti);

    } else if (z.tipas === 'pakrypimas') {
      /* PrusaSlicer Rotfinder: kuria puse modeli guldyti. Vienas blokuojantis
         kvietimas (dideliems modeliams 5-12 s), todel jis ir sukasi cia, o ne
         pulto gijoje - kitaip puslapis tiek laiko stovetu. */
      self.postMessage({ tipas: 'eiga', id: z.id, etapas: 'ieskoma geriausios padeties', proc: 5 });
      const pos = new Float32Array(z.pos);
      const ptr = M._malloc(pos.byteLength);
      M.HEAPF32.set(pos, ptr >> 2);
      let atsakymas;
      try {
        atsakymas = rotFn(ptr, pos.length / 9, z.kauke || 1,
                          z.tikslumas || 1.0, z.maxTrikampiu || 0);
      } finally {
        M._free(ptr);
      }
      const kampai = JSON.parse(atsakymas);
      if (kampai.klaida) { self.postMessage({ tipas: 'klaida', id: z.id, tekstas: kampai.klaida }); return; }
      self.postMessage({ tipas: 'atsakymas', id: z.id, kampai: kampai });

    } else if (z.tipas === 'pakrypimas_ruozas') {
      /* ROT-par: vienas is keliu darbininku ivertina savo kandidatu dali.
         Kandidatu sarasas priklauso tik nuo modelio, tad visi darbininkai gauna ta
         pati ir nesiderina tarpusavyje; adapteris renka maziausia `balas`. */
      if (!rotRuozasFn) {
        self.postMessage({ tipas: 'atsakymas', id: z.id, ruozas: { nepalaikoma: true } });
        return;
      }
      const pos = new Float32Array(z.pos);
      const ptr = M._malloc(pos.byteLength);
      M.HEAPF32.set(pos, ptr >> 2);
      let atsakymas;
      try {
        atsakymas = rotRuozasFn(ptr, pos.length / 9, z.dalis | 0, z.daliu | 0,
                                z.tikslumas || 1.0, z.maxTrikampiu || 0);
      } finally {
        M._free(ptr);
      }
      const ruozas = JSON.parse(atsakymas);
      if (ruozas.klaida) { self.postMessage({ tipas: 'klaida', id: z.id, tekstas: ruozas.klaida }); return; }
      self.postMessage({ tipas: 'atsakymas', id: z.id, ruozas: ruozas });

    } else if (z.tipas === 'geometrija') {
      const dalys = {};
      for (const [raktas, kelias] of [['model', '/out_model.stl'],
                                      ['supports', '/out_supports.stl'],
                                      ['pad', '/out_pad.stl']]) {
        try { dalys[raktas] = M.FS.readFile(kelias); } catch (e) { dalys[raktas] = null; }
      }
      const perduoti = Object.values(dalys).filter(Boolean).map(a => a.buffer);
      self.postMessage({ tipas: 'atsakymas', id: z.id, dalys: dalys }, perduoti);
    }
  } catch (e) {
    /* `M` tuscias - vadinasi, nepasikrove pats variklis (`paruostas` atmestas). Jis
       atmestas liks visam sio darbininko gyvenimui, tad pasakom adapteriui, kad
       mus išmestu: kitas kvietimas susikurs nauja ir bandys is naujo. */
    self.postMessage({ tipas: 'klaida', id: z.id, tekstas: String((e && e.message) || e),
                       mires: !M });
  }
};
