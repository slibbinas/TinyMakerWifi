"""HTML report: one self-contained page (pictures inlined) at
tests/e2e/ataskaita/index.html. Each case: verdict, what it checks (the test's
docstring), why it failed, browser errors, and its pictures. The last picture
of every case is kept in ataskaita/img/; the copy from the case's previous run
is shown next to it ("buvo" / "dabar") with the share of pixels that changed - for the eye
only, it never decides a verdict (the 3D view renders in software and differs
by a few pixels between machines)."""
import base64
import html
import subprocess
import time
from pathlib import Path

from pultas import changed

OUT = Path(__file__).resolve().parent / 'ataskaita'
GROUPS = {
    'test_vaizdas': 'Vaizdas: sukimas, stumdymas, artinimas',
    'test_irankiai': 'Įrankių juosta',
    'test_pjaustymas': 'Pjaustymas, siuntimas, sluoksniai, nustatymai',
    'test_atsparumas': 'Atsparumas: ryšys, dideli ir blogi failai',
    'test_telefonas': 'Telefono dydžio langas',
    'test_navigacija': 'Pultas: meniu ir nustatymų skiltys',
    'test_pradzia': 'Pultas: pradžia, derva, Dry run, pagalba',
    'test_sd': 'Pultas: SD tvarkyklė ir modelio peržiūra',
    'test_spausdinimas': 'Pultas: spausdinimas, pauzė, stabdymas, tęsimas',
    'test_nustatymai': 'Pultas: nustatymai, dervos profiliai, atsarginė kopija, atnaujinimas',
}
VERDICT = {'passed': ('✓', 'praėjo', 'ok'), 'failed': ('✗', 'nepraėjo', 'bad'), 'skipped': ('–', 'praleista', 'skip'),
           'known': ('!', 'žinomas radinys', 'known')}


LEVEL_TITLE = {'stendas': 'stendas (demo pultas)', 'gyvas': 'gyvas printeris', 'telefonas': 'tikras telefonas'}


class Report:
    def __init__(self, level='stendas'):
        self.level = level
        self.page = OUT / ('index.html' if level == 'stendas' else level + '.html')
        self.img = OUT / ('img' if level == 'stendas' else 'img-' + level)
        self.cases = {}
        self.t0 = time.time()
        self.meta = {}
        self.img.mkdir(parents=True, exist_ok=True)

    def case(self, item):
        c = self.cases.get(item.nodeid)
        if c is None:
            doc = (item.function.__doc__ or item.name).strip()
            cs = getattr(item, 'callspec', None)
            if cs is not None:
                doc += ' [%s]' % cs.id
            c = self.cases[item.nodeid] = dict(item=item, doc=doc, outcome='passed', why='', dur=0.0,
                                               errors=[], shots=[], file=item.module.__name__)
        return c

    def add(self, item, rep):
        c = self.case(item)
        c['dur'] += rep.duration
        if hasattr(rep, 'wasxfail') and rep.when == 'call':
            # A known finding (pytest.mark.xfail): still failing as expected, or fixed.
            c['outcome'] = 'known' if rep.skipped else 'passed'
            c['why'] = ('' if rep.skipped else 'Radinys nebesikartoja - galima nuimti žymą. ') + rep.wasxfail
            if rep.skipped:
                c['why'] += '\n' + short(rep.longreprtext)
        elif rep.skipped and rep.when in ('setup', 'call'):
            c['outcome'] = 'skipped'
            c['why'] = str(rep.longrepr[2]) if isinstance(rep.longrepr, tuple) else str(rep.longrepr)
        elif rep.failed:
            c['outcome'] = 'failed'
            msg = rep.longreprtext
            c['why'] += ('' if not c['why'] else '\n') + ('[%s] ' % rep.when if rep.when != 'call' else '') + short(msg)

    def write(self):
        rows, n = [], {'passed': 0, 'failed': 0, 'skipped': 0, 'known': 0}
        for c in self.cases.values():
            n[c['outcome']] += 1
        for g, title in GROUPS.items():
            cs = [c for c in self.cases.values() if c['file'] == g]
            if not cs:
                continue
            rows.append('<h2>%s</h2><div class="tbl">' % html.escape(title))
            for c in cs:
                rows.append(self.row(c))
            rows.append('</div>')
        head = ' · '.join('%s: %s' % (k, html.escape(str(v))) for k, v in self.meta.items())
        page = TEMPLATE % dict(
            lvl=LEVEL_TITLE[self.level], ok=n['passed'], bad=n['failed'], skip=n['skipped'], known=n['known'], secs=round(time.time() - self.t0),
            when=time.strftime('%Y-%m-%d %H:%M'), head=head, rows='\n'.join(rows))
        self.page.write_text(page, encoding='utf-8')
        return self.page

    def row(self, c):
        icon, word, cls = VERDICT[c['outcome']]
        body = []
        if c['why']:
            body.append('<pre>%s</pre>' % html.escape(c['why']))
        if c['errors']:
            body.append('<pre class="err">%s</pre>' % html.escape('\n'.join(c['errors'])))
        safe = ''.join(ch if ch.isalnum() else '-' for ch in c['item'].name)
        shots = [] if c['outcome'] == 'skipped' else c['shots']
        for i, (title, png) in enumerate(shots):
            last = i == len(shots) - 1
            fig = '<figure><img src="data:image/png;base64,%s"><figcaption>%s%s</figcaption></figure>' % (
                base64.b64encode(png).decode(), 'dabar · ' if last else '', html.escape(title))
            if last:
                keep = self.img / (safe + '.png')
                ob = keep.read_bytes() if keep.is_file() else None
                keep.write_bytes(png)
                if ob:
                    pct = changed(ob, png) * 100
                    fig = ('<figure><img src="data:image/png;base64,%s"><figcaption>buvo (ankstesnis paleidimas) · '
                           'skiriasi %.1f %% taškų</figcaption></figure>' % (base64.b64encode(ob).decode(), pct)) + fig
            body.append(fig)
        open_ = ' open' if c['outcome'] == 'failed' else ''
        return ('<details class="%s"%s><summary><b>%s</b> %s <span class="dur">%s · %.1f s</span></summary>'
                '<div class="body"><code>%s</code>%s</div></details>') % (
            cls, open_, icon, html.escape(c['doc']), word, c['dur'], html.escape(c['item'].nodeid), ''.join(body))


