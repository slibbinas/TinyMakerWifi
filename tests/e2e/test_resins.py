"""The Resins page and the short resin window on the dashboard: one row per resin from five
sources, its filters, the page of one resin, editing, copies, locked factory profiles.
The library, the queue and the community server answer with fixed data (marker `tinklas`)."""
import re

import pytest
from test_spausdinimas import start

LIB = 'https://slibbinas.github.io/TinyMakerWifi/resin/**'
COMM = 'https://community.tinymakerwifi.com/**'
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'}
PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'
                    '1f15c4890000000d49444154789c6360f8cfc0000003010100c9fe92ef0000000049454e44ae426082')

# The library: two resins, one of them in two layer heights. "anycubic-ww-clear"
# is a profile the demo printer already has, so it shows "Installed".
MANIFEST = {'profiles': [
    {'name': 'anycubic-ww-clear', 'display': 'Anycubic WW Clear', 'file': 'anycubic-ww-clear.json', 'layerHeight': 0.1,
     'testedBy': 'TinyMakerWiFi', 'testedOn': '2026-08'},
    {'name': 'sunlu-tough', 'display': 'Sunlu Toughness', 'file': 'sunlu-tough.json', 'layerHeight': 0.05,
     'testedBy': 'TinyMakerWiFi', 'testedOn': '2026-10'},
    {'name': 'sunlu-tough-010', 'display': 'Sunlu Toughness', 'file': 'sunlu-tough-010.json', 'layerHeight': 0.1,
     'testedBy': 'TinyMakerWiFi', 'testedOn': '2026-11'}]}
LIB_TIMES = {'anycubic-ww-clear': 9.5, 'sunlu-tough': 12.4, 'sunlu-tough-010': 13.2}


def vals(lh, t):
    return dict(layer_height=lh, base_exposure=25, regular_exposure=t, base_layers=3, transition_layers=2,
                slow_lift_distance=2, fast_lift_distance=2, slow_lift_feedrate=30, fast_lift_feedrate=45,
                drop_back_feedrate=40)


def share(n, display, lh, t, nick='', up=0, down=0, verified=False, day=10):
    d = '2026-12-%02d' % day
    return dict(id='p%010d' % n, nick=nick, display=display, vals=vals(lh, t), notes='', model=None, photos=1,
                verified=verified, created=d, published=d, installs=0, up=up, down=down)


# Shared by others: 6 profiles of Sunlu Toughness (beside the library's 2), one
# verified Elegoo, and 10 more resins with one profile each = 13 resins in all.
SHARES = ([share(i, 'Sunlu Toughness', 0.05, 11 + i, nick='printnerd' if i % 2 else '', up=i) for i in range(1, 7)]
          + [share(7, 'Elegoo Standard 2.0', 0.05, 8.5, nick='mk3d', verified=True, day=20)]
          + [share(10 + i, 'Resin %02d' % i, 0.1, 10, nick='a%d' % i, day=1) for i in range(10)])
def lib_route(r):
    name = r.request.url.split('?')[0].split('/')[-1]
    if name == 'manifest.json':
        return r.fulfill(json=MANIFEST, headers=CORS)
    key = name[:-5]
    if key in LIB_TIMES:
        lh = next(e['layerHeight'] for e in MANIFEST['profiles'] if e['name'] == key)
        return r.fulfill(json=dict(vals(lh, LIB_TIMES[key]), name=key, tested_by='TinyMakerWiFi'), headers=CORS)
    r.continue_()


def comm_route(r):
    u = r.request.url.split('?')[0]
    if r.request.method == 'OPTIONS':
        return r.fulfill(status=204, headers=CORS)
    if u.endswith('/v1/profiles'):
        return r.fulfill(json={'ok': True, 'profiles': SHARES}, headers=CORS)
    if u.endswith('/v1/mine'):
        return r.fulfill(json={'ok': True, 'shares': [], 'acts': []}, headers=CORS)
    if '/v1/photo/' in u:
        return r.fulfill(body=PNG, headers=dict(CORS, **{'Content-Type': 'image/png'}))
    r.fulfill(status=404, json={'ok': False, 'error': 'Not found'}, headers=CORS)


