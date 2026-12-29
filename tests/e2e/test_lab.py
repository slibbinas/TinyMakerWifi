"""TinyMakerLab (web/lab/): the whole wizard on a fake printer (scripts/dev/mock_printer.py),
from an empty table to the package, and everything that must not happen on a real one."""
import io
import json
import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import pytest
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'scripts' / 'dev'))
import mock_printer   # noqa: E402

GHP = Path('C:/PIO-build/ghp-wt')
STLS = Path('C:/Users/SViktoras/My Drive/3Dprinter/00_TinyMaker/00 STLs Tests/TinyMaker')
pytestmark = pytest.mark.stendas


@pytest.fixture(scope='module')
def pages(tmp_path_factory):
    out = tmp_path_factory.mktemp('ghp')
    subprocess.run([sys.executable, str(REPO / 'scripts' / 'build_lab.py'), '--out', str(out)], check=True, capture_output=True)
    (out / 'resin').mkdir()
    (out / 'resin' / 'queue.json').write_text(json.dumps({'v': 1, 'resins': [
        {'slug': 'resione-ww123', 'name': 'Resione WW123', 'type': 'standard', 'color': 'crystal purple', 'clear': True, 'wash': 'water',
         'buy': 'https://tinymakerwifi.com/r/resione-ww123', 'state': 'queued', 'by': 'admin'},
        {'slug': 'resione-g217', 'name': '<b>G217</b>', 'type': 'tough', 'color': 'clear', 'thick': True, 'wash': 'ipa', 'buy': 'javascript:alert(1)', 'state': 'testing', 'by': 'admin'},
        {'slug': '../x', 'name': 'bad'}]}))
    (out / 'resin' / 'manifest.json').write_text(json.dumps({'profiles': [
        {'name': 'lib-resin', 'display': 'Library Resin', 'file': 'lib-resin.json', 'layerHeight': .05},
        {'name': 'lib-resin-010', 'display': 'Library Resin', 'file': 'lib-resin-010.json', 'layerHeight': .1}]}))
    (out / 'resin' / 'lib-resin.json').write_text(json.dumps({'name': 'Library Resin', 'layer_height': .05, 'base_exposure': 60, 'regular_exposure': 15,
        'base_layers': 4, 'density': 1.145, 'tested_by': 'TinyMakerWiFi', 'buy_url': 'https://tinymakerwifi.com/r/lib'}))
    return out


def install(srv, pages):
    """The built module is on the card, as after Settings > Update > Install latest."""
    for f in (pages / 'lib').glob('lab-*.js.gz'):
        shutil.copy(f, srv.card.root / 'lib')


@pytest.fixture
def printer(tmp_path, pages):
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=30, pages=[pages, GHP])
    install(srv, pages)
    png = io.BytesIO()
    Image.new('L', (320, 240)).save(png, 'PNG')
    for name in ('TMLab-pads', 'TMLab-wait-S', 'TMLab-cube', 'TMLab-details2', 'TMLab-fine-cube', 'TMLab-detail', 'TMLab-bending', 'TMLab-clip', 'TMLab-walls', 'TMLab-stretch',
                 'TMLab-clear-steps', 'TMLab-tower', 'my-own-model'):
        with zipfile.ZipFile(tmp_path / 'card' / 'models' / (name + '.zip'), 'w') as z:
            for i in range(25):
                z.writestr('%05d.png' % i, png.getvalue())
    yield srv
    srv.shutdown()


def old_dashboard(r):
    """The page of a printer without the Resins page (firmware before 1.3): the wizard keeps its own lists."""
    a = r.fetch()
    r.fulfill(response=a, body=re.sub(r'strip:true,openLabs:.*?dryRunSet\(false\),', '', a.text()))


class Lab:
    def __init__(self, browser, srv, size=(1200, 900)):
        self.srv, self.errors = srv, []
        self.ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]}, accept_downloads=True)
        self.ctx.route('**/', old_dashboard)
        self.page = self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.open()

    def open(self):
        self.page.goto('about:blank')          # the address alone, with its #, would not reload
        self.page.goto('http://127.0.0.1:%d/#lab' % self.srv.server_port)
        self.page.wait_for_selector('#labHost h1', timeout=20000)
        self.page.locator('#labHost #main', has_not_text='Reading your tests').wait_for(timeout=20000)

    def has(self, sel):
        return self.page.locator('#labHost ' + sel).count() > 0

    def go(self, act):
        if act in ('done', 'copy', 'remove', 'edit') and not self.has('[data-go=%s]' % act):
            self.page.locator('#labHost [data-go=all]').last.click()
        self.page.evaluate("()=>document.querySelector('#labHost').shadowRoot.querySelectorAll('details').forEach(d=>{if(/Manage/.test(d.textContent))d.open=true})")
        self.page.locator('#labHost [data-go=%s]' % act).last.click()

    def yes(self):
        self.page.locator('#labHost dialog [data-ans="0"]').click()

    def answer(self, **kv):
        for k, v in kv.items():
            if k == 'n':
                self.page.locator('#labHost [data-num=n]').fill(v)
            else:
                self.page.locator('#labHost [data-q=%s][data-v="%s"]' % (k, v)).click()

    def text(self):
        return self.page.locator('#labHost #main').inner_text()

    def see(self, what):
        self.page.locator('#labHost #main', has_text=what).wait_for(timeout=15000)

    def judge(self, what, timeout=15000):
        """The questions of this test are on the screen."""
        self.page.locator('#labHost #main', has=self.page.locator('#evb')).filter(has=self.page.locator('h2', has_text=what)).wait_for(timeout=timeout)

    def printing(self, what):
        self.page.locator('#labHost #main', has=self.page.locator('.pr .on', has_text='Printing')).filter(has=self.page.locator('h2', has_text=what)).wait_for(timeout=15000)

    def settled(self):
        """Every answer is on the card."""
        self.page.evaluate('labUi.test.flush()')

    def new(self, name='Test resin', kind='std', ww=True, clear=False, thick=False):
        self.go('fresh')
        self.page.locator('#labHost #nm').fill(name)
        self.page.locator('#labHost [data-type=%s]' % kind).click()
        if clear:
            self.page.locator('#labHost #cl').check()
        if thick:
            self.page.locator('#labHost #th').check()
        if ww:
            self.page.locator('#labHost #ww').check()
        self.go('begin')

    def start(self, test):
        if not self.has('[data-open=%s], [data-past=%s]' % (test, test)):      # "... is done. Next: ..."
            self.page.locator('#labHost [data-go=all]').last.click()
        row = self.page.locator('#labHost [data-past=%s]' % test)
        if row.count() and row.get_attribute('aria-expanded') == 'false':    # done: Repeat is inside its row
            row.click()
        self.page.locator('#labHost [data-open=%s]' % test).click()

    def print_(self):
        self.go('ask')
        self.yes()

    def strips(self, bar='6', base=True):
        """base: the first layers are taken as tested at 35 s; test_pirmi_sluoksniai does it for real."""
        self.start('strip')
        self.go('ask')
        self.yes()
        self.see('8 bars: 5.6-22.4s')
        self.go('stripdone')
        self.answer(bar=bar)
        self.go('eval')
        if base:
            self.page.evaluate("()=>{const{S}=labUi.test.state();S.res.base={st:'done',t:S.start,base:35,model:'base',a:{},ph:[],note:''};labUi.test.draw()}")

    def weigh(self, **kv):
        for k, v in kv.items():
            self.page.locator('#labHost [data-w=%s]' % k).fill(v)

    def adv(self):
        self.page.locator('#labHost [data-adv="0"]').click()

    def settle_time(self, t=7.8):
        """Strips, first layers and cubes done."""
        self.page.evaluate("""t=>{const{S}=labUi.test.state(),d=o=>({st:'done',t,base:35,model:'',a:{},ph:[],note:'',...o});
          S.found=t;S.res.strip=d({a:{bar:'6'}});S.res.base=d();S.res.time=d();S.res.edges=d();S.scr='path';labUi.test.draw()}""", t)


@pytest.fixture
def lab(browser, printer):
    x = Lab(browser, printer)
    yield x
    assert x.errors == []
    x.ctx.close()


def card(srv, name='r-'):
    return [json.loads(f.read_text('utf-8')) for f in (srv.card.root / 'tmlab').glob(name + '*.json')]


def photo(path, size=(2400, 1800)):
    Image.effect_noise(size, 60).convert('RGB').save(path, 'JPEG', quality=92)
    return str(path)


def test_visa_eiga_iki_paketo(lab, printer, tmp_path):
    """Empty table -> strips -> four cubes -> Details -> type tests -> figure -> verdict -> profile and ZIP."""
    assert lab.page.locator('#labHost [data-resin]').count() == 0          # a new user starts empty
    lab.new(clear=True)
    lab.strips()
    for t, inside, bottom in ((11.9, 'clog', 'flat'), (9.8, 'clog', 'flat'), (7.7, 'part', 'flat')):
        if t == 11.9:
            lab.start('time')
        assert '%.1f s' % t in lab.text()
        lab.print_()
        lab.judge('Time')
        assert printer.card.p['selected'] == 'tinymakerlab' or printer.card.p['selected'] == 'fast'
        assert printer.card.p['profiles']['tinymakerlab']['regularExposure'] == t
        lab.answer(stick='yes', inside=inside, bottom=bottom)
        if t == 7.7:
            lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
            lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
            lab.page.locator('#labHost #nt').fill('corners <b>fine</b>')
        lab.go('eval')
        lab.page.locator('#labHost [data-adv="0"]').click()
    lab.print_()                                                     # the last button led to the edges
    lab.judge('Screen edges')
    lab.answer(stick='yes')
    lab.go('eval')
    assert 'Resin time: 7.7 s' in lab.text()                         # the answer of the real resin this came from
    lab.adv()
    lab.start('town')
    h = lab.page.locator('#labHost')                                 # the part with its numbers: tap one, read about it
    assert h.locator('button.dn').count() == 13 and '1. Checkerboard' in h.locator('.dpop:visible').inner_text()
    h.locator('[data-dn="5"]').click()
    assert '5. Leaning posts' in h.locator('.dpop:visible').inner_text()
    h.locator('[data-dv=b]').click()
    assert h.locator('.dpop:visible').count() == 0 and h.locator('[data-dn="5"]').is_hidden()
    h.locator('[data-dn="10"]').click()
    assert '10. Shallow pads' in h.locator('.dpop:visible').inner_text()
    h.locator('[data-dn="10"]').click()
    assert h.locator('.dpop:visible').count() == 0
    lab.print_()
    lab.judge('Details')
    assert h.locator('.dfi .dn.a').count() == 5 and h.locator('.dfi .dn.b').count() == 4 and h.locator('.dfi .dn.ab').count() == 1
    h.locator('h3 .dn.in[data-dn="13"]').first.click()               # a number at the question turns the picture to its side
    assert h.locator('.dfg[data-v=b]').is_visible() and '13. Lattice' in h.locator('.dtx').inner_text()
    lab.answer(stick='yes')                                          # an answer does not turn it back
    assert h.locator('.dfg[data-v=b]').is_visible()
    lab.answer(stick='yes', thin='ok', win='open', feel='firm')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    for test, kv, wait in (('fine', dict(crack='none'), 0), ('det', dict(gap='0.3', beam='0.7'), 0), ('bend', dict(mm='1.0', deg='90'), 1), ('steps', dict(read='4', yellow='6'), 0)):
        lab.start(test)
        lab.print_()
        if wait:
            lab.see('It can be judged in a day')
            lab.go('wait')
            lab.page.locator('#labHost [data-eval=%s]' % test).click()
        lab.judge('')
        lab.answer(**kv)
        lab.go('eval')
    lab.start('steps')                                               # once more with another time: both stay
    lab.go('manual')
    lab.page.locator('#labHost #mt').fill('9.8')
    lab.go('mset')
    lab.print_()
    lab.judge('')
    lab.answer(read='8', yellow='no')
    lab.go('eval')
    for line in ('7.7 s: Text readable through 4 mm, yellow from 6 mm', '9.8 s: Text readable through 8 mm, not yellow'):
        assert line in lab.text()
    lab.start('tall')                                                # 7.7 s x 1.35, half the first layers
    assert '10.4 s' in lab.text() and '0.10 mm layers, first 2 at 35 s' in lab.text()
    for t, v in ((10.4, 'thin'), (11.8, 'ok')):
        lab.print_()
        lab.judge('Details at 0.10 mm')
        p = printer.card.p['profiles']['tinymakerlab']
        assert (p['regularExposure'], p['layerHeight'], p['baseLayers']) == (t, .1, 2)
        lab.answer(v=v)
        lab.go('eval')
        if v == 'thin':
            lab.start('tall')
    lab.start('mini')
    assert 'Naqash Afzal' in lab.text()
    for fig in ('kolona', 'apolonas', 'bokstas'):                    # the author, the source and the licence of every figure
        lab.page.locator('#labHost [data-fig=%s]' % fig).click()
        urls = [x.get_attribute('href') for x in lab.page.locator('#labHost #main a').all()]
        assert len([u for u in urls if '/models/' in u or '/3d-models/' in u]) >= 1
        assert any('creativecommons.org/licenses/by/4.0' in u for u in urls) == (fig != 'bokstas')
    lab.print_()
    lab.judge('Complex figure')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'b.jpg'))
    lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
    lab.answer(ok='yes')
    lab.go('eval')
    lab.go('done')
    lab.see('The resin works')
    assert lab.page.locator('#labHost [data-dec]').count() == 0      # publishing is for the author of the resin page only
    lab.page.evaluate("()=>{labUi.test.state().SET.owner=true;labUi.test.draw()}")
    lab.page.locator('#labHost [data-dec=yes]').click()
    assert '11.8 s, first layers 35 s × 2 - checked with Fine details' in lab.text()
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm and 0.10 mm.').wait_for()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()       # not in the vat yet
    p = printer.card.p['profiles']['test-resin']
    assert (p['regularExposure'], p['baseExposure'], p['baseLayers'], p['layerHeight']) == (7.7, 35, 4, .05)
    p = printer.card.p['profiles']['test-resin-010']
    assert (p['regularExposure'], p['baseExposure'], p['baseLayers'], p['layerHeight']) == (11.8, 35, 2, .1)
    both = lab.page.evaluate("""async()=>{const r=labUi.runs().find(r=>r.from==='test-resin');return[r.also,!!await labUi.share(r.id),!!await labUi.share(r.id,r.also)]}""")
    assert both == ['test-resin-010', True, True]                    # one test, two profiles to share
    assert printer.card.p['selected'] == 'fast'                      # the user's own resin is back
    with lab.page.expect_download() as d:
        lab.go('zip')
    z = zipfile.ZipFile(d.value.path())
    assert z.testzip() is None
    j = json.loads(z.read('tests.json'))
    assert [t['test'] for t in j['tests']] == ['strip'] + ['time'] * 3 + ['edges', 'town', 'fine', 'det', 'bend', 'steps', 'steps', 'tall', 'mini']
    assert (j['type'], j['clear'], j['water_washable']) == ('std', True, True)
    assert j['result'] == 7.7 and j['decision'] == 'yes' and j['tests'][3]['note'] == 'corners <b>fine</b>'
    ph = [n for n in z.namelist() if n.startswith('photos/')]
    assert len(ph) == 2 and max(Image.open(io.BytesIO(z.read(ph[0]))).size) == 1600
    assert json.loads(z.read('profile.json'))['regular_exposure'] == 7.7
    assert json.loads(z.read('profile-0.10mm.json'))['status'] == 'checked with Fine details'
    # nothing but the test profile and the final one was ever written, and never a config form
    posts = {(x['path'], x['form'].get('name')) for x in printer.card.log if 'profile/save' in x['path']}
    assert posts == {('/api/resin-profile/save', 'tinymakerlab'), ('/api/resin-profile/save', 'test-resin'),
                     ('/api/resin-profile/save', 'test-resin-010')}
    assert not [x for x in printer.card.log if x['path'].startswith('/api/config')]


