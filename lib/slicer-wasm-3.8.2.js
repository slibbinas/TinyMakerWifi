/*
 * Pulto sliceris ant WASM variklio.
 *
 * Pultui atrodo TAIP PAT, kaip senasis `slicer.js`: tie patys funkciju vardai,
 * tas pats `slice()` atsakymas. Skiriasi tik vidus - atramas, rafta ir
 * sluoksnius skaiciuoja tikras PrusaSlicer variklis (libslic3r), sukompiliuotas
 * i WebAssembly ir sukamas atskiroje gijoje.
 *
 * Pagalbines funkcijas (STL skaitymas, pasukimas, telpa/netelpa, scenos
 * tinklas) imam is bazes - jos ne algoritmas, o irankiai, ir jos lieka.
 *
 * Copyright (C) 2026 Viktoras Sidlauskas · AGPL-3.0-or-later (naudoja libslic3r)
 */
import * as BAZE from './slicer-core-3.8.2.js';

/*
 * Versija. Sia eilute PERRASO `publish.py` - ranka jos keisti nereikia.
 *
 * Iki 2026-09-08 cia buvo ikalta '3.3.0-wasm', o publikavimas keite tik failu
 * vardus. Todel 3.3.1 ir 3.3.2 apie save skelbe „3.3.0-wasm": pultas rodo tai,
 * ka modulis pats sako, tad idiegta nauja versija atrode kaip sena, o zenklo
 * „yra naujesne" niekas nesulaukdavo - palyginimas remesi ta pacia melaginga
 * konstanta. Rado printerio sesija.
 *
 * Nepublikuotame medyje lieka 'dev-wasm' - taip is karto matyti, kad pultas
 * kraunasi moduli is saknies, ne is paskelbto rinkinio.
 */
export const VERSION = '3.8.2-wasm';

/* Ka pultas ima tiesiogiai - perduodam nepakeista. */
export const {
  parseSTL, autoOrient, place, bounds, fitCheck, toSceneMesh, detailBudget,
  zipStore, setFitMargin, PLATE, RES, LAYER_MM, SUP,
  /* Sie trys - pulto piesimui. Jie ne algoritmas, o irankiai, tad ateina is
     bazes nepakeisti (printerio sesija pastebejo, kad ju truko). */
  pillarDiscs, braceDiscs, supportMesh,
  /* Posukis ant plokstes ir talpinimas - reikalingas ir `autoOrientPro` viduje. */
  fitOnPlate,
  /* SL-face: sienele po kursoriumi, jos tinklelis paryskinimui ir kampai, po
     kuriu ji atsistoja ant ploksces. Ne algoritmas, o geometrija - tad bazeje. */
  faceAt, faceMesh, faceDownTilt, triNormal,
  /* Tuscias pastatymas. Adapteris ji turejo tik sau (`BAZE.makeTransform`), tad
     pulte `slicerMod.makeTransform` buvo `undefined` - ir „Place on face"
     tinkamai sienelei atsakydavo tyliu TypeError konsoleje, o ne pasukimu.
     Pagavo stendas, ne kodo perziura. */
  makeTransform,
} = BAZE;

/* ------------------------------------------------------------- pastatymas */

/* Greitojo pastatymo gija. Atskira nuo variklio darbininko, nes cia sukasi
   grynas JS (baze), o ten - WASM modulis; ju maisyti nera reikalo, o sita
   uzkrauti pigu (be 3,5 MB variklio).
   Kodel apskritai: drakonui (1,19 mln. trikampiu) `autoOrient` skaiciuoja 3,8 s,
   ir visa ta laika pulto gija stovi - negalima parodyti net judancios juostos
   (printerio sesijos prasymas #3, 08-20). */
let WG = null, kitasGId = 1;
const laukiaG = new Map();

function greitojiGija() {
  if (WG) return WG;
  /* Darbininko kodas - eilutėje, kad nereikėtų atskiro failo (jį dar reikėtų
     ir prisegti versijai). Baze importuojasi jis pats. */
  const kodas = `
import * as S from ${JSON.stringify(ADRESAS + BAZES_FAILAS)};
self.onmessage = (e) => {
  const z = e.data || {};
  try {
    const b = S.autoOrient(new Float32Array(z.pos));
    self.postMessage({ id: z.id, tr: b.tr, size: b.size, fit: b.fit });
  } catch (err) {
    self.postMessage({ id: z.id, klaida: String((err && err.message) || err) });
  }
};`;
  const url = URL.createObjectURL(new Blob([kodas], { type: 'text/javascript' }));
  WG = new Worker(url, { type: 'module' });
  URL.revokeObjectURL(url);
  WG.onmessage = (ev) => {
    const z = ev.data || {};
    const p = laukiaG.get(z.id);
    if (!p) return;
    laukiaG.delete(z.id);
    if (z.klaida) p.blogai(new Error(z.klaida)); else p.gerai(z);
  };
  return WG;
}

/**
 * Tas pats, ka `autoOrient`, tik ne pulto gijoje. Elgesys nesikeicia ne per
 * plauka - tai ta pati bazes funkcija, tik kviesta kitoje gijoje.
 *
 * Jei gija neuzsiveda (senesne narsykle be module worker'iu), skaiciuojam
 * vietoje: geriau trumpas sustingimas nei neveikiantis mygtukas.
 */
