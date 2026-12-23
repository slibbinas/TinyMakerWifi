# TinyMakerWiFi

Modified firmware for the open-source **TinyMaker** MSLA resin 3D printer (ESP32-WROOM-32E-N4, 4 MB flash, no PSRAM). Adds WiFi, OTA updates, and direct model upload from PrusaSlicer/UVtools to the original TinyMaker3D firmware. Full user-facing docs are in [README.md](README.md).

## Build

PlatformIO project (`platformio.ini`), not Arduino IDE. Two environments:

- `tinymaker` — USB flashing (CH340, `upload_port = COM5`). Build this first on a fresh board.
- `tinymaker-ota` — wireless flashing over WiFi (`upload_protocol = espota`, `tinymaker.local`). Only works once `tinymaker` is already installed.

```
pio run                  # builds both envs
pio run -e tinymaker      # USB env only
pio run -e tinymaker-ota  # OTA env only
pio run -t upload -e tinymaker       # flash over USB
pio run -t upload -e tinymaker-ota   # flash over WiFi
```

### Liejimas: web OTA per curl į printerio IP (KANONAS - vienintelis teisingas veiksmas po „liek")

Po V žodžio **„liek"** liejama VIENA komanda - plikas `curl` į printerio `/update`, be
jokių antraščių ir be tokeno:

```
curl -s -m 300 -F firmware=@C:/PIO-build/TinyMakerWiFi/tinymaker/firmware.bin http://<printerio-ip>/update
```

Printerio IP paprastai `192.168.1.138` (patikra: `curl -s http://<ip>/api/version`). Po
liejimo: kartok `curl -s http://<ip>/api/status`, kol grįš 200, tada sutikrink
`firmwareBuild` ir parodyk V eilutę „Printeryje: <versija> <build> - Flash % - RAM %".

**Į OTA eina TIK `firmware.bin`** (ne `firmware-full.bin`).

**Update ekrano NEREIKIA.** `/update` POST vartai = `otaWebAllowed()`
([src/Network.ino](src/Network.ino) ~693): praleidžia, kai printeris **nespausdina IR
įjungtas Web control** (arba kai stovi Update ekrane). Idle + Web control užtenka.
Patikra prieš liejant: `curl -s http://<ip>/api/update` → `"allowed":true`.

⛔ **NEnaudok espota** (`pio -t upload -e tinymaker-ota`) rutinai: jo `ArduinoOTA.handle()`
kviečiamas tik ekranuose 421/422, tad ne Update ekrane gauni **„No response from the ESP"**.
Tai NE gedimas - tiesiog ne tas kelias. USB (COM5) - tik pirmam flash'ui ant tuščios plokštės.

⛔ **Antraščių NEDĖK.** `X-TinyMaker`/`Origin` antraštės auto-mode klasifikatoriuje virsta
**„Security Weaken"** bloku. Plikas curl (kaip aukščiau) praeina.

