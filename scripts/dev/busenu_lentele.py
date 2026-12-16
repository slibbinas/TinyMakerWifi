"""TinyMaker dashboard state table for V: what every control shows in each printer state, and where the page
lands after an action + event. Rows and columns match tests/e2e/busenos.py and test_busenos.py.

  python scripts/dev/busenu_lentele.py <out.html> [data.json] [siulymai.json]

data.json: what the page shows (BUSENOS_RASYTI=<file> run of test_busenos.py); default tests/e2e/busenos.json.
siulymai.json: proposals to mark in yellow, {"cells": {"row|col": ["new value or ?", "S1"]}, "punktai":
[["S1", "siūlymas|klausimas|klaida", "dabar", "siūlau"], ...]}.
"""
import html
import json
import pathlib
import subprocess
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]

STATES = [
    ('stovi', 'Laukia, modelis nepasirinktas'), ('modelis', 'Laukia, modelis pasirinktas'),
    ('sausas', 'Laukia, Dry run įjungtas'), ('homing', 'Spaudinio pradžia (Homing)'), ('spausdina', 'Spausdina'),
    ('pauzuoja', 'Stoja pauzei (Pausing)'), ('pauze', 'Pauzė'), ('pildyti', 'Pauzė: trūksta dervos'),
    ('stabdo', 'Stabdo spaudinį (Canceling)'), ('sausas_spaud', 'Spausdina su Dry run'),
    ('ispakuoja', 'Printeris išpakuoja modelį'), ('be_web', 'Web control išjungtas'), ('be_sd', 'Nėra SD kortelės'),
    ('be_dervos', 'Derva nepasirinkta'), ('tesimas', 'Po elektros dingimo klausia, ar tęsti'),
    ('be_rysio', 'Printeris neatsako 8 s'),
]
COLS = [('state', 'Būsenos langelis'), ('resumeBn', 'Tęsimo juosta'), ('webBn', 'Web control juosta'),
        ('dryBn', 'Dry run juosta'), ('resin', 'Derva'), ('vat', 'Set VAT full'), ('dry', 'Dry run'),
        ('pause', 'Pause'), ('resume', 'Resume'), ('stop', 'Stop'), ('sd', 'SD kortelė'), ('row', 'SD eilutė'),
        ('start', 'Start eilutėje'), ('upload', 'Upload'), ('slicer', 'Slicerio kortelė'), ('save', 'Save config'),
        ('msg', 'Pranešimas')]
ACTS = [('spausdina', 'Spausdina'), ('pauze', 'Pauzė'), ('sausas_spaud', 'Dry run spaudinys'),
        ('tesimas', 'Tęsiamas po elektros dingimo')]
# No reload event: the demo printer lives in the page and starts afresh on a reload.
EVS = [('stop', 'Stop + OK'), ('nustatymai', 'nuėjus į Settings ir grįžus'),
       ('baigesi', 'spaudinys baigėsi'), ('rysys', 'ryšys dingo 6 s ir grįžo')]
ECOLS = [('state', 'Būsenos langelis'), ('resin', 'Derva'), ('dry', 'Dry run'), ('pause', 'Pause'),
         ('resume', 'Resume'), ('stop', 'Stop'), ('sd', 'SD kortelė'), ('start', 'Start eilutėje'),
         ('upload', 'Upload'), ('msg', 'Pranešimas')]


def cell(v, col):
    if v is None:
        return '<span class="c na">?</span>'
    if col in ('state', 'msg'):
        return '<span class="c hd">-</span>' if v == '-' else '<span class="tx">%s</span>' % html.escape(v)
    if col in ('resumeBn', 'webBn', 'dryBn'):
        return '<span class="c %s">%s</span>' % (('ok', 'rodoma') if v == 'yes' else ('hd', 'ne'))
    if col in ('sd', 'slicer'):
        if v == '-':
            return '<span class="c hd">nėra</span>'
        t = 'atidaryta' if v.startswith('open') else 'suskleista'
        return '<span class="c %s">%s</span>' % ('gr' if 'locked' in v else 'ok', t + (' 🔒' if 'locked' in v else ''))
    if col == 'row':
        return '<span class="c %s">%s</span>' % (('gr', '🔒 užrakinta') if v == 'locked' else ('ok', 'laisva'))
    if v == '-':
        return '<span class="c hd">nėra</span>'
    lab = v.split('"')[1] if '"' in v else ''
    k = 'or' if 'orange' in v else 'gr' if v.startswith('grey') else 'ok'
    return '<span class="c %s">%s</span>' % (k, html.escape(lab or ('pilkas' if k == 'gr' else 'aktyvus')))


