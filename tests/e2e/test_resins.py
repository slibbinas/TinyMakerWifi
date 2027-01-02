"""The Resins page beside the resin window and Settings of 1.2.4: Resin library (one row per
resin, filters, pages, install, restore, uninstall), Resin labs (one active test, the others
wait or are postponed), the test block above the page and what a test asks before another
print. The wizard is replaced by a small one that only keeps states (LAB).
The library, the queue and the community server answer with fixed data (marker `tinklas`)."""
import re
from datetime import datetime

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


def share(n, display, lh, t, nick='', up=0, day=10):
    d = int(datetime(2026, 12, day, 12).timestamp() * 1000)      # milliseconds, as the server sends it
    return dict(id='p%010d' % n, nick=nick, display=display, vals=vals(lh, t), notes='', model=None, photos=1,
                created=d, published=d, installs=0, up=up)


# Shared by others: 6 profiles of Sunlu Toughness (beside the library's 2), both
# heights and another owner's one of Elegoo, and 20 more resins with one profile each.
SHARES = ([share(i, 'Sunlu Toughness', 0.05, 11 + i, nick='printnerd' if i % 2 else '', up=i) for i in range(1, 7)]
          + [share(7, 'Elegoo Standard 2.0', 0.05, 8.5, nick='mk3d', day=20), share(8, 'Elegoo Standard 2.0', 0.1, 11.5, nick='mk3d', up=3),
             share(9, 'Elegoo Standard 2.0', 0.05, 9, nick='ona')]
          + [share(10 + i, 'Resin %02d' % i, 0.1, 10, nick='a%d' % i, day=1) for i in range(20)])
def lib_route(r):
    name = r.request.url.split('?')[0].split('/')[-1]
    if name == 'manifest.json':
        return r.fulfill(json=MANIFEST, headers=CORS)
    if '/photos/' in r.request.url:
        return r.fulfill(body=PNG, headers=dict(CORS, **{'Content-Type': 'image/png'}))
    key = name[:-5]
    if '/data/' in r.request.url and key in LIB_TIMES:       # the prints on tinymakerwifi.com/resin and how wide each view is
        return r.fulfill(json={'hero': 'photos/a.png', 'heroMm': 34.8, 'tests': [{'step': 'coupon', 'lh': 0.05, 'photo': 'photos/b.png', 'mm': 33.3},
                                                                                 {'step': 'coupon', 'lh': 0.1, 'photo': 'photos/c.png', 'mm': 33}]}, headers=CORS)
    if key in LIB_TIMES:
        lh = next(e['layerHeight'] for e in MANIFEST['profiles'] if e['name'] == key)
        return r.fulfill(json=dict(vals(lh, LIB_TIMES[key]), name=key, tested_by='TinyMakerWiFi', tested_on='2026-11-03'), headers=CORS)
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
    {'slug': 'resione-g217-clear', 'buy': 'https://shop.test/g217', 'name': 'Resione G217', 'type': 'tough', 'wash': 'ipa', 'state': 'testing', 'by': 'admin'},
    {'slug': 'resione-f69-black', 'buy': 'javascript:alert(1)', 'name': 'Resione F69', 'type': 'flex', 'wash': 'ipa', 'state': 'queued', 'by': 'admin'}]}


def net_route(r):
    if r.request.url.split('?')[0].endswith('/queue.json'):
        return r.fulfill(json=QUEUE, headers=CORS)
    lib_route(r)


def off(r):
    r.abort()


ONLINE = [pytest.mark.tinklas(LIB, net_route), pytest.mark.tinklas(COMM, comm_route)]
# 1 own, Sunlu, Elegoo, 20 shared by one owner each, 2 waiting for a test
N_ALL = 1 + 1 + 1 + 20 + 2


def online(f):
    for m in ONLINE:
        f = m(f)
    return f


def go(p, unfolded=True):
    """To Resin library; the list opens folded, most tests read the profiles in it."""
    p.click('#resinsViewButton')
    p.until("resinLibState===''&&commState===''&&resinQueue.length===2&&Object.keys(rzLib).length===3")
    p.wait(1200)
    if unfolded:
        press(p, 'exall')


def names(p, root='#rzBody'):
    return p.js("[...document.querySelectorAll('%s .rzR button.n:not(.rzMo)')].map(e=>e.firstChild.textContent.replace(/[›✓]/g,'').trim())" % root)


def signs(at):
    """Printerio ženkliukai: aukštis arba tuščia, ir ar profilis printeryje (oranžinis)."""
    return at.locator('.rzOnI').evaluate_all("l=>l.map(e=>[e.closest('.rzH')?e.closest('.rzH').textContent:'',e.classList.contains('on')])")


def row(p, name):
    return p.page.locator('#rzBody .rzGr, #rzBody .rzR', has=p.page.locator('.n').filter(has_text=re.compile('^' + re.escape(name)))).first


def acts(p, name):
    return row(p, name).locator('.rzA [data-a]').evaluate_all("l=>l.map(b=>b.dataset.a.split(':')[0])")


def answer(p, label):
    p.page.locator('#confirmModal:not(.hidden) button').get_by_text(label, exact=True).click()
    p.wait(500)


