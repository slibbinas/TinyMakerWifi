# Pulto automatiniai testai (e2e)

Pultas testuojamas automatiškai stende: tikras pultas, demo netikras printeris (`scripts/dev/demo_shim.js`) ir tikras slicerio modulis. Testas valdo pultą per Chrome be lango tikra pelės, piršto ir klaviatūros įvestimi. Lygių pasirinkimas ir kodėl - [pasiulymas.html](pasiulymas.html), plėtimas visam pultui - [pasiulymas-pultas.html](pasiulymas-pultas.html).

| Failas | Sritis |
|---|---|
| `test_vaizdas`, `test_irankiai`, `test_pjaustymas`, `test_atsparumas` | Slicerio langas |
| `test_navigacija` | Meniu, logotipas, nustatymų skiltys, klaviatūra, Statistics, About |
| `test_pradzia` | Būsenos laukeliai, dervos langas, Set VAT full, Dry run, „Getting started“, pagalbos langai |
| `test_sd` | SD sąrašas, modelio peržiūra, eilutės veiksmai, suskleidimas, trynimas, įkėlimas |
| `test_lab` | TinyMakerLab: visa eiga iki ZIP, kitas įrenginys, uždarytas langas, atsisakymai paleisti, laiko taisyklės, parašo patikra. Savas netikras printeris (`scripts/dev/mock_printer.py`); pjaustymo testams reikia modelių failų, CI jie praleidžiami |
| `test_community` | TinyMaker Community (`parts/community.js`): būsenos tekstai, detalių langas, įdiegimas (naujas ir ant esamo), balsas, dalijimosi langas, serveris neatsako. Sąrašas - „Resins“ testuose. Serveris atsako paruoštais duomenimis (`tinklas`) |
| `test_spausdinimas` | Start, Pause, Resume, Stop, sausas spaudinys, užraktai spausdinant, tęsimas po elektros dingimo |
| `test_nustatymai` | Print reikšmės ir ribos, dervos profiliai (Save, Save as, Rename, Discard), vonelės svoris, Reset, Network ir Notifications jungikliai, įkrovos animacija, atsarginė kopija ir atkūrimas, Update |
| `test_telefonas` | Telefono dydžio langas: slicerio langas ir visų vaizdų plotis |

## Paleidimas

```powershell
powershell -File tests\e2e\run.ps1
```

| Ką paleisti | Komanda |
|---|---|
| Visas rinkinys (~9 min) | `run.ps1` |
| Tik atvejai, kurių varde yra žodis | `run.ps1 -Tik face` |
| Kitos šakos pultas (pvz. slicerio darbo medis) | `run.ps1 -Repo C:\PIO-build\exp2-wt` |
| Modulis iš aplanko / iš interneto | `run.ps1 -Lib <aplankas>` / `run.ps1 -Lib net` |
| Matyti naršyklę | `run.ps1 -Headed` |

Pagal nutylėjimą modulis imamas iš `C:\PIO-build\ghp-wt\lib`, o jei jo nėra - iš GitHub Pages, ta versija, kurios prašo pultas. Vienkartinis paruošimas: `python -m pip install pytest playwright pillow` (Chrome naudojamas jau įdiegtas).

Ataskaita - `tests/e2e/ataskaita/index.html`, `run.ps1` ją atidaro pats. Joje kiekvienam atvejui: ką tikrino, kodėl nepraėjo, naršyklės klaidos ir paskutinė vaizdo nuotrauka šalia ankstesnio paleidimo nuotraukos („buvo“ ir „dabar“, skirtingų taškų dalis). Nuotraukų palyginimas tik akims: sprendžia matavimai.

GitHub: darbas `e2e` ([.github/workflows/e2e.yml](../../.github/workflows/e2e.yml)) bėga PR, keičiančiam pultą, trimis lygiagrečiomis dalimis (`--dalis 1/3`, `2/3`, `3/3` - kas trečias atvejis; kartu tai visas rinkinys), ir prie paleidimo prideda kiekvienos dalies ataskaitą. Kol kas jis sujungimo nestabdo.

## Taisyklės rašant atvejus

