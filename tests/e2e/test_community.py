"""TinyMaker Community: the list of resins (the tested library and the profiles
other owners shared), its filters, the two rows in the Settings resin window.
The resin library and the community server answer with fixed data (marker
`tinklas`), so the counts below are known exactly."""
import pytest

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
N_RESINS = 13
N_ALL = len(MANIFEST['profiles']) + len(SHARES)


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


def comm_down(r):
    r.abort()


online = [pytest.mark.tinklas(LIB, lib_route), pytest.mark.tinklas(COMM, comm_route)]


def opened(p):
    """Community button, then wait until both lists are in."""
    p.click('#commViewButton')
    p.until("!!document.querySelector('#cvR .cvG')&&commState===''&&Object.keys(commLibVals).length===3")


def groups(p):
    return p.js("[...document.querySelectorAll('#cvR .cvG>button .n')].map(e=>e.firstChild.textContent)")


def seg(p):
    return p.js("[...document.querySelectorAll('#cvS button')].map(b=>b.textContent)")


def row_texts(p):
    return p.js("[...document.querySelectorAll('#cvR .cvIn .cvV .m')].map(e=>e.textContent)")


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_sarasas_ir_skaiciai(namai):
    """Mygtukas „Community“ atidaro atskirą rodinį: viena eilutė vienai dervai, 10 dervų ir „Show 3 more resins“, skaičiai All ir Verified, dervos su oficialiu profiliu žymė."""
    p = namai
    opened(p)
    assert p.visible('#commView') and not p.visible('#homeView')
    assert p.js("document.getElementById('commViewButton').classList.contains('active')")
    assert seg(p) == ['All (%d)' % N_ALL, '✓ Verified (4)']
    g = groups(p)
    assert len(g) == 10 and g[0] == 'Sunlu Toughness'            # most profiles first
    assert len(set(g)) == len(g)
    head = p.js("document.querySelector('#cvR .cvG>button').textContent")
    assert '8 profiles' in head and '12.0-17.0 s per layer' in head and '✓ tested by TinyMakerWiFi' in head
    elegoo = p.js("[...document.querySelectorAll('#cvR .cvG>button')].find(b=>b.textContent.includes('Elegoo')).textContent")
    assert '✓ verified' in elegoo and 'by\u00a0mk3d' in elegoo          # one profile: author in the folded row
    p.click("#cvR > button.cvMore")
    assert len(groups(p)) == N_RESINS
    assert not p.visible('#cvR > button.cvMore')
    p.shot('Community sąrašas', ('#commView',))


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_isskleidus_oficialus_pirmi(namai):
    """Išskleista derva rodo 4 profilius, oficialius ir patvirtintus pirmus, autorių prie kiekvieno („by TinyMakerWiFi“, „by anonymous“), toliau „Show 4 more“."""
    p = namai
    opened(p)
    p.click('#cvR .cvG:first-child > button')
    rows = row_texts(p)
    assert len(rows) == 4
    assert all('by\u00a0TinyMakerWiFi' in r for r in rows[:2]), rows
    assert rows[0].startswith('0.05 mm · 12.4 s') or rows[0].startswith('0.10 mm · 13.2 s'), rows
    assert 'by\u00a0anonymous' in rows[2] and '17.0 s' in rows[2], rows   # then most votes: 6, 5, ...
    assert 'by\u00a0printnerd' in rows[3] and '16.0 s' in rows[3], rows
    assert p.js("document.querySelector('#cvR .cvIn .cvMore').textContent") == 'Show 4 more for Sunlu Toughness'
    p.click('#cvR .cvIn .cvMore')
    rows = row_texts(p)
    assert len(rows) == 8
    # Official rows install from the library, shared ones open their own window.
    # Official profiles have no photo tile, shared ones have their photo.
    tiles = p.js("[...document.querySelectorAll('#cvR .cvIn .cvV')].map(r=>r.querySelectorAll('img,.ph').length)")
    assert tiles[:2] == [0, 0] and set(tiles[2:]) == {1}, tiles
    btns = p.js("[...document.querySelectorAll('#cvR .cvIn .cvV button')].map(b=>b.textContent)")
    assert btns[:2] == ['Install', 'Install'] and set(btns[2:]) == {'View'}
    p.click('#cvR .cvIn .cvV:nth-child(3) button')
    p.page.wait_for_selector('#commModal:not(.hidden)', timeout=5000)
    assert 'Sunlu Toughness' in p.text('commModal')
    p.shot('Išskleista derva', ('#commView',))


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_filtrai(namai):
    """Paieška, „✓ Verified“, sluoksnio storis ir rikiavimas „A to Z“ / „Newest first“ keičia sąrašą; nieko neradus - „Nothing matches“."""
    p = namai
    opened(p)
    p.type_into('#cvQ', 'sunlu')
    assert groups(p) == ['Sunlu Toughness']
    assert seg(p) == ['All (8)', '✓ Verified (2)']
    p.type_into('#cvQ', 'zzz')
    assert 'Nothing matches' in p.text('cvR')
    p.page.fill('#cvQ', '')
    p.page.dispatch_event('#cvQ', 'input')
    p.click("#cvS button[data-v='ok']")
    assert groups(p) == ['Sunlu Toughness', 'Anycubic WW Clear', 'Elegoo Standard 2.0']
    p.click("#cvS button[data-v='all']")
    p.page.select_option('#cvL', '0.1')
    assert 'Elegoo Standard 2.0' not in groups(p)
    assert 'Resin 00' in groups(p)
    p.page.select_option('#cvL', '')
    p.page.select_option('#cvO', 'az')
    g = groups(p)
    assert g == sorted(g, key=str.lower)
    p.page.select_option('#cvO', 'new')
    assert groups(p)[0] == 'Elegoo Standard 2.0'


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_paieska_rasant_viduryje(namai):
    """Paieškos laukas rašant nepersikuria: įrašius „nlu“, Home ir „su“ lauke „sunlu“, laukas tas pats elementas, randama Sunlu."""
    p = namai
    opened(p)
    q = p.page.query_selector('#cvQ')
    p.type_into('#cvQ', 'nlu')
    p.key('Home')
    p.page.keyboard.type('su')
    p.wait(300)
    assert p.page.input_value('#cvQ') == 'sunlu'
    assert p.page.evaluate("e=>e===document.getElementById('cvQ')&&document.activeElement===e", q)
    assert groups(p) == ['Sunlu Toughness']


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_perjungus_lieka_vienas_rodinys(namai):
    """Iš Community į Settings ir atgal: matomas tik vienas rodinys, aktyvus tik jo mygtukas."""
    p = namai
    opened(p)
    for btn, view in (('#configViewButton', 'configView'), ('#commViewButton', 'commView'),
                      ('#statsViewButton', 'statsView'), ('#homeViewButton', 'homeView')):
        p.click(btn)
        p.wait(300)
        shown = p.js("['homeView','configView','statsView','commView','connectView','labView']"
                     ".filter(i=>!document.getElementById(i).classList.contains('hidden'))")
        assert shown == [view], (btn, shown)
        active = p.js("[...document.querySelectorAll('.toolbar button.active')].map(b=>b.id)")
        assert active == [btn[1:]], (btn, active)


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_dervos_lange_dvi_eilutes(namai):
    """Settings → Print → Resin: „✓ Tested by TinyMakerWiFi“ išsiskleidžia vietoje, „From other owners“ atidaro Community rodinį."""
    p = namai
    p.click('#configViewButton')
    p.wait(400)
    p.click("#cfgNav a[data-pane='print']")
    p.wait(400)
    p.click('#cfgResinButton')
    p.until("document.querySelectorAll('#resinModalList .cvLink').length===2&&!/checking/.test(document.getElementById('resinModalList').textContent)")
    links = p.js("[...document.querySelectorAll('#resinModalList .cvLink')].map(b=>b.textContent)")
    assert links[0].startswith('✓ Tested by TinyMakerWiFi2 you do not have yet'), links
    assert links[1].startswith('From other owners%d profiles' % len(SHARES)), links
    before = p.js("document.querySelectorAll('#resinModalList .rbRow').length")
    p.click('#resinModalList .cvLink >> nth=0')
    p.wait(300)
    assert p.js("document.querySelectorAll('#resinModalList .rbRow').length") == before + 2
    p.shot('Dervos langas', ('#resinModal .modalCard',))
    p.click('#resinModalList .cvLink >> nth=1')
    p.wait(500)
    assert not p.visible('#resinModal')
    assert p.visible('#commView')


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_down)
def test_serveris_nepasiekiamas(namai):
    """Community serveris neatsako: rodomas pranešimas, o oficiali biblioteka vis tiek sąraše."""
    p = namai
    p.click('#commViewButton')
    p.until("commState==='fail'&&Object.keys(commLibVals).length===3")
    assert 'Could not reach TinyMaker Community' in p.text('commView')
    assert groups(p) == ['Sunlu Toughness', 'Anycubic WW Clear']
    assert seg(p) == ['All (3)', '✓ Verified (3)']