# Tests in three states; what the dashboard asked of the wizard is in LOG.
LAB = """(active)=>{const L=window.LOG=[],R=[
 {id:'t1',name:'Anycubic WW Clear',from:'anycubic-ww-clear',slug:'',done:2,total:12,on:true,ph:'ready',step:'Wait',text:'next: Wait',plan:[['strip','Strips','done'],['base','First layers','done'],['rest','Wait','next'],['town','Town','todo'],['bend','Bending','off']],state:active?'active':'started',last:5},
 {id:'t2',name:'Resione F69',from:'',slug:'resione-f69-black',done:1,total:9,on:true,ph:'ready',step:'Time',text:'next: Time',plan:[['strip','Strips','done'],['time','Time','next'],['pull','Stretching','todo']],state:'started',last:4},
 {id:'t3',name:'Elegoo Standard 2.0',from:'',slug:'',done:3,total:9,on:true,ph:'ready',step:'Time',text:'next: Time',state:'postponed',why:'waiting for a new film',last:3}];
 window.RUNS=R;const f=id=>R.find(r=>r.id===id);
 labUi={runs:()=>R,show:w=>{L.push(['show',w])},pull:async()=>{},renamed:async()=>{},model:n=>n==='Tooth'?{id:'t1',name:'Anycubic WW Clear',step:'rest'}:null,
  activate:async id=>{L.push(['activate',id]);R.forEach(r=>{if(r.state==='active')r.state='started'});if(id)f(id).state='active'},
  postpone:async(id,why)=>{L.push(['postpone',id,why]);Object.assign(f(id),{state:'postponed',why})},
  discard:async id=>{L.push(['discard',id]);R.splice(R.indexOf(f(id)),1)}};
 setLabCard('9.9.9');resinsDraw()}"""


def lab(p, active=True):
    p.page.evaluate(LAB, active)
    p.wait(300)


def press(p, act):
    p.click('[data-a="%s"]:visible' % act)
    p.wait(500)


def profiles(p):
    return {x['name']: x for x in p.js("fetch('/api/resin-profile').then(r=>r.json())")['profiles']}


def unfold(p):
    """Every author of the open resin, with their lines and numbers."""
    if p.page.locator('#rzBody [data-a="au:all"]').count():
        press(p, 'au:all')
    shut = p.page.locator('#rzBody .rzAh[aria-expanded="false"]')
    while shut.count():
        shut.first.click()
        p.wait(150)


def fits(p, sel='#resinsView'):
    assert p.js("[...document.querySelectorAll('%s *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className)" % sel) == []


@online
@pytest.mark.stendas('fixed data')
def test_sarasas(namai):
    """„Resins“: viena derva - viena eilutė, eilė pagal vardą; dervai be profilio - tik kolba; po 20 puslapyje; filtrai; apačioje padėka gamintojams."""
    p = namai
    go(p)
    assert p.visible('#resinsView') and not p.visible('#homeView')
    n = names(p)
    assert len(n) == 20 == len(set(n))
    assert 'tested by TinyMakerWiFi, 2026-' in row(p, 'Anycubic WW Clear').inner_text()
    assert [y for _, y in signs(row(p, 'Anycubic WW Clear'))].count(True) == 1
    assert p.page.locator('#rzBody .pager .meta').inner_text() == '1 / 2'
    assert p.page.locator('.rzFt img').evaluate_all('l=>l.map(i=>i.alt)') == ['Resione', 'SUNLU']
    assert 'with the help of Resione and SUNLU. They' in p.page.locator('.rzFt').inner_text()
    p.shot('Sąrašas', ('#resinsView',))
    press(p, 'pg:1')
    n += names(p)
    assert len(n) == N_ALL and n == sorted(n, key=str.lower)
    assert acts(p, 'Resione G217') == ['gflask'] and acts(p, 'Sunlu Toughness') == ['inst', 'inst']
    press(p, 'f:none')
    assert names(p) == ['Resione F69', 'Resione G217']
    buy = row(p, 'Resione G217').locator('.buy a')           # the shop, only a real address, and why it is there
    assert buy.get_attribute('href') == 'https://shop.test/g217' and buy.get_attribute('target') == '_blank'
    assert row(p, 'Resione F69').locator('.buy').count() == 0 and 'affiliate' in p.text('rzBody')
    press(p, 'f:on')
    assert names(p) == ['Anycubic WW Clear']
    press(p, 'f:us')
    assert names(p) == ['Anycubic WW Clear', 'Sunlu Toughness']
    fits(p)
    r = row(p, 'Sunlu Toughness')                             # the whole block is the way in, its buttons and links are not
    line = r.locator('.rzS .n').first
    line.hover()
    assert r.locator('button.n').first.evaluate("e=>getComputedStyle(e).textDecorationLine") == 'underline'
    r.locator('.rzA').first.dispatch_event('click')
    p.wait(200)
    assert names(p) == ['Anycubic WW Clear', 'Sunlu Toughness']
    line.click()
    p.wait(300)
    assert p.page.locator('#rzBody h2').inner_text().startswith('Sunlu Toughness')
    first = p.page.locator('#rzBody .rzAh').first             # an author folds and unfolds in place
    for want in ('false', 'true'):
        first.click()
        p.wait(200)
        assert first.get_attribute('aria-expanded') == want