- **Veiksmas - tik įvestis.** Mygtukai spaudžiami ten, kur jie nupiešti (`Pultas.click`, `tool`, `drag`, `wheel`, `tap_at`, `finger_drag`, `two_fingers`, `type_into`, `key` faile [pultas.py](pultas.py)). Jei mygtukas uždengtas ar už ekrano, atvejis krenta - lygiai kaip naudotojui.
- **`evaluate` - tik skaityti** (kamera `gl3dCamInfo`, detalės dydis, `slicerTr`, tekstai). Pulto funkcijų nekviesti ir būsenos nekeisti.
- **Išimtys, kur tikros įvesties nėra:** failo pasirinkimas (`set_input_files` vietoj Windows failų lango), ryšio nutrūkimas (užklausa nutraukiama), lėtas variklis (`slow_engine`). Tai aplinka, ne naudotojas.
- Bet kuri puslapio klaida ar klaida konsolėje = atvejis nepraėjo.
- Atvejis, kuris rašo į printerį (spausdina, įkelia, trina, keičia nustatymus), žymimas `@pytest.mark.stendas(kodėl)`: gyvame printeryje ir telefone jis praleidžiamas.
- Būsena, kurios paspaudimu nepasieksi (pvz. printeris po elektros dingimo klausia, ar tęsti), užduodama `@pytest.mark.scenarijus('resume')`: demo printeris ją įsijungia prieš puslapiui užsikraunant (`SCENARIO` faile `demo_shim.js`).
- Interneto paslauga, kurios pultas klausia pats (dervų biblioteka, TinyMaker Community), atsakinėja paruoštais duomenimis per `@pytest.mark.tinklas(adresas, funkcija)`: maršrutas nustatomas prieš puslapiui užsikraunant.
- Žinomas, bet dar netaisytas radinys žymimas `@pytest.mark.xfail(reason='radinys N: ...')`: ataskaitoje jis rodomas „! žinomas radinys“, o pataisius - „praėjo“ su priminimu nuimti žymą.
- Testo `docstring` - lietuviškai: jis yra ataskaitos eilutė.
- Detalės generuojamos kode ([modeliai.py](modeliai.py)), jų matmenys žinomi tiksliai.
- Telefono dydžio lange pirštų gestai daromi vaizdo viduryje: šalia mygtukų Chrome lietimo pritraukimas pirštą atiduoda mygtukui (kaip ir tikras telefonas).

## Būsenų lentelė

[test_busenos.py](test_busenos.py) kiekvienoje printerio būsenoje ir po kiekvieno veiksmo ir įvykio poros perskaito visus pulto valdiklius ([busenos.py](busenos.py)) ir lygina su [busenos.json](busenos.json), kurį V suderino per lentelę.

- **Keičiant sąsają pirma keičiama lentelė, tada kodas.** Naujas užraktas, mygtukas ar pranešimas pirma parodomas V lentelėje su pasiūlymu (geltonas langelis), ir tik V sutikus taisomas kodas kartu su `busenos.json`.
- Surinkti, ką rodo pultas: `$env:BUSENOS_RASYTI='<failas>.json'; powershell -File tests\e2e\run.ps1 -Tik "test_busena or test_ivykis" -NoOpen`. Tada testas nieko netikrina, tik įrašo.
- Lentelė V: `python scripts/dev/busenu_lentele.py <out.html> <duomenys.json> [siulymai.json]` (skydelyje „Project links“ - „Pulto būsenų lentelė“).
- Būsenos, kurių paspaudimu nepasieksi (be Web control, be SD, be dervos, dervos papildymo pauzė, stabdymas, išpakavimas, printeris neatsako), užduodamos demo printerio kabliu `tmDemo` ([demo_shim.js](../../scripts/dev/demo_shim.js)): tai aplinka, ne naudotojas.
- Puslapio perkrovimo įvykio nėra: demo printeris gyvena puslapyje ir perkrovus pradeda iš naujo.

## Ko šis lygis neaptinka

Tikro printerio (SD, spausdinimas, ekranas), tikros vaizdo plokštės ir tikro telefono naršyklės ypatumų, ir to, kur demo printeris atsako ne taip, kaip firmware. Tam - gyvo printerio (`run.ps1 -Lygis gyvas`, tik skaito) ir telefono (`run.ps1 -Lygis telefonas`) lygiai.
