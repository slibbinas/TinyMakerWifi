# -*- coding: utf-8 -*-
"""Bendras pultas: viskas, kas leidžiasi iš localhost, vienoje vietoje.

Generuojamas, o ne rašomas ranka: datos ir „kiek seniai liesta" turi būti tikri,
kitaip po savaitės pultas meluoja. Paleisti:

    ~/.platformio/penv/Scripts/python.exe scripts/dev/make_hub.py

Rezultatas - scripts/dev/index.html, tad `http://localhost:8899/` atidaro pultą.
Archyvuoti = perkelti failą į scripts/dev/archyvas/ (jis lieka pasiekiamas, tik
atskiroje, suskleistoje sekcijoje).
"""
import glob, io, os, re, time, html, json

HERE = os.path.dirname(os.path.abspath(__file__))
ARCH = os.path.join(HERE, "archyvas")
OUT = os.path.join(HERE, "index.html")

# Asmeniniai raktai gyvena SALIA, o ne cia: sis failas commit'inamas i vieša
# repo, o scripts/dev/local-links.json yra .gitignore. Nera failo - pultas
# rodo paprasta nuoroda ir pasako, kur raktas guli.
def local_links():
    try:
        return json.load(io.open(os.path.join(HERE, "local-links.json"),
                                 encoding="utf-8"))
    except (OSError, ValueError):
        return {}

# Ką kiekvienas failas yra. Nėra sąraše = pultas jį parodys kaip „be aprašymo",
# ir tai pats savaime signalas: arba aprašyk, arba archyvuok.
CATALOG = {
    "testai-0-16.html": ("Geležies testai · 0.17 dervų profiliai",
        "Punktai su ✓/✗ ir pastabomis; apačioje ataskaita kopijavimui.", "testai"),
    "busenos.html": ("Būsenų žemėlapis",
        "Kur printeris gali būti, kaip pereina ir kas kurioje būsenoje uždrausta.", "testai"),
    "scenarijai.html": ("Naudojimo scenarijai",
        "Kaip žmogus iš tikrųjų naudoja pultą: prielaidos, tikslas, žingsniai, rezultatas.", "testai"),
    "resin-publish.html": ("Dervų bibliotekos tvarkymas",
        "Resin Lab skilties „Biblioteka“ puslapis: naujas profilis, taisymas, kopija, sustabdymas. Atidaryti per Resin Lab.", "irankiai"),
    "demo.html": ("Pulto demo",
        "Visas dashboard be printerio (suklastoti duomenys). Generuoja build_demo.py.", "stendai"),
    "voxel-preview-lab.html": ("3D peržiūros stendas",
        "Modelio piešimas be printerio: modelis, režimas, progresas, visi variantai greta.", "stendai"),
    "nav-prototype.html": ("Navigacijos prototipas",
        "Senas pulto navigacijos eskizas iš 0.15 laikų.", "stendai"),
}