QUEUE = {'v': 1, 'resins': [
    {'slug': 'resione-g217-clear', 'name': 'Resione G217', 'type': 'tough', 'wash': 'ipa', 'state': 'testing', 'by': 'admin'},
    {'slug': 'resione-f69-black', 'name': 'Resione F69', 'type': 'flex', 'wash': 'ipa', 'state': 'queued', 'by': 'admin'}]}


def net_route(r):
    if r.request.url.split('?')[0].endswith('/queue.json'):
        return r.fulfill(json=QUEUE, headers=CORS)
    lib_route(r)


def off(r):
    r.abort()


ONLINE = [pytest.mark.tinklas(LIB, net_route), pytest.mark.tinklas(COMM, comm_route)]
# 2 factory rows, 1 own, Sunlu, Elegoo, 10 shared by one owner each, 2 waiting for a test
N_ALL = 2 + 1 + 1 + 1 + 10 + 2


def online(f):
    for m in ONLINE:
        f = m(f)
    return f


def go(p):
    p.click('#resinsViewButton')
    p.until("resinLibState===''&&commState===''&&resinQueue.length===2&&Object.keys(rzLib).length===3")
    p.wait(1200)


def names(p, root='#rzBody'):
    return p.js("[...document.querySelectorAll('%s .rzR .n')].map(e=>e.firstChild.textContent.trim())" % root)


def row(p, name, root='#rzBody'):
    return p.js("(r=>r&&r.innerText.replace(/\\s+/g,' '))([...document.querySelectorAll('%s .rzR')].find(e=>e.querySelector('.n').firstChild.textContent.trim()===%r))" % (root, name))


def press(p, act):
    p.click('[data-a="%s"]:visible' % act)
    p.wait(500)


def profiles(p):
    return {x['name']: x for x in p.js("fetch('/api/resin-profile').then(r=>r.json())")['profiles']}


def fits(p, sel='#resinsView'):
    assert p.js("[...document.querySelectorAll('%s *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className)" % sel) == []


@online
@pytest.mark.stendas('fixed data')
def test_sarasas(namai):
    """„Resins“ atidaro vieną sąrašą: derva viename įraše su viena būsena; pirma vonelės derva; filtrai su skaičiais; „Show more“."""
    p = namai
    go(p)
    assert p.visible('#resinsView') and not p.visible('#homeView')
    n = names(p)
    assert n[0] == 'Fast' and len(n) == 12 and len(set(n)) == 12
    assert 'In the vat' in row(p, 'Fast') and 'Factory, locked' in row(p, 'Fast')
    assert 'tested by TinyMakerWiFi' in row(p, 'Sunlu Toughness') and '12.4-13.2 s' in row(p, 'Sunlu Toughness')
    assert row(p, 'Sunlu Toughness').endswith('Install')
    chips = p.js("[...document.querySelectorAll('.rzF button')].map(b=>b.textContent)")
    assert chips[0] == 'All (%d)' % N_ALL and 'Needs a test (2)' in chips and 'On the printer (3)' in chips
    p.shot('Sąrašas', ('#resinsView',))
    press(p, 'more')
    assert len(names(p)) == N_ALL
    press(p, 'f:none')
    assert names(p) == ['Resione F69', 'Resione G217']
    assert 'first to test it' in row(p, 'Resione F69') and row(p, 'Resione F69').endswith('Test it')
    fits(p)


@online
@pytest.mark.stendas('fixed data')
def test_paieska(namai):
    """Paieška atpažįsta dalį pavadinimo („resione 217“), rašant raidės nesusimaišo ir laukas lieka aktyvus."""
    p = namai
    go(p)
    p.click('#rzQ')
    p.page.keyboard.type('resione 217', delay=60)
    p.wait(1300)
    assert p.js("rzQ.value") == 'resione 217' and p.js("document.activeElement.id") == 'rzQ'
    assert names(p) == ['Resione G217']


