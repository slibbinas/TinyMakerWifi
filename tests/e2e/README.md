# Pulto automatiniai testai (e2e)

Slicerio langas testuojamas automatiškai stende: tikras pultas, demo netikras printeris (`scripts/dev/demo_shim.js`) ir tikras slicerio modulis. Testas valdo pultą per Chrome be lango tikra pelės, piršto ir klaviatūros įvestimi. Lygių pasirinkimas ir kodėl - [pasiulymas.html](pasiulymas.html).

## Paleidimas

```powershell
powershell -File tests\e2e\run.ps1
```

| Ką paleisti | Komanda |
|---|---|
| Visas rinkinys (~4 min) | `run.ps1` |
| Tik atvejai, kurių varde yra žodis | `run.ps1 -Tik face` |
| Kitos šakos pultas (pvz. slicerio darbo medis) | `run.ps1 -Repo C:\PIO-build\exp2-wt` |
| Modulis iš aplanko / iš interneto | `run.ps1 -Lib <aplankas>` / `run.ps1 -Lib net` |
| Matyti naršyklę | `run.ps1 -Headed` |

Pagal nutylėjimą modulis imamas iš `C:\PIO-build\ghp-wt\lib`, o jei jo nėra - iš GitHub Pages, ta versija, kurios prašo pultas. Vienkartinis paruošimas: `python -m pip install pytest playwright pillow` (Chrome naudojamas jau įdiegtas).

Ataskaita - `tests/e2e/ataskaita/index.html`, `run.ps1` ją atidaro pats. Joje kiekvienam atvejui: ką tikrino, kodėl nepraėjo, naršyklės klaidos ir paskutinė vaizdo nuotrauka šalia ankstesnio paleidimo nuotraukos („buvo“ ir „dabar“, skirtingų taškų dalis). Nuotraukų palyginimas tik akims: sprendžia matavimai.

GitHub: darbas `e2e` ([.github/workflows/e2e.yml](../../.github/workflows/e2e.yml)) bėga PR, keičiančiam pultą, ir prideda ataskaitą prie paleidimo. Kol kas jis sujungimo nestabdo.

## Taisyklės rašant atvejus

- **Veiksmas - tik įvestis.** Mygtukai spaudžiami ten, kur jie nupiešti (`Pultas.click`, `tool`, `drag`, `wheel`, `tap_at`, `finger_drag`, `two_fingers`, `type_into`, `key` faile [pultas.py](pultas.py)). Jei mygtukas uždengtas ar už ekrano, atvejis krenta - lygiai kaip naudotojui.
- **`evaluate` - tik skaityti** (kamera `gl3dCamInfo`, detalės dydis, `slicerTr`, tekstai). Pulto funkcijų nekviesti ir būsenos nekeisti.
- **Išimtys, kur tikros įvesties nėra:** failo pasirinkimas (`set_input_files` vietoj Windows failų lango), ryšio nutrūkimas (užklausa nutraukiama), lėtas variklis (`slow_engine`). Tai aplinka, ne naudotojas.
- Bet kuri puslapio klaida ar klaida konsolėje = atvejis nepraėjo.
- Testo `docstring` - lietuviškai: jis yra ataskaitos eilutė.
- Detalės generuojamos kode ([modeliai.py](modeliai.py)), jų matmenys žinomi tiksliai.
- Telefono dydžio lange pirštų gestai daromi vaizdo viduryje: šalia mygtukų Chrome lietimo pritraukimas pirštą atiduoda mygtukui (kaip ir tikras telefonas).

## Ko šis lygis neaptinka

Tikro printerio (SD, spausdinimas, ekranas), tikros vaizdo plokštės ir tikro telefono naršyklės ypatumų. Tam - gyvo printerio ir telefono lygiai, kurie bus atskirame PR.