export async function autoOrientFast(pos) {
  const id = kitasGId++;
  const kopija = new Float32Array(pos);          // savininkyste keliauja i gija
  try {
    return await new Promise((gerai, blogai) => {
      laukiaG.set(id, { gerai, blogai });
      greitojiGija().postMessage({ id, pos: kopija.buffer }, [kopija.buffer]);
    });
  } catch (e) {
    return BAZE.autoOrient(pos);
  }
}



/**
 * „Autofit" kruopstusis kelias: PAKRYPIMA parenka PrusaSlicer Rotfinder
 * (`find_least_supports_rotation`, tikras jo kodas WASM viduje), o POSUKI ant
 * plokstes, talpinima ir masteli - musu puse. Prusa apie vertikale nesuka
 * visai, o musu ploksté pailga, tad butent ten musu nauda.
 *
 * Kodel ne vietoj `autoOrient`: sis skaiciavimas trunka 5-12 s dideliems
 * modeliams, tad ikeliant faila ir toliau naudojamas greitasis `autoOrient`, o
 * sis - tik paspaudus mygtuka. Matavimas, kodel apskritai: kreivai atsiustam
 * failui Prusos pakrypimas laimejo 4 modeliuose is 5 (08-20).
 *
 * @param pos        trikampiai, dar NEPASTATYTI (kaip is `parseSTL`)
 * @param onProgress (done, total, phase) - tokia pat forma, kaip `slice()`
 * @returns { tr, size, fit } - lygiai tas pats, ka grazina `autoOrient`
 */
/* Kiek trikampiu palikti PASTATYMO paieskai.
 *
 * Kiekvienas apgaubo kandidatas vertinamas per VISUS trikampius, tad laikas auga
 * su tinklo dydziu, ne su daikto sudetingumu: 300 tukst. trikampiu biustas vercia
 * laukti 9 s, o tukstancio trikampiu puodelis pastatomas akimirksniu. Variklis moka
 * suretinti tinkla pries paieska nuo 08-20, bet adapteris ribos nepaduodavo, tad ji
 * buvo isjungta.
 *
 * 50 tukst. - is matavimo (2026-09-12, stendas su tikru varikliu): biustas 9,01 ->
 * 5,06 s, o pasirinkti kampai IDENTISKI ir ties 100, 50 ir 25 tukstanciais. Tai
 * suprantama: pastatymas yra bendros formos klausimas, o ne detaliu - ir suslicinamas
 * vis tiek lieka PILNAS modelis, retinamas tik vertinimui.
 *
 * `maxTrikampiu: 0` isjungia - reikalinga lyginant su PrusaSlicer etalonu. */
/* ⛔ ISJUNGTA (0) - patikrinta 2026-09-12 ir NEPRAEJO. Su 50 tukst. riba
 * bareljefas guldomas ant KITO sono (0/-90 virsta 0/0), o biusto kampai irgi
 * pasikeicia; be to mazam modeliui pats retinimas kainuoja daugiau, nei sutaupo
 * (bareljefas 0,52 -> 2,02 s). Pirmas matavimas trimis modeliais buvo sutapes
 * atsitiktinai, ir jo iSvada buvo klaidinga.
 * Parametras paliktas eksperimentams; itraukiant ji reiketu pirma irodyti, kad
 * pastatymas nesikeicia BENT desimt skirtingu modeliu. */
const ROT_MAX_TRI = 0;

/* ROT-par: nuo kiek trikampiu verta dalyti pastatyma keliems darbininkams.
 *
 * Svarus matavimas (2026-09-12, matoma Chrome kortele, masina rami, po 3 kartus,
 * mediana), per ta pati kelia, kuri naudoja pultas:
 *   biustas, 300 tukst. trikampiu: 4,80 s -> 1,48 s (3,2x), kampas sutampa;
 *   bareljefas, 81 tukst.: senu keliu vos 0,23 s - dalyti nera ko.
 * Riba 150 tukst. todel, kad zemiau jos paieska ir taip trunka mazai (sekunde ar
 * maziau), tad keturi darbininkai sutaupytu desimtasias, o kainuotu tinklo kopijas.
 *
 * ⚠️ Ankstesni tos pacios dienos skaiciai (per adapteri „tik 2x", „talpinimas 2 s",
 * 13-14 s) buvo KLAIDINGI: juos gadino PASLEPTA naršykles kortele (fone naršykle
 * riboja procesoriu - tas pats matavimas paslėptoje kortelėje davė 10,5 s, matomoje
 * 4,6 s) ir nepilna testo transformacija. `fitOnPlate` biustui trunka 0,16 s. */
const ROT_PAR_NUO = 150000;

let TELKINYS = null;

/* Kiek darbininku: iki keturiu (astuoni prideda mazai - klausimu sesijos
   matavimas), bet ne daugiau nei laisvu branduoliu. Kiekvienas darbininkas
   laiko savo variklio egzemplioriu ir tinklo kopija, tad irenginiui su mazai
   atminties (telefonas) dalijimo NEDAROM - geriau lėčiau nei nulūžusi kortele.
   Esamas darbininkas `W` naudojamas kaip vienas is ju: vienu varikliu maziau. */