@online
@pytest.mark.stendas('fixed data')
def test_suskleistas(namai):
    """Sąrašas suskleistas: derva - viena eilutė su aukščiais ir visų 👍 suma; rodyklė skleidžia tik savo dervą, „Expand all“ - visas, „Most 👍 first“ rikiuoja, paieška rastas išskleidžia."""
    p = namai
    go(p, unfolded=False)
    folds = lambda want: p.page.locator('#rzBody .rzTg[aria-expanded="%s"]' % want).count()
    assert folds('true') == 0 and p.page.locator('#rzBody .rzS').count() == 0
    r = row(p, 'Sunlu Toughness')
    press(p, 'srt')
    assert names(p)[:3] == ['Sunlu Toughness', 'Elegoo Standard 2.0', 'Anycubic WW Clear']      # 21 likes, 3, none: then by name
    assert signs(r) == [['0.05 mm', False], ['0.10 mm', False]] and '👍 21' in r.inner_text()
    assert signs(row(p, 'Anycubic WW Clear')) == [['0.10 mm', True]]
    r.locator('.rzH').first.click()                         # what the sign means, and nothing is opened
    assert p.text('statusMsg') == '0.05 mm: not on the printer yet. Install puts it there.' and r.count() == 1
    p.shot('Suskleistas', ('#resinsView',))
    fits(p)
    r.locator('.rzTg').click()                                # the sign unfolds, the rest of the block opens the page
    p.wait(300)
    assert folds('true') == 1 and acts(p, 'Sunlu Toughness') == ['inst', 'inst'] and '👍 21' not in r.inner_text()
    press(p, 'exall')
    assert p.page.locator('#rzBody .rzH').count() == 0       # unfolded, the sign is on each profile
    assert ['', True] in signs(row(p, 'Anycubic WW Clear')) and signs(r) == [['', False]] * 2
    assert folds('false') == 0 and p.page.locator('[data-a="exall"]').inner_text() == 'Collapse all'
    press(p, 'exall')
    assert folds('true') == 0
    press(p, 'srt')
    assert names(p)[0] == 'Anycubic WW Clear'
    p.page.fill('#rzQ', 'sunlu')
    p.wait(300)
    assert folds('true') == 1 == len(names(p))
    press(p, 'exall')                                         # it says and does what the found ones need
    assert folds('true') == 0 and p.page.locator('[data-a="exall"]').inner_text() == 'Expand all'
    r.locator('.rzTg').click()
    p.wait(300)
    assert folds('true') == 1 and p.page.locator('[data-a="exall"]').inner_text() == 'Collapse all'
    p.page.fill('#rzQ', '')
    p.wait(300)
    press(p, 'srt')
    r.locator('.rzHd').dispatch_event('click')
    p.wait(300)
    assert p.page.locator('#rzBody h2').inner_text().startswith('Sunlu Toughness')
    p.js("rz.page='';resinsDraw()")
    press(p, 'f:none')
    assert folds('true') + folds('false') == 0 and p.page.locator('#rzBody .rzTg').count() == 2     # nothing to unfold: an empty place


@online
@pytest.mark.stendas('fixed data')
def test_abu_auksciai_sarase(namai):
    """Kito žmogaus derva sąraše: abu jo aukščiai su diena; kitas autorius - po „+ 1 more“; įsidiegus vieną, antras lieka greta."""
    p = namai
    go(p)
    p.page.fill('#rzQ', 'elegoo')
    p.wait(300)
    r = row(p, 'Elegoo Standard 2.0')
    assert re.findall(r'(0\.\d+) mm[^\n]*?s\s*(?:- )?by (\w+), (2026-12-\d\d)', r.inner_text()) == [('0.05', 'mk3d', '2026-12-20'), ('0.10', 'mk3d', '2026-12-10')]
    assert r.locator('.rzMo').inner_text().startswith('+ 1 more profile by another owner')
    press(p, 'inst:p0000000007')
    p.until("resinRows.some(r=>r.regularExposure===8.5)")
    p.wait(600)
    assert r.locator('[data-a="inst:p0000000008"]').count() == 1 and r.inner_text().count('by mk3d') == 2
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
def test_idiegti_ir_isinstaliuoti(namai):
    """Po dervos vardu abu aukščiai, kiekvienas su savo „Install“: įdiegus vieną, kito lieka, nieko neklausiama. Įdiegtas yra pulto dervų lange; „Uninstall“ jį pašalina, derva lieka bibliotekoje."""
    p = namai
    go(p)
    p.page.fill('#rzQ', 'sunlu')
    p.wait(300)
    before = names(p)
    p.js("window.saw=[];new MutationObserver(()=>{const b=document.querySelector('#rzBody .rzDl.wait');if(b)saw.push([b.scrollWidth<=b.clientWidth+1,b.textContent.trim(),b.title])}).observe($('rzBody'),{subtree:true,childList:true,attributes:true})")
    press(p, 'inst:lib:sunlu-tough')
    assert p.js('saw[0]') == [True, '', 'Installing…']         # the wait fits in the icon
    assert names(p) == before                                  # an install moves nothing
    p.until("!!resinById('sunlu-tough')")
    p.wait(600)
    assert profiles(p)['sunlu-tough']['testedBy'] == 'TinyMakerWiFi' and p.js('resinSel') == 'fast'
    assert acts(p, 'Sunlu Toughness') == ['like', 'use', 'flask', 'edit', 'del', 'inst'] and not p.visible('#confirmModal')
    press(p, 'open:sunlu toughness')
    au = p.page.locator('#rzBody .rzAu').first
    assert signs(au) == [['', True], ['', False]]
    au.locator('.rzAh').click()
    assert signs(au) == [['0.05 mm', True], ['0.10 mm', False]]
    press(p, 'back')
    p.click('#homeViewButton')
    p.click('#homeResinButton')
    assert 'Sunlu Toughness' in p.text('resinModalList') and 'Resione G217' not in p.text('resinModalList')
    p.shot('Pulto dervų langas', ('#resinModal .modalCard',))
    found = lambda: p.js("[...document.querySelectorAll('#resinModalList .rbRow')].filter(r=>r.offsetParent).map(r=>r.querySelector('.rbName').textContent)")
    everything = found()
    for q, there in (('tough', True), ('SUNLU', True), ('tested by', True), ('zzz', False)):       # any word of a row, or a part of it
        p.page.fill('#resinQ', q)
        assert ('Sunlu Toughness' in found()) == there and len(found()) < len(everything), q
    assert p.visible('#resinQNone') and found() == []
    p.click('#resinModalClose')
    p.click('#homeResinButton')
    assert found() == everything and p.js('resinQ.value') == ''     # opened again: nothing is hidden
    fits(p, '#resinModal')
    assert p.js("innerWidth<900||document.querySelector('#resinModal .modalCard').offsetWidth===760")
    p.click('#resinModalLib')                                # straight to the page, not another list in the window
    p.wait(600)
    assert p.visible('#resinsView') and not p.visible('#resinModal')
    press(p, 'del:sunlu-tough')
    assert 'You can install it again' in p.text('confirmText')
    answer(p, 'Uninstall')
    p.until("!resinById('sunlu-tough')")
    p.wait(500)
    assert acts(p, 'Sunlu Toughness') == ['inst', 'inst']
    p.js("for(let i=0;resinRows.length<40;i++)resinRows.push({...resinRows[0],name:'x'+i,display:'X'+i});resinsDraw()")
    press(p, 'inst:lib:sunlu-tough')                          # no room: said at once
    p.until("document.body.innerText.includes('holds 40 resins at most')")
    assert not p.visible('#confirmModal')