def test_kitas_irenginys_ir_perkrovimas(lab, printer, browser, tmp_path):
    """The answers and photos live on the card: a second browser goes on from there."""
    lab.new('Shared', 'std', False)
    lab.strips()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.go('eval')
    lab.see('Shorter: 9.8 s')                                        # Next waits for the photo
    lab.settled()
    lab.open()                                                       # the same browser, reloaded
    lab.page.locator('#labHost [data-resin]').click()
    assert 'Shorter: 9.8 s' in lab.text()
    assert lab.page.locator('#labHost [data-adv="1"]').inner_text() == 'Screen edges at 11.9 s'   # good enough: no shorter cube
    two = Lab(browser, printer)
    two.page.locator('#labHost [data-resin]').click()
    two.see('Shorter: 9.8 s')
    two.go('back')
    two.page.wait_for_selector('#labHost .ph img[src^="blob:"]')     # the photo came from the card
    two.answer(inside='part')
    two.go('eval')
    two.settled()
    # the first browser now holds an older copy and changes it: it must ask, not overwrite
    lab.go('back')
    lab.page.locator('#labHost dialog', has_text='Changed on another device').wait_for(timeout=15000)
    lab.yes()                                                        # keep the printer's
    lab.see('11.9 s is the longest that works')
    assert card(printer)[0]['prints'][0]['a']['inside'] == 'part' and two.errors == []
    two.ctx.close()


def test_nuotrauka_ir_iskart_next(lab, printer, tmp_path):
    """Next right after a photo was picked waits until it is shrunk: the photo stays with the test."""
    lab.new('Quick', 'std', False)
    lab.strips()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.page.evaluate("()=>{const o=createImageBitmap;window.createImageBitmap=async(...a)=>{await new Promise(r=>setTimeout(r,1500));return o(...a)}}")
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
    lab.go('eval')
    assert lab.page.locator('#labHost #evb').inner_text() == 'Adding the photo...'
    lab.see('Shorter: 9.8 s')
    lab.settled()
    ph = card(printer)[0]['prints'][0]['ph']
    assert len(ph) == 1 and (printer.card.root / 'tmlab' / ph[0]['n']).exists()
    assert lab.errors == []


def test_kol_kortele_skaitoma(lab, printer, browser):
    """A browser without a copy says it is reading the card, or that the printer is busy, not that there are no tests."""
    lab.new('On the card', 'std', False)
    lab.settled()
    ctx = browser.new_context()
    ctx.route('**/', old_dashboard)
    page = ctx.new_page()
    page.route('**/api/lab/files', lambda r: None)                         # the card does not answer yet
    page.goto('http://127.0.0.1:%d/#lab' % printer.server_port)
    main = page.locator('#labHost #main')
    main.filter(has_text='Reading your tests from the printer...').wait_for(timeout=20000)
    assert main.locator('button').count() == 0
    page.wait_for_function('()=>statusData')
    page.evaluate("()=>{window.realStatus=statusData;statusData={...statusData,busy:true};labUi.test.draw()}")
    main.filter(has_text='They will show here when it is free.').wait_for(timeout=5000)
    page.unroute('**/api/lab/files')                                       # lets the held request go
    main.filter(has_text='On the card').wait_for(timeout=15000)
    ctx.close()


def test_kortele_buvo_uzimta(lab, printer, browser):
    """The lab opened while the printer was busy reads the card by itself once it is free."""
    lab.new('After the print', 'std', False)
    lab.settled()
    ctx = browser.new_context()
    ctx.route('**/', old_dashboard)
    page = ctx.new_page()
    busy = [True]

    def status(route):
        r = route.fetch()
        j = r.json()
        j['busy'] = j['busy'] or busy[0]
        route.fulfill(response=r, json=j)
    page.goto('http://127.0.0.1:%d/' % printer.server_port)
    page.wait_for_function('()=>typeof openView==="function"&&statusData')
    page.route('**/api/status*', status)
    page.evaluate("()=>{statusData={...statusData,busy:true};openView('lab')}")
    main = page.locator('#labHost #main')
    main.filter(has_text='They will show here when it is free.').wait_for(timeout=20000)
    busy[0] = False
    main.filter(has_text='After the print').wait_for(timeout=20000)
    ctx.close()


def test_uzdaryta_spausdinant(lab, printer):
    """The page is closed during the print; the wizard picks the result up later and restores the profile."""
    lab.new('Closed', 'std', False)
    lab.strips()
    printer.card.layer = .12
    lab.start('time')
    lab.print_()
    lab.printing('Time')
    assert printer.card.p['selected'] == 'tinymakerlab'
    assert card(printer, 'settings')[0]['prev'] == 'fast'            # known to the printer before the start
    lab.page.goto('about:blank')
    time.sleep(3.5)
    assert not printer.card.busy() and printer.card.p['selected'] == 'tinymakerlab'
    lab.open()
    lab.page.locator('#labHost [data-resin]').click()
    lab.judge('Time')
    lab.page.wait_for_timeout(2500)
    assert printer.card.p['selected'] == 'fast' and printer.card.p['config']['regularExposure'] == 8.0


def test_sustabdytas_spaudinys(lab, printer):
    lab.new('Stopped', 'std', False)
    lab.strips()
    printer.card.layer = 5
    lab.start('time')
    lab.print_()
    lab.printing('Time')
    lab.page.wait_for_timeout(2500)
    printer.card.end('stopped')
    lab.see('The print was stopped')
    lab.page.wait_for_timeout(1500)
    assert printer.card.p['selected'] == 'fast'
    lab.go('reprint')
    assert '11.9 s' in lab.text() and card(printer)[0]['prints'] == []


def test_nieko_nepaleidzia_be_patvirtinimo(lab, printer):
    """Cancel, low resin refused, busy, web control off: no print, and the user's profile stays."""
    lab.new('Careful', 'std', False)
    lab.strips()
    lab.page.wait_for_timeout(500)
    lab.start('time')
    lab.go('ask')
    lab.page.locator('#labHost dialog [data-ans="1"]').click()
    starts = lambda: [x for x in printer.card.log if x['path'] == '/api/print/start']
    assert starts() == []
    printer.card.mock['lowResin'] = True
    lab.page.wait_for_timeout(2500)
    lab.print_()
    lab.page.locator('#labHost dialog', has_text='Little resin left').wait_for()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()
    lab.page.wait_for_timeout(2500)
    assert len(starts()) == 1 and 'force' not in starts()[0]['form'] and printer.card.job is None
    assert printer.card.p['selected'] == 'fast'
    printer.card.mock.update(lowResin=False, webControl=False)
    lab.page.wait_for_timeout(2500)
    lab.print_()
    lab.page.locator('#labHost dialog', has_text='Web control is off').wait_for()
    assert len(starts()) == 1


def test_letas_printeris_spausdina_testo_laiku(lab, printer):
    """Slow WiFi: preparing takes longer than the two-second tick, which must not give the old profile back."""
    lab.new('Slow', 'std', False)
    lab.strips()
    lab.page.wait_for_timeout(3000)
    assert printer.card.p['selected'] == 'fast'
    printer.card.mock['slow'] = 1.5
    printer.card.layer = 1
    lab.start('time')
    lab.print_()
    lab.printing('Time')
    assert printer.card.job['config']['regularExposure'] == 11.9 and printer.card.p['selected'] == 'tinymakerlab'
    printer.card.end('finished')
    lab.judge('Time')
    lab.page.wait_for_timeout(5000)
    assert printer.card.p['selected'] == 'fast'


def test_neissaugoti_nustatymai(lab, printer):
    """Tuned numbers that are not in the profile would be lost by switching: ask first."""
    printer.card.p['config']['regularExposure'] = 9.5
    lab.new('Tuned', 'std', False)
    lab.start('strip')
    lab.go('ask')
    lab.yes()
    lab.page.locator('#labHost dialog', has_text='Unsaved print settings').wait_for()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()
    assert printer.card.p['config']['regularExposure'] == 9.5 and 'tinymakerlab' not in printer.card.p['profiles']


def test_derva_is_printerio(lab, printer):
    """A resin that already has a profile: the cube starts at its time, the strips are optional,
    the tests and the saved profile keep its other numbers."""
    old = dict(mock_printer.FAST, display='Resione M70 High Precision', builtin=False, regularExposure=9.2, baseExposure=32, baseLayers=3,
               slowLiftDistance=3, greyThreshold=90, preExposureWait=1.5, calFactor=1.07, calSamples=2, buyUrl='https://tinymakerwifi.com/r/m70')
    printer.card.p['profiles']['resione-m70-high-precision'] = dict(old)
    lab.go('pick')
    lab.page.wait_for_selector('#labHost [data-pick]')
    assert lab.page.locator('#labHost [data-pick]').count() == 4        # M70, two waiting, one published; no factory profile
    lab.page.locator('#labHost [data-pick]', has_text='M70').click()
    assert lab.page.locator('#labHost #nm').input_value() == 'Resione M70 High Precision'
    lab.page.locator('#labHost [data-type=std]').click()
    lab.go('begin')
    assert lab.page.locator('#labHost [data-unskip=strip]').count() == 1
    lab.start('time')
    assert '9.2 s' in lab.text()
    lab.print_()
    lab.judge('Time')
    test = printer.card.p['profiles']['tinymakerlab']
    assert {k: test[k] for k in mock_printer.FAST} == {k: old[k] for k in mock_printer.FAST}
    assert printer.card.p['profiles']['resione-m70-high-precision'] == old          # the tests leave the resin's own profile alone
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    assert '7.1 s' in lab.text()
    lab.print_()
    lab.judge('Time')
    lab.answer(stick='yes', inside='open', bottom='flat')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    lab.print_()
    lab.judge('Screen edges')
    lab.answer(stick='yes')
    lab.go('eval')
    lab.adv()
    lab.start('town')
    lab.print_()
    lab.judge('Details')
    lab.answer(stick='yes', thin='ok', win='open', feel='firm')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    lab.go('done')
    assert '9.6 s, first layers 32 s × 2 - calculated, not printed' in lab.text()
    printer.card.p['profiles']['resione-m70-high-precision']['calFactor'] = old['calFactor'] = 1.2   # weighed while the tests went on
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='the weighings behind it are cleared').wait_for()
    lab.yes()
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm and 0.10 mm.').wait_for()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()       # not in the vat yet
    now, ten = (printer.card.p['profiles']['resione-m70-high-precision' + x] for x in ('', '-010'))
    assert now.pop('testedBy') == 'Resin lab' and re.fullmatch(r'\d{4}-\d\d-\d\d', now.pop('testedOn'))
    old.pop('calSamples')                                            # the firmware drops them with every numbers-in-the-request save
    assert now == dict(old, regularExposure=7.1)
    assert ten == dict(old, regularExposure=9.6, layerHeight=.1, baseLayers=2, calFactor=1.07)    # calculated: not "tested by" anybody
    lab.settled()
    lab.open()                                                       # and all of it survives a reload
    lab.go('pick')
    lab.page.locator('#labHost [data-pick]', has_text='In your list').click()
    s = lab.page.evaluate('labUi.test.state()')
    assert (s['S']['known'], s['S']['from'], s['S']['own']['cal_factor'], len(s['RECS'])) == (9.2, 'resione-m70-high-precision', 1.07, 1)


def test_kopija_ir_svetimas_tekstas(lab, printer, tmp_path):
    """A copy moves a resin; whatever is inside a foreign file never becomes markup."""
    evil = '<img src=x onerror=window.HACK=1>'
    rec = {'name': evil, 'type': 'std', 'sel': {'strip': True}, 'scr': 'path', 'found': 8, 'base': 900,
           'res': {'strip': {'st': 'done', 'a': {'bar': evil}}, 'bend': {'st': 'done', 'a': {'mm': evil, 'deg': evil}}},
           'prints': [{'t': 8, 'base': 35, 'model': 'cube', 'note': evil, 'a': {'stick': 'yes', 'bottom': evil}, 'ph': [{'n': '../../x.jpg'}]}]}
    f = tmp_path / 'c.json'
    f.write_text(json.dumps({'kind': 'tinymakerlab', 'v': 1, 'rec': rec}), 'utf-8')
    lab.page.locator('#labHost #imp').set_input_files(str(f))
    lab.page.locator('#labHost [data-resin]').click()
    assert evil in lab.text()
    lab.settled()
    r = card(printer)[0]
    assert r['base'] == 60 and r['prints'][0]['ph'] == [] and lab.page.evaluate('window.HACK') is None
    with lab.page.expect_download() as d:
        lab.page.locator('#labHost summary', has_text='Manage').click()
        lab.go('copy')
    assert json.loads(Path(d.value.path()).read_text('utf-8'))['rec']['name'] == evil
    lab.go('remove')
    lab.yes()
    lab.page.wait_for_timeout(3000)
    assert card(printer) == []


def test_svetimos_kopijos_atsakymai(lab, tmp_path):
    """The answers of a foreign copy are text too, on the screens that list the earlier tries of the wait."""
    try_ = lambda s: {'t': 8, 'base': 35, 'model': 'rest', 'a': {'s': s, 'w': 'rough'}}
    rec = {'name': 'Foreign', 'type': 'std', 'thick': True, 'sel': {'rest': True}, 'step': 'rest', 'scr': 'advice', 'found': 8,
           'rests': [try_('<b id=evil>'), try_('<b id=evil>')]}
    f = tmp_path / 'c.json'
    f.write_text(json.dumps({'kind': 'tinymakerlab', 'v': 1, 'rec': rec}), 'utf-8')
    lab.page.locator('#labHost #imp').set_input_files(str(f))
    lab.page.locator('#labHost [data-resin]').click()
    assert '<b id=evil> s: waves on the sides' in lab.text() and lab.page.locator('#labHost #evil').count() == 0


def test_failas_neprapuola_persipiesus(lab, tmp_path):
    """The screen redraws while the file picker is open; the photo still arrives."""
    lab.new('Camera', 'std', False)
    lab.strips()
    lab.page.evaluate("""() => {const {S} = labUi.test.state();
      S.step = 'time'; S.cur = {t: 7.7, base: 35, model: 'cube', a: {}, ph: [], note: ''}; S.scr = 'eval'}""")
    lab.go('home')
    lab.page.locator('#labHost [data-resin]').click()
    old = lab.page.locator('#labHost #ph').element_handle()
    lab.answer(stick='yes')
    assert not old.evaluate('e => e.isConnected')
    old.set_input_files(photo(tmp_path / 'a.jpg'))
    lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')


def test_kita_kortele_nieko_neistrina(lab, printer):
    """An empty card (another one, or formatted) does not take the browser's copy with it."""
    lab.new('Kept', 'std', False)
    lab.settled()
    for f in (printer.card.root / 'tmlab').iterdir():
        f.unlink()
    lab.open()
    lab.page.evaluate('labUi.test.pull()')
    assert 'Kept' in lab.text()