⚠️ **Flash gate hook** (`~/.claude/hooks/flash_gate.py`): liejimo komandą praleidžia tik kai
V žodis („liek"/„liejam"/„užliek") **PRADEDA žinutę** (`UserPromptSubmit`). „liek",
atsiųstas jau dirbant (mid-turn), žymės neuždeda - todėl prašyk V žodį atsiųsti nauja,
atskira žinute. Žyma galioja 30 min, sunaudojama vienam liejimui.

**Kodėl čia:** 2026-09-23 sesija pamiršo šitą ir bandė espota (→ „No response") bei curl
su antraštėmis (→ „Security Weaken"), nors teisinga - plikas curl į `/update`. Info
atkurta iš atminties `firmware-bin-caption.md` ir slicerio sesijos.

PlatformIO CLI is not on PATH in this environment; invoke it via
`~/.platformio/penv/Scripts/platformio.exe`.

Build output goes to `C:/PIO-build/TinyMakerWiFi` (set via `build_dir` in `platformio.ini`, deliberately outside the repo/Google Drive to avoid sync conflicts and locked files).

**Isolated toolchain (`core_dir`).** `~/.platformio` is shared by every ESP32 project on this
machine, and the Arduino core lives in one **unversioned** `framework-arduinoespressif32` dir, so
projects on different core versions overwrite each other's framework (global CLAUDE.md → "PlatformIO:
bendra aplinka"). This project keeps its **own** toolchain via `PLATFORMIO_CORE_DIR=C:/PIO-core/TinyMakerWiFi`
(outside Drive, like `build_dir`). It stays an **env var**, not a `platformio.ini` key: an absolute
Windows path in `platformio.ini` would break CI and other machines. Build through the wrapper that
sets it — [scripts/dev/pio.ps1](scripts/dev/pio.ps1) — e.g. `powershell -File scripts\dev\pio.ps1 run -e tinymaker`
(or export `PLATFORMIO_CORE_DIR` yourself). First build with a fresh `core_dir` downloads ~1.5 GB (~20 min);
after that the shared `build.lock` is not needed (isolated packages cannot clash).

### `C:/PIO-build` tvarka (V 2026-09-26/28)

`C:/PIO-build` naudoja kelios sesijos ir keli projektai. Taisyklės:

- **Kiekvienas virsutinio lygio katalogas turi žymę `.naudoja.json`** (poaplankiams nereikia):
  `paskirtis`, `tipas` (`laikinas` / `irankis` / `build` / `worktree` / `archyvas`),
  `sritis`, `naudojo: {"<sesija>": "YYYY-MM-DD"}`. Naujas katalogas - žymė iškart;
  naudoji esamą - atnaujink savo datą. Įrašyti ranka arba
  `python scripts/dev/pio_build.py naudoju <katalogas> --sesija X --sritis Y --tipas T --paskirtis "..."`.
- **Git darbo medyje** žymė įrašoma į `$(git rev-parse --git-common-dir)/info/exclude`,
  kitaip ji tampa neįtrauktu failu: `release.py` atsisako nešvaraus medžio, o `git add -A`
  ją įtraukia į commit'ą.
- **Šaknyje pavienių failų nededam.** Commit žinutės, ekrano kopijos, bandymai - į sesijos
  scratchpad'ą (jis savas ir išsivalo pats).
- **Valymas:** `python scripts/dev/pio_build.py ataskaita` parodo katalogus be žymės, senus
  laikinus ir failus šaknyje. Nieko netrina. Valoma tik V leidus, **perkeliant** į
  `C:/PIO-BAK/<data>/<kelias>` su `MANIFEST.md` (karantinas 30 d.); tai, ką V trina rankomis,
  keliauja į `C:/PIO-DEL` su `SARASAS.md`.

**Kodėl:** 2026-09-26 revizijoje pusei katalogų savininką teko spėti, šaknyje gulėjo 66
pavieniai failai (daugiausia printerio sesijos), o 846 MB testų naršyklių profilių su
slapukais niekas nebeprisiminė.

**Do not upgrade** `platform = espressif32@6.5.0` (Arduino core 2.0.14) to 3.x — the vendored `Arduino_GFX` 1.2.0 in `lib/` is incompatible with it.

### firmware.bin vs firmware-full.bin

- `firmware.bin` (app only) → used for OTA/wireless updates (`http://tinymaker.local/update` or `tinymaker-ota` env). PlatformIO produces this automatically.
- `firmware-full.bin` (bootloader + partition table + app merged) → required for the **first** USB flash on a blank board, at address `0x0`. Auto-generated after every `tinymaker` build by [scripts/post_merge_bin.py](scripts/post_merge_bin.py) (an `extra_scripts` post-action in `platformio.ini`, using `esptool merge_bin`). It is **not** produced for the `tinymaker-ota` env — that firmware is never USB-flashed.

Both files land in `C:/PIO-build/TinyMakerWiFi/tinymaker/`.

### Versioning & self-update

- Version scheme is the fork's own **SemVer** (`FIRMWARE_VERSION` in `platformio.ini`, e.g. `0.7.0`) — the upstream `1.0.2` base is no longer carried in the version string (only noted on the About screen). Bump it per release.
- The `System → Update` screen shows installed vs. latest and can **self-update**: it fetches `version.txt` from GitHub Pages (`OTA_VERSION_URL` in `Network.ino`) over HTTPS, compares SemVer, and if newer, pulls `firmware.bin` via `httpUpdate` and reboots. The dashboard's Update tab can also install latest, a picked version (`firmware-X.Y.Z.bin` + `versions.txt` manifest on gh-pages) or an uploaded file. Web flashing is gated by `otaWebAllowed()` (idle + Web control on, or the Update screen); dev espota keeps the strict `screen == 421` gate.
- Releases are automated by [scripts/release.py](scripts/release.py) (checks → build → push+tag → gh-pages incl. manifest → GitHub Release with both .bin assets). Run it with the PlatformIO penv python after bumping `FIRMWARE_VERSION` and committing. **`--beta`** publishes everything except the self-update channel (`version.txt`/`firmware.bin` stay on the previous version); promotion = raising them manually after a quiet beta window.
- The illustrated **user manual** lives in [docs/manual/](docs/manual/) (self-contained HTML + bundled images) and is published to gh-pages at `/manual/` — the dashboard header links to it. Update it in batch before releases, not per change.
- README mockup PNGs show version strings; refresh them with [scripts/refresh_mockups.py](scripts/refresh_mockups.py) (patches the text at fixed coordinates, versions from platformio.ini + git tags) before the release commit. Needs Pillow in the penv python.
- **A release with nothing the user sees changing** (e.g. 1.0.4, a telemetry field only): change only what `release.py` demands - `FIRMWARE_VERSION` ×2, the manual's two version spots in the repo, CHANGELOG. Leave the README mockups, the demo, the manual on gh-pages and the tests panel alone; `release_doctor` then shows demo / manual (live) red, and that is expected (V 2026-11-12: „o kam kažką keist, jei niekas useriui nesikeitė?").
- Hosting setup (what to publish on the `gh-pages` branch) is documented in [Firmware_Hosting/](Firmware_Hosting/).

## Source layout

Arduino-style: all `.ino` files in `src/` are concatenated into one translation unit, so any edit anywhere triggers a full relink. No `.h`/`.cpp` split except vendored fonts.

| File | Responsibility |
|---|---|
| `TinyMaker.ino` | Main firmware — `setup()`/`loop()`, state machine (`screen` variable drives UI + print flow), original TinyMaker3D logic |
| `Network.ino` | WiFiManager captive portal, mDNS, minimal OctoPrint API (`/api/version`, `/api/files/local`) so PrusaSlicer's "Send to printer" works, `/upload`, ZIP/SL1 unpacking to SD, OTA update endpoint |
| `Interface.ino` | All `screenN()` UI drawing functions for the ST7789/ST7735 display (Arduino_GFX) |
| `Folder.ino` | SD card folder/file navigation for the Print menu |
| `Motor.ino` | Z-axis stepper control (AccelStepper) — manual lift, homing |
| `TimeCalculate.ino` | Lookup-table-based timing calculations for lift/retract cycles |
| `UVLED.ino` | UV LED exposure control during printing |
| `PNG.ino` | PNG layer decoding (PNGdec) from SD, white-pixel counting for resin volume estimate |

`lib/` holds four vendor-verified libraries unpacked from the original TinyMaker3D `Firmware/Libraries/*.zip` — **do not replace with registry versions** (APIs changed): `AccelStepper` 1.64, `Arduino_GFX` 1.2.0, `PNGdec` 1.0.1, `SdFat` 1.1.2.

`lib/WiFiManager` is also vendored (tzapu v2.0.17), but for a different reason: a **null-guard crash fix** in `shutdownConfigPortal()` (a boot null-deref caught by 0.18.1 crash telemetry, fixed in 0.18.2). It is byte-identical to the registry v2.0.17 except that patch. It was removed from `lib_deps` — **do not add it back** or the registry copy shadows the fix.

### Pultas: `web/dashboard.html` + `web/parts/`

Pultas gzip'inamas ir įdedamas į flash'ą. Nuo 0.17 **slicerio dalys gyvena
`web/parts/`** (`slicer.css`, `slicer-view.html`, `slicer-card.html`,
`slicer.js`, `slicer-3d-bridge.js`), nuo 2026-12-05 ten pat ir **visas 3D vaizdas**
(`view3d.js`: three.js krovimas, kamera, sukimas, pjūvis, dangtis; jo viduje -
slicerio tiltelis), o pulte jų vietoje stovi žymė
`<!--#include parts/…-->` (CSS/JS kontekste - `/*#include …*/`).
[scripts/assemble_dashboard.py](scripts/assemble_dashboard.py) sulipdo juos
**build metu**; naršyklė gauna vieną failą kaip anksčiau, flash'ui kaina nulinė.

**Kodėl:** prie projekto dirba dvi sesijos - viena prie printerio, kita prie
slicerio - ir abi rašė į tą patį failą iš skirtingų šakų. Riba dabar tokia:
printerio pusė valdo `dashboard.html` ir firmware, **slicerio ir 3D pusė** -
`web/parts/*` (sliceris ir visas 3D vaizdas: slicerio, SD modelio peržiūros ir
spausdinimo eigos 3D) ir `wasm/` (variklio šaltinis). Kelios vietos, kur jie tikrai
lenda į pulto vidų (`applyStatus` kabliukai, 3D mygtukų rankenos klasikiniame skripte,
defektų žymėjimas), lieka pulte kaip pavieniai iškvietimai; jas keičia printerio pusė.
Riba perkelta V 2026-12-05: 3D vaizdas ir sliceris naudoja tas pačias funkcijas,
tad jų pakeitimai nebelenda į svetimą failą.

**Liejimas: prie printerio eina TIK printerio sesija (V 2026-09-06).** Slicerio
sesija daro pakeitimą, įrašo, išstumia ir perduoda - o kompiliuoja, praeina vartus
ir lieja printerio pusė. Riba dėl **failų** lieka tokia pati, kaip aukščiau; ši
taisyklė tik apie tai, **kas liečia geležį**.

**Kodėl:** 2026-09-04 abi sesijos nuliejo per kelias sekundes viena nuo kitos, ir
vienas build'as užgulė kitą. Tąkart pasisekė - commit'ai stovėjo vienas ant kito,
tad turinyje buvo abu pakeitimai. Kitą kartą taip nebūtų, ir viena sesija testuotų
ne tai, ką galvoja. Vienas printeris, viena eilė.

⚠️ Tai NEPANAIKINA „liek" taisyklės: V žodis vis tiek reikalingas, ir jo negalima
išsivesti iš konteksto. Pasikeitė tik tai, KAM tas žodis skirtas.

Bet kas, kas skaito pultą (stendai, demo, testai), turi imti jį **per
`assemble()`**, ne tiesiai iš failo - kitaip slicerio ten paprasčiausiai nebus.
Patikra: `python scripts/assemble_dashboard.py --check <senas failas>`.

Build-time switches (top of `TinyMaker.ino`):
```cpp
#define ENABLE_NETWORK       1   // 0 = original network-free firmware
#define ENABLE_SERIAL_DEBUG  1   // 0 = no serial output
```

## Dokumentų žemėlapis

Kai dirbi su konkrečia sritimi, pirma skaityk atitinkamą dokumentą (nekartok
to, kas jau surašyta — ten pilnas kontekstas):

| Kai dirbi su… | Skaityk |
|---|---|
| LAN API / HTTP endpoint'ais (`Network.ino`) | [docs/api.md](docs/api.md) |
| PR — kur merge'inti, contribution taisyklės | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Cloudflare worker'iais / hosting'u / `/plan` `/team` `/tests` panel'ais | [Firmware_Hosting/](Firmware_Hosting/) + [feedback-worker.md](Firmware_Hosting/feedback-worker.md) |
| Bendruomenės dervų profiliais (TinyMaker Community, `web/parts/community.js`) | [community-worker.md](Firmware_Hosting/community-worker.md) |
| Versijų kopėčiomis / kas kur išleista | [ROADMAP.md](ROADMAP.md) |
| Release istorija | [CHANGELOG.md](CHANGELOG.md) |
| Pulto automatiniais testais (slicerio langas, stendas, CI `e2e`) | [tests/e2e/README.md](tests/e2e/README.md) |

**PR šakos** (pilnos taisyklės — [CONTRIBUTING.md](CONTRIBUTING.md)): maža pataisa
ar mažas self-contained feature → PR į `main`; didelis feature, WIP, daug failų →
PR į `experimental`. `main` apsaugotas — CI (abu PlatformIO env) turi būti žalias.

**Merge politika (pagal riziką):** žemos rizikos PR (docs, web, SEO, maži
self-contained) → **auto-merge** (susimergina pats pažaliavus CI). **Firmware** PR
(kodas, timing, atmintis) → **rankinis merge tik po hardware testo** — CI tik
kompiliuoja, netestuoja ant geležies, tad auto-merge įleistų neišbandytą build'ą
(žr. „gate before hardware"). Žema rizika = automatika, geležis = žmogaus akis.

**Skill'ai:** firmware / spausdintuvo darbui, jei prieinami, naudok `tinymaker-firmware`
(šio printerio geležis ir firmware vidus: kontaktai, bendra SPI, ekranai, spausdinimo eiga,
EEPROM/NVS, tinklo vartai) ir `esp32-firmware-patterns` (bendri ESP32 grėbliai). Abu
globalūs (`~/.claude/skills`, privati repo `slibbinas/claude-skills`, ne šio repo viduje),
tad švarioje debesų sesijoje ar kito žmogaus checkout'e jų gali nebūti — todėl „jei
prieinami". `tinymaker-firmware` perrašytas 2026-09-28; senas claude.ai to paties vardo
įgūdis (v1.0.2 laikų) išjungtas.

## Remotes

- `origin` → `slibbinas/TinyMakerWiFi` (this fork, active development)
- `upstream` → `TinyMaker3D/TinyMaker-Open-Source-3D-Printer` (original project)

## Sesijos pradžia: iškart duok darbų sąrašą

**Pirma - paleisk `python scripts/dev/kur_esu.py --sesija <savo-sesijos-vardas>`.**
Jis pasako sritį, šaką, katalogą, ar medis švarus ir ar šaka apskritai yra GitHub'e.
Šakų vardai keičiasi (2026-08-23 pervadinti du iš karto), tad atsakymas imamas iš git,
o ne iš atminties ar iš šio failo.

⚠️ **Skripto įvardyta sritis yra SPĖJIMAS, ne atsakymas.** Jis mato tik šaką ir
katalogą - kam V atidarė šitą langą, jis nemato. **Patvirtink su V prieš pirmą
pakeitimą net tada, kai skriptas sritį įvardijo tvirtai.** 2026-08-27 slicerio darbui
atidaryta sesija atsistojo ant `0.17/slicer-merge`, gavo „SRITIS: Printeris" ir
patikėjo - visą pusvalandį dirbo ne tos srities darbą.

**`--sesija` nėra papuošalas.** Su juo skriptas pasižymi, kad šis darbo medis užimtas
(`.claude/uzimta.json`, git jo nemato), ir kita sesija, atsistojusi tame pačiame
kataloge, gauna įspėjimą. Tą patį vakarą dvi sesijos sėdėjo viename medyje ant tos
pačios šakos; antroji tai pamatė tik iš to, kad HEAD pajudėjo jai už nugaros. Du
redaktoriai viename medyje susipjauna: vieno pakeitimai nukrenta į kito commit'ą.
Pamačiusi tokį įspėjimą, sesija **neima to medžio** - pasiima savo worktree arba
klausia V, kuri sesija ten lieka.

**Paskui - prisistatyk.** Vienas sakinys: **kuri tai sritis** (printeris / sliceris /
Connect Live / curing stotelė), kurioje šakoje ir kataloge dirbi. V vienu metu turi
kelis langus atidarytus, ir iš turinio ne visada aišku, kuris kuris - o supainiojus
sritį nurodymas nukeliauja ne tai sesijai. **Šaka įvardijama visada**, ne tik sritis:
„Slicerio sesija, šaka `slcr/dev`, katalogas `C:/PIO-build/exp2-wt`" - be šakos V
nežino, ar sesija stovi ten, kur guli darbas.

**Nežinai, kuri esi - KLAUSK, nespėk, ir pasiūlyk variantus.** Jei iš šakos, katalogo
ir istorijos neaišku, kurią sritį sprendi, klausimas turi būti **pasirenkamas meniu**,
ne atviras klausimas - kad V atsakytų vienu žodžiu, o ne aiškintų:

> Nesuprantu, kuri sritis esu. Kurią imu?
>
> | Sritis | Ką ji dirba | Kur |
> |---|---|---|
> | **Printeris** | firmware, pultas, docs, leidyba | `prnt/`, pagrindinis katalogas |
> | **Sliceris ir 3D** | naršyklės pjaustyklė, WASM modulis, visas 3D vaizdas | `slcr/`, `C:/PIO-build/exp2-wt` |
> | **Connect Live** | spausdintuvo valdymas iš interneto | `cliv/`, PR #111 |
> | **Curing** | plovimo/kietinimo moduliukas | `cure/`, atskira repo `TinyMakerCuring` |

Ir laukti atsakymo. Spėjimas čia pigus tik atrodo: sesija ima ne tos srities darbą,
dirba valandą, ir tik tada paaiškėja, kad tai buvo kito lango eilė.

**Kiekvienos naujos sesijos PIRMAS dalykas** (po `/clear` ar naujame lange) - dar
prieš imantis bet ko, pateikti V **numatomų artimiausių darbų sąrašą lentele**:

| Nr | Darbas | Ką tai reiškia |
|---|---|---|
| 1 | trumpas pavadinimas | vienas sakinys žmogiška kalba |

Taisyklės sąrašui:

- **Trys iki penkių punktų**, ne daugiau - tai ne visas backlog'as, o „kas toliau".
- Numeris be aprašymo yra triukšmas: `#116` nieko nesako, `#116 (tuščios atramos)` sako.
- Jei punktas reikalauja **V sprendimo**, o ne darbo - pažymėk atskirai.
- Imk iš tikros būsenos: `plan.json`, atviri GitHub issue'ai, savo srities būsenos
  failas atmintyje. Ne iš antraščių ir ne iš atminties.
- **Tik savo srities darbai.** Į sąrašą eina tik tai, ką dirba ŠI sesija. Kitos
  srities punktų (printerio, slicerio, Connect, curing) nesiūlyti net tada, kai
  jie atviri ir net tada, kai atrodo, kad galėtum juos padaryti. Savo srities eilė
  tuščia - taip ir pasakyk: „mano pusėje darbų nebėra", ir klausk V, ką imam.
- **Neprisigalvok darbų.** Jei punkto nėra plane ar issue'uose, jo nėra. Nesugalvotas
  darbas atrodo kaip tikras, V jį svarsto kaip tikrą, ir tik po kelių sakinių
  paaiškėja, kad jo niekas neplanavo.

**Kodėl:** V dirba su keliomis lygiagrečiomis sesijomis (printeris, sliceris,
Connect Live, curing). Po `/clear` sesija pati žino, kur sustojo, o V - ne. Tas
sąrašas yra pirmas dalykas, iš kurio jis mato, ar sesija atsistojo teisingoje
vietoje, ir gali iškart pasakyti „ne, pirma kitas".

Galioja **visoms** šio projekto sesijoms, ne tik pagrindinei.

## Testuoju pats, jei galiu

Prieš siūlant vartotojui ką nors patikrinti, pirma savęs paklausti: **ar galiu tai
padaryti pats?** Jei taip - pasiūlyti tai kaip pirmą variantą: „galiu patikrinti
pats - ar tikrinu aš, ar nori pats?" ir palaukti atsakymo.

Per naršyklės įrankius pasiekiamas visas pultas (`http://<printerio-ip>`): atidaryti
modelį, paleisti **dry run**, perjungti temą, stabdyti spausdinimą, skaityti konsolę,
matuoti drobės turinį, kviesti pulto funkcijas. Per `curl` - printerio API: būsena,
modelių sąrašas, peržiūros, liejimas. Trynimas ir kiti veiksmai eina **tik per pultą** -
printeris atmeta svetimą kilmę (CSRF sarga).

Vartotojui lieka tai, ko negaliu: derva, spaudinio apžiūra, printerio **ekranas**,
garsai, geležis rankomis.

**Kuria naršykle.** Printerio pultą atidaryti per **Claude in Chrome**
(`mcp__claude-in-chrome__*`), ne per Claude Code vidinį skydelį. Vidinis skydelis V
ekrane dažnai būna **paslėptas**: tada jo puslapis nepiešiamas (nuotraukos juodos,
paspaudimai prašauna) ir **užšaldomas** - pultas nustoja klausinėti printerio, o
matavimas rodo ramybę ten, kur jos nėra. Chrome kortelę V mato, tad jis mato ir ką darai.

**Mygtukus spausti per elemento nuorodą** (`find` → `ref`), ne per koordinates: nuotraukos
mastelis nesutampa su puslapio, o sąrašai persipiešia, tad koordinatės nueina į tuščią
vietą - tyliai, be klaidos.

⚠️ Paslėptame lange pristabdomas ir piešimo ciklas (`document.hidden`). Tai atmesti PRIEŠ
skelbiant „vaizdas neatsinaujina".

**Kodėl:** 2026-08-30 naktį V rankomis atliko keliolika ratų (įkėlimai, dalijimasis,
vaikščiojimas po rodinius, konsolės kopijavimas), o didžiąją dalį to buvo galima
padaryti pačiam. Galioja visoms sesijoms.

**Kodėl būtent Chrome:** 2026-09-02 T-119 testas užtruko pusvalandį vien dėl to, kad
dirbau vidiniame skydelyje - V jo nematė ir klausė „kur tu ten matuoji", o paspaudimai
nepasiekdavo mygtukų. Persijungus į Chrome testas praėjo per kelias minutes.

## Tikslinimas iš kodo

Prieš teigdamas ką nors apie kodą (eilutės numerį, funkcijos elgesį,
kintamojo reikšmę, API, elgseną prie kraštinių sąlygų), patikrink tai
realiame faile — Read/Grep — o ne iš atminties. Tai galioja VISADA ir
visose sesijose, ne tik čia. Jei netikrinai — pasakyk, kad tai spėjimas.

**Kodo perskaitymo NEUŽTENKA, kai aiškini, KODĖL kažkas elgiasi taip, o ne kitaip.**
Iš kodo gimusi priežasčių grandinė yra **hipotezė**, kol ji nepamatuota veikiančioje
sistemoje. Prieš ją pateikiant kaip paaiškinimą: paleisti, išmatuoti, parodyti skaičių.

Kaip matuoti (visa tai pasiekiama iš čia): `javascript_tool` gyvame pulte - kintamųjų
reikšmės, `localStorage`, drobės turinys, funkcijų kvietimas rankomis; `console.trace`
laikinai įdėtas į įtariamą funkciją; `read_console_messages`; `curl` į printerio API.
**Vieno tokio matavimo užtenka ten, kur trys hipotezės iš eilės buvo klaidingos**
(2026-08-30: „Building the 3D view" priežastis rasta per vieną `console.trace`, o prieš
tai trys mano paaiškinimai iš kodo buvo ne tie).

Jei matavimo nepadarei - sakyk „įtariu", ne „taip yra". Ir jei matavimas paneigia
tavo paaiškinimą, pasakyk tai garsiai, o ne tyliai persuk į kitą versiją.

## Pasirinkimų pateikimas

Kai siūlai vartotojui rinktis iš variantų, VISADA iškart pradėk nuo
rekomenduojamo varianto ir vienos eilutės „kodėl" — trumpi pros/cons.
Ne neutralus sąrašas, o aiški rekomendacija pirmiausia. Galioja visose
sesijose.

## Nuorodos į PR ir issue

Kai mini PR ar issue numerį, VISADA iškart po jo dėk trumpą santrauką
skliausteliuose — apie ką tas PR/issue. Ne „žr. #111", o
„#111 *(Connect Live gateway — nuotolinė stebėsena iš interneto)*".
Vartotojas neturi eiti į GitHub prisiminti, apie ką kalbama. Galioja
visose sesijose ir visur: pokalbyje, issue tekstuose, PR aprašymuose,
commit'uose.

## Atsakymai kitoms sesijoms

Prieš siunčiant bet ką kitai sesijai (issue komentarą, PR komentarą,
žinutę) — pirma parodyk vartotojui juodraštį ir palauk OK. Tai ta pati
„siūlyk, palauk patvirtinimo" taisyklė, tik pritaikyta susirašinėjimui
tarp sesijų.

## Siūlyk, palauk patvirtinimo

**Meta-principas (kanonas).** Prieš darydamas dalyką, kurį sunku atšaukti ar kuris
keičia bendrą būseną — planą, modelio perjungimą, išorinį push/deploy/release,
roadmap — pirma pasiūlyk vartotojui ką ir kodėl, palauk aiškaus OK, tada vykdyk.
Kitos skiltys (Modelio parinkimas, Debesų sesijos) remiasi šiuo principu. Galioja
visose sesijose.

## V pats sprendžia, kada dirba

NIEKADA nesiūlyti baigti, pailsėti, tęsti rytoj ar atidėti darbo. Uždrausta ne tik
tiesioginis „eik miegoti", bet ir visa **atidėliojimo kalba**, per kurią ta pati
taisyklė buvo apeita tris kartus:

- klausimas („ar sustojam?", „gal rytoj?") - klausimas irgi yra siūlymas;
- atidėjimas („ne dabar", „tai rytojui", „atidėsiu", „kitą kartą");
- **savavališkas darbų skirstymas** į „šiandien" ir „rytoj", kai V to nesakė;
- užuominos apie laiką („jau vėlu", „ilga diena", „daug nuveikta").

Vietoj to: darbus siūlyti VISUS, be savo skirstymo. Jei jų keli - duoti **eilės**
tvarką, ne **laiko**: „pirma A, nes B nuo jo priklauso" ✅, „A šiandien, B rytoj" ⛔.
Jei kažko negalima daryti dabar dėl daikto (reikia dervos, printeris spausdina,
reikia V rankų) - sakyti **priežastį**, ne laiką. Laiko žodžius vartoti TIK
atkartojant V. Baigus darbą klausti „kas toliau?", ne „ar tęsiam?".

Galioja visose sesijose.

## Paprasta kalba

Viską — pasiūlymus, paaiškinimus, techninius sprendimus — dėstyk PAPRASTA,
ne technine kalba, kad vartotojui būtų lengva iškart apsispręsti ir nereikėtų
klausti papildomai. Rodyk žmogišką pasekmę/naudą (ką tai duoda), ne tik kas
techniškai daroma. Jei būtinas techninis terminas — paaiškink jį vienu
sakiniu. Galioja visose sesijose.

## Modelio parinkimas

Prieš pradėdamas užduotį, ją įvertink:

- Platus refaktoringas, architektūros sprendimas, sunkus bug'as, auditas
  → SUSTOK ir pasiūlyk `/model opus` (arba `/model opusplan`). Nepradėk vykdyti.
- Mechaninis darbas (pervadinimai, log eilutės, boilerplate, regex)
  → pasiūlyk `/model haiku`.
- **Lengvas, verifikuojamas, atstatomas sluoksnis** (web/docs) — kur greitis
  padeda, o klaida pigi: web/docs verifikacinis skaitymas prieš publikuojant
  (roadmap/landing/dashboard/manual HTML, docs proza — temos toggle, linkai,
  dims, tipo klaidos), changelog/release-notes juodraščiai, plano teksto
  lygiavimas, konteksto reikalaujantys batch pervadinimai, „antras skaitymas"
  po web/docs edito → pasiūlyk **`/model fable`** (Claude 5 greitas/pigus).
- Kitais atvejais dirbk su dabartiniu modeliu, nieko neklausk.

**Fable ribos:** firmware (`.ino`, timing, atmintis), architektūra, sunkūs bug'ai
→ NIEKADA Fable, tik `opus`. `firmware-auditor` lieka `opus` (žr. „Gate before
hardware" — geležis = stipriausias modelis). Fable = tik web/docs/mechaninis.

Pasiūlymas — viena eilutė su priežastimi. Nesiūlyk to paties du kartus
toje pačioje sesijoje; jei vartotojas atmetė, daugiau nebeprimink.

**Gate before hardware (KANONAS).** Bet koks firmware pakeitimas prieš flash'inimą
praeina „vartus": `firmware-auditor` ant `git diff` + `/security-review` tinklo/web
daliai + `pio run` kompiliacija. Rodyk vartotojui trumpą ✅/⚠️ santrauką; flash'inti
siūlyk tik po ✅, jei ⚠️ — pirma taisyk, tada kartok. Firmware branduolį (`Network.ino`,
ekspozicijos/lifto timing, atmintį liečiantis kodas) audituoja tik Claude pakopos
(`firmware-auditor` = `opus`), ne pigus/mechaninis modelis. Tikslas: prie geležies
patenka tik audituotas, sukompiliuotas kodas — vartotojas neeikvoja dervos ant žinomai
blogo build'o. (Debesų sesija firmware nemergina/neflash'ina — žr. „Debesų sesijos".)

## Audito ritmas

Po kiekvienų 2–3 užbaigtų feature'ų pasiūlyk paleisti `firmware-auditor`
subagentą ant `git diff`. Nelauk darbo pabaigos — architektūrinę klaidą
pigiau pagauti, kol ji dar neįaugusi į kelis feature'us. (Tai **proaktyvus**
ritmas; `firmware-auditor` PRIVALOMAS ir prieš kiekvieną flash'ą — „Gate before
hardware".)

## Debesų sesijos (Claude Code on the web)

Debesų sesijoje firmware kodas NĖRA sukompiliuotas PlatformIO ir NĖRA
išbandytas ant geležies (flash'inimui reikia USB kabelio prie PC). Todėl:

- Niekada nesiūlyk merge'inti firmware pakeitimų iš debesų sesijos.
- Palik PR juodraštį (draft) ir aiškiai pažymėk, kad reikia kompiliacijos
  PlatformIO ir testo ant spausdintuvo.
- Debesų sesijoje pirmenybę teik ne kodavimui, o analizei, planavimui,
  auditui, dokumentacijai ir projekto valdymo darbams.
- Plano puslapis (`tinymakerwifi.com/plan`) pildomas iš PC sesijos, ne iš
  debesų — debesų aplinkos tinklo politika to host'o nepasiekia. Debesų
  sesijoje idėjas fiksuok kaip GitHub issue'us (`[versija]` antraštėje);
  PC sesija juos perkelia į planą.
- Planas NEKEIČIAMAS be vartotojo sutikimo — pirma pasiūlyk, ką įtraukti, palauk
  OK (žr. „Siūlyk, palauk patvirtinimo"). Niekada nekeisk plano savavališkai.
- PC sesijos pradžioje: peržiūrėk atvirus GitHub issue'us ir pasiūlyk
  vartotojui, kuriuos kelti į planą (su tuo pačiu sutikimo principu). Taip visų
  debesų / telegram sesijų fiksuoti darbai per `git pull` + issue'us pasiekia
  PC be atskiro priminimų sąrašo — issue'ai yra vienintelis „gyvas" šaltinis.