function telkinys() {
  if (TELKINYS) return TELKINYS;
  const nav = (typeof navigator !== 'undefined') ? navigator : {};
  const branduoliai = nav.hardwareConcurrency || 2;
  const atmintisGb = nav.deviceMemory || 8;
  const kiek = atmintisGb < 4 ? 1 : Math.max(1, Math.min(4, branduoliai - 1));
  TELKINYS = [darbininkas()];
  for (let i = 1; i < kiek; i++) TELKINYS.push(naujasDarbininkas());
  return TELKINYS;
}

/* Kandidatu ruozai lygiagreciai. Grazina {rx, ry} arba null - tada kvieciantis
   eina senuoju keliu. Null reiskia ne klaida, o „siuo atveju nedalinam":
   senas variklis be ruozu iejimo, pakeltas modelis (ten kandidatu saraso nera)
   arba irenginys, kuriam telkinys iš vieno darbininko. */
async function pastatymasDalimis(pos, onProgress) {
  const ts = telkinys();
  if (ts.length < 2) return null;
  let baigta = 0;
  const atsakymai = await Promise.all(ts.map((w, i) => {
    const kopija = new Float32Array(pos);
    return paklauskKa(w,
      { tipas: 'pakrypimas_ruozas', pos: kopija.buffer, dalis: i, daliu: ts.length },
      [kopija.buffer])
      .then(z => {
        baigta++;
        if (onProgress) onProgress(Math.round(baigta / ts.length * 95), 100,
                                   'ieskoma geriausios padeties');
        return z.ruozas;
      });
  }));
  if (atsakymai.some(a => !a || a.nepalaikoma || a.nedalomas)) return null;
  const tikri = atsakymai.filter(a => a.nuo < a.iki);
  if (!tikri.length) return null;
  const geriausias = tikri.reduce((a, b) => (b.balas < a.balas ? b : a));
  return { rx: geriausias.rx, ry: geriausias.ry };
}

export async function autoOrientPro(pos, onProgress, o) {
  /* ROT-par: sunkus modelis - keli darbininkai. Retinimo eksperimentas eina
     senu keliu, nes ruozu iejimas retina kitaip ir palyginimai nesutaptu. */
  const retinam = o && o.maxTrikampiu;
  if (!retinam && pos.length / 9 >= ROT_PAR_NUO) {
    let k = null;
    /* ⚠️ Nutraukima PRALEIDZIAM aukstyn (SL-abort). Visos kitos klaidos cia
       reiskia „siuo keliu nepavyko, eikim kitu", bet `abort()` reiskia „zmogus
       apsigalvojo": nuejus i atsargini kelia pastatymas tyliai pradetu nuo
       nulio ir dar pasidarytu nauja darbininka, t. y. nutraukimas pats gamintu
       darba, kuri ka tik nutraukem. */
    try { k = await pastatymasDalimis(pos, onProgress); }
    catch (e) { if (e && e.nutraukta) throw e; k = null; }
    if (k) {
      const tr = Object.assign(BAZE.makeTransform(), {
        rxDeg: k.rx * 180 / Math.PI,
        ryDeg: k.ry * 180 / Math.PI,
      });
      const best = fitOnPlate(pos, tr);
      if (onProgress) onProgress(100, 100, 'baigta');
      return best;
    }
  }

  const kopija = new Float32Array(pos);            // savininkyste keliauja i gija
  let r;
  try {
    r = await paklausk(
      { tipas: 'pakrypimas', pos: kopija.buffer, kauke: 1,
        /* Tinklo retinimas PRIES paieska. Variklis tai moka nuo 08-20, bet
           adapteris ribos nepadavė, tad ji visada buvo isjungta: kiekvienas
           apgaubo kandidatas vertinamas per VISUS trikampius. Nulis = kaip buvo. */
        maxTrikampiu: (o && o.maxTrikampiu !== undefined)
          ? o.maxTrikampiu : ROT_MAX_TRI },
      [kopija.buffer],
      (z) => { if (onProgress) onProgress(z.proc || 0, 100, z.etapas); });
  } catch (e) {
    /* Nutraukimas - ne „variklis neatsake" (zr. komentara virsuje). */
    if (e && e.nutraukta) throw e;
    /* Variklis neatsake - grazinam greitaji atsakyma, o ne klaida: zmogui
       geriau pastatytas modelis nei pranesimas, kad nepavyko. */
    return { ...BAZE.autoOrient(pos), atsargin: String((e && e.message) || e) };
  }
  const k = r.kampai && r.kampai.maziausiai_atramu;
  if (!k) return BAZE.autoOrient(pos);

  const tr = Object.assign(BAZE.makeTransform(), {
    rxDeg: k.rx * 180 / Math.PI,
    ryDeg: k.ry * 180 / Math.PI,
  });
  const best = fitOnPlate(pos, tr);
  if (onProgress) onProgress(100, 100, 'baigta');
  return best;
}

/* --------------------------------------------------------------- darbininkas */

let W = null, kitasId = 1;
const laukia = new Map();