def test_laiko_taisykles(lab):
    """The rule table: what the wizard says after each set of answers."""
    got = lab.page.evaluate("""() => {const u=labUi.test,c=(t,inside,bottom='flat')=>({t,base:35,model:'cube',a:{stick:'yes',inside,bottom}}),
      e=(t,e='00000000')=>({t,base:35,model:'edges',a:{stick:'yes',e}}),no=(t,base)=>({t,base,model:'cube',a:{stick:'no'}}),M='00000201',
      g=(...p)=>u.advise(p,14).go.map(x=>x.l+(x.end?' .':'')+(x.both?' both':''));
      return{start:u.stripStart(14,6),clog:g(c(11.9,'clog')),open:g(c(7.7,'open')),part:g(c(7.7,'part')),bow:g(c(5.6,'part','bow')),
        up:g(c(7.7,'open'),c(9.8,'open')),ceiling:g(c(7.7,'open'),c(9.8,'clog')),near:g(c(7.7,'open'),c(8.7,'clog')),max:g(c(30,'open')),
        down:g(c(7.7,'part'),c(5.6,'open','bow')),lower:g(c(7.7,'part'),c(5.6,'open')),between:g(c(9.8,'clog'),c(5.6,'open','bow')),
        none:g(c(6.5,'clog'),c(5.6,'open','bow')),floor:g(c(2,'clog')),both:g(c(8,'clog','bow')),again:g(c(7.7,'clog'),c(7.7,'part')),
        stick:g(no(9.8,35)),stickMax:g(no(9.8,60)),
        whole:g(c(7.7,'part'),e(7.7)),wholeAlone:g(e(7.7)),limit:g(c(7.7,'part'),e(7.7,M)),room:g(c(7.7,'open'),c(9.8,'clog'),e(7.7,M)),
        roomUp:g(c(7.7,'open'),e(7.7,M)),known:g(c(7.7,'part'),c(5.6,'open'),e(5.6,M)),noRoom:g(c(7.7,'open'),c(8.7,'clog'),e(7.7,M)),
        back:g(c(7.7,'open'),c(9.8,'clog'),e(7.7,M),c(8.8,'clog')),town:g(c(7.7,'part'),e(7.7),{t:7.7,base:35,model:'town',a:{stick:'yes',thin:'broken',win:'clog'}})}}""")
    assert got == {
        'start': 11.9, 'clog': ['Cube at 9.8 s', 'Screen edges at 11.9 s .'], 'open': ['Cube at 9.8 s', 'Screen edges at 7.7 s .'],
        'part': ['Screen edges at 7.7 s .', 'Cube at 5.6 s'], 'bow': ['Cube at 7.7 s'],
        'up': ['Cube at 11.9 s', 'Screen edges at 9.8 s .'], 'ceiling': ['Screen edges at 7.7 s .', 'Cube at 8.8 s'],
        'near': ['Screen edges at 7.7 s .'], 'max': ['Screen edges at 30.0 s .'], 'down': ['Screen edges at 7.7 s .'],
        'lower': ['Screen edges at 7.7 s .'], 'between': ['Cube at 7.7 s', 'Screen edges at 9.8 s .'], 'none': ['Screen edges at 6.5 s .'],
        'floor': ['Screen edges at 2.0 s .'], 'both': ['Repeat at 8.0 s'], 'again': ['Screen edges at 7.7 s .', 'Cube at 5.6 s'],
        'stick': ['Repeat, first layers 40 s'], 'stickMax': ['Repeat, first layers 60 s'],
        'whole': ['Take 7.7 s .'], 'wholeAlone': ['Take 7.7 s .'], 'limit': ['Take 7.7 s .'], 'room': ['Cube at 8.8 s', 'Take 7.7 s .'],
        'roomUp': ['Cube at 9.8 s', 'Take 7.7 s .'], 'known': ['Screen edges at 7.7 s', 'Take 5.6 s .'], 'noRoom': ['Take 7.7 s .'],
        'back': ['Take 7.7 s . both'], 'town': ['Continue .']}


def test_krastu_testas(lab, printer):
    """An open cube asks for a longer one; the edges say which time the resin gets; Fine details does not change it."""
    lab.new()
    lab.strips()
    h = lab.page.locator('#labHost')
    adv = lambda: h.locator('[data-adv]').all_inner_texts()
    found = lambda: lab.page.evaluate("()=>{const{S}=labUi.test.state();return[S.found,...['time','edges','town'].map(k=>S.res[k]?S.res[k].t:null)]}")
    lab.page.evaluate("()=>{labUi.test.state().S.start=7.7}")

    def cube(inside):
        lab.print_()
        lab.judge('Time')
        lab.answer(stick='yes', inside=inside, bottom='flat')
        lab.go('eval')

    def edges(*places):
        assert 'Fill the vat to the 15 ml line.' in lab.text()
        lab.print_()
        lab.judge('Screen edges')
        assert h.locator('#evb').is_disabled()
        lab.answer(stick='yes')
        assert h.locator('.pt[data-s="0"]').count() == 8 and 'Strain the resin' not in lab.text()
        for k, n in places:
            for _ in range(n):
                h.locator('.pt').nth(k).click()
        lab.go('eval')

    lab.start('time')
    cube('open')
    assert 'Longer: 9.8 s' in lab.text() and adv() == ['Cube at 9.8 s', 'Screen edges at 7.7 s']
    lab.adv()
    cube('clog')
    assert '7.7 s is the longest that works in the middle' in lab.text() and adv() == ['Screen edges at 7.7 s', 'Cube at 8.8 s']
    lab.adv()                                                        # straight to the edges
    assert printer.card.models().get('TMLab-screen-edges') is None and h.locator('[data-go=ask]').inner_text() == 'The vat is full, print'
    edges((5, 2), (0, 1))
    assert printer.card.models()['TMLab-screen-edges'] == 49 and printer.card.p['profiles']['tinymakerlab']['regularExposure'] == 7.7
    assert 'Longer: 8.8 s' in lab.text() and 'missing here: bottom left' in lab.text() and 'Strain the resin' in lab.text()
    assert adv() == ['Cube at 8.8 s', 'Take 7.7 s']
    lab.go('back')                                                   # the places tapped are still there
    assert [x.get_attribute('data-s') for x in h.locator('.pt').all()] == ['1', '0', '0', '0', '0', '2', '0', '0']
    lab.go('eval')
    lab.adv()
    cube('part')
    assert '8.8 s is the longest that works' in lab.text()
    lab.adv()
    edges((2, 1))
    assert 'Resin time: 8.8 s' in lab.text() and 'Small flaws are possible here: top right.' in lab.text() and adv() == ['Take 8.8 s']
    lab.adv()
    assert found() == [8.8, 8.8, 8.8, None]
    lab.start('town')
    assert h.locator('.mod [data-go=manual]').count() == 0           # the time is not changed here
    lab.print_()
    lab.judge('Details')
    lab.answer(stick='yes', thin='lim', win='clog')
    assert h.locator('#evb').is_disabled()                           # how it feels is asked too
    lab.answer(feel='soft')
    lab.go('eval')
    assert 'Fine details at 8.8 s' in lab.text() and 'the wider ones close too' in lab.text() and adv() == ['Continue']
    assert h.locator('.row [data-go=manual]').count() == 0
    lab.adv()
    assert found() == [8.8] * 4
    lab.go('done')
    assert 'Screen edges, small flaws: top right' in lab.text() and 'with limits' in lab.text()


def test_krastu_testas_senam_irasui(lab, printer):
    """A resin tested with 0.3.11: the edges are asked for unless its result was saved, and a new time is checked anew."""
    q = lambda t, model, a: dict(t=t, base=18, model=model, a=a, ph=[], note='')
    done = lambda t, **a: dict(st='done', **q(t, '', a))
    rec = dict(v=1, id='r-old', rev=3, upd=5, scr='path', name='Old G217', type='std', clear=True, lh=.05, center=14, base=18, bl=4, start=7.7, found=3.5,
               sel=dict(strip=True, base=True, time=True, town=True, bend=True), res=dict(strip=done(14, bar='4'), base=done(7.7), time=done(3.5), town=done(3.5)),
               prints=[q(7.7, 'cube', dict(stick='yes', inside='part', bottom='flat')), q(3.5, 'cube', dict(stick='yes', inside='open', bottom='flat')),
                       q(3.5, 'town', dict(stick='yes', thin='broken', win='clog'))])
    (printer.card.root / 'tmlab' / 'r-old.json').write_text(json.dumps(rec))
    (printer.card.root / 'tmlab' / 'r-sav.json').write_text(json.dumps(dict(rec, id='r-sav', name='Saved one', saved=True)))
    lab.open()
    lab.page.locator('#labHost [data-resin=r-sav]').click()
    if not lab.has('[data-test]'):
        lab.go('all')
    assert lab.page.locator('#labHost [data-unskip=edges]').count() == 1 and '4 of 4 done' in lab.text()
    lab.go('home')
    lab.page.locator('#labHost [data-resin=r-old]').click()
    if not lab.has('[data-test]'):
        lab.go('all')
    assert '4 of 5 done' in lab.text() and 'Screen edges' in lab.page.locator('#labHost .ts.cur').inner_text()
    lab.start('edges')
    lab.go('manual')
    lab.page.locator('#labHost #mt').fill('7.7')
    lab.go('mset')
    lab.print_()
    lab.judge('Screen edges')
    lab.answer(stick='yes')
    lab.go('eval')
    assert 'Resin time: 7.7 s' in lab.text() and '7.7 s is the longest time that still works' in lab.text()
    lab.adv()
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['found'], s['res']['time']['t'], s['res']['edges']['t'], 'town' in s['res'], len(s['prints'])) == (7.7, 7.7, 7.7, False, 4)
    lab.start('town')
    assert '7.7 s' in lab.page.locator('#labHost .mod').inner_text()


def test_smulkmenu_paveikslelis_per_visa_ploti(lab):
    """The grey block is as wide as the answers, the part stands in its middle; a phone does not scroll sideways."""
    lab.new()
    lab.settle_time()
    lab.start('town')
    lab.page.evaluate("()=>{const{S}=labUi.test.state();S.step='town';S.cur={t:7.8,base:35,model:'town',a:{stick:'yes'},ph:[],note:''};S.scr='eval';labUi.test.draw()}")
    for w in (1200, 375):
        lab.page.set_viewport_size({'width': w, 'height': 900})
        o, g, i, over = lab.page.evaluate("""()=>{const r=document.querySelector('#labHost').shadowRoot,b=s=>{const x=r.querySelector(s).getBoundingClientRect();return[x.left,x.right]};
          return[b('.opts'),b('.dfg'),b('.dfi'),document.documentElement.scrollWidth-innerWidth]}""")
        assert abs(o[0] - g[0]) < 1 and abs(o[1] - g[1]) < 1 and abs((i[0] + i[1]) - (g[0] + g[1])) < 1 and over <= 0


def test_modulis_is_korteles(lab, printer):
    """The module runs from the card without gh-pages."""
    printer.RequestHandlerClass.pages = []
    lab.open()
    assert lab.page.evaluate("performance.getEntriesByType('resource').some(r=>/[/]lib[/]lab-/.test(r.name)&&!/ghp/.test(r.name))")


@pytest.mark.parametrize('empty', [False, True])
def test_is_interneto_nieko_nepaleidzia(lab, printer, tmp_path, empty):
    """Opening the wizard never installs or runs what is on gh-pages, with or without a copy on the card."""
    if empty:
        for f in (printer.card.root / 'lib').iterdir():
            f.unlink()
    (tmp_path / 'bad' / 'lib').mkdir(parents=True)
    for f in ('lab-version.txt', 'lab-versions.txt'):
        (tmp_path / 'bad' / f).write_text('9.9.9')
    (tmp_path / 'bad' / 'lib' / 'lab-9.9.9.js').write_text('window.HACK=1;export const mount=()=>({show(){}})')
    printer.RequestHandlerClass.pages = [tmp_path / 'bad']
    if empty:
        lab.page.goto('about:blank')
        lab.page.goto('http://127.0.0.1:%d/#lab' % printer.server_port)
        lab.page.locator('#labMsg', has_text='Resin labs is not on the printer').wait_for()
    else:
        lab.open()
    assert lab.page.evaluate('window.HACK') is None
    assert not [x for x in printer.card.log if x['path'].startswith('/api/lib/lab')]


def test_visi_ekranai_telefone(browser, printer):
    """Every screen draws on a phone without sideways scrolling, without long dashes."""
    x = Lab(browser, printer, (390, 844))
    for kind in ('std', 'tough', 'flex'):
        x.page.locator('#labHost [data-go=fresh]').click()
        x.page.locator('#labHost #nm').fill('D-' + kind)
        x.page.locator('#labHost [data-type=%s]' % kind).click()
        x.page.locator('#labHost #cl').check()
        x.page.locator('#labHost #th').check()
        x.go('begin')
        x.go('home')
    bad = x.page.evaluate("""async () => {const {RECS}=labUi.test.state(),h=document.querySelector('#labHost').shadowRoot,bad=[];
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      for(const r of Object.values(RECS)){const steps=Object.keys(r.sel);
        for(const s of steps)for(const scr of ['print','run','printed','eval','ended','path','done','advice','resin']){
          r.step=s;r.t=7.7;r.found=7.7;r.fig=s==='mini'?'bokstas':null;r.scr=scr;r.cur={t:7.7,base:35,model:s,a:s==='mini'?{fig:'bokstas'}:{stick:'yes'},ph:[],note:''};
          r.prints=[{t:7.7,base:35,model:'cube',a:{stick:'yes',inside:'clog',bottom:'flat'},ph:[],note:''}];if(s==='edges'||s==='town')r.prints.push({t:7.7,base:35,model:s,a:s==='edges'?{stick:'yes',e:'00000201'}:{stick:'yes',thin:'broken',win:'clog',feel:'soft'},ph:[],note:''});if(s==='edges')r.cur.a.e='00000201';
          r.bases=[{t:7.7,base:49,model:'base',a:{stick:'no'},ph:[],note:''},{t:7.7,base:60,model:'base',a:{stick:'yes',off:'hand',slot:'open'},ph:[],note:''}];
          if(r.cur)r.cur.w={b:'74.4',a:'71.7',raw:1.43};if(s==='grey')r.cur&&(r.cur.a={g:'8',m:'9'});if(s==='rest')r.cur.a={s:'1',w:'rough'};r.rests=[{t:7.7,base:35,model:'rest',a:{s:'0',w:'rough'},ph:[],note:''},{t:7.7,base:35,model:'rest',a:{s:'1',w:'same'},ph:[],note:''}];
          h.querySelector('[data-resin="'+r.id+'"]').click();
          const m=h.querySelector('#main'),t=m.innerText;
          if(/undefined|NaN|[\\u2013\\u2014\\u2212]|\\[object/.test(t)||t.length<20)bad.push([r.type,s,scr,t.slice(0,200)]);
          if(document.documentElement.scrollWidth>innerWidth)bad.push([r.type,s,scr,'wide '+document.documentElement.scrollWidth]);
          r.scr='path';r.cur=null;labUi.test.draw();
          const b=h.querySelector('[data-go=home]');b.click();}}
      return bad}""")
    assert bad == [] and x.errors == []
    x.ctx.close()


@pytest.mark.skipif(not GHP.is_dir() or not STLS.is_dir(), reason="needs the published slicer module and the model files")
@pytest.mark.parametrize('test,name,sup', [('base', 'TMLab-pads', 'no'), ('rest', 'TMLab-wait-S', 'no'), ('time', 'TMLab-cube', 'regular'), ('det', 'TMLab-detail', 'no'), ('steps', 'TMLab-clear-steps', 'no'),
                                           ('town', 'TMLab-details2', 'no'), ('townc', 'TMLab-details2', 'regular')])