@online
@pytest.mark.stendas('writes to the printer')
def test_idiegti_ir_naudoti(namai):
    """„Install“: klausia sluoksnio aukščio, įrašo profilį, paklausia, ar derva vonelėje; „Yes“ ją parenka, ir ji yra pulto dervų lange."""
    p = namai
    go(p)
    press(p, 'pick:sunlu toughness')
    assert '0.05 mm' in p.text('rzModal') and '0.10 mm' in p.text('rzModal')
    p.shot('Kuris aukštis', ('#rzModal .modalCard',))
    press(p, 'inst:sunlu-tough')
    p.page.wait_for_selector('#confirmModal:not(.hidden)')
    assert 'in the vat now' in p.text('confirmText')
    p.page.get_by_text('Yes, print with it', exact=True).click()
    p.until("resinSel==='sunlu-tough'")
    p.wait(600)
    assert 'In the vat' in row(p, 'Sunlu Toughness')
    assert profiles(p)['sunlu-tough']['testedBy'] == 'TinyMakerWiFi'
    p.click('#homeViewButton')
    assert p.text('homeResinName').startswith('Sunlu Toughness')
    p.click('#homeResinButton')
    assert 'Sunlu Toughness' in names(p, '#resinModalList')
    assert 'Resione G217' not in names(p, '#resinModalList')
    p.shot('Pulto dervų langas', ('#resinModal .modalCard',))


@online
@pytest.mark.stendas('writes to the printer')
def test_gamyklinis_uzrakintas_kopija(namai):
    """Gamyklinis profilis: nėra „Edit“ ir šalinimo, laukai tik skaitymui, printeris rašyti atsisako; „Copy“ padaro savą kopiją su redagavimu; užimto vardo neleidžia."""
    p = namai
    go(p)
    press(p, 'open:~fast')
    t = p.text('rzBody')
    assert 'Edit' not in t and 'Copy' in t and '✕' not in t
    press(p, 'view:fast')
    assert p.js("[...document.querySelectorAll('.rzE input')].every(i=>i.disabled)")
    assert p.js("fetch('/api/resin-profile/save',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'name=fast&mode=edit&base_exposure=9'}).then(r=>r.status)") == 409
    p.errors[:] = [e for e in p.errors if '409' not in str(e)]
    press(p, 'copy:fast')
    p.page.fill('#rzCp', 'Anycubic WW Clear')
    press(p, 'cpgo:fast')
    assert 'taken' in p.text('rzCpE')
    p.page.fill('#rzCp', 'My resin')
    press(p, 'cpgo:fast')
    p.until("!!resinById('my-resin')")
    p.wait(500)
    assert p.visible('#rzForm') and p.js("rzName.value") == 'My resin'
    p.shot('Kopija redaguojama', ('#resinsView',))
    p.page.fill('#rzForm [data-k=regular_exposure]', '9.5')
    press(p, 'save:my-resin')
    p.until("resinById('my-resin').regularExposure===9.5")
    p.wait(500)
    press(p, 'edit:my-resin')
    p.page.click('.rzD summary')
    p.page.fill('#rzName', 'Mano derva')
    press(p, 'save:my-resin')
    p.until("!!resinById('mano-derva')")
    p.wait(500)
    assert p.js("document.querySelector('#rzBody h2').firstChild.textContent") == 'Mano derva'
    a = profiles(p)
    a['my-resin'] = a['mano-derva']
    assert a['fast']['regularExposure'] == 8.0 and a['my-resin']['baseExposure'] == 18