@pytest.mark.stendas('installs a profile on the printer')
@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_oficialus_idiegiamas(namai):
    """Oficialus profilis įdiegiamas iš sąrašo per bibliotekos kelią; jau esantis rodomas „Installed“."""
    p = namai
    opened(p)
    p.type_into('#cvQ', 'anycubic')
    p.click('#cvR .cvG > button')
    assert p.js("document.querySelector('#cvR .cvIn .cvV button').textContent") == 'Installed'
    p.page.fill('#cvQ', '')
    p.type_into('#cvQ', 'sunlu')
    p.click('#cvR .cvG > button')
    p.click('#cvR .cvIn .cvV button')
    p.until("document.querySelector('#cvR .cvIn .cvV button').textContent==='Installed'")
    # The demo printer keeps what /api/resin-profile/save got: the profile is in its list now.
    assert p.js("resinRows.some(r=>r.name==='sunlu-tough')")


@pytest.mark.tinklas(LIB, lib_route)
@pytest.mark.tinklas(COMM, comm_route)
def test_telefone(namai_tel):
    """Telefono plotyje: Community mygtukas pasiekiamas, eilutės neišlenda už ekrano, „by vardas“ nelūžta į dvi eilutes."""
    p = namai_tel
    opened(p)
    p.click('#cvR .cvG:first-child > button')
    p.click('#cvR .cvIn .cvMore')
    over = p.js("document.documentElement.scrollWidth-innerWidth")
    assert over <= 0, 'the page scrolls sideways by %d px' % over
    wide = p.js("[...document.querySelectorAll('#commView *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className).slice(0,5)")
    assert not wide, wide
    assert all('by\u00a0' in r for r in row_texts(p))
    p.shot('Telefone', ('#commView',))