def test_pjaustymas(browser, tmp_path, test, name, sup):
    """The wizard hands its model to the dashboard's slicer, the user sends it, the test is ready to print."""
    out = tmp_path / 'ghp'
    subprocess.run([sys.executable, str(REPO / 'scripts' / 'build_lab.py'), '--out', str(out), '--models', str(STLS)], check=True, capture_output=True)
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=5, pages=[out, GHP])
    install(srv, out)
    x = Lab(browser, srv)
    lifted, test = test == 'townc', test.rstrip('c')                # Details: flat on the plate, lifted only in a clear resin
    x.new('Sliced', 'std', False, test == 'steps' or lifted, test == 'rest')
    x.strips(base=test != 'base')
    if test not in ('base', 'rest', 'time'):
        x.page.evaluate("t=>{const{S}=labUi.test.state();S.found=7.7;S.res.time={st:'done',t:7.7,a:{},ph:[]};S.res.edges={st:'done',t:7.7,a:{},ph:[]};if(t!=='town')S.res.town={st:'done',t:7.7,a:{},ph:[]}}", test)
    x.start(test)
    if test == 'town':
        assert ('lifted on supports' if lifted else 'flat on the plate') in x.text() and 'Prefer AmeraLabs Town?' in x.text()
    assert x.page.locator('#labHost [data-go=ask]').is_disabled()
    x.go('slice')
    x.page.wait_for_selector('#slicerSend:not([disabled])', timeout=180000)
    assert x.page.locator('input[name=slicerSupType]:checked').get_attribute('value') == sup
    x.page.locator('#slicerSend').click()
    x.page.locator('#labBar', has_text=name + ' is on the printer').wait_for(timeout=60000)
    x.page.locator('#labBar [data-a=go]').click()
    x.see(name)
    assert x.page.locator('#labHost [data-go=ask]').is_enabled()
    n = srv.card.models()[name]
    print(name, n, 'layers')
    if lifted:
        assert n * .05 > 20                                          # 18.6 mm of the part, the supports and the raft under it
    else:
        assert n * .05 == pytest.approx({'base': 8, 'rest': 8, 'time': 21.2, 'det': 6.5, 'steps': 8, 'town': 18.6}[test], abs=.4)
    assert x.errors == []
    x.ctx.close()
    srv.shutdown()


def pick(lab, text):
    lab.go('pick')
    lab.page.locator('#labHost [data-pick]', has_text=text).click()


def test_derva_is_eiles_ir_bibliotekos(lab, printer):
    """Resins that are not on the printer: waiting for a test, and published ones."""
    pick(lab, 'WW123')
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['name'], s['type'], s['ww'], s['slug'], s['known'], s['buy']) == \
        ('Resione WW123', 'std', True, 'resione-ww123', None, 'https://tinymakerwifi.com/r/resione-ww123')
    assert s['clear'] and s['sel']['steps'] and s['sel']['tall'] and not s['thick']   # crystal purple is a clear resin
    lab.go('home')
    pick(lab, 'G217')
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['name'], s['type'], s['clear'], s['buy']) == ('<b>G217</b>', 'tough', True, '')
    assert s['sel']['clip'] and s['sel']['steps']                    # tough and clear: the tests of both
    assert s['thick'] and lab.page.evaluate("labUi.runs().find(r=>r.id===labUi.test.state().S.id)?.plan.some(t=>t[0]==='rest')??labUi.test.state().S.sel.rest")
    lab.go('home')
    assert lab.page.locator('#labHost [data-resin]').count() == 2
    pick(lab, 'Library Resin')
    lab.page.wait_for_function("labUi.test.state().S?.from==='lib-resin'")
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['known'], s['base'], s['from'], s['own']['density'], s['buy']) == (15, 60, 'lib-resin', 1.145, 'https://tinymakerwifi.com/r/lib')
    lab.go('home')
    pick(lab, 'WW123')                                               # picked again: the same one, not a copy
    lab.go('home')
    assert lab.page.locator('#labHost [data-resin]').count() == 3
    printer.RequestHandlerClass.pages = []                           # no internet: the printer's own resins are still there
    printer.card.p['profiles']['mine'] = dict(mock_printer.FAST, display='Mine', builtin=False)
    lab.go('pick')
    lab.page.wait_for_selector('#labHost [data-pick]')
    assert lab.page.locator('#labHost [data-pick]').count() == 1


def test_durys_is_pulto(lab, printer):
    """labGo() and labRuns(): what the resin list of the dashboard uses."""
    printer.card.p['profiles']['mine'] = dict(mock_printer.FAST, display='Mine', builtin=False, regularExposure=9)
    home = lambda: lab.page.evaluate("openView('home')")
    assert lab.page.evaluate('labRuns()') == []
    lab.page.evaluate("labGo({profile:'mine'})")
    lab.page.wait_for_function("labUi.test.state().S?.from==='mine'")
    home()
    lab.page.evaluate("labGo({slug:'resione-ww123'})")
    lab.page.wait_for_function("labUi.test.state().S?.slug==='resione-ww123'")
    lab.go('begin')
    lab.strips(base=False)
    home()
    runs = {r['name']: r for r in lab.page.evaluate('labRuns()')}
    assert (runs['Mine']['on'], runs['Mine']['from']) == (False, 'mine')
    assert (runs['Resione WW123']['on'], runs['Resione WW123']['done'], runs['Resione WW123']['slug']) == (True, 1, 'resione-ww123')
    lab.page.evaluate("labGo({profile:'mine'})")
    lab.page.wait_for_function("labUi.test.state().S?.from==='mine'")
    home()
    lab.page.evaluate("labGo({slug:'resione-ww123'})")
    lab.see('1 of ')                                                 # goes on from where it stopped
    home()
    lab.page.evaluate("labGo({profile:'gone'})")
    lab.page.locator('#labHost dialog', has_text='could not be read').wait_for()
    lab.go('close')
    home()
    lab.page.evaluate('labGo({fresh:true})')
    lab.page.wait_for_selector('#labHost #nm')
    assert lab.page.locator('#labHost #nm').input_value() == ''


def test_tuscia_derva_ir_trynimas(lab, printer):
    """An empty "New resin" never gets into the list; one in the list goes with its own button."""
    lab.go('fresh')
    lab.page.locator('#labHost [data-type=tough]').click()
    lab.go('home')
    assert lab.page.locator('#labHost [data-resin]').count() == 0
    lab.new('Gone', 'std', False)
    lab.go('home')
    lab.settled()
    assert len(card(printer)) == 1
    lab.page.locator('#labHost [data-rm]').click()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()       # Cancel
    assert lab.page.locator('#labHost [data-resin]').count() == 1
    lab.page.locator('#labHost [data-rm]').click()
    lab.yes()
    lab.page.wait_for_selector('#labHost [data-resin]', state='detached')
    lab.page.wait_for_timeout(2500)
    assert card(printer) == [] and lab.page.evaluate('labRuns()') == []


def test_autoriaus_printeris(lab, printer):
    """?lab=owner once: remembered on the card, so the other devices know it too."""
    lab.page.goto('about:blank')
    lab.page.goto('http://127.0.0.1:%d/?lab=owner#lab' % printer.server_port)
    lab.page.wait_for_function('typeof labUi!=="undefined"&&labUi&&labUi.test.state().SET.owner')
    lab.settled()
    assert card(printer, 'settings')[0]['owner'] is True


def test_eksportas_is_korteles(lab, printer, tmp_path):
    """scripts/lab_export.mjs: the card's records become the files of the package, half-done tests included."""
    pick(lab, 'WW123')
    lab.go('begin')
    lab.strips()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
    lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.go('eval')
    lab.settled()
    out = tmp_path / 'out'
    subprocess.run(['node', str(REPO / 'scripts' / 'lab_export.mjs'), str(printer.card.root / 'tmlab'), str(out)], check=True, capture_output=True)
    d, = out.iterdir()
    j = json.loads((d / 'tests.json').read_text('utf-8'))
    assert (j['id'], j['slug'], j['decision']) == (d.name, 'resione-ww123', None)
    assert [(x['test'], x['regular_exposure']) for x in j['tests']] == [('strip', 14), ('time', 11.9)]
    assert [x['result'] for x in j['tests']] == ['strip no. 6', 'inside filled, bottom flat']
    assert j['settings']['transition_layers'] == 5 and j['settings']['density'] == 1.1
    assert all(x['date'] for x in j['tests']) and (d / j['tests'][1]['photos'][0]).stat().st_size > 10000


def test_atidaryta_spausdinant(lab, printer, browser):
    """While printing the card cannot be read: the copy this browser already ran is used, never gh-pages."""
    printer.card.layer = 60
    printer.card.job = {'name': 'my-own-model', 'total': 25, 'at': time.time(), 'dry': False, 'config': {}}
    lab.open()
    assert not lab.page.evaluate("performance.getEntriesByType('resource').some(r=>/ghp.lib.lab-/.test(r.name))")
    lab.page.evaluate("localStorage.setItem('tmLabVer','9.9.9')")      # a newer one was installed, never opened here
    lab.open()
    two = browser.new_context()
    two.route('**/', old_dashboard)
    page = two.new_page()
    page.goto('http://127.0.0.1:%d/#lab' % printer.server_port)
    page.locator('#labMsg', has_text='If it is printing').wait_for()
    assert not page.evaluate("performance.getEntriesByType('resource').some(r=>/ghp.lib.lab-/.test(r.name))")
    printer.card.end('stopped')
    page.wait_for_timeout(2500)
    page.evaluate('labGo()')                                         # the print is over: opens without a reload
    page.wait_for_selector('#labHost h1')
    two.close()


def test_sugadintas_sarasas_nestabdo_pulto(lab):
    """Whatever is left in the browser's storage, the dashboard itself must start."""
    for bad in ('[null]', '{"a":1}', 'x', '[1,"a"]'):
        lab.page.evaluate("v=>localStorage.setItem('tmLabRuns',v)", bad)
        assert lab.page.evaluate('labRuns()') == []


def test_paspaudus_kolbute_nespausdina_kitos(lab, printer):
    """Between the click on a flask and its resin the previous one cannot be printed."""
    printer.card.p['profiles']['mine'] = dict(mock_printer.FAST, display='Mine', builtin=False, regularExposure=9)
    lab.new('Before', 'std', False)
    lab.strips()
    lab.start('time')
    lab.page.evaluate("openView('home')")
    printer.card.mock['slow'] = 1.5
    lab.page.evaluate("labGo({profile:'mine'})")
    lab.page.locator('#labHost dialog[open]', has_text='Opening the resin').wait_for()
    lab.page.wait_for_function("labUi.test.state().S?.from==='mine'")
    assert lab.page.locator('#labHost dialog[open]').count() == 0


def test_nauja_derva_is_pulto_neuzrakina(lab, printer):
    """"+ Another resin" in the dashboard: no "Opening the resin..." stays over the page."""
    lab.page.evaluate("openView('home')")
    lab.page.evaluate('labGo({fresh:true})')
    lab.page.wait_for_selector('#labHost #nm')
    lab.page.wait_for_timeout(500)
    assert lab.page.locator('#labHost dialog[open]').count() == 0
    lab.page.locator('#labHost #nm').click(timeout=2000)
    lab.page.keyboard.type('Typed')
    assert lab.page.locator('#labHost #nm').input_value() == 'Typed'


def test_laukiant_eiles_ankstesne_uzdengta(lab, printer):
    """A waiting resin needs queue.json from the internet: covered until it is here, and free when it fails."""
    lab.new('Before', 'std', False)
    lab.strips()
    lab.start('time')
    lab.page.evaluate("openView('home')")
    held = []
    lab.page.route('**/resin/queue.json*', lambda r: held.append(r))
    lab.page.evaluate("labGo({slug:'resione-ww123'})")
    for _ in range(50):
        lab.page.wait_for_timeout(100)
        if held:
            break
    lab.page.wait_for_timeout(300)
    assert held and lab.page.locator('#labHost dialog[open]', has_text='Opening the resin').count() == 1
    [r.continue_() for r in held]
    lab.page.wait_for_function("labUi.test.state().S?.slug==='resione-ww123'")
    assert lab.page.locator('#labHost dialog[open]').count() == 0
    lab.page.unroute('**/resin/queue.json*')
    lab.page.route('**/resin/queue.json*', lambda r: r.abort())
    lab.page.evaluate("labGo({slug:'resione-g217'})")
    lab.page.locator('#labHost dialog', has_text='could not be read').wait_for()
    lab.go('close')
    assert lab.page.locator('#labHost dialog[open]').count() == 0


def test_du_irasai_atidaro_pradeta(lab, printer):
    """Two records of one resin: the begun one opens, as the flask in the dashboard promises."""
    printer.card.p['profiles']['mine'] = dict(mock_printer.FAST, display='Mine', builtin=False, regularExposure=9)
    lab.page.evaluate("labGo({profile:'mine'})")
    lab.page.wait_for_function("labUi.test.state().S?.from==='mine'")
    lab.page.evaluate("()=>{const{S,RECS}=labUi.test.state(),c=structuredClone(S);c.id='zz-second';c.res.time={st:'done',t:9,a:{},ph:[]};c.scr='path';RECS[c.id]=c}")
    lab.page.evaluate("openView('home')")
    lab.page.evaluate("labGo({profile:'mine'})")
    lab.page.wait_for_function("labUi.test.state().S?.id==='zz-second'", timeout=5000)


def test_senas_skaidrus_irasas(lab, printer):
    """Clear was a type before 0.1.4: such a record keeps its answers and its chosen tests."""
    lab.new('Old clear', 'std', False, True)
    lab.strips()
    lab.go('home')
    lab.settled()
    f, = (printer.card.root / 'tmlab').glob('r-*.json')
    r = json.loads(f.read_text('utf-8'))
    r.update(type='clear', rev=r['rev'] + 1, sel={**{k: v for k, v in r['sel'].items() if k != 'steps'}, 'det': False, 'plates': True})
    del r['clear']
    f.write_text(json.dumps(r), 'utf-8')
    lab.open()
    lab.page.wait_for_function('([id, rev]) => labUi.test.state().RECS[id].rev === rev', arg=[r['id'], r['rev']])   # the card is read
    lab.page.locator('#labHost [data-resin]').click()
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['type'], s['clear'], s['sel']['det'], s['sel']['steps'], s['res']['strip']['st']) == ('std', True, False, True, 'done')
    lab.go('all')
    assert 'Standard, clear.' in lab.text()


@pytest.mark.parametrize('answered', [False, True])
def test_kortele_naujesne_o_derva_jau_atverta(lab, printer, answered):
    """The card is still being read when the resin is opened: its newer answers win, or the user is asked."""
    lab.new('Slow card', 'std', False)
    lab.strips()
    lab.go('home')
    lab.settled()
    f, = (printer.card.root / 'tmlab').glob('r-*.json')
    r = json.loads(f.read_text('utf-8'))
    r.update(rev=r['rev'] + 1, name='From the phone')
    f.write_text(json.dumps(r), 'utf-8')
    held, free = [], []
    lab.page.route('**/api/lab/file?name=r-*', lambda x: x.continue_() if free else held.append(x))
    lab.open()
    lab.page.locator('#labHost [data-resin]').click()
    for _ in range(50):
        lab.page.wait_for_timeout(100)
        if held:
            break
    assert held and lab.page.evaluate('labUi.test.state().S.name') == 'Slow card'
    if answered:
        lab.go('all')
        lab.page.locator('#labHost [data-skip=det]').click()
    free.append(1)
    [x.continue_() for x in held]
    if answered:
        lab.page.locator('#labHost dialog', has_text='Changed on another device').wait_for()
        lab.yes()
    lab.page.wait_for_function("labUi.test.state().S?.name==='From the phone'", timeout=5000)
    lab.settled()
    assert json.loads(f.read_text('utf-8'))['name'] == 'From the phone'