/* Visi gyvi variklio darbininkai. Reikalingas `abort()`: pjaustymas sukasi
   viename (`W`), bet pastatymo telkinys (ROT-par) laiko dar iki triju tokiu
   paciu, ir visi jie atsako per ta pati `laukia` sarasa. */
const GYVI = new Set();

/* Karta. Nutraukti gijos NEPAKANKA: `slice()` yra kelio ejimu grandine (po
   pirmo rato gali eiti antras - sumazintas arba pakeltas - ir tik tada .sl1
   isskleidimas bei kaukes). Jei `abort()` pataiko tarp dvieju ratu, pazadu
   sarase tuo metu nera NIEKO, tad antras ratas tyliai pasidarytu nauja
   darbininka ir pjaustytu toliau - butent tai, ko zmogus ka tik atsisake.
   Kiekvienas `slice()` pasiima karta pradzioje ir tikrina ja pries kiekviena
   tolesni zingsni. */
let KARTA = 0;

/** Ar sis darbas dar aktualus; jei ne - baigiam taip pat, kaip per `abort()`. */
function patikrinkKarta(mano) {
  if (mano === KARTA) return;
  const e = new Error('slicing aborted');
  e.nutraukta = true;
  throw e;
}

/* Kur gyvena sis modulis - is ten imami ir darbininkas bei WASM variklis.
   ⚠️ NE `BAZE`: tas vardas jau uzimtas importo virsuje (`slicer-core.js`), ir
   dublikatas luzta tik pakrovimo metu - lokaliai nepastebejau, pagavo pirmas
   bandymas is gh-pages. */
const ADRESAS = new URL('./', import.meta.url).href;

/* Bazes failo vardas atskirai, nes ji prisega `publish.py` (kaip ir darbininka).
   Reikalingas greitajam pastatymui: jis sukasi SAVO gijoje ir bazę importuojasi
   pats, tad neprisegtas vardas ten reikstu sena narsykles kopija. */
const BAZES_FAILAS = 'slicer-core-3.8.2.js';

/*
 * ⚠️ Darbininko NEGALIMA kurti tiesiai is kito domeno: pultas sukasi ant
 * printerio (http://tinymaker.local), o modulis guli gh-pages, ir narsykle
 * toki `new Worker(https://...)` atmeta (SecurityError).
 *
 * Apeinam standartiskai: pasidarom mazyti vietini darbininka, kuris pats
 * per `importScripts` parsisiunčia tikraji - tam kito domeno riba negalioja.
 *
 * Iskelta i atskira funkcija del ROT-par: pastatymo telkiniui reikia keliu
 * tokiu pat darbininku. Visi jie atsako per ta pati `laukia` sarasa - numeriai
 * `kitasId` unikalus visam moduliui, tad susipainioti negali.
 */