def main():
    out = pathlib.Path(sys.argv[1])
    data = json.loads(pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else REPO / 'tests/e2e/busenos.json')
                      .read_text(encoding='utf-8'))
    sg = json.loads(pathlib.Path(sys.argv[3]).read_text(encoding='utf-8')) if len(sys.argv) > 3 else {}
    cells, punktai = sg.get('cells', {}), sg.get('punktai', [])
    ver = subprocess.run(['git', '-C', str(REPO), 'log', '-1', '--format=%h %cs'], capture_output=True,
                         text=True).stdout.strip()

    def td(key, col, v):
        s = cells.get(key + '|' + col)
        if not s:
            return '<td>%s</td>' % cell(v, col)
        nv, nr = s
        if nv == '?':
            return '<td class="sg">%s<sup>%s</sup></td>' % (cell(v, col), nr)
        return '<td class="sg">%s<i>→</i>%s<sup>%s</sup></td>' % (cell(v, col), cell(nv, col), nr)

    def mark(k):
        return ('<td class="m"><button class="v" data-k="%s" data-v="1">✓</button><button class="v" data-k="%s" '
                'data-v="0">✗</button><input class="n" data-k="%s" placeholder="pastaba"></td>') % (k, k, k)

    rows = ''.join('<tr><td class="nr">B%d</td><td class="nm">%s</td>%s%s</tr>' % (
        n, name, ''.join(td(k, c, data['busenos'].get(k, {}).get(c)) for c, _ in COLS), mark('B%d|%s' % (n, name)))
        for n, (k, name) in enumerate(STATES, 1))
    erows, n = [], 0
    for a, an in ACTS:
        for e, en in EVS:
            n += 1
            key = a + '+' + e
            d = data.get('ivykiai', {}).get(key, {})
            erows.append('<tr><td class="nr">Į%d</td><td class="nm">%s <span class="ev">+ %s</span></td>%s%s</tr>' % (
                n, an, en, ''.join(td(key, c, d.get(c)) for c, _ in ECOLS), mark('Į%d|%s + %s' % (n, an, en))))
    prow = ''.join('<tr><td class="nr">%s</td><td><span class="t %s">%s</span></td><td>%s</td><td>%s</td>%s</tr>' % (
        nr, 'kl' if t == 'klausimas' else 'kd' if t.startswith('klaida') else 'si', t, html.escape(dab),
        html.escape(sv), mark('%s|%s' % (nr, nr))) for nr, t, dab, sv in punktai)
    th = lambda cs: ''.join('<th>%s</th>' % c for _, c in cs)
    page = TEMPLATE % dict(ver=html.escape(ver), cols=th(COLS), rows=rows, ecols=th(ECOLS), erows=''.join(erows),
                           prow=prow, nprow='' if punktai else ' style="display:none"')
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page, encoding='utf-8')
    print('ok', out, len(STATES), n, len(punktai))