def test_pirmi_sluoksniai(lab, printer):
    """First layers: both pads tight -> shorter, until the 6 mm one goes easily -> the time before it; everything after prints with it."""
    lab.new('Pads')
    lab.strips(base=False)
    assert 'Next: First layers' in lab.text()
    lab.start('base')
    tight = dict(fell='no', six='push', nine='push')
    for secs, kv, head in ((35, tight, 'Shorter: 25 s'), (25, tight, 'Shorter: 18 s'), (18, dict(fell='no', six='easy', nine='push'), 'First layers: 25 s')):
        assert '%d s' % secs in lab.text()
        lab.print_()
        lab.judge('First layers, %d s' % secs)
        p = printer.card.p['profiles']['tinymakerlab']
        assert (p['baseExposure'], p['regularExposure'], p['greyThreshold']) == (secs, 11.9, 144)
        lab.answer(**kv)
        lab.go('eval')
        lab.see(head)
        lab.settled()
        lab.open()                                                   # a reload keeps the tries and the advice
        lab.page.locator('#labHost [data-resin]').click()
        lab.see(head)
        lab.adv()
    assert 'Found 25 s' in lab.text()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == 25
    j = lab.page.evaluate("()=>{const{S}=labUi.test.state();return JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))}")
    assert [(t['base_exposure'], t['result']) for t in j['tests'] if t['test'] == 'base'] == [
        (35, 'held tight'), (25, 'held tight'), (18, 'the 6 mm pad went easily')]


def test_juosta_pulte(lab, printer):
    """One line above the dashboard for all tests; the x hides it, but not while a test prints or waits for answers."""
    lab.new('Strip resin')
    lab.strips(base=False)
    lab.start('base')
    bar, home, wiz = lab.page.locator('#labBar'), lambda: lab.page.evaluate("()=>openView('home')"), lambda: lab.page.evaluate("()=>openView('lab')")
    assert bar.is_hidden()                                                 # only on the first page of the dashboard
    home()
    bar.filter(has_text='Strip resin test · 1 of 10 done, next: First layers').wait_for(timeout=5000)
    assert bar.evaluate('e=>e.nextElementSibling.id') == 'homeView'
    bar.locator('[data-a=hide]').click()
    assert bar.is_hidden()
    lab.settled()
    lab.open()                                                             # hidden after a reload too, nothing deleted
    home()
    lab.page.wait_for_timeout(1500)
    assert bar.is_hidden()
    wiz()
    lab.page.locator('#labHost [data-resin]').first.click()                # the test goes on: the line is back
    home()
    bar.filter(has_text='next: First layers').wait_for(timeout=5000)
    bar.locator('[data-a=all]').click()                                    # one test: its own list
    lab.page.locator('#labHost [data-test=base]').wait_for()
    printer.card.layer = .4
    lab.start('base')
    lab.print_()
    lab.printing('First layers, 35 s')
    home()
    bar.filter(has_text=re.compile(r'First layers are printing, \d+ %')).wait_for(timeout=5000)
    assert bar.locator('[data-a=hide]').count() == 0
    wiz()
    lab.go('all')                                                          # its row leads back to the print, the others wait
    row = lab.page.locator('#labHost [data-test=base]')
    assert row.locator('button').inner_text() == 'Open' and lab.page.locator('#labHost [data-open]').count() == 0
    lab.go('home')
    home()
    bar.locator('[data-a=go]').click()                                     # opens this resin, not the list
    lab.printing('First layers, 35 s')
    printer.card.layer = .03
    lab.judge('First layers, 35 s', 30000)
    lab.page.locator('#labHost #nt').fill('half lifted')
    lab.go('all')                                                          # away without answering: nothing is lost
    row.locator('[data-cont]').click()
    assert lab.page.locator('#labHost #nt').input_value() == 'half lifted'
    lab.settled()
    lab.page.reload()
    lab.page.wait_for_function('()=>typeof openView==="function"')
    wiz()
    lab.see('My resin tests')
    home()
    bar.filter(has_text='First layers are printed, look at it and answer').wait_for(timeout=5000)
    bar.locator('[data-a=go]').click()
    lab.judge('First layers, 35 s')
    assert lab.errors == []


def test_dry_run_ir_vonele(lab, printer):
    """A dry run hardens nothing: no test prints until it is off. The wizard says which resin has to be in the vat."""
    starts = lambda: [x for x in printer.card.log if x['path'] == '/api/print/start']
    printer.card.p['profiles']['mine'] = dict(mock_printer.FAST, display='My grey', builtin=False)
    printer.card.p['selected'] = 'mine'
    printer.card.mock['dryRun'] = True
    lab.open()
    lab.new('Dry', 'std', False)
    lab.start('strip')
    lab.see('Turn off dry run')
    assert lab.page.locator('#labHost [data-go=ask]').is_disabled()
    lab.see('In the vat now: My grey. Pour in Dry first.')
    lab.go('dryoff')
    lab.page.locator('#labHost [data-go=ask]:not([disabled])', has_text='It is in the vat').wait_for()
    assert printer.card.mock['dryRun'] is False and 'Dry run' not in lab.text()
    lab.strips()
    lab.start('time')
    lab.page.locator('#labHost [data-go=ask]', has_text='Print this test').wait_for()    # poured in for the strips
    lab.go('ask')
    printer.card.mock['dryRun'] = True                               # turned on elsewhere, a moment before
    lab.yes()
    lab.page.locator('#labHost dialog', has_text='Dry run is on').wait_for()
    assert starts() == []
    lab.go('close')
    lab.go('dryoff')
    lab.page.locator('#labHost [data-go=ask]:not([disabled])').wait_for()
    printer.card.layer = .3
    lab.print_()
    lab.printing('Time')
    lab.go('home')
    lab.new('Second', 'std', False)
    lab.start('strip')
    lab.see('The Dry test is printing. This one can print when it is done.')
    assert lab.page.locator('#labHost [data-go=ask]').is_disabled() and len(starts()) == 1
    printer.card.end('finished')
    lab.see('In the vat now: Dry.')
    lab.page.locator('#labHost [data-go=ask]:not([disabled])').wait_for()
    assert lab.errors == []


def test_panasus_vardas(lab, printer):
    """"217" in a new resin finds Resione G217 in the queue and My G217 among the own tests."""
    lab.new('My G217')
    lab.settled()
    lab.go('home')
    lab.go('fresh')
    lab.page.locator('#labHost #nm').type('217')
    lab.page.locator('#labHost [data-alike="1"]').wait_for()
    names = lab.page.locator('#labHost #lk b').all_inner_texts()
    assert names == ['My G217', '<b>G217</b>']                       # a foreign name is text, never markup
    lab.page.locator('#labHost [data-type=tough]').click()           # a click elsewhere keeps the name and the offer
    assert lab.page.locator('#labHost #nm').input_value() == '217' and lab.page.locator('#labHost [data-alike]').count() == 2
    lab.page.locator('#labHost [data-alike="0"]').click()
    lab.page.wait_for_function("labUi.test.state().S.name==='My G217'")
    assert lab.page.evaluate('Object.keys(labUi.test.state().RECS).length') == 1      # the half-typed one is gone
    lab.go('home')
    lab.go('fresh')
    lab.page.locator('#labHost #nm').fill('Nothing like it 217')
    lab.go('begin')                                                  # not the same: goes on
    lab.page.wait_for_function("labUi.test.state().S.name==='Nothing like it 217'&&labUi.test.state().S.scr==='path'")
    assert lab.errors == []


PAGE = """()=>{const v=document.createElement('section');v.id='rzView';v.hidden=true;document.getElementById('labView').after(v);window.RZIDS=[];
  window.rzOpen=id=>{RZIDS.push(id||'');openView('stats');v.hidden=false;v.innerHTML='<div id="rzTests"></div>';if(id)labUi.list(document.getElementById('rzTests'),id)};
  const o=openView;openView=x=>{v.hidden=true;o(x)}}"""


@pytest.fixture
def rz(lab):
    """The dashboard with the Resins page: the same module, a bridge that has openResins()."""
    lab.page.route('**/', lambda r: r.fulfill(response=(a := r.fetch()), body=re.sub(r'strip:true,openLabs:.*?dryRunSet\(false\),', '', a.text()).replace(
        "openLab:()=>openView('lab')", "openResins:id=>rzOpen(id),resinsChanged:()=>{window.RC=(window.RC||0)+1},dryRunOff:()=>api('/api/config/dry-run?enabled=0',{method:'POST'}),openLab:()=>openView('lab')")
        .replace("const openView=view=>", "let openView=view=>")))
    lab.page.goto('about:blank')
    lab.page.goto('http://127.0.0.1:%d/' % lab.srv.server_port)
    lab.page.wait_for_function('typeof labGo==="function"')
    lab.page.evaluate(PAGE)
    return lab


def test_su_resins_puslapiu(rz, printer, tmp_path):
    """With the Resins page the wizard has no list of its own: it starts at the test, and every way back leads to the page."""
    lab, page = rz, rz.page
    tests = page.locator('#rzTests')
    page.evaluate("labGo({fresh:true,name:'Page resin'})")
    page.wait_for_selector('#labHost #nm')
    assert page.locator('#labHost #nm').input_value() == 'Page resin'
    lab.go('begin')
    lab.see('8 strips, each one longer')                             # straight to the first test
    rid = page.evaluate('labUi.test.state().S.id')
    assert page.locator('#labHost .cr').inner_text().replace('\n', ' ') == 'Resins › Page resin › Strips'
    lab.go('ask')
    lab.yes()
    lab.go('stripdone')
    lab.answer(bar='6')
    lab.go('eval')
    lab.see('Strips are done')
    lab.go('on')
    lab.see('First layers')
    lab.go('all')                                                    # the list on the page
    assert page.evaluate('RZIDS') == [rid]
    tests.locator('[data-test=base] [data-open]').wait_for()
    r = page.evaluate('labUi.runs()')[0]
    assert {k: r[k] for k in ('id', 'name', 'ph', 'step', 'text', 'action', 'done', 'on')} == dict(
        id=rid, name='Page resin', ph='ready', step='First layers', text='next: First layers', action='Continue', done=1, on=True)
    assert page.evaluate('labRuns()[0].ph') == 'ready' and page.evaluate('RC') > 0
    tests.locator('[data-skip=bend]').click()                        # the list works in its place
    tests.locator('[data-unskip=bend]').click()
    tests.locator('[data-skip=bend]').wait_for()
    assert page.evaluate("document.getElementById('labView').classList.contains('hidden')")
    printer.card.layer = .2
    tests.locator('[data-test=base] [data-open]').click()
    lab.print_()
    lab.printing('First layers')
    r = page.evaluate('labUi.runs()')[0]
    assert (r['ph'], r['action']) == ('printing', 'Open') and re.match(r'First layers are printing, \d+ %', r['text'])
    assert 'printing now' in page.evaluate('id=>labUi.discard(id).then(()=>"",e=>e.message)', rid)
    lab.go('all')
    tests.locator('[data-cont=base]', has_text='Open').wait_for()
    printer.card.layer = .01
    tests.locator('[data-cont=base]', has_text='Answer').click(timeout=15000)       # the list follows the print by itself
    lab.judge('First layers, 35 s')
    assert page.evaluate('labUi.runs()[0].ph') == 'answer'
    page.evaluate("()=>{const{S}=labUi.test.state(),d=o=>({st:'done',t:7.8,base:35,model:'',a:{},ph:[],note:'',...o});S.found=7.8;S.cur=null;['base','time','town'].forEach(k=>S.res[k]=d());Object.keys(S.sel).forEach(k=>S.sel[k]=['strip','base','time','town'].includes(k));S.scr='path';labUi.test.state().DIRTY[S.id]=1}")
    assert page.evaluate('labUi.runs()[0].ph') == 'result'
    page.evaluate('id=>labGo({id})', rid)
    lab.see('7.8 s')
    lab.go('save')
    lab.go('pset')
    page.locator('#labHost dialog', has_text='Is this resin in the vat now?').wait_for()
    lab.yes()
    page.wait_for_function('id=>RZIDS.at(-1)===id&&RZIDS.length>2', arg=rid)
    assert printer.card.p['selected'] == 'page-resin'
    r = page.evaluate('labUi.runs()')[0]
    assert (r['ph'], r['action'], r['from']) == ('finished', 'See the result', 'page-resin')
    page.evaluate("labGo({profile:'page-resin'})")                   # test again: a new one, the finished one stays
    page.wait_for_function("labUi.test.state().S&&labUi.test.state().S.known===7.8")
    lab.go('begin')
    lab.see('Print this test')                                       # it is in the vat
    assert sorted(x['ph'] for x in page.evaluate('labUi.runs()')) == ['finished', 'ready']
    page.evaluate('id=>labUi.discard(id)', rid)
    assert [x['id'] for x in page.evaluate('labUi.runs()')] != [rid] and len(card(printer)) == 1
    page.evaluate("openView('home')")
    page.evaluate("openView('lab')")
    page.evaluate("()=>{labUi.test.state()}")
    lab.go('home')
    page.wait_for_function("RZIDS.at(-1)===''")
    assert lab.errors == []


def test_dalijimosi_duomenys(lab, printer, tmp_path):
    """share(): what the tests add to a shared profile. Nothing is sent, another open resin is not disturbed."""
    lab.new('Shared', 'std', False)
    page = lab.page
    rid = page.evaluate('labUi.test.state().S.id')
    assert page.evaluate('id=>labUi.share(id)', rid) is None         # no result yet
    lab.strips()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    page.locator('#labHost #ph').set_input_files([photo(tmp_path / ('%d.jpg' % i)) for i in range(7)])
    page.wait_for_function("labUi.test.state().S.cur.ph.length===7")
    page.locator('#labHost #nt').fill('corners <b>fine</b>')
    lab.answer(stick='yes', inside='part', bottom='flat')
    lab.go('eval')
    lab.adv()
    page.evaluate("()=>{labUi.test.state().S.scr='done';labUi.test.draw()}")
    assert page.evaluate('id=>labUi.share(id)', rid) is None         # not saved: no profile to share
    lab.go('save')
    lab.go('pset')
    page.locator('#labHost dialog', has_text='is on the printer').wait_for()
    page.locator('#labHost dialog [data-ans="1"]').click()
    lab.settled()
    lab.go('home')
    lab.go('fresh')
    before = len(printer.card.log)
    x = page.evaluate("""async id=>{const x=await labUi.share(id);return{...x,photos:await Promise.all(x.photos.map(async b=>[b instanceof Blob,b.type,b.size,Math.max(...await createImageBitmap(b).then(i=>[i.width,i.height]))]))}}""", rid)
    assert [p[:2] for p in x['photos']] == [[True, 'image/jpeg']] * 6 and all(p[3] <= 1600 for p in x['photos'])
    assert x['notes'] == 'Time: corners <b>fine</b>' and x['lab']['notes'] is None and x['model'] == 'TM_test_S16'
    t = {k['key']: k for k in x['lab']['tests']}
    assert t['time']['done'] and t['time']['result'] and t['town'] == dict(key='town', name='Fine details', done=False)
    assert x['lab']['v'] == (REPO / 'web' / 'lab' / 'VERSION').read_text().strip() and '<' not in json.dumps(x['lab'])
    assert page.evaluate("labUi.test.state().S.name") == '' and not [q for q in printer.card.log[before:] if q.get('form')]
    printer.card.p['profiles']['shared']['regularExposure'] += 1     # the numbers were changed since
    assert page.evaluate('id=>labUi.share(id)', rid) is None
    assert lab.errors == []


