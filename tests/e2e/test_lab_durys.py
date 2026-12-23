"""The doors to TinyMakerLab in the dashboard: what the Resins page shows
of the tests and where its buttons lead, and the card in Settings > Update that installs
the module they need. The wizard itself is in test_lab.py."""
import hashlib
import json
import sys
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'scripts' / 'dev'))
import mock_printer   # noqa: E402

pytestmark = pytest.mark.stendas
QUEUE = [dict(slug='resione-ww123', name='Resione WW123', type='standard', wash='water', state='queued', by='admin'),
         dict(slug='sunlu-14k', name='Sunlu 14K Standard', type='standard', wash='alc95', state='queued', by='user'),
         dict(slug='sunlu-toughness', name='SUNLU Toughness', type='tough', wash='ipa', state='testing', by='admin')]
RUNS = [dict(id='a', name='M70', **{'from': 'm70'}, slug='', done=2, total=6, on=True),
        dict(id='b', name='Resione WW123', **{'from': ''}, slug='resione-ww123', done=1, total=6, on=True)]


@pytest.fixture(params=[(390, 844), (1280, 900)], ids=['phone', 'pc'])
def window(request, browser, tmp_path):
    """Opens the resin window; queue None = the file is not published."""
    pages, made = tmp_path / 'pages', []
    (pages / 'resin').mkdir(parents=True)
    (pages / 'resin' / 'manifest.json').write_text('{"profiles":[]}')
    srv = mock_printer.serve(tmp_path / 'card', layer_ms=30, pages=[pages])
    own = {'m70': 'Resione M70 High Precision', 'tough': 'Sunlu Toughness', 'tinymakerlab': 'TinyMakerLab'}
    srv.card.p['profiles'].update({k: dict(mock_printer.FAST, display=v) for k, v in own.items()})

    (srv.card.root / 'lib' / 'lab-0.1.0.js.gz').write_bytes(b'x')

    def go(queue=None, runs=()):
        if queue is not None:
            (pages / 'resin' / 'queue.json').write_text(json.dumps({'v': 1, 'resins': queue}), 'utf-8')
        ctx = browser.new_context(viewport=dict(zip(('width', 'height'), request.param)))
        ctx.add_init_script("localStorage.setItem('tmLabRuns',%s)" % json.dumps(json.dumps(list(runs))))
        p = ctx.new_page()
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        made.append((ctx, errors))
        p.goto('http://127.0.0.1:%d/' % srv.server_port)
        p.wait_for_function('resinRowsLoaded&&labCardKnown')
        p.evaluate("resinsGo('lib')")
        p.wait_for_function("resinLibState!=='load'&&commState!=='load'")
        p.wait_for_timeout(500)
        p.locator('[data-a="exall"]').click()             # the list opens folded
        return p
    go.card, go.pages = srv.card, pages
    yield go
    for ctx, errors in made:
        assert errors == []
        ctx.close()
    srv.shutdown()


def row(p, name):
    return p.locator('#rzBody .rzGr', has=p.locator('.n').filter(has_text=name))


def test_pradetas_testas_matomas(window):
    """A begun test has a filled flask in the list and is in Resin labs, also before the wizard is loaded."""
    p = window(QUEUE, RUNS)
    fl = row(p, 'Resione M70 High Precision').locator('[data-a^="flask:"]')
    assert fl.get_attribute('title') == 'Go on with the test'
    assert row(p, 'Resione WW123').locator('[data-a^="gflask:"]').get_attribute('title') == 'Go on with the test'
    p.locator('[data-a="tab:labs"]').click()
    t = p.locator('#rzBody').inner_text()
    assert p.locator('.rzPl tbody tr').count() == 2 and '2 of 6' in t
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')


def test_baigtas_testas(window):
    """A finished test: the flask is full and leads to the resin's page, with its test result."""
    p = window(QUEUE, [dict(RUNS[0], done=6, on=False, last=5), None])          # a broken entry is skipped
    fl = row(p, 'Resione M70 High Precision').locator('[data-a^="flask:"]')
    assert fl.get_attribute('title') == 'Test result'
    fl.click()
    p.wait_for_timeout(300)
    assert 'tested by you, 6 of 6' in p.locator('#rzBody').inner_text()


def test_eile_be_dublikatu(window):
    """A resin waiting for a test and already on the printer is one row; a broken queue entry does no harm."""
    p = window(QUEUE + [dict(slug='no-name'), None])
    n = [x.lower() for x in p.locator('#rzBody .rzR button.n').evaluate_all('l=>l.map(e=>e.firstChild.textContent.replace(/[›✓]/g,"").trim())')]
    assert n.count('sunlu toughness') == 1 and 'resione ww123' in n and len(n) == len(set(n))
    assert 'tinymakerlab' not in n                                       # the wizard's own profile is not a resin