# Įrankių registras (V 2026-09-19): kas kur guli, kaip paleidžiama ir ar
# priklauso nuo Claude. Naujas įrankis - nauja eilutė čia, kitaip jo niekas
# neras. Stulpeliai: pavadinimas, nuoroda, ką daro, kur guli, kaip paleisti,
# nuo Claude (tekstas; pirmas žodis „Taip"/„Ne" nuspalvinamas).
TOOLS = "%USERPROFILE%\\Tools\\TinyMaker"
REGISTRAS = [
    ("Resin Lab", "http://localhost:8893/resin-lab/",
     "Dervų testai (įrašai, bandymai, spausdinimas printeryje, juostų nuotraukos, apžvalga) ir skiltis „Biblioteka“ - pulto dervų bibliotekos tvarkymas.",
     TOOLS + "\\scripts\\dev\\resin-lab; duomenys - My Drive\\3Dprinter\\30 Dervos\\Testai",
     "darbalaukis „00 TinyMaker dervu testai“", "Ne"),
    ("Ūkis (šis puslapis)", "http://localhost:8899/",
     "Įrankių registras ir vietiniai puslapiai: testai, scenarijai, stendai.",
     TOOLS + "\\scripts\\dev", "darbalaukis „Ūkis (local)“",
     "Ne - bet planų kopijos imamos iš Claude atminties"),
    ("Planai", None,
     "Vidinis planas, komandos roadmap, disko žemėlapis, 0.17 testų pultas (skiltis „Planai“ žemiau).",
     "Claude atmintis (~\\.claude\\projects\\…\\memory); ūkis rodo kopijas",
     "per ūkį", "Taip - originalai gyvena Claude atmintyje"),
    ("Diegimas ir atnaujinimas", "https://github.com/slibbinas/TinyMakerResinLab#readme",
     "Parsisiunčia Resin Lab (privati repo, per gh prisijungimą) ir ūkį, perkuria nuorodas ir paleistį, perkrauna serverius.",
     "privati repo TinyMakerResinLab, scripts/dev/resin-lab/install.ps1",
     "PowerShell: gh api … install.ps1 | Set-Content …; powershell -File … (pilna komanda - README)", "Ne"),
    ("Pulto automatiniai testai", None,
     "Pultas valdomas tikra pele, pirštu ir klaviatūra: stende, gyvame printeryje ir telefone. Ataskaitos ir planai - skiltis „Automatiniai testai“ žemiau.",
     "printerio repo tests\\e2e; ataskaitos - tests\\e2e\\ataskaita (git jų nemato)",
     "PowerShell iš repo: powershell -File tests\\e2e\\run.ps1 [-Lygis gyvas | telefonas] [-Tik žodis]", "Ne"),
    ("Printerio pultas", "http://tinymaker.local/",
     "Tikras printeris: būsena, modeliai, dervos, nustatymai.", "printerio firmware", "visada įjungtas", "Ne"),
    ("Testų pultas (www)", "https://tinymakerwifi.com/tests",
     "0.17 testų punktai su žymomis serveryje.", "Cloudflare", "naršyklė", "Ne"),
]

def registras():
    # Testų pultas su asmeniniu raktu: žymos saugomos serveryje ir keliauja tarp
    # telefono ir kompiuterio. Raktas - scripts/dev/local-links.json (.gitignore).
    key = local_links().get("tests_key", "")
    rows = []
    for name, url, what, where, how, claude in REGISTRAS:
        if key and url == "https://tinymakerwifi.com/tests":
            url, what = url + "?k=" + key, what + " Su tavo raktu - nuorodos nedalink."
        n = ('<a href="%s" target="_blank" rel="noopener">%s</a>' % (html.escape(url), html.escape(name))
             if url else html.escape(name))
        cls = "yes" if claude.startswith("Taip") else "no"
        rows.append("<tr><td>%s</td><td>%s</td><td><code>%s</code></td><td>%s</td><td class=\"%s\">%s</td></tr>" %
                    (n, html.escape(what), html.escape(where), html.escape(how), cls, html.escape(claude)))
    return ("<h2>Įrankių registras</h2>\n<div class=\"reg\"><table><thead><tr><th>Įrankis</th><th>Ką daro</th>"
            "<th>Kur guli</th><th>Kaip paleisti</th><th>Nuo Claude</th></tr></thead><tbody>\n%s\n</tbody></table></div>"
            % "\n".join(rows))

AGE_FRESH, AGE_OLD = 7, 30      # dienos

def build_ver(path):
    """Versijos/build'o žymė iš paties failo, jei jis tokią turi."""
    try:
        s = io.open(path, encoding="utf-8", errors="ignore").read(4000)
    except OSError:
        return ""
    m = re.search(r"[Bb]uild <b>([^<]{4,24})</b>", s)
    if m:
        return m.group(1).strip()
    m = re.search(r"build <code>([^<]{4,24})</code>", s)
    return m.group(1).strip() if m else ""

def rows(folder):
    out = []
    if not os.path.isdir(folder):
        return out
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".html") or name == "index.html":
            continue
        p = os.path.join(folder, name)
        st = os.stat(p)
        title, purpose, group = CATALOG.get(name, (name, "", "stendai"))
        out.append({
            "file": name, "title": title, "purpose": purpose, "group": group,
            "mtime": st.st_mtime, "kb": round(st.st_size / 1024),
            "ver": build_ver(p),
            "days": int((time.time() - st.st_mtime) / 86400),
        })
    return out