TEMPLATE = '''<!DOCTYPE html><html lang="lt"><head><meta charset="utf-8"><title>TinyMaker pulto būsenų lentelė</title>
<style>
body{font:13px system-ui,sans-serif;margin:14px;color:#222;background:#faf9f7}
h1{font-size:18px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}
p{margin:4px 0;max-width:1000px;color:#444}
table{border-collapse:collapse;background:#fff;font-size:12px}
th,td{border:1px solid #e3ded6;padding:3px 5px;text-align:center;vertical-align:middle}
th{background:#f2eee8;font-weight:600;font-size:11px;position:sticky;top:58px;z-index:1}
td.nm{text-align:left;white-space:nowrap;font-weight:600}td.nr{color:#888}
.ev{font-weight:400;color:#666}.tx{white-space:nowrap;color:#333}
.c{display:inline-block;padding:1px 6px;border-radius:9px;white-space:nowrap}
.ok{background:#e8f3ea;color:#1d5e2c}.or{background:#e8720c;color:#fff}
.gr{background:#ececec;color:#999}.hd{color:#bbb}.na{color:#999}
td.sg{outline:2px solid #f2c200;outline-offset:-2px;background:#fffbe6}
td.sg i{font-style:normal;margin:0 3px;color:#b08900}sup{color:#b08900;font-weight:700;margin-left:2px}
td.m{white-space:nowrap;text-align:left}
button.v{border:1px solid #ccc;background:#fff;border-radius:5px;padding:0 6px;cursor:pointer;font-size:12px}
button.v.on[data-v="1"]{background:#2e7d32;color:#fff;border-color:#2e7d32}
button.v.on[data-v="0"]{background:#c0392b;color:#fff;border-color:#c0392b}
input.n{width:170px;margin-left:4px;font-size:12px;padding:1px 4px;border:1px solid #ddd;border-radius:4px}
.t{padding:1px 6px;border-radius:9px;font-size:11px;white-space:nowrap}.si{background:#fff3c4}.kl{background:#dde9ff}.kd{background:#fde2de}
.lg span{margin-right:6px}
#top{position:sticky;top:0;background:#faf9f7;padding:4px 0;z-index:2}
#cp{background:#e8720c;color:#fff;border:0;border-radius:6px;padding:5px 12px;cursor:pointer}
</style></head><body>
<div id="top"><h1>TinyMaker pulto būsenų lentelė</h1>
<p class="lg"><span class="c ok">aktyvus</span><span class="c or">pagrindinis</span><span class="c gr">pilkas</span><span
class="c hd">nėra</span> · 🔒 užrakinta · <b>geltona</b> - siūlymas ar klausimas
<button id="cp">Kopijuoti</button> <span id="cpm"></span></p></div>
<p>Ką pultas rodo kiekvienoje printerio būsenoje ir kur atsiduria po veiksmo ir įvykio. Duomenys - ką pultas rodo dabar
(%(ver)s, bandomasis printeris stende). Pažymėk ✓ / ✗, prirašyk pastabą ir spausk „Kopijuoti“.</p>
<h2>1. Būsenos</h2>
<table><tr><th>Nr</th><th>Būsena</th>%(cols)s<th>Ar teisinga</th></tr>%(rows)s</table>
<h2>2. Veiksmas + įvykis (po 4 s)</h2>
<table><tr><th>Nr</th><th>Veiksmas + įvykis</th>%(ecols)s<th>Ar teisinga</th></tr>%(erows)s</table>
<div%(nprow)s><h2>3. Siūlymai, klausimai ir rastos klaidos</h2>
<table><tr><th>Nr</th><th>Kas</th><th>Dabar</th><th>Siūlau</th><th>Sutinki?</th></tr>%(prow)s</table></div>
<p style="margin-top:10px">Patvirtinta lentelė yra testas <code>tests/e2e/test_busenos.py</code>: jis pereina per visas
būsenas ir įvykius ir nesutapus parašo, kuris mygtukas kurioje būsenoje ne toks. Keičiant pultą pirma keičiama
lentelė (<code>tests/e2e/busenos.json</code>), tada kodas.</p>
<script>
const K='tmBusenos-1',S=JSON.parse(localStorage.getItem(K)||'{}');
const save=()=>localStorage.setItem(K,JSON.stringify(S));
document.querySelectorAll('button.v').forEach(b=>{const k=b.dataset.k;if(S[k]&&S[k].v===b.dataset.v)b.classList.add('on');
  b.onclick=()=>{S[k]=S[k]||{};S[k].v=S[k].v===b.dataset.v?'':b.dataset.v;save();
    document.querySelectorAll('button.v[data-k="'+CSS.escape(k)+'"]').forEach(x=>x.classList.toggle('on',S[k].v===x.dataset.v))}});
document.querySelectorAll('input.n').forEach(i=>{const k=i.dataset.k;i.value=(S[k]&&S[k].n)||'';
  i.oninput=()=>{S[k]=S[k]||{};S[k].n=i.value;save()}});
document.querySelector('#cp').onclick=()=>{const L=['TinyMaker pulto būsenų lentelė (%(ver)s):'];
  for(const [k,s] of Object.entries(S)){if(!s.v&&!s.n)continue;const [id,nm]=k.split('|');
    L.push((s.v==='1'?'✓ ':s.v==='0'?'✗ ':'')+id+(nm!==id?' '+nm:'')+(s.n?' - '+s.n:''))}
  navigator.clipboard.writeText(L.join('\\n'));document.querySelector('#cpm').textContent='nukopijuota ('+(L.length-1)+')'};
</script></body></html>'''

if __name__ == '__main__':
    main()