@online
def test_nuotrauka_atsidaro_lange(namai):
    """Paspausta nuotrauka padidėja tame pačiame puslapyje: skaičiai, rodyklės, tikras dydis, „Close“, Esc ir paspaudimas šalia; nauja kortelė neatsidaro."""
    p = namai
    go(p)
    p.page.fill('#rzQ', 'sunlu')
    p.wait(300)
    press(p, 'open:sunlu toughness')
    unfold(p)
    p.until("document.querySelectorAll('#rzBody .rzAu')[0].querySelectorAll('.rzPh a').length>1")
    ours, other = p.page.locator('#rzBody .rzAu').first.locator('.rzPh a'), p.page.locator('#rzBody .rzAu', has_text='16.0 s').locator('.rzPh a').first
    n, tabs, say = ours.count(), len(p.page.context.pages), lambda: p.page.locator('#rzPvT').inner_text()
    ours.first.click()
    assert p.visible('#rzPv') and all(x in say() for x in ('Sunlu Toughness', 'by TinyMakerWiFi', 'Exposure: ', 'First layers: ', 'Photo 1 of %d' % n, 'actual size'))
    assert p.page.locator('#rzPvT img').get_attribute('style').endswith('mm')
    p.shot('Nuotrauka', ('#rzPv',))
    p.click('#rzPv .n')
    assert 'Photo 2 of %d' % n in say()
    p.page.keyboard.press('ArrowLeft')
    p.page.keyboard.press('ArrowLeft')                        # round the end
    assert 'Photo %d of %d' % (n, n) in say()
    p.js('resinsDraw()')                                      # the page below is redrawn while the photo is open
    p.page.keyboard.press('ArrowRight')
    assert 'Photo 1 of %d' % n in say()
    p.page.keyboard.press('Escape')
    for shut in ('#rzPv .x >> nth=0', '#rzPv .x.bot', None):
        assert not p.visible('#rzPv') and p.js("document.body.style.overflow") == ''
        ours.first.click()
        assert p.visible('#rzPv')
        p.click(shut) if shut else p.page.locator('#rzPv').click(position={'x': 5, 'y': 5})
    assert not p.visible('#rzPv')
    other.click()                                             # shared by a person: its size is not known
    assert 'by printnerd' in say() and '16.0 s' in say() and 'actual size' not in say()
    p.page.keyboard.press('Escape')
    p.js("resinsGo('lib','resin 05')")                        # one photo: no arrows
    p.page.locator('#rzBody .rzPh a').first.click()
    assert 'by a5' in say() and 'Photo' not in say()
    assert not p.visible('#rzPv .n')
    p.click('#rzPv .x >> nth=0')
    assert len(p.page.context.pages) == tabs and p.page.locator('#rzBody .rzPh').count()