def card(r, archived=False):
    if r["days"] <= AGE_FRESH: pill, cls = "šviežias", "p-ok"
    elif r["days"] <= AGE_OLD: pill, cls = "%d d." % r["days"], "p-warn"
    else: pill, cls = "%d d. neliesta" % r["days"], "p-old"
    if archived: pill, cls = "archyve", "p-mut"
    if r.get("pill"): pill, cls = r["pill"]
    href = ("archyvas/" if archived else "") + r["file"]
    meta = time.strftime("%Y-%m-%d %H:%M", time.localtime(r["mtime"]))
    if r["ver"]: meta += " · " + html.escape(r["ver"])
    if r.get("info"): meta += " · " + html.escape(r["info"])
    meta += " · %d KB" % r["kb"]
    return ("""<a class="c" href="{href}" target="_blank" rel="noopener">
  <div class="ct"><span class="cn">{title}</span><span class="pill {cls}">{pill}</span></div>
  <div class="cp">{purpose}</div>
  <div class="cm">{meta}</div>
</a>""").format(href=html.escape(href), title=html.escape(r["title"]), cls=cls, pill=pill,
                purpose=html.escape(r["purpose"] or "Be aprašymo - arba aprašyk, arba archyvuok."),
                meta=meta)

MEM = os.path.join(os.path.expanduser("~"), ".claude", "projects",
                   "C--Users-SViktoras-Documents-TinyOwl-ESP32-TinyMakerWiFi", "memory")
LOCAL = os.path.join(HERE, "local")
PLANAI = [
    ("planas.html", "Planas (vidinis)",
     "Visas darbu planas: busenos, sprintai, idejos. Kopija atnaujinama kas paleidima."),
    ("team-roadmap.html", "Komandos roadmap",
     "Ka mato Brianas ir Tanneris: be vidines virtuves. Kopija is memory."),
    ("disko-zemelapis.html", "Disko zemelapis",
     "Kur diske guli printeris, sliceris ir curing: keliai, worktree'ai, build."),
    ("pultas-0-17.html", "0.17 testu pultas",
     "105 punktai is registro, sugrupuoti pagal tai, ko reikia rankoje. Generuoja _mk_panel.py."),
]

def copy_plans():
    """Planu kopijos i local/, kad tas pats serveris juos atiduotu."""
    out = []
    if not os.path.isdir(MEM):
        return out
    if not os.path.isdir(LOCAL):
        os.makedirs(LOCAL)
    for name, title, purpose in PLANAI:
        src = os.path.join(MEM, name)
        if not os.path.isfile(src):
            continue
        try:
            data = io.open(src, encoding="utf-8", errors="replace").read()
            io.open(os.path.join(LOCAL, name), "w", encoding="utf-8", newline="").write(data)
        except OSError:
            continue
        st = os.stat(src)          # data ir dydis - is ORIGINALO, ne kopijos
        out.append({"file": "local/" + name, "title": title, "purpose": purpose,
                    "mtime": st.st_mtime, "kb": round(st.st_size / 1024),
                    "ver": "", "days": int((time.time() - st.st_mtime) / 86400),
                    "group": "planai"})
    return out

# Pulto automatiniai testai (tests/e2e). Ataskaitos gimsta tame printerio repo
# darbo medyje, kuriame paleistas run.ps1, ir git jų nemato - todėl kiekvienam
# lygiui imama naujausia iš visų repo kopijų ir nukopijuojama į local/e2e/.
REPO = os.path.join(os.path.expanduser("~"), "Documents", "TinyOwl", "ESP32", "TinyMakerWiFi")
E2E = [
    ("ataskaita/index.html", "stendas.html", "Testai · stendas",
     "Demo pultas be printerio: visi atvejai, ir tie, kurie spausdina ar keičia nustatymus. Apie 9 min."),
    ("ataskaita/gyvas.html", "gyvas.html", "Testai · gyvas printeris",
     "Tikro printerio pultas, tik skaitantys atvejai. Printeris turi būti laisvas."),
    ("ataskaita/telefonas.html", "telefonas.html", "Testai · telefonas",
     "Printerio pultas telefono Chrome per ADB: telefono dydžio langas ir lietimas."),
    ("pasiulymas.html", "pasiulymas.html", "Testų lygiai: kodėl ir kaip",
     "Kodėl trys lygiai (stendas, gyvas, telefonas), ką kiekvienas pagauna ir ko ne."),
    ("pasiulymas-pultas.html", "pasiulymas-pultas.html", "Testai visam pultui: planas",
     "Kokie atvejai kiekvienai pulto daliai ir kas lieka rankiniam testui."),
]