@online
@pytest.mark.stendas('writes to the printer')
def test_redaguoti_atstatyti_pasalinti(namai):
    """Pakeistas išbandytas profilis rašo „changed by you“ ir turi „Restore“; bloga reikšmė neįrašoma; vonelės dervos pašalinti neleidžia, kitą pašalina su patvirtinimu."""
    p = namai
    go(p)
    press(p, 'open:anycubic ww clear')
    press(p, 'edit:anycubic-ww-clear')
    p.page.fill('#rzForm [data-k=regular_exposure]', '99')
    press(p, 'save:anycubic-ww-clear')
    assert profiles(p)['anycubic-ww-clear']['regularExposure'] == 11.5
    p.page.fill('#rzForm [data-k=regular_exposure]', '12')
    press(p, 'save:anycubic-ww-clear')
    p.until("resinById('anycubic-ww-clear').regularExposure===12")
    p.wait(500)
    assert 'changed by you' in p.text('rzBody')
    press(p, 'restore:anycubic-ww-clear')
    p.page.locator('#confirmButtons').get_by_text('Restore', exact=True).click()
    p.until("resinById('anycubic-ww-clear').regularExposure===%s" % LIB_TIMES['anycubic-ww-clear'])
    p.wait(500)
    assert 'changed by you' not in p.text('rzBody')
    press(p, 'del:anycubic-ww-clear')
    p.page.locator('#confirmButtons').get_by_text('Remove', exact=True).click()
    p.until("!resinById('anycubic-ww-clear')")
    p.wait(500)
    # still a resin of the library: its page stays and offers it again
    assert 'Tested by TinyMakerWiFi' in p.text('rzBody')


@online
@pytest.mark.stendas('fixed data')
def test_dervos_puslapis_ir_kiti(namai):
    """Dervos puslapis: išbandyti ir kitų savininkų profiliai su autoriumi ir balsais, 4 eilutės ir „Show more“; kelias grąžina į sąrašą."""
    p = namai
    go(p)
    press(p, 'open:sunlu toughness')
    t = p.text('rzBody')
    assert 'Tested by TinyMakerWiFi' in t and 'From other owners' in t and re.search(r'by\s+printnerd', t)
    assert p.js("document.querySelectorAll('#rzBody [data-a^=\"cin:\"]').length") == 4
    p.shot('Dervos puslapis', ('#resinsView',))
    press(p, 'more')
    assert p.js("document.querySelectorAll('#rzBody [data-a^=\"cin:\"]').length") == 6
    fits(p)
    press(p, 'list')
    assert p.visible('#rzQ')


@online
@pytest.mark.tinklas('**/lab-version.txt', lambda r: r.fulfill(status=200, body=''))
@pytest.mark.stendas('fixed data')
def test_naujas_testas_panasus_vardas(namai):
    """„Test a new resin“: parašius „217“ pasiūlo „Resione G217“; be Resin lab modulio siūlo jį įdiegti."""
    p = namai
    go(p)
    press(p, 'new')
    p.page.fill('#rzNew', '217')
    p.wait(300)
    assert 'Resione G217' in p.text('rzSame')
    p.shot('Panašus vardas', ('#rzModal .modalCard',))
    p.page.fill('#rzNew', 'Visai nauja')
    p.wait(200)
    assert p.text('rzSame') == ''
    press(p, 'newgo')
    assert 'Testing needs Resin lab' in p.text('rzModal')


@pytest.mark.tinklas(LIB, off)
@pytest.mark.tinklas(COMM, off)
@pytest.mark.stendas('fixed data')
def test_be_interneto(namai):
    """Be interneto: rodomos tik printerio dervos ir viena paaiškinanti eilutė."""
    p = namai
    p.click('#resinsViewButton')
    p.until("resinLibState==='fail'&&commState==='fail'")
    p.wait(500)
    assert names(p) == ['Fast', 'Anycubic WW Clear', 'Slow']
    assert 'no internet' in p.text('rzBody')
    p.shot('Be interneto', ('#resinsView',))
    p.errors.clear()                                        # the aborted requests themselves


@online
@pytest.mark.stendas('demo state')
def test_spausdinant(namai):
    """Spausdinant viską galima žiūrėti, o keičiantys mygtukai išjungti ir parašyta kodėl."""
    p = namai
    start(p)
    p.click('#resinsViewButton')
    p.until("commState===''&&resinLibState===''")
    p.wait(1200)
    assert 'The printer is printing' in p.text('rzBody')
    assert p.js("[...document.querySelectorAll('#rzBody [data-a^=\"pick:\"],#rzBody [data-a^=\"test:\"]')].every(b=>b.disabled)")
    press(p, 'open:sunlu toughness')
    assert p.js("[...document.querySelectorAll('#rzBody [data-a^=\"inst:\"]')].every(b=>b.disabled)")


