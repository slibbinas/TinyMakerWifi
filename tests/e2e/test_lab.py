"""TinyMakerLab (web/lab/): the whole wizard on a fake printer (scripts/dev/mock_printer.py),
from an empty table to the package, and everything that must not happen on a real one."""
import io
import json
import re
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
    return out


@pytest.fixture
def printer(tmp_path, pages):
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=30, pages=[pages, GHP])
    png = io.BytesIO()
    Image.new('L', (320, 240)).save(png, 'PNG')
    for name in ('TMLab-cube', 'TMLab-town', 'TMLab-fine-cube', 'TMLab-detail', 'TMLab-bending', 'TMLab-clip', 'TMLab-walls', 'TMLab-stretch',
                 'TMLab-plates', 'TMLab-tower', 'my-own-model'):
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

    def new(self, name='Test resin', kind='clear', ww=True):
        self.go('fresh')
        self.page.locator('#labHost #nm').fill(name)
        self.page.locator('#labHost [data-type=%s]' % kind).click()
        if ww:
            self.page.locator('#labHost #ww').check()
        self.go('begin')

    def start(self, test):
        self.page.locator('#labHost [data-open=%s]' % test).click()

    def print_(self):
        self.go('ask')
        self.yes()

    def strips(self, bar='6'):
        self.start('strip')
        self.go('ask')
        self.yes()
        self.see('8 bars: 5.6-22.4s')
        self.go('stripdone')
        self.answer(bar=bar)
        self.go('eval')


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
    lab.new()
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
    for test, kv, wait in (('fine', dict(crack='none'), 0), ('bend', dict(mm='1.0', deg='90'), 1), ('plates', dict(m='5'), 0)):
        lab.start(test)
        lab.print_()
        if wait:
            lab.see('It can be judged in a day')
            lab.go('wait')
            lab.page.locator('#labHost [data-eval=%s]' % test).click()
        lab.see('Judge: ')
        lab.answer(**kv)
        lab.go('eval')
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
    lab.print_()
    lab.see('Judge: Complex figure')
    lab.page.locator('#labHost #ph').set_input_files(photo(tmp_path / 'b.jpg'))
    lab.page.wait_for_selector('#labHost .ph img[src^="blob:"]')
    lab.answer(ok='yes')
    lab.go('eval')
    lab.go('done')
    lab.see('The resin works')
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
    assert [t['test'] for t in j['tests']] == ['strip'] + ['time'] * 4 + ['town', 'fine', 'bend', 'plates', 'tall', 'mini']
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
    lab.settled()
    lab.open()                                                       # the same browser, reloaded
    lab.page.locator('#labHost [data-resin]').click()
    assert 'Shorter: 9.8 s' in lab.text()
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
               slowLiftDistance=3, greyThreshold=90, preExposureWait=1.5, calFactor=1.07)
    printer.card.p['profiles']['resione-m70-high-precision'] = dict(old)
    lab.go('pick')
    lab.page.wait_for_selector('#labHost [data-prof]')
    assert lab.page.locator('#labHost [data-prof]').count() == 2
    lab.page.locator('#labHost [data-prof]', has_text='M70').click()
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
    lab.go('save')
    lab.go('pset')
    lab.page.locator('#labHost dialog', has_text='replace its time').wait_for()
    lab.yes()
    lab.page.locator('#labHost dialog', has_text='Saved: 0.05 mm and 0.10 mm.').wait_for()
    lab.go('close')
    assert printer.card.p['profiles']['resione-m70-high-precision'] == dict(old, regularExposure=7.1)
    assert printer.card.p['profiles']['resione-m70-high-precision-010'] == dict(old, regularExposure=9.6, layerHeight=.1, baseLayers=2)
    lab.settled()
    lab.open()                                                       # and all of it survives a reload
    lab.go('pick')
    lab.page.locator('#labHost [data-prof]', has_text='Already in your list').click()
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
    assert got == {'start': 11.9, 'clog': [[9.8, 0, False]], 'open': [[9.8, 0, True]], 'bow': [[7.7, 0, False]],
                   'found': [[9.8, 0, True], [7.7, 0, False]], 'both': [[8, 0, False]], 'stick': [[9.8, 40, False]], 'stickMax': [[9.8, 60, False]],
                   'broken': [[8.8, 0, False]], 'win': [[7.7, 0, True], [6.7, 0, False]], 'ok': [[7.7, 0, True]]}