def e2e_dirs():
    roots = [os.path.dirname(os.path.dirname(HERE)), REPO] + glob.glob(os.path.join(REPO, ".claude", "worktrees", "*"))
    seen, out = set(), []
    for r in roots:
        d = os.path.normcase(os.path.abspath(os.path.join(r, "tests", "e2e")))
        if d not in seen and os.path.isdir(d):
            seen.add(d)
            out.append(d)
    return out

def e2e_counts(s):
    """Skaičiai iš ataskaitos santraukos: praėjo, nepraėjo, žinomi radiniai, praleisti."""
    n = {}
    for key, word in (("ok", "praėjo"), ("bad", "nepraėjo"), ("known", "žinomi radiniai"), ("skip", "praleista")):
        m = re.search(r"(\d+) " + word + "<", s)
        n[key] = int(m.group(1)) if m else 0
    m = re.search(r"tik atvejai: ([^<·]+)", s)
    n["tik"] = m.group(1).strip() if m else ""
    return n

def copy_e2e():
    out, dirs = [], e2e_dirs()
    dst_dir = os.path.join(LOCAL, "e2e")
    for src_rel, dst, title, purpose in E2E:
        srcs = [os.path.join(d, *src_rel.split("/")) for d in dirs]
        srcs = [p for p in srcs if os.path.isfile(p)]
        if not srcs:
            continue
        src = max(srcs, key=os.path.getmtime)
        try:
            data = io.open(src, encoding="utf-8", errors="replace").read()
            if not os.path.isdir(dst_dir):
                os.makedirs(dst_dir)
            io.open(os.path.join(dst_dir, dst), "w", encoding="utf-8", newline="").write(data)
        except OSError:
            continue
        st = os.stat(src)
        # Kurioje repo kopijoje gulėjo: worktree vardas arba „pagrindinė“.
        parts = os.path.normpath(src).split(os.sep)
        where = parts[parts.index("worktrees") + 1] if "worktrees" in parts else "pagrindinė kopija"
        r = {"file": "local/e2e/" + dst, "title": title, "purpose": purpose, "mtime": st.st_mtime,
             "kb": round(st.st_size / 1024), "ver": "", "days": int((time.time() - st.st_mtime) / 86400),
             "group": "e2e", "info": where}
        if src_rel.startswith("ataskaita/"):
            n = e2e_counts(data)
            r["ver"] = "✓ %(ok)d · ✗ %(bad)d · ! %(known)d · – %(skip)d" % n
            if n["bad"]:
                r["pill"] = ("%d nepraėjo" % n["bad"], "p-old")
            elif n["tik"]:
                r["pill"] = ("dalinis", "p-warn")
                r["purpose"] += " Paskutinis paleidimas dalinis: tik „%s“." % n["tik"]
        out.append(r)
    return out


def main():
    live = rows(HERE)
    planai = copy_plans() + copy_e2e()
    arch = rows(ARCH)
    groups = [("Automatiniai testai", "e2e"), ("Testai ir scenarijai", "testai"), ("Įrankiai", "irankiai"),
              ("Planai", "planai"), ("Stendai ir prototipai", "stendai")]
    body = [registras()]
    for label, key in groups:
        items = [r for r in (live + planai) if r["group"] == key]
        if not items: continue
        body.append("<h2>%s</h2>\n<div class=\"grid\">%s</div>" %
                    (label, "\n".join(card(r) for r in items)))


    if arch:
        body.append("""<details class="arch"><summary>Archyvas ({n})</summary>
<div class="grid">{cards}</div></details>""".format(
            n=len(arch), cards="\n".join(card(r, True) for r in arch)))

    stale = [r for r in live if r["days"] > AGE_OLD]
    note = ("<div class=\"rule\">Kandidatai į archyvą (neliesti daugiau nei %d d.): <b>%s</b>. "
            "Archyvuoti = perkelti į <code>scripts/dev/archyvas/</code> ir paleisti šį skriptą "
            "iš naujo.</div>" % (AGE_OLD, ", ".join(html.escape(r["file"]) for r in stale))) if stale else ""

    page = TEMPLATE.format(body="\n\n".join(body), note=note,
                           gen=time.strftime("%Y-%m-%d %H:%M"), n=len(live) + len(planai))
    io.open(OUT, "w", encoding="utf-8", newline="").write(page)
    print("pultas: %s (%d gyvi, %d archyve)" % (OUT, len(live), len(arch)))