function naujasDarbininkas() {
  const uzkrovejas =
    'self.SLA_VERSIJA="3.8.2";self.SLA_BAZE=' + JSON.stringify(ADRESAS) + ';' +
    'importScripts(' + JSON.stringify(ADRESAS + 'slicer-wasm-worker-3.8.2.js') + ');';
  const url = URL.createObjectURL(new Blob([uzkrovejas], { type: 'text/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  GYVI.add(w);
  w.onmessage = (ev) => {
    const z = ev.data || {};
    const p = laukia.get(z.id);
    if (z.tipas === 'eiga') { if (p && p.eiga) p.eiga(z); return; }
    /* Variklis siame darbininke nepasikrove ir nebepasikraus. */
    if (z.tipas === 'klaida' && z.mires) { numirk(w); return; }
    if (!p) return;
    laukia.delete(z.id);
    if (z.tipas === 'klaida') p.blogai(new Error(z.tekstas));
    else p.gerai(z);
  };
  /* Darbininkas neuzsikrove (nutruko rysys, sugedo kortele) arba nuluzo: zinutes is
     jo nebebus, tad be sito laukiantis kvietimas kabotu iki puslapio perkrovimo.
     Telkini nuimam visa - kitas kvietimas susikurs nauja ir bandys is naujo. */
  w.onerror = (ev) => {
    if (ev && ev.preventDefault) ev.preventDefault();
    numirk(w);
  };
  return w;
}

/* Darbininkas nebetinka: neuzsikrove pats, jame nepasikrove variklis arba jis
   nuluzo. Laukiantys kvietimai baigiami klaida, o ne tyla. */
function numirk(w) {
  if (!GYVI.has(w)) return;
  const mires = (TELKINYS && TELKINYS.includes(w)) ? TELKINYS.slice() : [w];
  for (const d of mires) { try { d.terminate(); } catch (e) {} GYVI.delete(d); }
  if (mires.includes(W)) W = null;
  if (TELKINYS && TELKINYS.some(d => mires.includes(d))) TELKINYS = null;
  for (const [id, p] of [...laukia]) {
    if (!mires.includes(p.w)) continue;
    laukia.delete(id);
    p.blogai(new Error('The slicer engine could not be loaded. '
                       + 'Check the connection and try again.'));
  }
}

function darbininkas() {
  if (!W) W = naujasDarbininkas();
  return W;
}

/**
 * SL-abort: tikras nutraukimas.
 *
 * Variklis jokio „stop" nemoka: jis skaiciuoja WASM viduje ir valdymo
 * negrazina, kol nebaigia etapo (ismatuota: 9,9 s tylos 700 tukst. trikampiu
 * modeliui). Vienintelis budas tikrai sustoti - uzmusti pacia gija, o po jos
 * pasidaryti nauja.
 *
 * Kodel to reikejo. Iki 1.1 pultas galejo tik nustoti laukti atsakymo, o darbas
 * fone likdavo suktis: kitas „Slice" atsistodavo to paties darbininko EILEN ir
 * juosta stovedavo ties nuliu, kol senasis baigsis - atrodydavo kaip pakibimas.
 * Butent del to „Stop" 08-22 ir buvo isimtas.
 *
 * Uzmusam VISUS, ne tik `W`: telkinio darbininkas ir toliau maltu varikli, o
 * telefone tai jaustusi. `GYVI` kaip tik tam ir yra.
 *
 * Laukiantys pazadai privalo baigtis, kitaip `await slice()` niekada
 * nebegristu ir pultas liktu uzrakintas. Zyme `e.nutraukta` leidzia
 * kviecianciam atskirti nutraukima nuo tikros klaidos.
 *
 * Greitosios pastatymo gijos (`WG`) neliecia: ten grynas JS be variklio, ji
 * turi savo laukiancius (`laukiaG`), ir jos niekas nestabdo - „Stop" mygtuko
 * prie guldymo nera.
 *
 * ⚠️ Kaina: naujas darbininkas is naujo uzkrauna WASM varikli, tad pirmas
 * darbas po nutraukimo prasideda ne akimirksniu. Ismatuota stende - zr.
 * `.claude/bench/abort.html`.
 *
 * @returns kiek darbininku uzmuse (0 - nebuvo ko nutraukti)
 */
export function abort() {
  KARTA++;
  const kiek = GYVI.size;
  for (const w of GYVI) { try { w.terminate(); } catch (e) {} }
  GYVI.clear();
  W = null;
  TELKINYS = null;
  for (const p of laukia.values()) {
    const e = new Error('slicing aborted');
    e.nutraukta = true;
    p.blogai(e);
  }
  laukia.clear();
  return kiek;
}

function paklauskKa(w, zinute, perduoti, eiga) {
  const id = kitasId++;
  return new Promise((gerai, blogai) => {
    laukia.set(id, { gerai, blogai, eiga, w });
    w.postMessage({ ...zinute, id }, perduoti || []);
  });
}

function paklausk(zinute, perduoti, eiga) {
  return paklauskKa(darbininkas(), zinute, perduoti, eiga);
}

/* ------------------------------------------------------------------ pjaustymas */

/* Etapu svoriai juostai. Tikri skaiciai is matavimu: biuste seja uzima apie
   pusę laiko, medis - treciadali, sluoksniai - likusi. */
/* ⚠️ „baigta" ateina is grandines PABAIGOS, bet po jos dar gaminami sluoksniai
   (.sl1). Todel jai skirta 0,78, o ne 1,0 - kitaip juosta nusoka i galą ir
   grizta atgal (taip ir nutiko pirmame bandyme). Vienetą deda pats adapteris,
   kai viskas tikrai baigta. */
const ETAPO_DALIS = {
  'pjaustomas modelis': 0.05,
  'ieskoma, kur reikia atramu': 0.30,
  'sejami atramu taskai': 0.45,
  'statomos atramos': 0.55,
  'dedamas raftas': 0.72,
  'baigta': 0.78,
  'gaminami sluoksniai': 0.80,
};

/* Atsarga nuo ploksces krasto, mm.
 *
 * NE dėl ekrano: 2026-09-12 atspausdintos kopeteles (`T93-remeliai`) parode, kad
 * ekranas kietina iki pat 0,51 mm nuo svieciamo ploto krasto - visi penki remeliai
 * iseejo. Riba diktuoja MECHANIKA: ploksce tvirtinama su laisvumu i sonus, tad
 * detale gali atsistoti apie milimetra nuo ten, kur jos tikimasi (V matavimas).
 *
 * Anksciau vietoj sito buvo 3,1 mm, atimami PRIES pjaustyma nuo kiekvienos puses
 * (atramos pedos spindulys 1,5 + pado apvadas 1,6). Ta atsarga reikalinga tik ten,
 * kur atrama tikrai stovi, o buvo taikoma visam modeliui - ir detalei likdavo
 * 68 % ploksces. Dabar tikras pedsakas matuojamas PO atramu (zr. zemiau). */
const KRASTO_ATSARGA_MM = 1.0;

/** Kiek reiketu sumazinti, kad pastatytas daiktas tilptu. 1 - telpa. */
function reikiamasMastelis(pedsakas) {
  if (!pedsakas) return 1;
  /* Variklio nulis yra ploksces CENTRAS, o mastelis keiciamas apie ta pati nuli,
     tad riboja didziausias nuokrypis i bet kuria puse, ne plotis. */
  const ax = Math.max(Math.abs(pedsakas.x0), Math.abs(pedsakas.x1));
  const ay = Math.max(Math.abs(pedsakas.y0), Math.abs(pedsakas.y1));
  const ribaX = PLATE.x / 2 - KRASTO_ATSARGA_MM;
  const ribaY = PLATE.y / 2 - KRASTO_ATSARGA_MM;
  if (ax <= ribaX && ay <= ribaY) return 1;
  const s = Math.min(ax > 0 ? ribaX / ax : 1, ay > 0 ? ribaY / ay : 1);
  /* Apvalinam ZEMYN iki desimtosios procento: apvalinus i virsu daiktas vel
     nebetilptu, ir antras ejimas butu veltui. */
  return Math.max(0.05, Math.floor(s * 1000) / 1000);
}

/**
 * Suslicina jau pastatyta modeli.
 *
 * @param pos        trikampiai (Float32Array, 9 skaiciai vienam) - PO `place()`
 * @param opts       { supportType:'regular'|'tree'|'no', layerHeight, name, nemazinti }
 * @param onProgress (done, total, phase) - kaip senajame modulyje
 * @returns { blob, files, layers, rawMl, supports, preview }
 */
export async function slice(pos, opts, onProgress) {
  const o = opts || {};
  /* Sio darbo karta - zr. `patikrinkKarta`. Antras ratas (`_karta`) paveldi
     PIRMOJO: jei nutraukta pirmo rato metu, antrasis nebeturi teises prasideti.
     Savos kartos pasiemimas butu tyli skyle - stendas ja ir pagavo: „Stop" ties
     etapu „per didelis - pjaunam is naujo" nutraukdavo pirma rata, o antrasis
     gimdavo jau su nauja karta ir pjaustydavo iki galo
     (`.claude/bench/abort-tarp-ratu.html`). */
  const mano = (o._karta !== undefined) ? o._karta : KARTA;
  const medis = o.supportType === 'tree' || o.tree === true;
  /* SL-nosup (V 09-19): „no" - nei atramu, nei rafto; modelis pjaustomas, koks yra. */
  const beAtramu = o.supportType === 'no';
  const sluoksnis = o.layerHeight || LAYER_MM;

  const kopija = new Float32Array(pos);          // savininkyste keliauja i gija
  const r = await paklausk(
    { tipas: 'pjaustyk', pos: kopija.buffer, sluoksnis, medis, beAtramu,
      vardas: o.name || 'spaudinys',
      /* #116: pado rezimas. `pakelta` - priverstinai, `autoPakelti` - leidimas
         darbininkui perpjauti pakelta detale, kai kitaip atramu nera. Jungiklis
         reikalingas ir 1.1 (`SL-rank`), kur rezima pasirinks zmogus. */
      pakelta: o.pakelta ? 1 : 0,
      autoPakelti: o.autoPakelti !== false,
      /* SL-params: ko nera - to variklis nekeicia. Todel pultas gali paduoti
         tik pajudintus jungiklius, o numatytoji elgsena lieka ta pati. */
      parametrai: o.parametrai || null },
    [kopija.buffer],
    (z) => {
      if (!onProgress) return;
      const dalis = ETAPO_DALIS[z.etapas] !== undefined
        ? ETAPO_DALIS[z.etapas] : (z.proc || 0) / 100;
      /* Pultas laukia (done, total, phase); duodam sluoksniais, kad juosta
         atrodytu taip pat, kaip su senuoju moduliu. */
      const viso = 1000;
      /* „gaminami sluoksniai" turi savo procentą - ji reikia itraukti i
         likusia atkarpa (0,80..1,00), o ne rodyti atskirai nuo nulio. */
      const galutine = z.etapas === 'gaminami sluoksniai'
        ? 0.80 + 0.20 * ((z.proc || 0) / 100) : dalis;
      onProgress(Math.round(galutine * viso), viso,
                 galutine < 0.78 ? 'scan' : 'draw', z.etapas);
    });

  /* Nutraukta, kol variklis skaiciavo? Tada viskas, kas toliau - antras ratas ir
     24 MB perziuros isskleidimas pulto gijoje - butu darbas niekam. */
  patikrinkKarta(mano);

  /* FIT-real: ar tilpo, sprendziam CIA - kai atramos ir padas jau pastatyti, o
     ne is anksto, is blogiausio atvejo. Jei pedsakas isleida uz ploksces,
     perpjaunam sumazinta TIEK, kiek realiai truko, ir pasakom kodel. Antro rato
     nebedarom (`_fitAntras`): naujas mastelis skaiciuotas is tikru ribu, o
     begalinis mazinimas butu blogiau uz viena kartą per daug. */
  /* SL-keep (V 09-19): su Size keep dydis lieka toks, koks ekrane - zmogus gali
     sąmoningai norėti didesnės detalės savo rizika. Nemazinam, tik pasakom, kad
     krasto atramos bus nupjautos. Pats modelis uz ploksces cia nepatenka - ji
     pultas pries pjaustyma sulaiko („It does not fit yet"). */
  if (o.nemazinti && !o._fitAntras && reikiamasMastelis(r.pedsakas) < 1) {
    r.uzKrasto = {
      mastelis: 1,
      proc: 0,
      pedsakas: r.pedsakas,
      pedsakasPo: r.pedsakas || null,
      telpa: false,
      tekstas: 'Supports reach past the plate and will be cut at the edge - '
               + 'Size keep leaves your size as it is.'
    };
  }
  if (!o._fitAntras && !o.nemazinti) {
    const mastelis = reikiamasMastelis(r.pedsakas);
    if (mastelis < 1) {
      /* Pirmo ejimo vaisiu nebereikia, o jie dideli: peržiūra ~24 MB (160 kadru
         po du 320x240 zemelapius) plius .sl1. Be sito rekursijos metu atmintyje
         guletu dvi perziuros, du .sl1 ir du tinkleliai - telefone kortele
         nulustu be jokio paaiskinimo (auditas 09-12). */
      r.preview = null;
      r.sl1 = null;
      if (onProgress) onProgress(0, 1000, 'scan', 'per didelis - pjaunam is naujo');
      const maz = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i++) maz[i] = pos[i] * mastelis;
      /* Zmogus galejo paspausti „Stop" kaip tik dabar - ir tai ne teorija:
         nutraukimas dazniausiai ateina BUTENT is eigos kvietimo, o paskutinis
         ju buvo viena eilute auksciau. */
      patikrinkKarta(mano);
      const antras = await slice(maz,
        Object.assign({}, o, { _fitAntras: true, _karta: mano }), onProgress);
      const proc = Math.round((1 - mastelis) * 1000) / 10;
      /* Ar antras ejimas TIKRAI tilpo. Mastelis skaiciuotas taip, tarsi pedsakas
         mazetu proporcingai, bet atramos peda (1,5 mm) ir pado apvadas (1,6 mm)
         yra pastovus milimetrai, o sumazintam modeliui atramos sejamos is naujo -
         tad naujas pedsakas nera s * senasis. Antro ejimo matavima jau turim
         nemokamai; jei vis tiek islenda, sakom tai garsiai, o ne tylime
         (printerio sesijos auditas, 09-12). */
      const liko = reikiamasMastelis(antras.pedsakas);
      antras.sumazinta = {
        mastelis: mastelis,
        proc: proc,
        pedsakas: r.pedsakas,
        pedsakasPo: antras.pedsakas || null,
        telpa: liko >= 1,
        /* Zinute pultui - viena eilute, be lango. Skaicius svarbus: is jo zmogus
           mato, ar tai plauko storis, ar rimtas mazinimas. */
        tekstas: liko >= 1
          ? ('Scaled down ' + proc.toFixed(1) + '% - the supports reached past the plate.')
          : ('Scaled down ' + proc.toFixed(1) + '% - the supports reached past the plate, '
             + 'and they still do. Scale the model down by hand before printing.')
      };
      return antras;
    }
  }

  const d = r.duomenys;

  /* .sl1 yra ZIP - is jo pasiimam PNG sluoksnius perziurai. Naršykle moka
     iskleisti pati (`DecompressionStream`), tad savos bibliotekos nereikia. */
  const files = await isZip(new Uint8Array(r.sl1));

  /* Perziura: variklis atiduoda DVI kaukiu serijas - modelio ir atramu. Antroji
     leidzia pultui nudazyti atramas kita spalva TIKSLIAI, o ne apytiksliais
     diskais per `pillarDiscs` (V 08-13 pazymejo atskyrima kaip butina). */
  const p = r.preview ? isKaukiu(r.preview, r.previewInfo) : null;

  /* #116: sprendima priima darbininkas (jis turi kaukes ir gali perpjauti be
     jokio perdavimo per zinutes), o cia tik paverciam ji zinute kortelei. */
  const a = r.auto;
  const perspejimas = !a ? null
    : a.beAtramu
      /* SL-nosup: zmogus atramas isjunge pats - sakom, kur tai nepavyks, bet
         pjaustyti ir siusti netrukdom. */
      ? ('Supports are off, but ' + a.salu + (a.salu === 1 ? ' spot starts' : ' spots start')
         + ' in mid-air (the lowest around layer ' + a.sluoksnis + ', about '
         + a.mm2.toFixed(1) + ' mm²) - it will not print there. Pick regular or tree, '
         + 'or print it as it is at your own risk.')
    : a.pakelta
      ? ('This model had to be lifted 5 mm so supports would fit - about '
         + a.mm2.toFixed(1) + ' mm² of it would otherwise have printed in mid-air. '
         + 'That costs ' + (a.pakeltas.ml - a.plokscia.ml).toFixed(3) + ' ml more resin and '
         + (a.pakeltas.sluoksniu - a.plokscia.sluoksniu) + ' extra layers.')
    : a.perDidelis
      /* Sunkus modelis: antro ejimo nedareme sąmoningai, ir taip ir sakom - kitaip
         zmogus lauktu, kad „sliceris pats susitvarkys", o jis nesitvarke. */
      ? ('No supports were built, and about ' + a.mm2.toFixed(1) + ' mm² of this model would '
         + 'print in mid-air. This file is too heavy ('
         + a.trikampiu.toLocaleString('en-US') + ' triangles) to try again with the part '
         + 'lifted - simplify it, or scale it up and slice again.')
      : ('No supports were built, and about ' + a.mm2.toFixed(1) + ' mm² of this model would '
         + 'print in mid-air (worst spot around layer ' + a.sluoksnis + '). Lifting it did not '
         + 'help either - scale the model up or tilt it, and slice again.');

  return {
    blob: new Blob([r.sl1], { type: 'application/zip' }),
    files,
    /* Sluoksniu skaicius imamas is PACIO FAILO, ne is vidinio pjaustymo: jie
       skiriasi, nes .sl1 pirmas sluoksnis storesnis (0,3 mm) ir pradedamas nuo
       plokstes. Naudotojui rodomas skaicius turi sutapti su tuo, ka gaus
       printeris (Terry: vidinis 340, faile 334). */
    layers: (r.sl1info && r.sl1info.sluoksniu) || d.sluoksniu,
    /* Tikras pedsakas mm, ploksces centras - nulis. Pultui reikia, kad galetu
       parodyti, kiek vietos liko, ir kad `FIT-real` butu patikrinamas is issores. */
    pedsakas: r.pedsakas || null,
    /* SL-keep: Size keep - dydis nekeistas, bet krasto atramos bus nupjautos. */
    uzKrasto: r.uzKrasto || null,
    rawMl: d.turis.viso_ml,
    supports: {
      /* #116: `tasku` yra SEJOS taskai - vietos, kurioms atramu galetu reiketi.
         Kiek ju virs tikra atrama, sprendzia medzio statytojas, ir jis dali (o
         kartais visus) atmeta. Anksciau cia keliavo `d.tasku`, tad kortele
         rasydavo „Supports: 72 pillars" ten, kur atramu nebuvo NE VIENOS.
         Nulis geometrijos = nulis atramu, ir taip ir sakom. */
      pillars: d.atramu_trikampiu ? d.tasku : 0,
      taskai: d.tasku,                   // sejos taskai - diagnostikai
      perspejimas,                       // #116: null arba tekstas kortelei
      pakelta: !!(a && a.pakelta),       // #116: ar detale buvo pakelta virs pado
      onModel: 0,
      braces: 0,
      hanging: 0,
      raft: d.turis.padas > 0,
      islands: 0,
      firstIsland: 0,
      list: [], braceList: [],           // WASM piesia pats - pultui piesti nereikia
      tipas: d.tipas,
      atramuMl: d.turis.atramos / 1000,
      raftoMl: d.turis.padas / 1000,
    },
    /* Senojo modulio formatas - pultas jo ir laukia. `supportSlices` yra
       PRIEDAS: to paties dydzio kaukes, tik atramu ir rafto. */
    preview: p && { slices: p.model, gw: p.w, gh: p.h, modelH: p.aukstis,
                    supportSlices: p.atramos },
    wasm: d,
  };
}

/** Perziuros dvejetainis pavidalas -> masyvai, kuriuos piesia pultas. */
function isKaukiu(buferis, info) {
  const dv = new DataView(buferis);
  const n = dv.getUint32(0, true), w = dv.getUint32(4, true), h = dv.getUint32(8, true);
  const aukstis = dv.getFloat32(12, true);
  const baitai = new Uint8Array(buferis);
  const model = [], atramos = [];
  let o = 16;
  for (let i = 0; i < n; i++) {
    model.push(baitai.subarray(o, o + w * h)); o += w * h;
    atramos.push(baitai.subarray(o, o + w * h)); o += w * h;
  }
  return { model, atramos, w, h, aukstis, info };
}

/** Paskutinio pjaustymo geometrija (modelis / atramos / raftas) STL pavidalu. */
export async function geometrija() {
  const r = await paklausk({ tipas: 'geometrija' });
  return r.dalys;                        // {model, supports, pad} - Uint8Array
}

/* ------------------------------------------------------------------- ZIP */

/** Minimalus ZIP skaitytojas: grazina [{name, data:Uint8Array}]. */
async function isZip(baitai) {
  const dv = new DataView(baitai.buffer, baitai.byteOffset, baitai.byteLength);
  /* Ieskom centrines direktorijos gale (EOCD), kad nereiketu spelioti. */
  let eocd = -1;
  for (let i = baitai.length - 22; i >= 0 && i > baitai.length - 65558; i--)
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return [];
  const kiek = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);

  const out = [];
  for (let n = 0; n < kiek; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodas = dv.getUint16(p + 10, true);
    const dydis = dv.getUint32(p + 20, true);
    const vardoIlgis = dv.getUint16(p + 28, true);
    const extraIlgis = dv.getUint16(p + 30, true);
    const komIlgis = dv.getUint16(p + 32, true);
    const vietinis = dv.getUint32(p + 42, true);
    const vardas = new TextDecoder().decode(baitai.subarray(p + 46, p + 46 + vardoIlgis));
    p += 46 + vardoIlgis + extraIlgis + komIlgis;

    const lVardas = dv.getUint16(vietinis + 26, true);
    const lExtra = dv.getUint16(vietinis + 28, true);
    const pradzia = vietinis + 30 + lVardas + lExtra;
    const zali = baitai.subarray(pradzia, pradzia + dydis);

    let data = zali;
    if (metodas === 8) {
      const srautas = new Blob([zali]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(srautas).arrayBuffer());
    }
    if (vardas.toLowerCase().endsWith('.png')) out.push({ name: vardas, data });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