def test_modulis_is_korteles(lab, printer):
    """The module was copied to the card on the first opening and runs from there without gh-pages."""
    assert [f.name for f in (printer.card.root / 'lib').iterdir()][0].startswith('lab-')
    printer.RequestHandlerClass.pages = []
    lab.open()
    assert lab.page.evaluate("performance.getEntriesByType('resource').some(r=>/[/]lib[/]lab-/.test(r.name)&&!/ghp/.test(r.name))")


@pytest.mark.parametrize('empty', [False, True])
def test_nepasirasytas_modulis_neveikia(lab, printer, tmp_path, empty):
    """Files on gh-pages that the printer refused never run, with or without a good copy on the card."""
    if empty:
        for f in (printer.card.root / 'lib').iterdir():
            f.unlink()
    (tmp_path / 'bad' / 'lib').mkdir(parents=True)
    (tmp_path / 'bad' / 'lab-version.txt').write_text('9.9.9')
    (tmp_path / 'bad' / 'lib' / 'lab-9.9.9.js').write_text('window.HACK=1;export const mount=()=>({show(){}})')
    printer.RequestHandlerClass.pages = [tmp_path / 'bad']
    if empty:
        lab.page.goto('about:blank')
        lab.page.goto('http://127.0.0.1:%d/#lab' % printer.server_port)
        lab.page.locator('#labMsg', has_text='could not be downloaded').wait_for()
    else:
        lab.open()
    assert lab.page.evaluate('window.HACK') is None


def test_visi_ekranai_telefone(browser, printer):
    """Every screen draws on a phone without sideways scrolling, without long dashes."""
    x = Lab(browser, printer, (390, 844))
    for kind in ('std', 'tough', 'clear', 'flex'):
        x.page.locator('#labHost [data-go=fresh]').click()
        x.page.locator('#labHost #nm').fill('D-' + kind)
        x.page.locator('#labHost [data-type=%s]' % kind).click()
        x.go('begin')
        x.go('home')
    bad = x.page.evaluate("""async () => {const {RECS}=labUi.test.state(),h=document.querySelector('#labHost').shadowRoot,bad=[];
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      for(const r of Object.values(RECS)){const steps=Object.keys(r.sel);
        for(const s of steps)for(const scr of ['print','run','printed','eval','ended','path','done','advice','resin']){
          r.step=s;r.t=7.7;r.found=7.7;r.fig=s==='mini'?'bokstas':null;r.scr=scr;r.cur={t:7.7,base:35,model:s,a:s==='mini'?{fig:'bokstas'}:{stick:'yes'},ph:[],note:''};
          r.prints=[{t:7.7,base:35,model:'cube',a:{stick:'yes',inside:'clog',bottom:'flat'},ph:[],note:''}];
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
@pytest.mark.parametrize('test,name,sup', [('time', 'TMLab-cube', 'regular'), ('det', 'TMLab-detail', 'no')])
def test_pjaustymas(browser, tmp_path, test, name, sup):
    """The wizard hands its model to the dashboard's slicer, the user sends it, the test is ready to print."""
    out = tmp_path / 'ghp'
    subprocess.run([sys.executable, str(REPO / 'scripts' / 'build_lab.py'), '--out', str(out), '--models', str(STLS)], check=True, capture_output=True)
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=5, pages=[out, GHP])
    x = Lab(browser, srv)
    x.new('Sliced', 'std', False)
    x.strips()
    if test != 'time':
        x.page.evaluate("()=>{const{S}=labUi.test.state();S.found=7.7;S.res.time={st:'done',t:7.7,a:{},ph:[]};S.res.town={st:'done',t:7.7,a:{},ph:[]}}")
        x.page.locator('#labHost [data-sel=mini]').click()
    x.start(test)
    assert x.page.locator('#labHost [data-go=ask]').is_disabled()
    x.go('slice')
    x.page.wait_for_selector('#slicerSend:not([disabled])', timeout=180000)
    assert x.page.locator('input[name=slicerSupType]:checked').get_attribute('value') == sup
    x.page.locator('#slicerSend').click()
    x.page.locator('#labBar', has_text=name + ' is on the printer').wait_for(timeout=60000)
    x.page.locator('#labBar button').click()
    x.see(name)
    assert x.page.locator('#labHost [data-go=ask]').is_enabled()
    n = srv.card.models()[name]
    print(name, n, 'layers')
    assert n * .05 == pytest.approx(21.2 if sup == 'regular' else 6.5, abs=.4)
    assert x.errors == []
    x.ctx.close()
    srv.shutdown()