TEMPLATE = """<meta charset="utf-8">
<title>TinyMaker ūkis</title>
<style>
:root{{color-scheme:light;
 --bg:#f7f7f8;--card:#fff;--line:#e3e5ea;--text:#1d1f24;--muted:#6b7280;
 --accent:#f07a1a;--code:#eef0f3;
 --ok:#1f9d4d;--okbg:#e8f6ee;--warn:#b97a10;--warnbg:#fdf3e0;
 --old:#d7454f;--oldbg:#fdeaea;--mut:#6b7280;--mutbg:#eef0f3}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--bg);color:var(--text);padding:28px 16px 70px;
 font:15px/1.55 -apple-system,"Segoe UI",Roboto,sans-serif}}
.wrap{{max-width:960px;margin:0 auto}}
h1{{font-size:1.35rem;margin:0 0 4px}}
h1 .dot{{color:var(--accent)}}
.sub{{color:var(--muted);font-size:.85rem;margin:0 0 18px}}
.rule{{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--accent);
 border-radius:10px;padding:11px 15px;margin:0 0 20px;font-size:.87rem}}
h2{{font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);
 margin:26px 0 10px;font-weight:700}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:11px}}
.c{{display:block;background:var(--card);border:1px solid var(--line);border-radius:12px;
 padding:13px 15px;text-decoration:none;color:inherit;transition:border-color .12s,transform .12s}}
.c:hover{{border-color:var(--accent);transform:translateY(-1px)}}
.ct{{display:flex;align-items:baseline;gap:9px;margin-bottom:5px}}
.cn{{font-weight:700;font-size:.95rem}}
.cp{{color:var(--text);font-size:.85rem;margin-bottom:7px}}
.cm{{color:var(--muted);font-size:.76rem}}
.pill{{margin-left:auto;flex:0 0 auto;padding:2px 9px;border-radius:999px;
 font-size:.7rem;font-weight:700;white-space:nowrap}}
.p-ok{{background:var(--okbg);color:var(--ok)}}
.p-warn{{background:var(--warnbg);color:var(--warn)}}
.p-old{{background:var(--oldbg);color:var(--old)}}
.p-mut,.p-ext{{background:var(--mutbg);color:var(--mut)}}
code{{background:var(--code);padding:1px 5px;border-radius:5px;font-size:.85em}}
.arch{{margin-top:26px}}
.arch summary{{cursor:pointer;font-size:.76rem;text-transform:uppercase;letter-spacing:.08em;
 color:var(--muted);font-weight:700;margin-bottom:10px}}
.foot{{margin-top:28px;font-size:.78rem;color:var(--muted)}}
.reg{{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:12px}}
.reg table{{border-collapse:collapse;width:100%;font-size:.8rem}}
.reg th,.reg td{{text-align:left;vertical-align:top;padding:7px 10px;border-top:1px solid var(--line)}}
.reg th{{border-top:0;color:var(--muted);font-weight:700;font-size:.72rem;text-transform:uppercase;letter-spacing:.05em}}
.reg td:first-child{{font-weight:700;white-space:nowrap}}.reg a{{color:inherit}}
.reg code{{word-break:break-all}}.reg .no{{color:var(--ok)}}.reg .yes{{color:var(--warn);font-weight:700}}
</style>
<div class="wrap">
<h1>TinyMaker <span class="dot">·</span> ūkis</h1>
<p class="sub">Įrankių registras ir viskas, kas leidžiasi iš localhost. Sugeneruota {gen} · {n} gyvi puslapiai.</p>
{note}
{body}
<p class="foot">Pultas generuojamas: <code>python scripts/dev/make_hub.py</code> (serveris:
<code>python -m http.server 8899</code> iš <code>scripts/dev/</code>). Naują puslapį įrašyk į
<code>CATALOG</code> skripto viršuje - be aprašymo jis rodomas kaip nežinomas.</p>
</div>
"""

if __name__ == "__main__":
    main()
