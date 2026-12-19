"""The doors to TinyMakerLab in the dashboard: the flask in the resin window, the
"Waiting for a test" list and the Lab button, and the card in Settings > Update that installs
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
        with p.expect_response('**/resin/queue.json'):
            p.evaluate('openResinModal(false)')
        p.wait_for_timeout(300)
        return p
    go.card, go.pages = srv.card, pages
    yield go
    for ctx, errors in made:
        assert errors == []
        ctx.close()
    srv.shutdown()


def row(p, name):
    return p.locator('#resinModalList .rbRow', has=p.get_by_text(name, exact=True))


def test_kolbute_tik_prie_savo_dervu(window):
    p = window()
    assert row(p, 'Resione M70 High Precision').locator('.rbLab').get_attribute('title') == 'Test this resin with TinyMakerLab'
    assert row(p, 'TinyMakerLab').locator('.rbLab').count() == 0
    assert p.locator('#resinModalList .rbLab').count() == 2              # none at the built-in one either
    assert p.get_by_text('Waiting for a test').count() == 0             # nothing published: no section, no error
    assert not p.locator('#labViewButton').is_visible()


def test_pradetas_testas_matomas(window):
    p = window(QUEUE, RUNS)
    m70 = row(p, 'Resione M70 High Precision')
    assert 'testing: 2 of 6' in m70.inner_text()
    assert m70.locator('.rbLab.on').get_attribute('title') == 'Continue the test: 2 of 6 done'
    assert 'testing: 1 of 6' in row(p, 'Resione WW123').inner_text()
    assert p.locator('#labViewButton').is_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert p.evaluate("(l=>l.scrollWidth<=l.clientWidth)(document.getElementById('resinModalList'))")


def test_nuotrauka_tik_is_savo_aplanko(window):
    p = window([dict(QUEUE[0], bottle='bottles/ww123.png'), dict(QUEUE[1], bottle='../x.png')])
    assert row(p, 'Resione WW123').locator('.rbBottle').count() == 1
    assert row(p, 'Sunlu 14K Standard').locator('.rbBottle').count() == 0


def test_baigtas_testas_atidaro_rezultata(window):
    p = window(QUEUE, [dict(RUNS[0], done=6, on=False), None])          # a broken entry is skipped
    m70 = row(p, 'Resione M70 High Precision')
    assert m70.locator('.rbLab').get_attribute('title') == 'Open the test result'
    assert m70.locator('.rbLab.on').count() == 0 and 'testing' not in m70.inner_text()
    assert not p.locator('#labViewButton').is_visible()


def test_eile_be_jau_turimu(window):
    p = window(QUEUE + [dict(slug='no-name'), None])     # a broken entry must not break the window
    assert 'TinyMakerWiFi has it' in row(p, 'Resione WW123').inner_text()
    assert 'TinyMakerWiFi has it' not in row(p, 'Sunlu 14K Standard').inner_text()
    assert 'standard · alcohol 95%+' in row(p, 'Sunlu 14K Standard').inner_text()
    assert row(p, 'SUNLU Toughness').count() == 0                       # the printer already has it


@pytest.mark.parametrize('where,want', [('Resione M70 High Precision', {'profile': 'm70'}),
                                        ('Resione WW123', {'slug': 'resione-ww123'}), (None, {'fresh': True})])
def test_kur_veda(window, where, want):
    p = window(QUEUE)
    door = row(p, where).locator('.rbLab') if where else p.locator('#resinAnother')
    assert door.evaluate('b=>{b.click();return labWant;}') == want       # read before the wizard takes it
    assert not p.locator('#resinModal').is_visible()
    assert p.locator('#labView').is_visible()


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


def test_be_modulio_nieko_nematyti(window):
    """No module on the card: no flask, no waiting list, no button. The begun tests are kept for later."""
    for f in (window.card.root / 'lib').iterdir():
        f.unlink()
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE, RUNS)
    assert p.locator('.rbLab').count() == 0
    assert p.get_by_text('Waiting for a test').count() == 0 and 'testing' not in p.locator('#resinModalList').inner_text()
    assert [p.locator(x).is_visible() for x in ('#resinAnother', '#labViewButton', '#labLink')] == [False] * 3
    assert p.evaluate('labRuns().length') == 2
    update(p)
    assert p.locator('#lbmInstalled').inner_text() == 'not on the card'
    assert p.locator('#lbmMsg').inner_text().startswith('Not installed')
    assert not p.locator('#lbmDot').is_visible()                        # nothing to update: no dot
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.locator('#lbmInstallLatest').click()
    p.locator('#lbmMsg', has_text='is up to date').wait_for()
    assert on_card(window.card) == ['lab-0.2.0.js.gz']
    p.evaluate('openResinModal(false)')
    assert row(p, 'Resione M70 High Precision').locator('.rbLab.on').count() == 1
    assert p.locator('#resinAnother').is_visible()


def test_naujesne_ir_senesne_versija(window):
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE)
    assert on_card(window.card) == ['lab-0.1.0.js.gz']                  # nothing installs itself
    update(p)
    assert p.locator('#lbmDot').is_visible() and p.locator('#cfgBtnDot').is_visible()
    assert p.locator('#lbmMsg').inner_text() == 'A newer TinyMakerLab is available.'
    p.locator('#lbmInstallLatest').click()
    p.locator('#lbmMsg', has_text='is up to date').wait_for()
    assert not p.locator('#lbmDot').is_visible()
    p.locator('#lbmVersionSelect').select_option('0.1.0')
    p.locator('#lbmInstallSelected').click()
    p.get_by_text('Install the older TinyMakerLab 0.1.0?').wait_for()
    p.locator('#confirmModal button', has_text='OK').click()
    p.locator('#lbmMsg', has_text='A newer').wait_for()
    assert on_card(window.card) == ['lab-0.1.0.js.gz']


def test_spausdinant_kolbutes_lieka(window):
    """While printing the card cannot be read: the last answer stands, installing is blocked."""
    publish(window.pages, '0.2.0', '0.1.0')
    p = window(QUEUE)
    window.card.layer = 60
    window.card.job = dict(name='x', total=25, at=time.time(), dry=False, config={})
    p.wait_for_function('statusData.busy')
    p.evaluate('openResinModal(false)')
    p.wait_for_function('!labCardKnown')
    assert p.locator('#resinModalList .rbLab').count() > 0
    update(p)
    assert p.locator('#lbmMsg').inner_text() == 'Copying is blocked while the printer is printing.'
    assert p.locator('#lbmInstallLatest').is_disabled() and p.locator('#lbmInstallSelected').is_disabled()