@online
@pytest.mark.stendas('writes to the printer')
def test_kito_savininko_profilis(namai):
    """Kito savininko profilis: skaičiai ir nuotrauka, „Install“; antras to paties aukščio klausia - „Replace mine“ pakeičia, „Install next to it“ prideda su autoriaus vardu."""
    p = namai
    go(p)
    p.page.fill('#rzQ', 'sunlu')
    p.wait(300)
    press(p, 'open:sunlu toughness')
    t = p.text('rzBody')
    assert '2026-11-03' in t and '0.05 mm · ' in t and '0.10 mm · ' in t
    heads = p.page.locator('#rzBody .rzAh')
    assert heads.first.inner_text().split('\n')[1] == 'by TinyMakerWiFi' and heads.first.get_attribute('aria-expanded') == 'true'
    assert p.page.locator('#rzBody .rzT').count() == 1 and p.page.locator('#rzBody .rzT th').all_inner_texts() == ['Layer height', '0.05 mm', '0.10 mm']
    unfold(p)
    assert p.page.locator('#rzBody .rzR .rzDl').evaluate_all("l=>new Set(l.map(b=>b.title+getComputedStyle(b).backgroundColor)).size") == 1   # every Install looks the same
    a = p.page.locator('#rzBody .rzAu', has=p.page.locator('[data-a="inst:p0000000005"]'))
    assert 'by printnerd' in a.inner_text() and '16.0 s' in a.inner_text() and a.locator('.rzPh img').count() >= 1
    p.shot('Autoriai', ('#resinsView',))
    fits(p)
    press(p, 'inst:p0000000005')
    p.until("resinRows.some(r=>r.regularExposure===16)")
    p.wait(600)
    assert p.page.locator('#rzBody [data-a="like:p0000000005"]').count() == 1
    a = p.page.locator('#rzBody .rzAu', has=p.page.locator('[data-a="like:p0000000005"]'))
    assert [y for _, y in signs(a)].count(True) == 1 and True not in [y for _, y in signs(p.page.locator('#rzBody .rzAu').first)]
    press(p, 'inst:p0000000003')
    answer(p, 'Replace mine')
    p.wait(900)
    mine = [x for x in profiles(p).values() if x['display'].startswith('Sunlu')]
    assert [x['regularExposure'] for x in mine] == [14]
    press(p, 'inst:p0000000001')
    answer(p, 'Install next to it')
    p.wait(900)
    mine = {x['display']: x['regularExposure'] for x in profiles(p).values() if x['display'].startswith('Sunlu')}
    assert mine == {'Sunlu Toughness': 14, 'Sunlu Toughness by printnerd': 12}
    assert p.page.locator('#rzBody [data-a^="use:"]').count() == 2          # both under the same resin
    assert p.page.locator('#rzBody .rzR').count() == 8                      # and no profile is there twice
    press(p, 'back')
    t = row(p, 'Sunlu Toughness').inner_text()               # the same layer height twice: told by the owner
    assert re.search(r'12\.0s\s*by printnerd, 2026-12-\d\d', t) and re.search(r'14\.0s\s*by', t)
    p.js("resinRows.filter(r=>/^sunlu/.test(r.name)).forEach(r=>{r.display='Sunlu Toughness'});localStorage.removeItem('tmResinFrom');resinsDraw()")
    t = row(p, 'Sunlu Toughness').inner_text()               # nothing but the file tells them apart
    assert '(sunlu-toughness)' in t


@online
@pytest.mark.stendas('writes to the printer')
def test_du_sluoksnio_auksciai(namai):
    """Abu mūsų aukščiai printeryje: sąraše kiekvienas su savo ženklais, ✕ trina tik savo aukštį; dervos puslapyje po vieną eilutę, „Use“ parenka; pradėtas testas iš karto pripildo pusę kolbos ir parašo „in testing“."""
    p = namai
    go(p)
    p.js("(async()=>{await rzInstall('lib:sunlu-tough');void rzInstall('lib:sunlu-tough-010')})()")
    p.until("!!resinById('sunlu-tough-010')")
    p.wait(600)
    lab(p)
    p.page.fill('#rzQ', 'sunlu')                              # by name it is on the second page
    p.wait(300)
    assert acts(p, 'Sunlu Toughness') == ['like', 'use', 'flask', 'edit', 'del'] * 2
    t = row(p, 'Sunlu Toughness').inner_text()
    assert '0.05 mm · ' in t and '0.10 mm · ' in t and t.count('tested by TinyMakerWiFi, 2026-11-03') == 2 and '+ 6 profiles by other owners' in t
    flask = lambda: row(p, 'Sunlu Toughness').locator('[data-a="flask:sunlu-tough"] path').count()
    empty = flask()
    p.js("RUNS.push({id:'t9',name:'Sunlu Toughness',from:'sunlu-tough',slug:'',done:0,total:7,on:true,ph:'ready',step:'Time',text:'',state:'started',last:1});resinsDraw()")
    assert flask() == empty + 1 and row(p, 'Sunlu Toughness').inner_text().count('in testing, 0 of 7') == 1
    p.js("RUNS[RUNS.length-1].state='postponed';openResinModal()")
    p.wait(300)
    assert p.text('resinModalList').count('test postponed, 0 of 7') == 1         # the window on the Dashboard says the same
    p.click('#resinModalClose')
    p.js("RUNS[RUNS.length-1].state='started';resinsDraw()")
    p.shot('Abu aukščiai', ('#resinsView',))
    press(p, 'open:sunlu toughness')
    unfold(p)
    assert p.page.locator('#rzBody .rzR').count() == 8 and p.page.locator('#rzBody .rzR', has=p.page.locator('.rzVat')).count() == 2
    p.js("RUNS.length=0")
    press(p, 'use:sunlu-tough-010')
    p.until("resinSel==='sunlu-tough-010'")
    p.wait(400)
    assert row(p, '0.10 mm').locator('.rzVat.on').count() == 1 and p.page.locator('#rzBody [data-a^="use:"]').count() == 1
    fits(p)
    press(p, 'back')
    press(p, 'del:sunlu-tough')
    answer(p, 'Uninstall')
    p.until("!resinById('sunlu-tough')")
    assert profiles(p)['sunlu-tough-010']['regularExposure'] == 13.2