def test_atidetas_vertinimas_po_perkrovimo(lab, printer):
    """Judge later, answer, a reload in between: leaving for the list keeps the answers given after the reload."""
    lab.new('Later resin', 'tough')
    lab.settle_time()
    lab.page.evaluate("()=>{const{S}=labUi.test.state();S.res.town={st:'done',t:7.8,base:35,model:'',a:{},ph:[],note:''};labUi.test.draw()}")
    lab.start('det')
    lab.print_()
    lab.judge('Detail plate')
    lab.go('evlater')
    lab.page.locator('#labHost [data-eval=det]').click()
    lab.judge('Detail plate')
    lab.settled()
    lab.open()
    lab.page.locator('#labHost [data-resin]').click()
    if lab.has('[data-eval=det]'):
        lab.page.locator('#labHost [data-eval=det]').click()
    lab.judge('Detail plate')
    lab.answer(gap='0.3', beam='0.7')
    lab.page.locator('#labHost #nt').fill('after the reload')
    lab.go('all')
    lab.page.locator('#labHost [data-eval=det]').click()
    lab.judge('Detail plate')
    assert lab.page.locator('#labHost #nt').input_value() == 'after the reload'
    assert lab.page.evaluate('labUi.test.state().S.cur.a') == {'gap': '0.3', 'beam': '0.7'}
    assert lab.errors == []


@pytest.mark.parametrize('phone', [False, True])
def test_perkrauta_rasant_i_kortele(lab, printer, phone):
    """The card took the answers, but the page was reloaded before it heard so: that copy is its own, nothing is
    asked and later answers win. If another device has written after that, the user is asked."""
    lab.new('Race', 'std', False)
    lab.strips()
    lab.settled()
    page, held = lab.page, []

    def no_answer(r):
        if r.request.method == 'POST':
            r.fetch()
            held.append(r)
        else:
            r.continue_()
    page.route('**/api/lab/file*', no_answer)
    lab.go('all')
    page.locator('#labHost [data-skip=det]').click()
    for _ in range(100):
        page.wait_for_timeout(100)
        if held:
            break
    page.locator('#labHost [data-skip=mini]').click()                # after the copy that is on its way
    page.wait_for_timeout(300)
    page.goto('about:blank')
    page.unroute('**/api/lab/file*')
    f, = (printer.card.root / 'tmlab').glob('r-*.json')
    j = json.loads(f.read_text('utf-8'))
    assert (j['sel']['det'], j['sel']['mini']) == (False, True)
    if phone:
        f.write_text(json.dumps(dict(j, rev=j['rev'] + 1, dev='phone')), 'utf-8')
    lab.open()
    if phone:
        page.locator('#labHost dialog', has_text='Changed on another device').wait_for()
        return
    page.wait_for_function('()=>!Object.keys(labUi.test.state().DIRTY).length', timeout=15000)
    assert not page.locator('#labHost dialog[open]').count()
    j = json.loads(f.read_text('utf-8'))
    assert (j['sel']['det'], j['sel']['mini']) == (False, False) and lab.errors == []


def test_profilis_pervadintas(lab, printer):
    """The dashboard renames a profile: its test, the resin to give back and the one in the vat follow."""
    lab.new('Old name', 'std', False)
    page, P = lab.page, printer.card.p['profiles']
    P['new-name'] = dict(mock_printer.FAST, display='New name', builtin=False)
    page.evaluate("()=>{const{S,SET}=labUi.test.state();S.from='old-name';SET.vat={id:S.id,sel:'old-name'};labUi.test.state().DIRTY[S.id]=1}")
    lab.settled()
    page.evaluate("labUi.renamed('old-name','new-name')")
    r = page.evaluate('labUi.runs()')[0]
    assert (r['from'], r['name']) == ('new-name', 'New name')
    assert page.evaluate('labUi.test.state().SET.vat.sel') == 'new-name'
    f, = (printer.card.root / 'tmlab').glob('r-*.json')
    j = json.loads(f.read_text('utf-8'))
    assert (j['from'], j['name']) == ('new-name', 'New name') and lab.errors == []


def test_du_irenginiai_ir_uzdarytas_vedlys(lab, printer):
    """The same test changed on two devices while the wizard is not shown: said on the dashboard, asked when it is opened."""
    lab.new('Twice', 'std', False)
    lab.strips()
    lab.settled()
    page, bar = lab.page, lab.page.locator('#labBar')
    f, = (printer.card.root / 'tmlab').glob('r-*.json')
    r = json.loads(f.read_text('utf-8'))
    page.evaluate("()=>openView('home')")
    f.write_text(json.dumps(dict(r, rev=r['rev'] + 1, name='From the phone')), 'utf-8')
    reads = []
    page.on('request', lambda q: '/api/lab/' in q.url and 'community.json' not in q.url and reads.append(q.method + q.url))   # that one is read once by itself
    page.evaluate("id=>{const s=labUi.test.state();s.RECS[id].name='From here';s.DIRTY[id]=1;return labUi.pull()}", r['id'])
    page.wait_for_timeout(1000)
    reads.clear()
    page.wait_for_timeout(7000)
    assert reads == []                                               # the card is not read over and over
    bar.filter(has_text='changed on another device too').wait_for(timeout=5000)
    assert bar.locator('[data-a=hide]').count() == 0
    assert json.loads(f.read_text('utf-8'))['name'] == 'From the phone'
    bar.locator('[data-a=go]').click()
    page.locator('#labHost dialog', has_text='Changed on another device').wait_for()
    page.locator('#labHost [data-ans="1"]').click()                  # the ones in this browser
    lab.settled()
    assert json.loads(f.read_text('utf-8'))['name'] == 'From here'
    assert 'changed on another device' not in page.evaluate('labUi.runs()[0].text') and lab.errors == []


def test_pirmi_sluoksniai_uztenka(lab, printer):
    """Both pads tight: Take keeps that time without printing a shorter one."""
    lab.new('Enough resin')
    lab.strips(base=False)
    lab.start('base')
    lab.print_()
    lab.judge('First layers, 35 s')
    lab.answer(fell='no', six='push', nine='push')
    lab.go('eval')
    lab.see('Shorter: 25 s')
    assert lab.page.locator('#labHost [data-adv="0"]').inner_text() == 'Print at 25 s'
    take = lab.page.locator('#labHost [data-adv="1"]')
    assert take.inner_text() == 'Take 35 s' and 'sec' in take.get_attribute('class')
    take.click()
    assert 'Found 35 s' in lab.text()
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == 35
    assert lab.errors == []