@pytest.mark.parametrize('where,want', [('Resione M70 High Precision', {'profile': 'm70'}),
                                        ('Resione WW123', {'slug': 'resione-ww123'}), (None, {'fresh': True, 'name': ''})])
def test_kur_veda(window, where, want):
    p = window(QUEUE)
    p.evaluate('window.WANT=null;labUi={show:w=>{window.WANT=w},pull:async()=>{}}')
    if where:
        row(p, where).locator('[data-a*="flask:"]').click()
        p.locator('#confirmModal button', has_text='Start testing').click()
    else:
        p.locator('[data-a="new"]:visible').first.click()
    p.wait_for_function('window.WANT')
    assert p.evaluate('window.WANT') == want
    # by class: with the wizard replaced above the view is empty, so it has no height
    assert p.evaluate("['labView','resinsView','rzBody'].map(i=>document.getElementById(i).classList.contains('hidden'))") == [False, False, True]


def publish(pages, *vers):
    (pages / 'lib').mkdir(exist_ok=True)
    for v in vers:
        (pages / 'lib' / ('lab-%s.js.gz' % v)).write_bytes(v.encode())
        (pages / 'lib' / ('lab-%s.sha256' % v)).write_text('%s  lab-%s.js.gz\n' % (hashlib.sha256(v.encode()).hexdigest(), v))
    (pages / 'lab-versions.txt').write_text('\n'.join(vers) + '\n')
    (pages / 'lab-version.txt').write_text(vers[0] + '\n')


def update(p):
    p.evaluate("closeResinModal();openView('config');setCfgPane('update')")
    p.wait_for_function("document.getElementById('lbmMsg').textContent!=='Checking...'")


def on_card(card):
    return [f.name for f in (card.root / 'lib').iterdir()]


def test_be_modulio(window):
    """No module on the card: no flasks (the tests are kept), Resin labs says what it is and installs it."""
    for f in (window.card.root / 'lib').iterdir():
        f.unlink()
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE, RUNS)
    assert p.locator('#rzBody [data-a*="flask:"]').count() == 0 and p.evaluate('labRuns().length') == 2
    update(p)
    assert p.locator('#lbmInstalled').inner_text() == 'not on the card'
    assert p.locator('#lbmMsg').inner_text().startswith('Not installed')
    assert not p.locator('#lbmDot').is_visible()                        # nothing to update: no dot
    p.evaluate("resinsGo('labs')")
    p.wait_for_timeout(300)
    assert 'It is a module on the SD card' in p.locator('#rzBody').inner_text()
    p.locator('[data-a="labinst"]').click()
    p.locator('.rzPl tbody tr').nth(1).wait_for()
    assert on_card(window.card) == ['lab-0.2.0.js.gz']


def test_naujesne_ir_senesne_versija(window):
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE)
    assert on_card(window.card) == ['lab-0.1.0.js.gz']                  # nothing installs itself
    update(p)
    assert p.locator('#lbmDot').is_visible() and p.locator('#cfgBtnDot').is_visible()
    assert p.locator('#lbmMsg').inner_text() == 'A newer Resin lab is available.'
    p.locator('#lbmInstallLatest').click()
    p.locator('#lbmMsg', has_text='is up to date').wait_for()
    assert not p.locator('#lbmDot').is_visible()
    p.locator('#lbmVersionSelect').select_option('0.1.0')
    p.locator('#lbmInstallSelected').click()
    p.get_by_text('Install the older Resin lab 0.1.0?').wait_for()
    p.locator('#confirmModal button', has_text='OK').click()
    p.locator('#lbmMsg', has_text='A newer').wait_for()
    assert on_card(window.card) == ['lab-0.1.0.js.gz']


def test_spausdinant(window):
    """While printing the card cannot be read: the last answer stands, installing is blocked."""
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE)
    window.card.layer = 60
    window.card.job = dict(name='x', total=25, at=time.time(), dry=False, config={})
    p.wait_for_function('statusData.busy')
    p.evaluate("resinsGo('lib');readLabCard()")
    p.wait_for_function('!labCardKnown')
    assert row(p, 'Resione WW123').locator('[data-a^="gflask:"]').count() == 1       # the last answer about the card stands
    assert row(p, 'Resione WW123').locator('[data-a^="gflask:"]').is_disabled()       # like every other button there
    assert 'The printer is printing' in p.locator('#rzBody').inner_text()
    update(p)
    assert p.locator('#lbmMsg').inner_text() == 'Copying is blocked while the printer is printing.'
    assert p.locator('#lbmInstallLatest').is_disabled() and p.locator('#lbmInstallSelected').is_disabled()