@online
@pytest.mark.stendas('writes to the printer')
def test_pakeista_ir_grazinta(namai):
    """Pieštukas atidaro „Settings“ su ta derva; pakeitus atsiranda ↺, jis grąžina pirminius skaičius."""
    p = namai
    go(p)
    n = 'anycubic-ww-clear'
    if 'orig' in acts(p, 'Anycubic WW Clear'):               # the demo profile differs from the library here
        press(p, 'orig:' + n)
        answer(p, 'Bring back')
        p.until("resinById('%s').regularExposure===9.5" % n)
        p.wait(500)
    assert acts(p, 'Anycubic WW Clear') == ['like', 'use', 'flask', 'edit', 'del']
    press(p, 'edit:' + n)
    p.until("resinSel==='%s'" % n)
    p.wait(600)
    assert p.visible('#cfgRegularExposure') and p.js('cfgRegularExposure.value') == '9.5'
    p.type_into('#cfgRegularExposure', '12')
    p.click('#cfgResinLib')                                  # unsaved numbers: asked before leaving
    assert 'Save them before you leave' in p.text('confirmText')
    answer(p, 'Cancel')
    assert p.visible('#configView')
    p.click('#cfgResinLib')
    answer(p, 'Save first')
    p.until("!document.getElementById('resinsView').classList.contains('hidden')")
    p.wait(700)
    assert profiles(p)[n]['regularExposure'] == 12 and acts(p, 'Anycubic WW Clear') == ['like', 'flask', 'edit', 'orig', 'del']
    press(p, 'orig:' + n)
    answer(p, 'Bring back')
    p.until("resinById('%s').regularExposure===9.5" % n)
    assert p.js("fetch('/api/config').then(r=>r.json())")['regularExposure'] == 9.5       # it is the one in use


@online
@pytest.mark.stendas('writes to the printer')
def test_pervadinta_pameta_nieko(namai):
    """Pervadinus „Settings“ lange derva vis dar žino, iš ko įdiegta."""
    p = namai
    go(p)
    p.js("rzInstall('p0000000007')")
    p.until("!!resinById('elegoo-standard-2-0')")
    p.wait(500)
    p.js("applyResinProfile('elegoo-standard-2-0')")
    p.until("resinSel==='elegoo-standard-2-0'")
    p.click('#configViewButton')
    p.wait(500)
    p.click('#resinRenameButton')
    p.page.fill('#promptInput', 'Mano pilka')
    p.click('#promptOk')
    p.until("!!resinById('mano-pilka')")
    p.wait(500)
    assert p.js("rzOrig(resinById('mano-pilka')).by") == 'mk3d'


@pytest.mark.tinklas(LIB, off)
@pytest.mark.tinklas(COMM, off)
@pytest.mark.stendas('fixed data')
def test_be_interneto(namai):
    """Be interneto: rodomos tik printerio dervos ir viena paaiškinanti eilutė."""
    p = namai
    p.click('#resinsViewButton')
    p.until("resinLibState==='fail'&&commState==='fail'")
    p.wait(500)
    assert names(p) == ['Anycubic WW Clear'] and 'could not reach the internet' in p.text('rzBody')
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
    press(p, 'exall')
    lab(p)
    off = p.js("[...document.querySelectorAll('#rzBody .rzA [data-a]')].map(b=>[b.dataset.a.split(':')[0],b.disabled])")
    assert {'like', 'flask', 'edit', 'del', 'inst'} <= {a for a, _ in off} and all(d for _, d in off)      # none is left behind
    p.js('RUNS.length=0')
    assert p.page.locator('#rzTop button').is_disabled()
    press(p, 'pg:1')
    row(p, 'Sunlu Toughness').locator('.rzMo').click()         # the other owners' profiles are on the page of the resin
    p.wait(400)
    unfold(p)
    b = p.page.locator('#rzBody [data-a^="inst:"]')
    assert b.count() == 8 and b.evaluate_all('l=>l.every(x=>x.disabled)')


@online
@pytest.mark.stendas('fixed data')
def test_labs(namai):
    """„Resin labs“: viena aktyvi, kitos pradėtos ar atidėtos su priežastimi; „Switch to this“ klausia, ar derva vonelėje; „Postpone“ ir „Delete test“."""
    p = namai
    go(p)
    lab(p)
    assert 'flask' in acts(p, 'Anycubic WW Clear')
    press(p, 'tab:labs')
    t = p.text('rzBody')
    assert '2 of 12, next: Wait' in t and 'Show the postponed (1)' in t
    assert p.js("[...document.querySelectorAll('.rzPl tbody tr')].map(r=>r.querySelector('th').firstChild.textContent)") == ['Anycubic WW Clear', 'Resione F69']
    dots = lambda i: p.js("[...document.querySelectorAll('.rzPl tbody tr')[%d].querySelectorAll('.bb')].map(e=>e.className.slice(3))" % i)
    assert dots(0) == ['done', 'done', 'next', 'todo', 'off'] and dots(1) == ['done', 'next', 'todo']
    assert p.page.locator('.rzPl .v').count() == 15 and p.page.locator('.rzPl tbody tr').first.locator('td.no').all_inner_texts() == ['-'] * 10
    assert 'new film' not in t and not p.visible('#testBanner')              # the same is said on this page
    press(p, 'tpo')
    assert 'waiting for a new film' in p.text('rzBody')
    left = lambda a: p.js("[...new Set([...document.querySelectorAll('.rzPl [data-a^=\"%s\"]')].map(e=>Math.round(e.getBoundingClientRect().left)))]" % a)
    assert left('cont:') == left('sw:') and len(left('dt:')) == 1            # the buttons stand in columns
    assert p.page.locator('.rzPl [data-a^="dt:"]').count() == 3
    p.shot('Resin labs', ('#resinsView',))
    fits(p)
    press(p, 'sw:t2')
    assert 'Is Resione F69 in the vat?' in p.text('confirmText')
    answer(p, 'Yes, switch')
    p.wait(500)
    assert p.js('LOG') == [['activate', 't2']]
    press(p, 'post:t2')
    p.page.fill('#rzReason', 'nėra laiko')
    press(p, 'dopost:t2')
    assert p.js('LOG[1]') == ['postpone', 't2', 'nėra laiko'] and 'No test is running' in p.text('rzBody')
    press(p, 'dt:t3')
    answer(p, 'Delete test')
    assert p.js('LOG[2]') == ['discard', 't3']