@pytest.mark.parametrize('k, found', [(0, 35), (1, 25)])
def test_pirmi_sluoksniai_silpniau(lab, printer, k, found):
    """After a tight try, the 6 mm pad can say it held, but weaker: the user takes that time or this one."""
    lab.new('Softer resin')
    lab.strips(base=False)
    lab.start('base')
    lab.print_()
    lab.judge('First layers, 35 s')
    lab.answer(fell='no')
    assert lab.page.locator('#labHost [data-q=six][data-v=soft]').count() == 0          # nothing to compare with yet
    lab.answer(six='push', nine='push')
    lab.go('eval')
    lab.adv()                                                              # Print at 25 s
    lab.print_()
    lab.judge('First layers, 25 s')
    lab.answer(fell='no')
    assert 'less than at 35 s' in lab.page.locator('#labHost [data-q=six][data-v=soft]').inner_text()
    lab.answer(six='soft', nine='push')
    lab.go('eval')
    lab.see('Which time do you take?')
    assert 'weaker than 35 s' in lab.text() and 'with the time you choose' in lab.text()
    assert [lab.page.locator('#labHost [data-adv="%d"]' % n).inner_text() for n in (0, 1)] == ['Take 35 s, holds tighter', 'Take 25 s, good enough']
    lab.page.locator('#labHost [data-adv="%d"]' % k).click()
    assert 'Found %d s' % found in lab.text()
    j = lab.page.evaluate("()=>JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))")
    assert [t['result'] for t in j['tests'] if t['test'] == 'base'] == ['held tight', 'held, but weaker than before']
    lab.start('time')
    lab.print_()
    lab.judge('Time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == found
    assert lab.errors == []


def test_pirmu_sluoksniu_taisykles(lab):
    """The search always ends, inside 5-60 s, never repeats a time it knows, and keeps one step of margin."""
    ask = lambda tries: lab.page.evaluate('t=>labUi.test.adviseBase(t)', tries)
    tight, easy, fell = dict(fell='no', six='push', nine='push'), dict(fell='no', six='easy', nine='push'), dict(fell='yes')
    for same in (tight, easy, fell, dict(fell='no', six='easy', nine='easy'), dict(stick='no'), dict(stick='yes', off='tool', slot='open')):
        tries = [dict(base=35, a=same)]
        for _ in range(20):
            a = ask(tries)['go'][0]
            assert 5 <= a['base'] <= 60
            if a.get('end') or a['base'] == tries[-1]['base']:
                break
            assert a['base'] not in [t['base'] for t in tries]
            tries.append(dict(base=a['base'], a=same))
        else:
            raise AssertionError(tries)
    for edge in range(6, 60):                                         # holds tight from `edge` up
        tries = [dict(base=35, a=tight if 35 >= edge else easy)]
        for _ in range(12):
            a = ask(tries)['go'][0]
            if a.get('end'):
                break
            tries.append(dict(base=a['base'], a=tight if a['base'] >= edge else easy))
        assert a.get('end') and edge <= a['base'] <= max(edge * 1.5 + 1, 35), (edge, tries, a)
    step = lambda *t: ask([dict(base=b, a=x) for b, x in t])['go'][0]
    assert step((35, tight)) == {'l': 'Print at 25 s', 'base': 25}
    assert step((35, tight), (25, tight), (18, easy)) == {'l': 'Take 25 s', 'base': 25, 'end': 1}      # one step of margin
    assert [step((40, x))['base'] for x in (easy, fell)] == [56, 60]                                # fell off: the bigger step
    odd = ask([dict(base=40, a=dict(fell='no', six='push', nine='easy'))])
    assert odd['h'] == 'Check the plate' and odd['go'][0]['base'] == 40                            # the 9 mm went first: not the time
    assert step((18, easy), (25, tight)) == {'l': 'Take 25 s', 'base': 25, 'end': 1}                 # up from too weak, then taken
    old = dict(stick='yes', off='tool', slot='open')
    assert step((35, old), (25, old))['base'] == 18                                               # 0.1.8 records still read
    soft = dict(fell='no', six='soft', nine='push')                                               # less push than the time above
    s = ask([dict(base=35, a=tight), dict(base=25, a=tight), dict(base=18, a=soft)])
    assert [(g['base'], g['end']) for g in s['go']] == [(25, 1), (18, 1)]                          # the user chooses
    assert 'weaker than 25 s' in s['why']
    assert step((35, tight), (25, soft))['base'] == 35 and step((35, tight), (25, soft))['end'] == 1


def test_pilki_krastai_ir_sverimas(lab, printer):
    """Details weighed, the grey print sent by itself and printed with every grey pixel, the plate weighed: all of it in the profile."""
    lab.new('Weighed', 'tough')
    lab.settle_time()
    lab.start('town')
    lab.weigh(now='50')
    assert 'An empty vat weighs 56.56 g' in lab.text()
    lab.go('notfull')
    lab.weigh(now='74,4')
    assert '16.2 ml' in lab.text() and 'the usual 1.10 g/ml' in lab.text()
    lab.print_()
    lab.judge('Details')
    assert [x['form'] for x in printer.card.log if x['path'] == '/api/vat/weight'] == [{'grams': '74.4'}]
    lab.page.wait_for_timeout(2500)                                  # the count is read before the user's resin goes back
    assert printer.card.p['selected'] == 'fast' and printer.card.p['raw'] == -1
    lab.weigh(a='75')
    assert 'cannot weigh more than before' in lab.text()
    lab.weigh(a='60')
    assert 'Too far apart' in lab.text()
    lab.weigh(a='71.7')
    assert re.search(r'2\.7 g\s.*1\.10 g/ml\s.*2\.45 ml\s.*1\.43 ml', lab.text(), re.S)
    lab.answer(stick='yes', thin='ok', win='open', feel='firm')
    assert lab.page.locator('#labHost [data-w=a]').input_value() == '71.7'
    lab.go('eval')
    lab.adv()

    lab.start('det')
    assert lab.page.locator('#labHost [data-w=now]').input_value() == ''        # not known to be filled to the line
    lab.go('notfull')
    assert lab.page.locator('#labHost [data-w=now]').input_value() == '71.7'    # nothing printed since Details
    lab.print_()
    lab.judge('Detail plate')
    assert printer.card.p['profiles']['tinymakerlab']['greyThreshold'] == 144
    lab.page.wait_for_timeout(2500)
    lab.weigh(a='67.7')
    lab.answer(gap='0.3', beam='0.7')
    lab.go('eval')
    lab.start('grey')
    assert lab.page.locator('#labHost [data-w]').count() == 0 and 'TMLab-grey-edges' not in printer.card.models()
    lab.print_()                                                     # sends the model, then prints
    lab.judge('Grey edges')
    assert printer.card.models()['TMLab-grey-edges'] == 52
    p = printer.card.p['profiles']['tinymakerlab']
    assert (p['greyThreshold'], p['density'], p['regularExposure']) == (0, 1.1, 7.8)
    assert p['calFactor'] == 1.218
    lab.answer(g='8', m='9')
    assert 'Grey threshold: 128.' in lab.text() and 'the bottom one decides' in lab.text()
    lab.go('eval')
    assert 'Grey threshold 128' in lab.text()
    lab.go('done')
    for line in ('128', '1.10 g/ml', '× 1.22 + 0.71 ml per print', 'will now show 6.8 ml'):
        assert line in lab.text(), line
    lab.settled()
    lab.open()                                                       # and it is all on the card
    lab.page.locator('#labHost [data-resin]').click()
    lab.see('Resin use')
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm').wait_for()
    for name in ('weighed', 'weighed-010'):
        p = printer.card.p['profiles'][name]
        assert (p['greyThreshold'], p['density'], p['calFactor'], p['calFixedMl']) == (128, 1.1, 1.218, .71), name
    j = lab.page.evaluate("()=>JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))")
    assert [t['weighed'] for t in j['tests'] if 'weighed' in t] == [
        {'before_g': 74.4, 'after_g': 71.7, 'used_ml': 2.45, 'counted_ml': 1.43}, {'before_g': 71.7, 'after_g': 67.7, 'used_ml': 3.64, 'counted_ml': 2.4}]
    assert j['settings']['grey_threshold'] == 128


def test_laukimas_tirstai_dervai(lab, printer):
    """Thick resin: rough sides -> again with 1 s -> it helps, and everything after prints with it."""
    lab.new('Honey', 'tough', thick=True)
    lab.strips()
    lab.start('rest')
    for secs, sides, head in ((0, 'rough', 'Repeat with a 1 s wait'), (1, 'same', 'Wait: 1 s')):
        assert '%d s\nwait before each layer' % secs in lab.text().replace('\n\n', '\n')
        lab.print_()
        lab.judge('Wait, %d s' % secs)
        assert printer.card.p['profiles']['tinymakerlab']['preExposureWait'] == secs
        lab.answer(w=sides)
        lab.go('eval')
        lab.see(head)
        lab.settled()
        lab.open()
        lab.page.locator('#labHost [data-resin]').click()
        lab.see(head)
        lab.adv()
    assert 'Wait 1 s' in lab.text()
    lab.start('time')
    assert 'wait 1 s' in lab.text()
    lab.print_()
    lab.judge('Time')
    assert printer.card.p['profiles']['tinymakerlab']['preExposureWait'] == 1
    j = lab.page.evaluate("()=>JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))")
    assert [t['result'] for t in j['tests'] if t['test'] == 'rest'] == ['0 s: waves on the sides', '1 s: sides smooth']
    assert (j['thick'], j['settings']['pre_exposure_wait']) == (True, 1)


def test_laukimo_taisykles(lab):
    """No wait without a reason, and never more than one extra print."""
    ask = lambda *a: lab.page.evaluate('t=>labUi.test.adviseRest(t)', [{'a': {'s': str(i), 'w': w}} for i, w in enumerate(a)])['go'][0]
    assert [(g['wait'], g.get('end')) for g in (ask('same'), ask('rough'), ask('rough', 'same'), ask('rough', 'rough'))] == [(0, 1), (1, None), (1, 1), (0, 1)]
    lab.new('Thin')
    assert lab.page.locator('#labHost [data-test=rest]').count() == 0


def test_pilkumas_kartu_su_figura(lab):
    """Grey edges follow the figure's box, and can be left out alone."""
    lab.new('Boxes', 'tough')
    on = lambda k: lab.page.locator('#labHost [data-skip=%s]' % k).count() == 1
    flip = lambda k: lab.page.locator('#labHost [data-skip=%s], #labHost [data-unskip=%s]' % (k, k)).click()
    assert '1 of 3 figures' in lab.page.locator('#labHost [data-test=mini]').inner_text()
    assert [x.get_attribute('data-test') for x in lab.page.locator('#labHost [data-test]').all()][-2:] == ['grey', 'mini']
    assert on('mini') and on('grey')
    flip('mini')
    assert not on('grey')
    flip('mini')
    assert on('grey')
    flip('grey')
    assert on('mini')


def test_testu_sarasas_dviem_grupemis(lab):
    """The list says what has to be done and what is a choice, numbered as the circles of Resin labs."""
    lab.new('Groups', 'tough')
    rows = lambda: lab.page.locator('#labHost [data-test]').evaluate_all("l=>l.map(e=>[e.dataset.test,e.querySelector('.no').textContent,!!e.querySelector('.sw')])")
    must = ['strip', 'base', 'time', 'edges', 'town']
    r = rows()
    assert [x[0] for x in r[:5]] == must and [x[1] for x in r] == [str(i + 1) for i in range(len(r))]
    assert [x[2] for x in r] == [False] * 5 + [True] * (len(r) - 5)
    assert '0 of 5 done' in lab.text()
    plan = lambda: {k: v for k, _, v in lab.page.evaluate('labUi.runs()[0].plan')}
    assert [k for k in plan()] == [x[0] for x in r] and plan()['strip'] == 'next' and plan()['bend'] == 'todo'
    lab.page.locator('#labHost [data-skip=bend]').click()
    assert plan()['bend'] == 'off' and lab.page.locator('#labHost [data-unskip=bend]').get_attribute('aria-checked') == 'false'
    assert len(rows()) == len(r)                                     # a test left out keeps its place


def test_vadovas_ir_klaustukai(lab):
    """Every test has its section; the ? opens it, and from there the guide opens at the same place."""
    assert 'First time here?' in lab.text()
    lab.go('guide')
    guide = lab.page.locator('#labHost #gd')
    assert 'How to test a resin' in guide.inner_text() and guide.locator('section').count() == 19
    assert not re.search('undefined|NaN', guide.inner_text())
    lab.go('guideoff')
    assert 'First time here?' not in lab.text()
    for kind in ('std', 'flex', 'tough'):
        lab.go('fresh')
        lab.page.locator('#labHost #nm').fill(kind)
        lab.page.locator('#labHost [data-type=%s]' % kind).click()
        lab.page.locator('#labHost #cl').check()
        lab.page.locator('#labHost #th').check()
        lab.go('begin')
        for t in [x.get_attribute('data-test') for x in lab.page.locator('#labHost [data-test]').all()]:
            lab.page.evaluate("t=>{const{S}=labUi.test.state();S.step=t;S.t=S.found=7.7;S.scr='print';labUi.test.state().S.cur=null;labUi.test.draw()}", t)
            if lab.has('[data-test]'):
                lab.page.locator('#labHost [data-open=%s], #labHost [data-unskip=%s]' % (t, t)).first.click()
            lab.page.locator('#labHost [data-help=%s]' % t).first.click()
            dlg = lab.page.locator('#labHost dialog[open]')
            assert dlg.locator('.h').inner_text() == lab.page.locator('#labHost .cr b').inner_text() and not re.search('undefined|NaN', dlg.inner_text())
            lab.go('close')
        lab.go('home')
    lab.page.locator('#labHost [data-resin]').first.click()
    lab.start('strip')
    lab.page.locator('#labHost [data-help=strip]').click()
    lab.page.locator('#labHost dialog [data-go=guide]').click()
    assert abs(guide.locator('#g-strip').bounding_box()['y']) < 60
    lab.go('guideoff')
    lab.see('8 strips, each one longer')


def test_etikete_be_pilku(lab, printer):
    """The label forbids grey pixels: no print, threshold 255. No weighing: the profile keeps its neutral numbers."""
    lab.new('No grey', 'flex')
    lab.settle_time()
    lab.page.evaluate("()=>{const{S}=labUi.test.state();S.res.town={st:'done',t:7.8,base:35,model:'',a:{},ph:[],note:''};labUi.test.draw()}")
    lab.page.locator('#labHost [data-unskip=grey]').click()           # rubber has no figure, so grey is the user's choice
    lab.start('grey')
    lab.page.locator('#labHost #ng').check()
    lab.go('nogrey')
    assert 'No grey pixels' in lab.text() and not [x for x in printer.card.log if x['path'] in ('/upload', '/api/print/start')]
    lab.start('pull')                                                # rubber has no detail plate: Stretching is weighed instead
    assert 'Fill the vat to the 15 ml line and weigh it' in lab.text()
    lab.go('all')
    lab.go('done')
    assert '255, no grey pixels' in lab.text() and 'not measured' in lab.text()
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm').wait_for()
    p = printer.card.p['profiles']['no-grey']
    assert (p['greyThreshold'], p['calFactor'], p['calFixedMl']) == (255, 1, 0)


def test_sanaudu_skaiciavimas(lab):
    """Two weighings -> a line, one -> a rough factor, nonsense -> nothing."""
    c = lambda l: lab.page.evaluate('l=>labUi.test.calibrate(l,15)', l)
    two = c([{'raw': 1.43, 'used': 2.45}, {'raw': 2.4, 'used': 3.64}])
    assert two['n'] == 2 and two['k'] == pytest.approx(1.227, abs=.001) and two['f'] == pytest.approx(.696, abs=.001)
    assert c([{'raw': 1.43, 'used': 2.0}])['n'] == 1
    assert c([{'raw': 1.43, 'used': 2.0}, {'raw': 1.5, 'used': 2.4}])['n'] == -1    # too alike to draw a line
    assert c([{'raw': 1.43, 'used': 2.8}, {'raw': 2.4, 'used': 2.9}])['n'] == -1    # the bigger one took no more
    assert c([{'raw': 1, 'used': 4}]) is None and c([]) is None
    assert [lab.page.evaluate('m=>labUi.test.greyOf(m)', m) for m in (1, 8, 9, 16)] == [255, 144, 128, 16]


@pytest.mark.parametrize('cubes', [0, 2])
def test_testas_pradetas_sena_versija(lab, printer, cubes):
    """A resin begun with 0.1.6 keeps its answers; cubes already printed mean the first layers hold."""
    q = lambda t, model, a: dict(t=t, base=35, model=model, a=a, ph=[], note='')
    rec = dict(v=1, id='r-old', rev=3, upd=5, scr='path', name='Old G217', type='tough', lh=.05, center=14, base=35, bl=4, start=11.9, step='time',
               sel=dict(strip=True, time=True, town=True, fine=False, det=True, walls=False, bend=True, clip=True, pull=False, steps=True, tall=True, mini=True),
               res=dict(strip=dict(st='done', **q(14, 'strip', dict(bar='6')))),
               prints=[q(t, 'cube', dict(stick='yes', inside='clog', bottom='flat')) for t in (11.9, 9.8)[:cubes]])
    (printer.card.root / 'tmlab' / 'r-old.json').write_text(json.dumps(rec))
    lab.open()
    lab.page.locator('#labHost [data-resin]').click()
    s = lab.page.evaluate('labUi.test.state().S')
    assert (len(s['prints']), s['start'], s['res']['strip']['a']) == (cubes, 11.9, {'bar': '6'})
    assert (s['sel']['base'], s['sel']['grey'], s['sel']['fine']) == (not cubes, True, False)
    assert not s['thick'] and lab.page.locator('#labHost [data-test=rest]').count() == 0
    cur = lab.page.locator('#labHost .ts.cur').inner_text()
    assert ('Time' if cubes else 'First layers') in cur
    lab.start('time' if cubes else 'base')
    assert lab.page.locator('#labHost [data-go=ask]').is_enabled()


@pytest.fixture
def labs(lab):
    """The dashboard with "Resin labs": it lists the tests and draws the line above every page itself."""
    lab.page.route('**/', lambda r: r.fulfill(response=(a := r.fetch()), body=re.sub(r'strip:true,openLabs:.*?dryRunSet\(false\),', '', a.text()).replace(
        "openLab:()=>openView('lab')", "strip:true,openLabs:()=>{window.LABS=(window.LABS||0)+1;openView('stats')},saved:(n,i)=>{window.SAVED=[n,i]},resin:()=>({name:resinSel,display:resinTitle(resinSel)}),openLab:()=>openView('lab')")))
    lab.page.goto('about:blank')
    lab.page.goto('http://127.0.0.1:%d/' % lab.srv.server_port)
    lab.page.wait_for_function('typeof labGo==="function"')
    return lab


def test_praeiti_testai(lab, rz, printer, tmp_path):
    """A test that is done unfolds in the list: every print, what was answered, its note and photos; Repeat is there."""
    page, tests = rz.page, rz.page.locator('#rzTests')
    rz.page.evaluate("labGo({fresh:true,name:'Past resin'})")
    page.wait_for_selector('#labHost #nm')
    rz.go('begin')
    rz.go('ask')
    rz.yes()
    rz.go('stripdone')
    rz.answer(bar='6')
    page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
    page.locator('#labHost figure').wait_for()
    page.locator('#labHost #nt').fill('Edges <b>soft</b>')
    rz.go('eval')
    page.evaluate("""()=>{const{S}=labUi.test.state(),p=(base,six)=>({t:14,base,model:'base',a:{fell:'no',six,nine:'push'},ph:[],note:'',at:Date.UTC(2026,11,21,12)});
      S.bases=[p(25,'push'),p(18,'soft')];S.res.base={st:'done',t:14,base:18,model:'base',a:{},ph:[],note:''}}""")
    rz.go('all')
    strip, base = tests.locator('[data-past=strip]'), tests.locator('[data-past=base]')
    base.wait_for()
    assert tests.locator('.dt').count() == 0 and tests.get_by_text('Repeat').count() == 0
    strip.click()
    d = tests.locator('.dt')
    assert 'Strip no. 6' in d.inner_text() and 'Edges <b>soft</b>' in d.inner_text()
    page.wait_for_function("()=>{const i=document.querySelector('#rzTests').querySelector('*')?.shadowRoot||document.querySelector('#rzTests').shadowRoot;return i.querySelector('.dt img').naturalWidth>0}")
    d.locator('[data-big]').click()
    big = tests.locator('dialog.bigp')
    assert big.is_visible() and 'Strips, Strip no. 6' in big.inner_text()
    big.get_by_text('Close').click()
    big.wait_for(state='detached')
    base.click()                                                     # one at a time
    assert d.count() == 1 and d.locator('.tr').count() == 2 and d.locator('.tr', has_text='18 s').locator('text=chosen').count() == 1
    assert 'Held tight' in d.inner_text() and 'weaker than before' in d.inner_text() and 'chosen' not in d.locator('.tr').first.inner_text()
    page.wait_for_timeout(1500)                                      # the list redraws by itself and stays unfolded
    assert d.count() == 1
    base.click()
    assert d.count() == 0
    base.click()
    d.locator('[data-open=base]').click()
    rz.see('First layers')


def runs(lab):
    return {r['name']: r for r in lab.page.evaluate('labUi.runs()')}


def err(lab, call):
    return lab.page.evaluate('()=>labUi.%s.then(()=>"",e=>e.message)' % call)


def labs_new(lab, name):
    lab.page.evaluate('n=>labGo({fresh:true,name:n})', name)
    lab.page.wait_for_function("n=>document.querySelector('#labHost')?.shadowRoot?.querySelector('#nm')?.value===n", arg=name)
    lab.go('begin')
    lab.page.wait_for_function("n=>labUi.runs().some(r=>r.name===n&&r.state==='active')", arg=name)
    lab.page.locator('#labHost [data-test=strip] [data-open]').wait_for()


def test_labs_viena_aktyvi(labs, printer):
    """One test is active, its profile is the one in use; the others wait; five at once and no more."""
    lab, page, p = labs, labs.page, printer.card.p
    page.evaluate("labGo({fresh:true,name:'Never begun'})")
    page.wait_for_selector('#labHost #nm')
    page.locator('#labHost [data-type=tough]').click()
    lab.go('home')
    assert runs(lab) == {} and page.evaluate('LABS') == 1             # Cancel leaves nothing
    labs_new(lab, 'Alpha')
    assert p['selected'] == 'alpha' and p['profiles']['alpha']['regularExposure'] == 14
    labs_new(lab, 'Beta')
    r = runs(lab)
    assert p['selected'] == 'beta' and (r['Alpha']['state'], r['Beta']['state']) == ('started', 'active')
    a, b = r['Alpha']['id'], r['Beta']['id']
    page.evaluate('i=>labUi.activate(i)', a)
    assert p['selected'] == 'alpha' and [runs(lab)[n]['state'] for n in ('Alpha', 'Beta')] == ['active', 'started']
    page.evaluate("i=>labUi.postpone(i,'waiting for a new film')", b)
    assert (runs(lab)['Beta']['state'], runs(lab)['Beta']['why']) == ('postponed', 'waiting for a new film')
    for n in ('C1', 'C2', 'C3', 'C4'):
        labs_new(lab, n)
    limit = '5 tests at once is the limit. Finish or postpone one.'
    assert err(lab, "activate('%s')" % b) == limit
    page.evaluate("labGo({fresh:true,name:'Sixth'})")
    page.wait_for_selector('#labHost #nm')
    lab.go('begin')
    page.locator('#labHost dialog', has_text=limit).wait_for()
    assert 'Sixth' not in runs(lab)
    lab.go('close')
    page.evaluate("labUi.activate('')")
    assert 'active' not in [x['state'] for x in runs(lab).values()] and p['selected'] == 'c4'
    assert page.evaluate('i=>labUi.activate(i).then(()=>"")', a) == ''   # going on with a begun one is not a sixth
    lab.settled()
    page.reload()                                                    # the states are on the card
    page.wait_for_function('typeof labEnsure==="function"')
    page.evaluate('labEnsure().then(u=>u.pull())')
    assert [runs(lab)[n]['state'] for n in ('Alpha', 'Beta', 'C4')] == ['active', 'postponed', 'started'] and runs(lab)['Beta']['why'] == 'waiting for a new film'
    assert lab.errors == []


def test_labs_sverimas_ir_rezultatas(labs, printer):
    """Details with the vat filled to its line: the density comes from the weight. The result changes the resin only when told to."""
    lab, page, p = labs, labs.page, printer.card.p
    labs_new(lab, 'Alpha')
    rid = runs(lab)['Alpha']['id']
    lab.settle_time()
    page.evaluate('labUi.test.state().DIRTY[labUi.test.state().S.id]=1')
    page.evaluate('i=>labGo({id:i})', rid)
    page.locator('#labHost [data-test=town]', has_text='weigh the vat').locator('[data-open]').click()
    assert '15 ml' in lab.text() and 'Is Alpha in the vat' in lab.text()
    lab.weigh(now='50')
    lab.go('ask')
    page.locator('#labHost dialog', has_text='Check the weight').wait_for()
    lab.go('close')
    lab.weigh(now='73.4')
    assert 'Density of this resin: 1.12 g/ml, calculated from your weight.' in lab.text()
    printer.card.layer = .2
    lab.go('ask')                                                    # the button itself is the consent
    page.wait_for_function("!document.getElementById('homeView').classList.contains('hidden')&&statusData.busy")
    page.wait_for_function("labUi.runs()[0].pct>0")
    assert not page.locator('#labBar').count() and runs(lab)['Alpha']['ph'] == 'printing'
    assert 'printing' in err(lab, "activate('')") and 'printing now' in err(lab, "postpone('%s')" % rid)
    assert p['profiles']['tinymakerlab']['density'] == 1.123
    page.evaluate('i=>labGo({id:i})', rid)
    lab.see('Details are printing')
    printer.card.layer = .01
    lab.judge('Details')
    page.wait_for_function("labUi.test.state().S.cur.w.raw>0", timeout=15000)
    lab.weigh(a='70.7')
    assert '= 12.6 ml left' in lab.text() and 'Before the print: 73.4 g = 15.0 ml.' in lab.text()
    assert re.search(r'2\.7 g\s.*1\.12 g/ml\s.*2\.40 ml\s.*1\.43 ml', lab.text(), re.S)
    lab.answer(stick='yes', thin='ok', win='open', feel='firm')
    lab.go('eval')
    lab.adv()
    lab.go('all')
    page.locator('#labHost button', has_text='Finish here, see the result').click()
    page.locator('#labHost .now', has_text='14.0 s').wait_for()
    assert re.search(r'Exposure\s+14\.0 s\s+7\.8 s', lab.text()) and 'weighed once, rough' in lab.text()
    lab.go('keep')
    page.locator('#labHost dialog [data-ans="1"]').click()           # leave it
    page.wait_for_function("document.getElementById('labView').classList.contains('hidden')")
    assert p['profiles']['alpha']['regularExposure'] == 14 and runs(lab)['Alpha']['state'] == 'active'
    page.evaluate('i=>labGo({id:i})', rid)
    if not lab.has('.now'):
        lab.go('done')
    page.locator('#labHost .now', has_text='14.0 s').wait_for()
    for t, res, on in (('9.9', "{st:'done',t:9.9,a:{v:'ok'}}", True), ('null', 'undefined', False)):
        page.evaluate("()=>{const{S}=labUi.test.state();S.tall=%s;S.res.tall=%s;labUi.test.draw()}" % (t, res))
        assert page.locator('#labHost #t10').is_checked() is on       # 0.10 mm that printed well is saved too, a calculated one only if asked for
    lab.go('save')                                                   # as new: the old one stays
    assert page.locator('#labHost #pn').input_value() == 'Alpha (mine)'
    lab.go('close')
    lab.go('update')
    page.wait_for_function('window.SAVED')
    assert page.evaluate('SAVED') == ['alpha', rid] and p['selected'] == 'alpha' and 'alpha-010' not in p['profiles']
    assert (p['profiles']['alpha']['regularExposure'], p['profiles']['alpha']['density'], p['config']['regularExposure']) == (7.8, 1.123, 7.8)
    assert runs(lab)['Alpha']['state'] == 'finished' and runs(lab)['Alpha']['saved'] is True and page.evaluate('i=>labUi.share(i).then(x=>!!x)', rid)
    assert lab.errors == []


def test_labs_nauja_salia_ir_palikti(labs, printer):
    """Save as new puts a profile next to the old one; Keep as is closes the test and changes nothing."""
    lab, page, p = labs, labs.page, printer.card.p
    ids = {}
    for n in ('Alpha', 'Beta'):
        labs_new(lab, n)
        ids[n] = runs(lab)[n]['id']
        lab.settle_time()
        page.evaluate("()=>{const{S}=labUi.test.state();S.res.town={...S.res.time};labUi.test.draw()}")
        lab.go('done')
        page.locator('#labHost .now', has_text='14.0 s').wait_for()
        if n == 'Alpha':
            lab.go('save')
            lab.go('pset')
            page.locator('#labHost dialog', has_text='Is this resin in the vat now?').wait_for()
            page.locator('#labHost dialog [data-ans="1"]').click()
            page.wait_for_function('window.SAVED')
        else:
            lab.go('keep')
            lab.yes()
            page.wait_for_function("document.getElementById('labView').classList.contains('hidden')")
    assert page.evaluate('SAVED') == ['alpha-mine', ids['Alpha']]
    assert [p['profiles'][k]['regularExposure'] for k in ('alpha', 'alpha-mine', 'beta')] == [14, 7.8, 14]
    assert {n: (r['state'], r['saved']) for n, r in runs(lab).items()} == {'Alpha': ('finished', True), 'Beta': ('finished', False)}
    assert lab.errors == []


def test_labs_tema_pagal_kompiuteri(labs):
    """The dashboard's theme on "System": the wizard follows the computer, also when it changes; a chosen theme wins."""
    page = labs.page
    page.evaluate("document.documentElement.removeAttribute('data-theme')")
    page.emulate_media(color_scheme='light')
    labs_new(labs, 'Alpha')
    ok = "getComputedStyle(document.querySelector('#labHost')).getPropertyValue('--ok').trim()"
    assert page.evaluate(ok) == '#1f7a3a'
    assert page.evaluate("getComputedStyle(document.querySelector('#labHost').shadowRoot.querySelector('.card')).backgroundColor") == 'rgb(255, 255, 255)'
    page.emulate_media(color_scheme='dark')
    page.wait_for_function(ok + "==='#4fbf6b'")
    page.evaluate("document.documentElement.dataset.theme='light'")
    page.wait_for_function(ok + "==='#1f7a3a'")


def test_labs_modelis_is_saraso(labs, printer):
    """A test model started from the list of models: whose it is, and the start of its test."""
    lab, page = labs, labs.page
    m = lambda n: page.evaluate('n=>labUi.model(n)', n)
    labs_new(lab, 'Alpha')
    rid = runs(lab)['Alpha']['id']
    page.evaluate('loadFiles()')
    assert m('TMLab-details2') == dict(id=rid, name='Alpha', step='town') and m('my-own-model') is None
    page.evaluate('w=>labGo(w)', m('TMLab-details2'))                    # no time yet: the list says what is next
    page.locator('#labHost [data-test=strip] [data-open]').wait_for()
    lab.settle_time()
    page.evaluate("labUi.test.state().SET.models.town='my-own-model'")
    assert m('my-own-model')['step'] == 'town'                       # the user's own file for Details
    page.evaluate('w=>labGo(w)', m('my-own-model'))
    page.locator('#labHost [data-w=now]').wait_for()
    page.evaluate("()=>{const{S}=labUi.test.state();S.res.town={...S.res.time};S.sel.tall=true;S.scr='path';labUi.test.draw()}")
    assert m('TMLab-details2')['step'] == 'tall' and m('TMLab-tower') == dict(id=rid, name='Alpha', step='mini', fig='bokstas')
    page.evaluate("w=>labGo({...w,fig:'kolona'})", m('TMLab-tower'))
    page.locator('#labHost [data-fig=kolona][aria-pressed=true]').wait_for()
    page.evaluate("()=>{const{S}=labUi.test.state();S.step='det';S.cur={t:7.8,base:35,model:'det',a:{},ph:[],note:'',at:1};S.scr='eval'}")
    page.evaluate('w=>labGo(w)', m('TMLab-tower'))                   # the plate waits for answers: that first
    lab.judge('Detail plate')
    page.evaluate("()=>{const{S}=labUi.test.state();S.cur=null;S.scr='path';return labUi.activate('')}")
    assert m('TMLab-details2') is None                                   # paused: nobody's
    assert lab.errors == []


def test_labs_seni_irasai(labs, printer):
    """Records written by 0.2: reading them changes nothing on the card; the one with its resin in the vat is the active one."""
    lab, page, p = labs, labs.page, printer.card.p
    done = dict(st='done', t=9.5, base=35, model='', a={}, ph=[], note='', at=1)
    old = dict(ok=True, v=1, id='r-old1', rev=7, upd=1000, dev='x', scr='print', name='Resione 217', type='tough', clear=True, ww=False, thick=True, wait=0, lh=.05,
               center=14, base=18, bl=4, start=9.8, tall=None, known=None, slug='', buy='', own={}, bases=[dict(done, base=18, a=dict(fell='no', six='push', nine='push'), note='good')],
               rests=[], prints=[], figs=[], clr=[], wb=dict(g='71.2', k='@0'), dens='1.13', fig=None, dec=None, later=[], cur=None, run=None, step='rest', t=9.8, found=None, saved=False,
               sel=dict(strip=True, base=True, rest=True, time=True, town=True, det=True, bend=True), res=dict(strip=dict(done, a=dict(bar='6')), base=dict(done, base=18)))
    old['from'] = 'resione-217'
    p['profiles']['resione-217'] = dict(p['profiles']['fast'], display='Resione 217', builtin=False)
    p['selected'] = 'resione-217'
    files = {}
    for i, n in (('r-old1', 'Resione 217'), ('r-old2', 'Other old')):
        f = printer.card.root / 'tmlab' / (i + '.json')
        f.parent.mkdir(exist_ok=True)
        f.write_text(json.dumps(dict(old, id=i, name=n, **({} if i == 'r-old1' else {'from': 'other'}))))
        files[f] = f.read_bytes()
    page.evaluate('loadResinProfiles().then(labEnsure).then(u=>u.pull())')
    r = runs(lab)
    assert (r['Resione 217']['state'], r['Other old']['state']) == ('active', 'started')
    assert (r['Resione 217']['done'], r['Resione 217']['text']) == (2, 'next: Wait')
    page.evaluate("labGo({id:'r-old1'})")
    page.locator('#labHost [data-test=rest] [data-open]').wait_for()
    page.wait_for_timeout(2500)
    s = page.evaluate("labUi.test.state().RECS['r-old1']")
    for k in ('base', 'start', 'dens', 'bases', 'wb', 'sel', 'known', 'rev'):
        assert {x: s['sel'].get(x) for x in old['sel']} == old['sel'] if k == 'sel' else s[k] == old[k] or k == 'bases' and s[k][0]['note'] == 'good', k
    assert all(f.read_bytes() == b for f, b in files.items())
    page.evaluate("labUi.activate('r-old1')")
    j = json.loads((printer.card.root / 'tmlab' / 'r-old1.json').read_text())
    assert (j['state'], j['base'], j['dens'], j['bases'][0]['note']) == ('active', 18, '1.13', 'good') and p['selected'] == 'resione-217'
    assert lab.errors == []


@pytest.fixture
def tikras(browser, printer):
    """The dashboard as it is, with its Resins page, and the module on the card."""
    ctx = browser.new_context(viewport={'width': 1200, 'height': 900})
    x = Lab.__new__(Lab)
    x.srv, x.errors, x.ctx, x.page = printer, [], ctx, ctx.new_page()
    x.page.on('pageerror', lambda e: x.errors.append(str(e)))
    x.page.goto('http://127.0.0.1:%d/#resins' % printer.server_port)
    x.page.wait_for_function("labUi&&resinRowsLoaded&&resinLibState!=='load'&&commState!=='load'")
    yield x
    assert x.errors == []
    ctx.close()


def first_test(lab, name):
    """Resin labs > Test a new resin, up to the first test judged."""
    page = lab.page
    page.locator('#resinsViewButton').click()
    page.locator('[data-a="tab:labs"]').click()
    page.locator('#rzBody [data-a=new]').click()
    page.wait_for_selector('#labHost #nm')
    page.locator('#labHost #nm').fill(name)
    lab.go('begin')
    page.locator('#labHost .ts [data-open=strip]').click()
    lab.go('ask')
    lab.go('stripdone')
    lab.answer(bar='6')
    lab.go('eval')
    lab.go('on')


def test_visa_eiga_per_resins(tikras, printer):
    """The whole way on the real page: a new resin from Resin labs, its first test, the block above
    the dashboard, a reload, another resin picked pauses it, switched back, deleted."""
    lab, page = tikras, tikras.page
    body, bar = page.locator('#rzBody'), page.locator('#testBanner')
    first_test(lab, 'Eiga resin')
    assert not page.locator('#labBar').count()                       # the dashboard's block only
    page.locator('#homeViewButton').click()
    bar.filter(has_text='Testing Eiga resin.').wait_for()
    assert '1 of 10 done, next: First layers' in bar.inner_text()
    page.wait_for_function('()=>!Object.keys(labUi.test.state().DIRTY).length', timeout=15000)
    page.goto('about:blank')                                         # a reload: the block comes back by itself
    page.goto('http://127.0.0.1:%d/' % printer.server_port)
    bar.filter(has_text='Testing Eiga resin.').wait_for(timeout=15000)
    bar.get_by_text('All tests').click()
    assert '1 of 10' in body.inner_text() and body.locator('.rzPl tr.on .bb.done').count() == 1 and body.locator('.rzPl tr.on .bb.next').count() == 1
    own = printer.card.p['selected']
    page.locator('#homeViewButton').click()
    page.locator('#homeResinButton').click()
    page.locator('#resinModalList .rbMain:not(.on)').first.click()
    page.get_by_text('You are testing Eiga resin').wait_for()
    page.locator('#confirmModal button', has_text='OK').click()
    page.wait_for_function("labUi.runs()[0].state==='started'")
    bar.wait_for(state='hidden')
    page.evaluate("resinsGo('labs')")
    body.locator('[data-a^="sw:"]').click()
    page.locator('#confirmModal button', has_text='Yes, switch').click()
    page.wait_for_function("labUi.runs()[0].state==='active'")
    page.wait_for_timeout(800)
    assert printer.card.p['selected'] == own
    page.evaluate("resinsGo('labs')")
    body.locator('[data-a^="dt:"]').click()
    page.locator('#confirmModal button', has_text='Delete test').click()
    page.wait_for_function('!labUi.runs().length')
    page.evaluate("openView('home')")
    page.wait_for_timeout(1000)
    assert bar.is_hidden()


def test_liko_testo_profilis(tikras, printer):
    """A test print ended and no page was open: any dashboard that opens next puts the user's own resin back,
    though this browser knows of no test."""
    lab, page = tikras, tikras.page
    first_test(lab, 'Liko resin')
    own = printer.card.p['selected']
    printer.card.layer = .06
    lab.page.evaluate("labGo({id:labUi.runs()[0].id,step:'base'})")
    lab.go('ask')
    page.wait_for_function("statusData.busy&&!document.getElementById('homeView').classList.contains('hidden')")
    assert printer.card.p['selected'] == 'tinymakerlab' != own
    page.evaluate('localStorage.clear()')                            # as another device
    page.goto('about:blank')
    end = time.time() + 20
    while printer.card.busy() and time.time() < end:
        time.sleep(.3)
    assert printer.card.p['selected'] == 'tinymakerlab'
    page.goto('http://127.0.0.1:%d/' % printer.server_port)
    end = time.time() + 20
    while printer.card.p['selected'] != own and time.time() < end:
        page.wait_for_timeout(300)
    assert printer.card.p['selected'] == own