@online
@pytest.mark.stendas('fixed data')
def test_telefone(namai_tel):
    """Telefone: sąrašas ir dervos puslapis telpa į plotį, mygtukai ne žemesni kaip 36 px."""
    p = namai_tel
    p.click('#resinsViewButton')
    p.until("resinLibState===''&&commState===''&&resinQueue.length===2")
    p.wait(1300)
    fits(p)
    assert p.js("Math.min(...[...document.querySelectorAll('#rzBody .b,.rzF button')].map(b=>b.offsetHeight))") >= 36
    p.shot('Sąrašas telefone', ('#resinsView',))
    p.click('[data-a="open:sunlu toughness"] >> nth=0')
    p.wait(600)
    fits(p)
    p.shot('Derva telefone', ('#resinsView',))


@online
@pytest.mark.stendas('writes to the printer')
def test_kito_savininko_profilis(namai):
    """Kito savininko profilis: įdiegiamas, rašoma „from <autorius>“ ir „Did it print well?“, eilutė tampa „Installed“; kitas to paties aukščio klausia „Replace it“ ir pakeičia, ne dubliuoja."""
    p = namai
    go(p)
    press(p, 'open:sunlu toughness')
    press(p, 'cin:p0000000005')
    p.page.wait_for_selector('#confirmModal:not(.hidden)')
    p.page.locator('#confirmButtons').get_by_text('Not yet', exact=True).click()
    p.wait(900)
    mine = [x for x in profiles(p).values() if not x['builtin'] and x['display'] == 'Sunlu Toughness']
    assert len(mine) == 1 and mine[0]['regularExposure'] == 16
    t = p.text('rzBody')
    assert 'from printnerd' in t and 'Did it print well?' in t and 'Installed' in t
    press(p, 'cin:p0000000003')
    p.page.locator('#confirmButtons').get_by_text('Replace it', exact=True).click()
    p.page.get_by_text('Is this resin in the vat now?').wait_for()
    p.page.locator('#confirmButtons').get_by_text('Not yet', exact=True).click()
    p.wait(900)
    mine = [x for x in profiles(p).values() if not x['builtin'] and x['display'] == 'Sunlu Toughness']
    assert len(mine) == 1 and mine[0]['regularExposure'] == 14
    p.shot('Įdiegtas kito savininko', ('#resinsView',))
    n = mine[0]['name']
    press(p, 'edit:' + n)                                            # another name: still from the same owner
    p.page.click('.rzD summary')
    p.page.fill('#rzName', 'Mano sunlu')
    press(p, 'save:' + n)
    p.until("!!resinById('mano-sunlu')&&!resinById('%s')" % n)
    assert p.js("(commInstalledFrom('mano-sunlu')||{}).id") == 'p0000000003'


@online
@pytest.mark.stendas('writes to the printer')
def test_savas_vardu_fast(namai):
    """Savo derva vardu „Fast“ nesusilieja su gamykline: abi sąraše, gamyklinė lieka užrakinta."""
    p = namai
    go(p)
    press(p, 'open:~fast')
    press(p, 'copy:fast')
    p.page.fill('#rzCp', 'Fast one')
    press(p, 'cpgo:fast')
    p.until("!!resinById('fast-one')")
    p.wait(500)
    p.page.click('.rzD summary')
    p.page.fill('#rzName', 'Fast')
    press(p, 'save:fast-one')
    p.until("resinRows.filter(r=>r.display==='Fast').length===1")
    p.wait(500)
    press(p, 'list')
    assert names(p).count('Fast') == 2
    press(p, 'open:~fast')
    assert 'Factory, locked' in p.text('rzBody') and p.js("document.querySelectorAll('#rzBody [data-a^=\"edit:\"]').length") == 0