@online
@pytest.mark.stendas('fixed data')
def test_penki_testai(namai):
    """Penki testai vienu metu - riba: naujo pradėti nebegalima ir parašyta kodėl; atidėti neskaičiuojami."""
    p = namai
    go(p)
    lab(p)
    p.js("[6,7,8].forEach(i=>RUNS.push({...RUNS[1],id:'t'+i,name:'R'+i,slug:''}))")
    press(p, 'tab:labs')
    assert p.page.locator('#rzBody [data-a="new"]').is_disabled() and '5 tests at once is the limit' in p.text('rzBody')
    press(p, 'tpo')
    press(p, 'sw:t3')
    assert '5 tests at once' in p.text('statusMsg') and p.js('LOG.length') == 0
    p.js("RUNS.pop()")
    p.wait(1300)
    assert p.page.locator('#rzBody [data-a="new"]').is_enabled()


@online
@pytest.mark.stendas('demo state')
def test_testo_blokas(namai):
    """Blokas viršuje: kas testuojama, spausdinimo procentai, atspausdinus „Answer“ ir „Later“; „Later“ mygtukus paslepia, kitas testas juos vėl parodo."""
    p = namai
    lab(p)
    b = p.page.locator('#testBanner')
    assert 'Testing Anycubic WW Clear.' in b.inner_text() and '2 of 12 done, next: Wait. Back to test · All tests' in b.inner_text()
    same = "id=>{const c=getComputedStyle(document.getElementById(id));return [c.backgroundColor,c.borderColor,c.padding,c.borderRadius]}"
    p.js("show('dryRunBanner',true)")
    assert p.page.evaluate(same, 'testBanner') == p.page.evaluate(same, 'dryRunBanner')
    p.js("Object.assign(RUNS[0],{ph:'printing',step:'Town',pct:14})")
    p.wait(1200)
    assert 'Town is printing, 14 %.' in b.inner_text()
    p.js("Object.assign(RUNS[0],{ph:'answer'})")
    p.wait(1200)
    assert 'Town is printed. Wash it' in b.inner_text()
    p.shot('Atspausdinta', ('#testBanner',))
    b.locator('[data-a="later"]').click()
    assert 'it waits for your answer' in b.inner_text() and b.locator('button').count() == 0
    b.get_by_text('Back to test').click()
    p.wait(500)
    assert p.js('LOG') == [['show', {'id': 't1'}]]


@online
@pytest.mark.stendas('demo state')
def test_testo_metu(namai):
    """Testo metu: testo modelio „Start“ siūlo atidaryti testą; kitas modelis ir kita derva testą pristabdo, bet tik sutikus; be testo - įprastas klausimas."""
    p = namai
    lab(p)
    b = p.page.locator('#testBanner')
    p.js("void startPrint('Tooth')")
    p.wait(400)
    assert 'belongs to the Anycubic WW Clear test' in p.text('confirmText')
    p.shot('Testo modelis', ('#confirmModal .modalCard',))
    answer(p, 'Open the test')
    assert p.js('LOG') == [['show', {'id': 't1', 'step': 'rest'}]] and not p.js('statusData.busy')
    p.js("LOG.length=0;openView('home')")
    p.js("void applyResinProfile('slow')")
    p.wait(400)
    assert 'You are testing Anycubic WW Clear' in p.text('confirmText')
    answer(p, 'Cancel')
    assert p.js('resinSel') == 'fast' and p.js('LOG.length') == 0
    p.js("void startPrint('ScreamingEvil')")
    p.wait(400)
    assert 'It is not part of the Anycubic WW Clear test' in p.text('confirmText')
    answer(p, 'OK')
    answer(p, 'Yes')                                        # VAT filled full? - no second "Start this print?"
    p.until('statusData.busy')
    p.wait(1200)
    assert p.js('LOG') == [['activate', '']] and not b.is_visible()


