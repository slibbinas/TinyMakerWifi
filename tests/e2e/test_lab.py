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
        {'slug': 'resione-ww123', 'name': 'Resione WW123', 'type': 'standard', 'color': 'crystal purple', 'wash': 'water',
         'buy': 'https://tinymakerwifi.com/r/resione-ww123', 'state': 'queued', 'by': 'admin'},
        {'slug': 'resione-g217', 'name': '<b>G217</b>', 'type': 'tough', 'color': 'clear', 'wash': 'ipa', 'buy': 'javascript:alert(1)', 'state': 'testing', 'by': 'admin'},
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
    for name in ('TMLab-pads', 'TMLab-wait-S', 'TMLab-cube', 'TMLab-town', 'TMLab-fine-cube', 'TMLab-detail', 'TMLab-bending', 'TMLab-clip', 'TMLab-walls', 'TMLab-stretch',
                 'TMLab-clear-steps', 'TMLab-tower', 'my-own-model'):
        with zipfile.ZipFile(tmp_path / 'card' / 'models' / (name + '.zip'), 'w') as z:
            for i in range(25):
                z.writestr('%05d.png' % i, png.getvalue())
    yield srv
    srv.shutdown()


class Lab:
    def __init__(self, browser, srv, size=(1200, 900)):
        self.srv, self.errors = srv, []
        self.ctx = browser.new_context(viewport={'width': size[0], 'height': size[1]}, accept_downloads=True)
        self.page = self.ctx.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.open()

    def open(self):
        self.page.goto('about:blank')          # the address alone, with its #, would not reload
        self.page.goto('http://127.0.0.1:%d/#lab' % self.srv.server_port)
        self.page.wait_for_selector('#labHost h1', timeout=20000)
        self.page.locator('#labHost #main', has_not_text='Reading your tests').wait_for(timeout=20000)

    def go(self, act):
        self.page.locator('#labHost [data-go=%s]' % act).first.click()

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
          S.found=t;S.res.strip=d({a:{bar:'6'}});S.res.base=d();S.res.time=d();S.scr='path';labUi.test.draw()}""", t)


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
    """Empty table -> strips -> four cubes -> Town -> type tests -> figure -> verdict -> profile and ZIP."""
    assert lab.page.locator('#labHost table').count() == 0          # a new user starts empty
    lab.new(clear=True)
    lab.strips()
    for t, inside, bottom in ((11.9, 'clog', 'flat'), (9.8, 'clog', 'flat'), (7.7, 'part', 'flat'), (5.6, 'open', 'bow')):
        if t == 11.9:
            lab.start('time')
        assert '%.1f s' % t in lab.text()
        lab.print_()
        lab.see('Judge: Exact time')
        assert printer.card.p['selected'] == 'tinymakerlab' or printer.card.p['selected'] == 'fast'
        assert printer.card.p['profiles']['tinymakerlab']['regularExposure'] == t
        lab.answer(stick='yes', inside=inside, bottom=bottom)
        if t == 7.7:
            lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
            lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
            lab.page.locator('#labHost #nt').fill('corners <b>fine</b>')
        lab.go('eval')
        lab.page.locator('#labHost [data-adv="0"]').click()
    assert 'found 7.7 s' in lab.text()                               # the answer of the real resin this came from
    lab.start('town')
    lab.print_()
    lab.see('Judge: AmeraLabs Town')
    lab.answer(stick='yes', thin='ok', win='open')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    for test, kv, wait in (('fine', dict(crack='none'), 0), ('det', dict(gap='0.3', beam='0.7'), 0), ('bend', dict(mm='1.0', deg='90'), 1), ('steps', dict(read='4', yellow='6'), 0)):
        lab.start(test)
        lab.print_()
        if wait:
            lab.see('It can be judged in a day')
            lab.go('wait')
            lab.page.locator('#labHost [data-eval=%s]' % test).click()
        lab.see('Judge: ')
        lab.answer(**kv)
        lab.go('eval')
    lab.start('steps')                                               # once more with another time: both stay
    lab.go('manual')
    lab.page.locator('#labHost #mt').fill('9.8')
    lab.go('mset')
    lab.print_()
    lab.see('Judge: ')
    lab.answer(read='8', yellow='no')
    lab.go('eval')
    for line in ('7.7 s: Text readable through 4 mm, yellow from 6 mm', '9.8 s: Text readable through 8 mm, not yellow'):
        assert line in lab.text()
    lab.start('tall')                                                # 7.7 s x 1.35, half the first layers
    assert '10.4 s' in lab.text() and '0.10 mm layers, first 2 at 35 s' in lab.text()
    for t, v in ((10.4, 'thin'), (11.8, 'ok')):
        lab.print_()
        lab.see('Judge: Town at 0.10 mm')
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
    lab.see('Judge: Complex figure')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'b.jpg'))
    lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
    lab.answer(ok='yes')
    lab.go('eval')
    lab.go('done')
    lab.see('The resin works')
    assert lab.page.locator('#labHost [data-dec]').count() == 0      # publishing is for the author of the resin page only
    lab.page.evaluate("()=>{labUi.test.state().SET.owner=true;labUi.test.draw()}")
    lab.page.locator('#labHost [data-dec=yes]').click()
    assert '11.8 s, first layers 35 s × 2 - checked with Town' in lab.text()
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm and 0.10 mm.').wait_for()
    lab.go('close')
    p = printer.card.p['profiles']['test-resin']
    assert (p['regularExposure'], p['baseExposure'], p['baseLayers'], p['layerHeight']) == (7.7, 35, 4, .05)
    p = printer.card.p['profiles']['test-resin-010']
    assert (p['regularExposure'], p['baseExposure'], p['baseLayers'], p['layerHeight']) == (11.8, 35, 2, .1)
    assert printer.card.p['selected'] == 'fast'                      # the user's own resin is back
    with lab.page.expect_download() as d:
        lab.go('zip')
    z = zipfile.ZipFile(d.value.path())
    assert z.testzip() is None
    j = json.loads(z.read('tests.json'))
    assert [t['test'] for t in j['tests']] == ['strip'] + ['time'] * 4 + ['town', 'fine', 'det', 'bend', 'steps', 'steps', 'tall', 'mini']
    assert (j['type'], j['clear'], j['water_washable']) == ('std', True, True)
    assert j['result'] == 7.7 and j['decision'] == 'yes' and j['tests'][3]['note'] == 'corners <b>fine</b>'
    ph = [n for n in z.namelist() if n.startswith('photos/')]
    assert len(ph) == 2 and max(Image.open(io.BytesIO(z.read(ph[0]))).size) == 1600
    assert json.loads(z.read('profile.json'))['regular_exposure'] == 7.7
    assert json.loads(z.read('profile-0.10mm.json'))['status'] == 'checked with Town'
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
    lab.see('Judge: Exact time')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'a.jpg'))
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.go('eval')
    lab.see('Shorter: 9.8 s')                                        # Next waits for the photo
    lab.settled()
    lab.open()                                                       # the same browser, reloaded
    lab.page.locator('#labHost [data-resin]').click()
    assert 'Shorter: 9.8 s' in lab.text()
    assert lab.page.locator('#labHost [data-adv="1"]').inner_text() == 'Take 11.9 s'   # good enough: no shorter cube
    two = Lab(browser, printer)
    two.page.locator('#labHost [data-resin]').click()
    two.see('Shorter: 9.8 s')
    two.go('back')
    two.page.wait_for_selector('#labHost .ph img[src^="blob:"]')     # the photo came from the card
    two.answer(inside='open')
    two.go('eval')
    two.settled()
    # the first browser now holds an older copy and changes it: it must ask, not overwrite
    lab.go('back')
    lab.page.locator('#labHost dialog', has_text='Changed on another device').wait_for(timeout=15000)
    lab.yes()                                                        # keep the printer's
    lab.see('Time found: 11.9 s')
    assert card(printer)[0]['prints'][0]['a']['inside'] == 'open' and two.errors == []
    two.ctx.close()


def test_nuotrauka_ir_iskart_next(lab, printer, tmp_path):
    """Next right after a photo was picked waits until it is shrunk: the photo stays with the test."""
    lab.new('Quick', 'std', False)
    lab.strips()
    lab.start('time')
    lab.print_()
    lab.see('Judge: Exact time')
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
    lab.see('Printing: Exact time')
    assert printer.card.p['selected'] == 'tinymakerlab'
    assert card(printer, 'settings')[0]['prev'] == 'fast'            # known to the printer before the start
    lab.page.goto('about:blank')
    time.sleep(3.5)
    assert not printer.card.busy() and printer.card.p['selected'] == 'tinymakerlab'
    lab.open()
    lab.page.locator('#labHost [data-resin]').click()
    lab.see('Judge: Exact time')
    lab.page.wait_for_timeout(2500)
    assert printer.card.p['selected'] == 'fast' and printer.card.p['config']['regularExposure'] == 8.0


def test_sustabdytas_spaudinys(lab, printer):
    lab.new('Stopped', 'std', False)
    lab.strips()
    printer.card.layer = 5
    lab.start('time')
    lab.print_()
    lab.see('Printing: Exact time')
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
    lab.see('Printing: Exact time')
    assert printer.card.job['config']['regularExposure'] == 11.9 and printer.card.p['selected'] == 'tinymakerlab'
    printer.card.end('finished')
    lab.see('Judge: Exact time')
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
    assert lab.page.locator('#labHost [data-sel=strip]').is_checked() is False
    lab.start('time')
    assert '9.2 s' in lab.text()
    lab.print_()
    lab.see('Judge: Exact time')
    test = printer.card.p['profiles']['tinymakerlab']
    assert {k: test[k] for k in mock_printer.FAST} == {k: old[k] for k in mock_printer.FAST}
    assert printer.card.p['profiles']['resione-m70-high-precision'] == old          # the tests leave the resin's own profile alone
    lab.answer(stick='yes', inside='clog', bottom='flat')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    assert '7.1 s' in lab.text()
    lab.print_()
    lab.see('Judge: Exact time')
    lab.answer(stick='yes', inside='open', bottom='flat')
    lab.go('eval')
    lab.page.locator('#labHost [data-adv="0"]').click()
    lab.start('town')
    lab.print_()
    lab.see('Judge: AmeraLabs Town')
    lab.answer(stick='yes', thin='ok', win='open')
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
    lab.go('close')
    now, ten = (printer.card.p['profiles']['resione-m70-high-precision' + x] for x in ('', '-010'))
    assert now.pop('testedBy') == 'Resin lab' and re.fullmatch(r'\d{4}-\d\d', now.pop('testedOn'))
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
    got = lab.page.evaluate("""() => {const u=labUi.test,c=(t,inside,bottom)=>({t,base:35,model:'cube',a:{stick:'yes',inside,bottom}}),
      town=(t,thin,win)=>({t,base:35,model:'town',a:{stick:'yes',thin,win}}),no=(t,base)=>({t,base,model:'cube',a:{stick:'no'}}),
      g=(...p)=>u.advise(p,14).go.map(x=>[x.t,x.base||0,!!x.end]);
      return{start:u.stripStart(14,6),clog:g(c(11.9,'clog','flat')),open:g(c(9.8,'open','flat')),bow:g(c(5.6,'part','bow')),
        found:g(c(9.8,'clog','flat'),c(5.6,'open','bow')),both:g(c(8,'clog','bow')),stick:g(no(9.8,35)),stickMax:g(no(9.8,60)),
        broken:g(town(7.7,'broken','open')),win:g(town(7.7,'ok','clog')),ok:g(town(7.7,'ok','open'))}}""")
    assert got == {'start': 11.9, 'clog': [[9.8, 0, False], [11.9, 0, True]], 'open': [[9.8, 0, True]], 'bow': [[7.7, 0, False]],
                   'found': [[9.8, 0, True], [7.7, 0, False]], 'both': [[8, 0, False]], 'stick': [[9.8, 40, False]], 'stickMax': [[9.8, 60, False]],
                   'broken': [[8.8, 0, False]], 'win': [[7.7, 0, True], [6.7, 0, False]], 'ok': [[7.7, 0, True]]}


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
        lab.page.locator('#labMsg', has_text='Install it in Settings > Update').wait_for()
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
          r.prints=[{t:7.7,base:35,model:'cube',a:{stick:'yes',inside:'clog',bottom:'flat'},ph:[],note:''}];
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
@pytest.mark.parametrize('test,name,sup', [('base', 'TMLab-pads', 'no'), ('rest', 'TMLab-wait-S', 'no'), ('time', 'TMLab-cube', 'regular'), ('det', 'TMLab-detail', 'no'), ('steps', 'TMLab-clear-steps', 'no')])
def test_pjaustymas(browser, tmp_path, test, name, sup):
    """The wizard hands its model to the dashboard's slicer, the user sends it, the test is ready to print."""
    out = tmp_path / 'ghp'
    subprocess.run([sys.executable, str(REPO / 'scripts' / 'build_lab.py'), '--out', str(out), '--models', str(STLS)], check=True, capture_output=True)
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=5, pages=[out, GHP])
    install(srv, out)
    x = Lab(browser, srv)
    x.new('Sliced', 'std', False, test == 'steps', test == 'rest')
    x.strips(base=test != 'base')
    if test not in ('base', 'rest', 'time'):
        x.page.evaluate("()=>{const{S}=labUi.test.state();S.found=7.7;S.res.time={st:'done',t:7.7,a:{},ph:[]};S.res.town={st:'done',t:7.7,a:{},ph:[]}}")
        x.page.locator('#labHost [data-sel=mini]').click()
    x.start(test)
    assert x.page.locator('#labHost [data-go=ask]').is_disabled()
    x.go('slice')
    x.page.wait_for_selector('#slicerSend:not([disabled])', timeout=180000)
    assert x.page.locator('input[name=slicerSupType]:checked').get_attribute('value') == sup
    x.page.locator('#slicerSend').click()
    x.page.locator('#labBar', has_text=name + ' is on the printer').wait_for(timeout=60000)
    x.page.locator('#labBar [data-a=back]').click()
    x.see(name)
    assert x.page.locator('#labHost [data-go=ask]').is_enabled()
    n = srv.card.models()[name]
    print(name, n, 'layers')
    assert n * .05 == pytest.approx({'base': 8, 'rest': 8, 'time': 21.2, 'det': 6.5, 'steps': 8}[test], abs=.4)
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
    lab.go('home')
    pick(lab, 'G217')
    s = lab.page.evaluate('labUi.test.state().S')
    assert (s['name'], s['type'], s['clear'], s['buy']) == ('<b>G217</b>', 'tough', True, '')
    assert s['sel']['clip'] and s['sel']['steps']                    # tough and clear: the tests of both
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
    assert lab.page.locator('#labHost table').count() == 0
    lab.new('Gone', 'std', False)
    lab.go('home')
    lab.settled()
    assert len(card(printer)) == 1
    lab.page.locator('#labHost [data-rm]').click()
    lab.page.locator('#labHost dialog [data-ans="1"]').click()       # Cancel
    assert lab.page.locator('#labHost [data-resin]').count() == 1
    lab.page.locator('#labHost [data-rm]').click()
    lab.yes()
    lab.page.wait_for_selector('#labHost table', state='detached')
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
    lab.see('Judge: Exact time')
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
        lab.page.locator('#labHost [data-sel=det]').click()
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
    assert 'First layers' in lab.page.locator('#labHost .step.cur').inner_text()
    lab.start('base')
    tight = dict(fell='no', six='push', nine='push')
    for secs, kv, head in ((35, tight, 'Shorter: 25 s'), (25, tight, 'Shorter: 18 s'), (18, dict(fell='no', six='easy', nine='push'), 'First layers: 25 s')):
        assert '%d s' % secs in lab.text()
        lab.print_()
        lab.see('Judge: First layers, %d s' % secs)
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
    assert 'found 25 s' in lab.text()
    lab.start('time')
    lab.print_()
    lab.see('Judge: Exact time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == 25
    j = lab.page.evaluate("()=>{const{S}=labUi.test.state();return JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))}")
    assert [(t['base_exposure'], t['result']) for t in j['tests'] if t['test'] == 'base'] == [
        (35, 'held tight'), (25, 'held tight'), (18, 'the 6 mm pad went easily')]


def test_juosta_pulte(lab, printer):
    """Outside the lab view a narrow strip says a test is under way; Pause test puts it aside, Back opens the test."""
    lab.new('Strip resin')
    lab.strips(base=False)
    lab.start('base')
    bar = lab.page.locator('#labBar')
    assert bar.is_hidden()                                                 # in the lab view itself: no strip
    lab.page.evaluate("()=>openView('home')")
    bar.filter(has_text='First layers 35 s · ready to print').wait_for(timeout=5000)
    assert 'Strip resin' in bar.inner_text()
    assert lab.page.locator('#labBar').evaluate('e=>e.nextElementSibling.id') == 'dryRunBanner'
    bar.locator('[data-a=pause]').click()
    bar.filter(has_text='Test paused. Open Resin lab to go on from First layers 35 s.').wait_for(timeout=2000)
    assert bar.locator('[data-a=pause]').is_hidden()
    bar.wait_for(state='hidden', timeout=8000)                             # says so for a few seconds
    lab.page.wait_for_function('()=>!labUi.test.state().DIRTY[Object.keys(labUi.test.state().RECS)[0]]', timeout=10000)
    lab.page.reload()                                                      # paused on the printer, not in the page
    lab.page.wait_for_function('()=>typeof openView==="function"')
    lab.page.evaluate("()=>openView('lab')")
    lab.page.locator('#labHost tr', has_text='Strip resin').filter(has_text='Paused').wait_for(timeout=10000)
    assert lab.page.evaluate("()=>JSON.parse(localStorage.getItem('tmLabRuns'))[0].on") is False   # no Lab button
    lab.page.evaluate("()=>openView('home')")
    lab.page.wait_for_timeout(1500)
    assert bar.is_hidden()                                                 # nothing is under way
    lab.page.evaluate("()=>openView('lab')")
    lab.page.locator('#labHost [data-resin]').first.click()                # Continue
    lab.see('First layers')                                                # the test is where it was
    assert 'Paused' not in lab.text()
    lab.start('base')                                                      # not printed yet: picked again from the path
    printer.card.layer = .4                                                # long enough to reload meanwhile
    lab.print_()
    lab.page.evaluate("()=>openView('home')")
    bar.filter(has_text='the printer uses the test profile').wait_for(timeout=5000)
    assert bar.locator('[data-a=pause]').is_hidden()                       # a running print has no Pause
    lab.page.goto('about:blank')                                           # a reload while it prints:
    lab.page.goto('http://127.0.0.1:%d/' % printer.server_port)            # the page loads the wizard by itself
    bar.filter(has_text='the printer uses the test profile').wait_for(timeout=15000)
    bar.locator('[data-a=back]').click()                                   # opens this resin, not the list
    lab.see('Printing: First layers')
    printer.card.layer = .03
    lab.page.locator('#labHost #main', has_text='Judge: First layers, 35 s').wait_for(timeout=30000)
    lab.page.evaluate("()=>openView('home')")
    bar.filter(has_text='waiting for your answers').wait_for(timeout=5000)  # a new step shows again
    bar.locator('[data-a=back]').click()
    lab.see('Judge: First layers, 35 s')
    assert bar.is_hidden()
    lab.page.reload()                                                      # a reload: the lab opens at the table
    lab.page.wait_for_function('()=>typeof openView==="function"')
    lab.page.evaluate("()=>openView('lab')")
    lab.see('My resin tests')
    lab.page.evaluate("()=>openView('home')")                               # the test still waits for its answers
    bar.filter(has_text='waiting for your answers').wait_for(timeout=5000)
    bar.locator('[data-a=back]').click()                                   # opens its judging screen
    lab.see('Judge: First layers, 35 s')
    assert lab.errors == []


def test_pirmi_sluoksniai_uztenka(lab, printer):
    """Both pads tight: Take keeps that time without printing a shorter one."""
    lab.new('Enough resin')
    lab.strips(base=False)
    lab.start('base')
    lab.print_()
    lab.see('Judge: First layers, 35 s')
    lab.answer(fell='no', six='push', nine='push')
    lab.go('eval')
    lab.see('Shorter: 25 s')
    assert lab.page.locator('#labHost [data-adv="0"]').inner_text() == 'Print at 25 s'
    take = lab.page.locator('#labHost [data-adv="1"]')
    assert take.inner_text() == 'Take 35 s' and 'sec' in take.get_attribute('class')
    take.click()
    assert 'found 35 s' in lab.text()
    lab.start('time')
    lab.print_()
    lab.see('Judge: Exact time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == 35
    assert lab.errors == []


@pytest.mark.parametrize('k, found', [(0, 35), (1, 25)])
def test_pirmi_sluoksniai_silpniau(lab, printer, k, found):
    """After a tight try, the 6 mm pad can say it held, but weaker: the user takes that time or this one."""
    lab.new('Softer resin')
    lab.strips(base=False)
    lab.start('base')
    lab.print_()
    lab.see('Judge: First layers, 35 s')
    lab.answer(fell='no')
    assert lab.page.locator('#labHost [data-q=six][data-v=soft]').count() == 0          # nothing to compare with yet
    lab.answer(six='push', nine='push')
    lab.go('eval')
    lab.adv()                                                              # Print at 25 s
    lab.print_()
    lab.see('Judge: First layers, 25 s')
    lab.answer(fell='no')
    assert 'less than at 35 s' in lab.page.locator('#labHost [data-q=six][data-v=soft]').inner_text()
    lab.answer(six='soft', nine='push')
    lab.go('eval')
    lab.see('Which time do you take?')
    assert 'weaker than 35 s' in lab.text() and 'with the time you choose' in lab.text()
    assert [lab.page.locator('#labHost [data-adv="%d"]' % n).inner_text() for n in (0, 1)] == ['Take 35 s, holds tighter', 'Take 25 s, good enough']
    lab.page.locator('#labHost [data-adv="%d"]' % k).click()
    assert 'found %d s' % found in lab.text()
    j = lab.page.evaluate("()=>JSON.parse(new TextDecoder().decode(labUi.test.contents().list.find(x=>x[0]==='tests.json')[1]))")
    assert [t['result'] for t in j['tests'] if t['test'] == 'base'] == ['held tight', 'held, but weaker than before']
    lab.start('time')
    lab.print_()
    lab.see('Judge: Exact time')
    assert printer.card.p['profiles']['tinymakerlab']['baseExposure'] == found
    assert lab.errors == []


def test_pauze_is_testu_saraso(lab, printer):
    """Pause test on the test path: the table says Paused, no Lab button; Continue clears it."""
    lab.new('Pause resin')
    lab.strips(base=False)
    lab.go('pause')
    lab.page.locator('#labHost tr', has_text='Pause resin').filter(has_text='Paused').wait_for(timeout=5000)
    assert lab.page.evaluate("()=>JSON.parse(localStorage.getItem('tmLabRuns'))[0].on") is False
    lab.page.locator('#labHost [data-resin]').first.click()
    lab.see('Pause resin')
    assert lab.page.evaluate("()=>JSON.parse(localStorage.getItem('tmLabRuns'))[0].on") is True
    assert lab.errors == []


def test_pauze_testo_ekranuose(lab, printer):
    """Pause test on the print and judging screens; the note typed on the judging screen stays."""
    lab.new('Screen resin')
    lab.strips(base=False)
    lab.start('base')
    lab.go('pause')                                                        # the print screen
    lab.page.locator('#labHost tr', has_text='Screen resin').filter(has_text='Paused').wait_for(timeout=5000)
    lab.page.locator('#labHost [data-resin]').first.click()
    lab.start('base')
    lab.print_()
    lab.see('Judge: First layers, 35 s')
    lab.page.locator('#labHost #nt').fill('half lifted')
    lab.go('pause')                                                        # the judging screen
    lab.page.locator('#labHost tr', has_text='Screen resin').filter(has_text='Paused').wait_for(timeout=5000)
    lab.page.locator('#labHost [data-resin]').first.click()
    lab.see('Judge: First layers, 35 s')
    assert lab.page.locator('#labHost #nt').input_value() == 'half lifted'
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
    """Town weighed, the grey print sent by itself and printed with every grey pixel, the plate weighed: all of it in the profile."""
    lab.new('Weighed', 'tough')
    lab.settle_time()
    lab.start('town')
    lab.weigh(now='50')
    assert 'An empty vat weighs 56.56 g' in lab.text()
    lab.weigh(now='74,4', dens='1.10')
    assert 'In the vat: 16.2 ml' in lab.text()
    lab.print_()
    lab.see('Judge: AmeraLabs Town')
    assert [x['form'] for x in printer.card.log if x['path'] == '/api/vat/weight'] == [{'grams': '74.4'}]
    lab.page.wait_for_timeout(2500)                                  # the count is read before the user's resin goes back
    assert printer.card.p['selected'] == 'fast' and printer.card.p['raw'] == -1
    lab.weigh(a='75')
    assert 'cannot weigh more than before' in lab.text()
    lab.weigh(a='60')
    assert 'Too far apart' in lab.text()
    lab.weigh(a='71.7')
    assert 'Used 2.7 g = 2.45 ml. The printer counted 1.43 ml.' in lab.text()
    lab.answer(stick='yes', thin='ok', win='open')
    assert lab.page.locator('#labHost [data-w=a]').input_value() == '71.7'
    lab.go('eval')
    lab.adv()

    lab.start('det')
    assert lab.page.locator('#labHost [data-w=now]').input_value() == '71.7'    # nothing printed since Town
    lab.print_()
    lab.see('Judge: Detail plate')
    assert printer.card.p['profiles']['tinymakerlab']['greyThreshold'] == 144
    lab.page.wait_for_timeout(2500)
    lab.weigh(a='67.7')
    lab.answer(gap='0.3', beam='0.7')
    lab.go('eval')
    lab.start('grey')
    assert lab.page.locator('#labHost [data-w]').count() == 0 and 'TMLab-grey-edges' not in printer.card.models()
    lab.print_()                                                     # sends the model, then prints
    lab.see('Judge: Grey edges')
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
        lab.see('Judge: Wait before light, %d s' % secs)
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
    lab.see('Judge: Exact time')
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
    box = lambda k: lab.page.locator('#labHost [data-sel=%s]' % k)
    assert not lab.page.locator('#labHost .step svg').count()          # every test shows its model, no flat drawing
    assert '1 of 3 figures' in lab.page.locator('#labHost .step[data-test=mini]').inner_text()
    assert [x.get_attribute('data-test') for x in lab.page.locator('#labHost .step').all()][-2:] == ['grey', 'mini']
    assert box('mini').is_checked() and box('grey').is_checked()
    box('mini').uncheck()
    assert not box('grey').is_checked()
    box('mini').check()
    assert box('grey').is_checked()
    box('grey').uncheck()
    assert box('mini').is_checked()


def test_vadovas_ir_klaustukai(lab):
    """Every test has its section; the ? opens it, and from there the guide opens at the same place."""
    assert 'First time here?' in lab.text()
    lab.go('guide')
    guide = lab.page.locator('#labHost #gd')
    assert 'How to test a resin' in guide.inner_text() and guide.locator('section').count() == 18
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
        steps = lab.page.locator('#labHost .step')
        x = set()
        for i in range(steps.count()):
            s = steps.nth(i)
            x.add(round(s.locator('.q i').bounding_box()['x']))
            s.locator('[data-help]').click()
            dlg = lab.page.locator('#labHost dialog[open]')
            assert dlg.locator('.h').inner_text() == s.locator('b').first.inner_text() and not re.search('undefined|NaN', dlg.inner_text())
            lab.go('close')
        assert len(x) == 1                                           # one column
        lab.go('home')
    lab.page.locator('#labHost [data-resin]').first.click()
    lab.page.locator('#labHost [data-help=det]').click()
    lab.page.locator('#labHost dialog [data-go=guide]').click()
    assert abs(guide.locator('#g-det').bounding_box()['y']) < 60
    lab.go('guideoff')
    assert lab.page.locator('#labHost .step').count() > 5


def test_etikete_be_pilku(lab, printer):
    """The label forbids grey pixels: no print, threshold 255. No weighing: the profile keeps its neutral numbers."""
    lab.new('No grey', 'flex')
    lab.settle_time()
    lab.page.evaluate("()=>{const{S}=labUi.test.state();S.res.town={st:'done',t:7.8,base:35,model:'',a:{},ph:[],note:''};labUi.test.draw()}")
    lab.page.locator('#labHost [data-sel=grey]').check()             # rubber has no figure, so grey is the user's choice
    lab.start('grey')
    lab.page.locator('#labHost #ng').check()
    lab.go('nogrey')
    assert 'No grey pixels' in lab.text() and not [x for x in printer.card.log if x['path'] in ('/upload', '/api/print/start')]
    lab.start('pull')                                                # rubber has no detail plate: Stretching is weighed instead
    assert 'Two prints of different size' in lab.text() and 'the Town' in lab.text()
    lab.go('path')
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
    cur = lab.page.locator('#labHost .step.cur').inner_text()
    assert ('Exact time' if cubes else 'First layers') in cur
    lab.start('time' if cubes else 'base')
    assert lab.page.locator('#labHost [data-go=ask]').is_enabled()