def short(text, lines=14):
    t = [l for l in text.splitlines() if l.strip()]
    e = [l for l in t if l.startswith('E ')]
    return '\n'.join((e or t)[-lines:])


def git_head(repo):
    try:
        return subprocess.run(['git', '-C', str(repo), 'log', '-1', '--format=%h %s'], capture_output=True,
                              text=True, encoding='utf-8').stdout.strip()[:90]
    except OSError:
        return '?'


TEMPLATE = """<!DOCTYPE html><html lang="lt"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Pulto testai: %(bad)s nepraėjo</title>
<style>
:root{--bg:#f7f7f8;--card:#fff;--text:#1d1f24;--muted:#6b7280;--border:#e3e5e8;--accent:#f07a1a;--code-bg:#f0f1f3;--ok:#16a34a;--bad:#dc2626}
@media (prefers-color-scheme:dark){:root{--bg:#15171c;--card:#1c1f26;--text:#e6e8ec;--muted:#9aa1ad;--border:#2c303a;--accent:#ff9740;--code-bg:#252932;--ok:#4ade80;--bad:#f87171}}
:root[data-theme="dark"]{--bg:#15171c;--card:#1c1f26;--text:#e6e8ec;--muted:#9aa1ad;--border:#2c303a;--accent:#ff9740;--code-bg:#252932;--ok:#4ade80;--bad:#f87171}
:root[data-theme="light"]{--bg:#f7f7f8;--card:#fff;--text:#1d1f24;--muted:#6b7280;--border:#e3e5e8;--accent:#f07a1a;--code-bg:#f0f1f3;--ok:#16a34a;--bad:#dc2626}
html,body{background:var(--bg);color:var(--text);margin:0}body{font:15px/1.45 system-ui,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1000px;margin:0 auto;padding:20px 16px 60px}h1{font-size:21px;margin:0 0 4px}h2{font-size:16px;color:var(--accent);margin:24px 0 6px}
.sum{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}.sum span{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:8px 14px;font-variant-numeric:tabular-nums}
.sum .o{color:var(--ok);font-weight:700}.sum .b{color:var(--bad);font-weight:700}.meta{color:var(--muted);font-size:13px}
.tbl{background:var(--card);border:1px solid var(--border);border-radius:12px;overflow:hidden}
details{border-bottom:1px solid var(--border)}details:last-child{border-bottom:0}summary{padding:8px 12px;cursor:pointer;list-style:none}
summary b{display:inline-block;width:18px}.ok summary b{color:var(--ok)}.bad summary b{color:var(--bad)}.skip summary b{color:var(--muted)}.known summary b{color:var(--accent)}
.bad summary{background:color-mix(in srgb,var(--bad) 10%%,transparent)}.dur{float:right;color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.body{padding:4px 12px 12px 34px}code{font-size:12px;color:var(--muted)}pre{background:var(--code-bg);padding:8px;border-radius:8px;white-space:pre-wrap;font-size:12px;overflow-x:auto}
pre.err{border-left:3px solid var(--bad)}figure{display:inline-block;margin:6px 8px 0 0;vertical-align:top}figure img{max-width:min(100%%,900px);border:1px solid var(--border);border-radius:8px}
figcaption{font-size:12px;color:var(--muted)}#th{position:fixed;top:14px;right:16px;background:none;border:0;font-size:18px;color:var(--muted);cursor:pointer}
</style></head><body><button id="th" title="Tema">◐</button><div class="wrap">
<h1>Pulto automatiniai testai · %(lvl)s</h1>
<div class="meta">%(when)s · %(secs)s s · %(head)s</div>
<div class="sum"><span class="o">✓ %(ok)s praėjo</span><span class="b">✗ %(bad)s nepraėjo</span><span>! %(known)s žinomi radiniai</span><span>– %(skip)s praleista</span></div>
<div class="meta">Spauskite eilutę - atsidaro, ką testas tikrino, kodėl nepraėjo ir nuotraukos. Nepraėję atidaryti iš karto.</div>
%(rows)s
</div><script>document.getElementById('th').onclick=()=>{const r=document.documentElement,d=r.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');r.dataset.theme=d==='dark'?'light':'dark'};</script>
</body></html>"""