@online
@pytest.mark.stendas('writes to the printer')
def test_testo_skaiciai_liko(namai):
    """Printeryje likę testo skaičiai (neatsakytos juostelės ar kitas įrenginys): nieko nepaleidžia, prašo pasirinkti dervą; pasirinkus - paleidžia."""
    p = namai
    p.js("""fetch('/api/resin-profile/save',{method:'POST',headers:{'X-TinyMaker':'1'},body:new URLSearchParams({name:'tinymakerlab',display:'Resin lab test',mode:'new',
      layer_height:'0.05',base_exposure:35,regular_exposure:14,base_layers:4})}).then(()=>fetch('/api/resin-profile/select',{method:'POST',headers:{'X-TinyMaker':'1'},body:new URLSearchParams({name:'tinymakerlab'})}))""")
    p.js("void startPrint('ScreamingEvil')")                  # no test known here, as on another device
    p.until("!document.getElementById('resinModal').classList.contains('hidden')")
    assert not p.js('statusData.busy') and not p.visible('#confirmModal')
    p.until('labUi&&!labLoading')                            # the real wizard has loaded by itself: only then the stand-in
    lab(p)
    p.js("closeResinModal();void startPrint('ScreamingEvil')")
    p.wait(400)
    answer(p, 'OK')                                         # paused, but the numbers are still the test's
    p.until("!document.getElementById('resinModal').classList.contains('hidden')")
    p.wait(500)
    assert p.js('LOG') == [['activate', '']] and not p.js('statusData.busy')
    p.js("void applyResinProfile('fast')")
    p.until("resinSel==='fast'")
    p.js("closeResinModal();void startPrint('ScreamingEvil')")
    p.wait(400)
    answer(p, 'Yes' if 'VAT' in p.text('confirmText') else 'OK')
    p.wait(400)
    if p.visible('#confirmModal'):
        answer(p, 'Yes')
    p.until('statusData.busy')


@online
@pytest.mark.stendas('writes to the printer')
def test_testuojama_istrinta(namai):
    """Šalinant testuojamą dervą klausime parašyta, kad ji testuojama; testas lieka „Resin labs“ kaip pradėtas."""
    p = namai
    go(p)
    lab(p)
    press(p, 'del:anycubic-ww-clear')
    assert 'being tested, 2 of 12 done. The test stays in Resin labs' in p.text('confirmText')
    answer(p, 'Uninstall')
    p.until("!resinById('anycubic-ww-clear')")
    assert p.js('RUNS[0].state') == 'started'


@online
@pytest.mark.stendas('fixed data')
def test_gamykliniai_keiciami(namai):
    """Gamyklinę dervą „Settings“ lange galima keisti, o ↺ dervų lange grąžina gamyklinius skaičius - kaip 1.2.4; kolbos prie jos nėra."""
    p = namai
    lab(p, active=False)
    p.click('#homeResinButton')
    fl = p.js("[...document.querySelectorAll('#resinModalList .rbRow')].map(r=>[r.querySelector('.rbMain').textContent.includes('Anycubic'),!!r.querySelector('[data-a^=\"flask\"]')])")
    assert all(a == b for a, b in fl)
    p.click('#resinModalClose')
    p.click('#configViewButton')
    p.wait(500)
    p.type_into('#cfgRegularExposure', '9')
    p.click('#resinSaveButton')
    p.until("resinById('fast').regularExposure===9")


@online
@pytest.mark.stendas('fixed data')
def test_telefone(namai_tel):
    """Telefone: sąrašas, dervos puslapis ir „Resin labs“ telpa į plotį, mygtukai ne žemesni kaip 34 px."""
    p = namai_tel
    p.click('#resinsViewButton')
    p.until("resinLibState===''&&commState===''&&resinQueue.length===2")
    p.wait(1300)
    lab(p)
    fits(p)
    p.shot('Suskleistas telefone', ('#resinsView',))
    press(p, 'exall')
    fits(p)
    assert p.js("Math.min(...[...document.querySelectorAll('#rzBody .b,#rzBody .rbIcon,#rzBody .rzTg')].map(b=>b.offsetHeight))") >= 34
    p.shot('Sąrašas telefone', ('#resinsView',))
    press(p, 'open:anycubic ww clear')
    fits(p)
    press(p, 'tab:labs')
    fits(p)
    p.shot('Resin labs telefone', ('#resinsView',))


@online
@pytest.mark.stendas('fixed data')
def test_eilute_nelenda_po_mygtukais(namai):
    """Ilgas „tested by ..., data“ nė vienu lango pločiu nepalenda po tos eilutės mygtukais."""
    p = namai
    go(p)
    lab(p)
    # Five buttons beside the text: liked, the flask, and the numbers as in the library (no "original values" button).
    p.js("""(n=>{const q=rzP(n);RZ_CMP.forEach(([a,b])=>{rzLib[n][b]=q[a]});commLibUp[n]=5;resinsDraw()})('anycubic-ww-clear')""")
    over = {}
    for w in (360, 412, 481, 520, 560, 600, 660, 700, 760, 900, 999, 1000, 1300):
        p.page.set_viewport_size({'width': w, 'height': 900})
        p.wait(150)
        n = p.js("""[...document.querySelectorAll('#rzBody .rzS')].filter(r=>r.querySelector('.rzA')).filter(r=>{
          const a=r.querySelector('.rzA').getBoundingClientRect();
          return [...r.querySelectorAll('.rzNb')].some(e=>[...e.getClientRects()].some(b=>b.right>a.left&&b.bottom>a.top+1&&b.top<a.bottom-1))}).length""")
        if n:
            over[w] = n
        assert p.js("[...document.querySelectorAll('#rzBody .rzD')].every(e=>e.getClientRects().length===1)"), w   # the date stays whole
    assert over == {}
