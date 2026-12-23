"""TinyMaker Community, the part parts/community.js keeps: the share form of a tested
resin, the like and the answer to a share. The lists are the Resins page. The
community server answers with fixed data (marker `tinklas`) and remembers
what it was sent (SENT), so the tests see exactly what left the browser."""
import json
import sys
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts' / 'dev'))
import mock_printer   # noqa: E402

COMM = 'https://community.tinymakerwifi.com/**'
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'}
PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'
                    '1f15c4890000000d49444154789c6360f8cfc0000003010100c9fe92ef0000000049454e44ae426082')
META = {'ok': True, 'tm': {'TM_test_S16': 'Wait before exposure', 'TM_laukimas': 'Wait before light'},
        'licenses': ['CC-BY-4.0', 'CC0-1.0'], 'limits': {}}


def vals(lh, t):
    return dict(layer_height=lh, base_exposure=25, regular_exposure=t, base_layers=3, transition_layers=2,
                slow_lift_distance=2, fast_lift_distance=2, slow_lift_feedrate=30, fast_lift_feedrate=45,
                drop_back_feedrate=40)


def share(n, display, lh, t, nick='', up=0, day=10):
    d = int(datetime(2026, 12, day, 12).timestamp() * 1000)      # milliseconds, as the server sends it
    return dict(id='p%010d' % n, nick=nick, display=display, vals=vals(lh, t), notes='', model=None, photos=1,
                created=d, published=d, installs=0, up=up)


SHARES = [share(1, 'Sunlu Toughness', 0.05, 12, nick='printnerd'),
          share(2, 'Sunlu Toughness', 0.05, 14),
          share(7, 'Elegoo Standard 2.0', 0.05, 8.5, nick='mk3d', day=20)]
SENT = []      # (path, body) of every POST the browser made
VOTES = {}     # profile id -> this printer's like
MINE = []      # this printer's shares, as /v1/mine tells them


def comm_route(r):
    u = r.request.url.split('?')[0]
    path = u.split('community.tinymakerwifi.com')[1]
    if r.request.method == 'OPTIONS':
        return r.fulfill(status=204, headers=CORS)
    if r.request.method == 'POST':
        ct = r.request.headers.get('content-type', '')
        body = json.loads(r.request.post_data or '{}') if 'json' in ct else r.request.post_data_buffer
        SENT.append((path, body))
        if path.endswith('/vote'):
            VOTES[('lib:' if 'library' in path else '') + path.split('/')[3]] = body['v']
    if path == '/v1/meta':
        return r.fulfill(json=META, headers=CORS)
    if path == '/v1/profiles':
        if r.request.method == 'POST':
            return r.fulfill(json={'ok': True, 'id': 'p9999999999'}, headers=CORS)
        return r.fulfill(json={'ok': True, 'profiles': SHARES, 'library': {'sunlu-tough': 3}}, headers=CORS)
    if path == '/v1/mine':
        acts = [{'pid': k, 'kind': 'v', 'v': v} for k, v in VOTES.items() if v]
        return r.fulfill(json={'ok': True, 'shares': MINE, 'acts': acts}, headers=CORS)
    if path.endswith('/vote') or path.endswith('/installed'):
        return r.fulfill(json={'ok': True}, headers=CORS)
    if path.startswith('/v1/photo/'):
        return r.fulfill(body=PNG, headers=dict(CORS, **{'Content-Type': 'image/png'}))
    r.fulfill(status=404, json={'ok': False, 'error': 'Not found'}, headers=CORS)


def comm_down(r):
    r.abort()


@pytest.fixture(autouse=True)
def svarus():
    SENT.clear()
    VOTES.clear()
    MINE.clear()


def modal(p):
    return p.js("document.querySelector('#commModal .modalCard').innerText")


# A resin tested in Resin labs, with one photo of the test.
TESTED = """async()=>{const c=document.createElement('canvas');c.width=c.height=40;const b=await new Promise(r=>c.toBlob(r,'image/jpeg'));
 labUi={runs:()=>[{id:'t1',name:'Anycubic WW Clear',from:'anycubic-ww-clear',slug:'',done:9,total:12,on:false,ph:'finished',state:'finished',saved:true,text:'',step:'',last:Date.now()}],
  show(){},pull:async()=>{},share:async()=>window.NOSHARE?null:({photos:[b],notes:'Washed 3 min',model:'TM_laukimas',lab:{v:'0.3.0',good:[],limits:[],tests:[{key:'strip',name:'Strips',done:true,result:'ok'}],notes:null}})};
 setLabCard('9.9.9');resinsDraw()}"""


def shares(*st):
    MINE[:] = [dict(id='pmine%06d' % i, local_name='anycubic-ww-clear' if not i else 'r%d' % i, display='Resin %d' % i,
                    status=s, reason='Photo does not show the printed model' if s == 'rejected' else '', created=1)
               for i, s in enumerate(st)]


def waiting(p):
    p.page.evaluate("ids=>localStorage.setItem('tmCommunityWait',JSON.stringify(ids))", [s['id'] for s in MINE])
    p.js('commAnswers()')
    p.wait(700)


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_dalijimasis(namai):
    """„Share“ yra tik prie ištestuotos dervos; forma siunčia skaičius, nuotrauką, pastabas ir testo rezultatus; po to padėka ir „In review“."""
    p = namai
    p.click('#homeResinButton')
    assert p.page.locator('#resinModalList [data-a^="share:"]').count() == 0
    p.page.evaluate(TESTED)
    p.click('#resinModalList [data-a^="share:"]')
    p.page.wait_for_selector('#csNotes')
    t = modal(p)
    assert 'tested 9 of 12' in t and 'free to use (CC0)' in t and p.js('csNotes.value') == 'Washed 3 min'
    assert p.page.locator('#csPh0 img').count() == 1 and '0.05 mm is not on the printer' in t and p.text('csGo') == 'Share 0.10 mm'
    p.shot('Dalijimosi forma', ('#commModal .modalCard',))
    p.click('#csPh0 button >> nth=0')                       # the only photo taken out: nothing to send
    assert p.page.locator('#csGo').is_disabled()
    p.page.set_input_files('#csFile0', files=[{'name': 'a.png', 'mimeType': 'image/png', 'buffer': PNG}])
    p.page.fill('#csNick', 'Jonas')
    shares('pending')
    MINE[0]['id'] = 'p9999999999'                          # the server knows the share it has just taken
    p.click('#csGo')
    p.page.get_by_text('Thank you, we got it').wait_for()
    body = next(b for path, b in SENT if path == '/v1/profiles').decode('latin-1')
    for x in ('name="agree"', 'anycubic-ww-clear', '"regular_exposure":11.5', 'Washed 3 min', 'Jonas', 'TM_laukimas', '"key":"strip"', 'photo.jpg'):
        assert x in body, x
    assert '192.168' not in body
    p.click('#csNo')
    assert p.js("localStorage.getItem('tmCommunityWait')") == '["p9999999999"]'
    p.click('#resinsViewButton')
    p.wait(1200)
    p.click('[data-a="exall"]')
    assert 'In review' in p.text('rzBody')
    p.click('#rzBody [data-a^="share:"]')
    assert 'in review already' in p.text('statusMsg')


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_dalijimosi_zenklas(namai):
    """Ženklas: pilkas - galima dalintis, oranžinis - peržiūrima, oranžinis pilnas - paviešinta; atmetus ar ištestavus iš naujo vėl pilkas."""
    p = namai
    p.page.evaluate(TESTED)
    p.click('#resinsViewButton')
    p.until("commList&&commState===''")                 # its own first read is over
    p.click('[data-a="exall"]')

    def icon(where='#rzBody'):
        b = p.page.locator(where + ' [data-a^="share:"]').first
        return b.get_attribute('title'), 'rzSent' in b.get_attribute('class'), b.locator('svg').get_attribute('fill')
    for status, created, want in (('pending', 1, ('In review', True, 'none')), ('published', 9e15, ('Shared', True, 'currentColor')),
                                  ('published', 1, ('Share it', False, 'none')), ('rejected', 9e15, ('Share it', False, 'none'))):
        shares(status)
        MINE[0]['created'] = created
        p.js('commLoad(true)')
        p.wait(500)
        assert icon() == want, status
    shares('pending')
    p.js("openView('home');commLoad(true)")
    p.click('#homeResinButton')
    p.wait(500)
    assert icon('#resinModalList') == ('In review', True, 'none')


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_dalijimasis_abiem_auksciais(namai):
    """Ištestuoti abu aukščiai - abu pažymėti ir išsiunčiami kartu; nepavykus antram, pakartojama tik jis."""
    p = namai
    p.page.evaluate(TESTED)
    p.js("(()=>{const a=resinById('anycubic-ww-clear'),r=labUi.runs()[0];resinRows.push({...a,name:'anycubic-ww-clear-005',layerHeight:.05,regularExposure:7.7});"
         "labUi.runs=()=>[{...r,from:'anycubic-ww-clear-005',also:a.name}];commShareForm(a)})()")
    p.page.wait_for_selector('#csGo')
    assert p.text('csGo') == 'Share both' and p.page.locator('#commModal .csH img').count() == 2 and 'not tested yet' not in modal(p)
    p.shot('Abu aukščiai', ('#commModal .modalCard',))
    p.click('#csOn1')
    assert p.text('csGo') == 'Share 0.05 mm'
    p.click('#csOn1')
    p.js("(()=>{const f=window.fetch;let n=0;window.fetch=(u,o)=>String(u).endsWith('/v1/profiles')&&o&&o.method==='POST'&&++n===2"
         "?Promise.resolve(new Response('{\"ok\":false,\"error\":\"Too many\"}',{status:503})):f(u,o)})()")
    p.click('#csGo')
    p.until("csErr.textContent.includes('Too many')")
    assert p.text('csErr') == '0.10 mm was not sent: Too many' and p.text('csGo') == 'Try 0.10 mm again'
    assert p.text('csH0').endswith('sent') and p.page.locator('#csH0 input').count() == 0
    p.click('#csGo')
    p.page.get_by_text('Thank you, we got it').wait_for()
    sent = [b.decode('latin-1') for path, b in SENT if path == '/v1/profiles']
    assert len(sent) == 2 and '"regular_exposure":7.7' in sent[0] and '"regular_exposure":11.5' in sent[1]


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_dalijimosi_riba(namai):
    """Pasiekus dienos ribą langas pasako, kas išsiųsta, o kas ne, ir siųsti nebesiūlo; jau siųstas aukštis rodomas be varnelės."""
    p = namai
    p.page.evaluate(TESTED)
    p.js("(()=>{const a=resinById('anycubic-ww-clear'),r=labUi.runs()[0];resinRows.push({...a,name:'anycubic-ww-clear-005',layerHeight:.05,regularExposure:7.7});"
         "labUi.runs=()=>[{...r,from:'anycubic-ww-clear-005',also:a.name}];commShareForm(a)})()")
    p.page.wait_for_selector('#csGo')
    p.js("(()=>{const f=window.fetch;let n=0;window.fetch=(u,o)=>String(u).endsWith('/v1/profiles')&&o&&o.method==='POST'&&++n>1"
         "?Promise.resolve(new Response('{\"ok\":false,\"error\":\"Share this one tomorrow.\"}',{status:429})):f(u,o)})()")
    p.click('#csGo')
    p.page.get_by_text('0.05 mm is sent, 0.10 mm is not').wait_for()
    assert '0.10 mm: Share this one tomorrow.' in modal(p) and p.page.locator('#csGo').count() == 0
    p.click('#csNo')
    for status, said in (('pending', 'in review already'), ('published', 'shared already')):
        MINE[:] = [dict(id='p1', local_name='anycubic-ww-clear-005', display='x', status=status, reason='', created=9e15)]
        p.js('commLoad(true)')
        p.until("commState===''&&commMine.shares[0].status==='%s'" % status)
        p.js("commShareForm(resinById('anycubic-ww-clear'))")
        p.page.wait_for_selector('#csGo')
        assert said in modal(p) and p.text('csGo') == 'Share 0.10 mm' and p.page.locator('#commModal .csH').count() == 2
        p.js('commClose()')


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_skaiciai_pakeisti_po_testo(namai):
    """Pakeitus skaičius po testo dalintis nebegalima ir parašyta kodėl."""
    p = namai
    p.page.evaluate(TESTED)
    p.js("window.NOSHARE=1;commShareForm(resinById('anycubic-ww-clear'))")
    p.page.get_by_text('were changed after the test').wait_for()
    assert p.page.locator('#csGo').count() == 0


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_atsakymas(namai):
    """Atsakymas rodomas vieną kartą: paviešinta žaliai, atmesta su priežastimi ir „Share again“; serverio neklausia, kol nieko nelaukia."""
    p = namai
    p.wait(4500)
    assert not [x for x in SENT if x[0] == '/v1/mine']
    b = p.page.locator('#shareBanner')
    shares('published')
    waiting(p)
    assert 'Your Resin 0 is published.' in b.inner_text() and 'rzOkB' in b.get_attribute('class')
    p.shot('Paviešinta', ('#shareBanner',))
    b.locator('[data-a="seen"]').click()
    assert not b.is_visible()
    p.js('commAnswers()')
    p.wait(500)
    assert not b.is_visible()                               # not again
    shares('rejected')
    MINE[0]['id'] = 'pmine000009'                           # shared again: a share of its own
    waiting(p)
    assert 'not published' in b.inner_text() and 'Photo does not show' in b.inner_text()
    p.page.evaluate(TESTED)
    b.locator('[data-a^="again:"]').click()
    p.page.wait_for_selector('#csGo')
    assert not b.is_visible()


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('fixed data')
def test_daug_atsakymu(namai):
    """Keli atsakymai - vienas blokas, po 3 puslapyje, vienas „OK“ visiems."""
    p = namai
    b = p.page.locator('#shareBanner')
    shares(*['published'] * 7)
    waiting(p)
    assert '7 of your resins are published.' in b.inner_text() and b.locator('.rzR').count() == 3
    assert b.locator('.meta').inner_text() == '1 / 3'
    b.locator('[data-a="np:1"]').click()
    b.locator('[data-a="np:1"]').click()
    assert b.locator('.rzR').count() == 1
    p.shot('Daug atsakymų', ('#shareBanner',))
    b.locator('[data-a="seen"]').click()
    assert not b.is_visible() and p.js("localStorage.getItem('tmCommunityWait')") == '[]'


@pytest.mark.tinklas(COMM, comm_route)
@pytest.mark.stendas('writes to the printer')
def test_patinka(namai):
    """„👍“ yra tik prie įdiegtos dervos, tas pats sąraše, dervos puslapyje bei pulto dervų lange; antru paspaudimu atšaukiamas; „👎“ nėra."""
    p = namai
    p.click('#resinsViewButton')
    p.until("commState===''&&commList&&commList.length===3")
    p.click('[data-a="exall"]')
    like = p.page.locator('[data-a="like:p0000000007"]')
    see = lambda page='': (p.js("rz.page='%s';resinsDraw()" % page), p.wait(300))
    for at in ('', 'elegoo standard 2.0'):
        see(at)
        assert like.count() == 0                             # not on the printer: nobody can say how it prints
    p.click('[data-a="inst:p0000000007"]')
    p.until("resinRows.some(r=>/^Elegoo/.test(r.display))")
    p.wait(600)
    see()
    assert like.get_attribute('aria-pressed') == 'false' and '👎' not in p.text('rzBody')
    like.click()
    p.until("commVoteOf('p0000000007')===1")
    p.wait(300)
    for at in ('', 'elegoo standard 2.0'):
        see(at)
        assert like.count() == 1 and like.get_attribute('aria-pressed') == 'true'
    p.click('#homeViewButton')
    p.click('#homeResinButton')                              # and in the window on the Dashboard, which stays open
    p.wait(400)
    mine, was = p.page.locator('#resinModalList [data-a="like:p0000000007"]'), p.js('resinSel')
    assert mine.get_attribute('aria-pressed') == 'true' and p.page.locator('#resinModalList .rzUp').count() < p.js('resinRows.length')
    fits = p.js("[...document.querySelectorAll('#resinModalList .rbRow')].every(r=>r.scrollWidth<=r.clientWidth)")
    mine.click()
    p.until("commVoteOf('p0000000007')===0")
    assert fits and p.visible('#resinModal') and p.js('resinSel') == was
    assert [b['v'] for path, b in SENT if path.endswith('/vote')] == [1, 0]


@pytest.mark.stendas('its own fake printer')
def test_du_irenginiai_zino_ta_pati(browser, tmp_path):
    """Kompiuteryje įdiegta kito savininko derva, pasidalinta sava: telefonas rodo tą patį autorių, būseną ir atsakymą; pašalinus viename, antrame nelieka."""
    srv, ctx = mock_printer.serve(tmp_path / 'card'), []
    f = srv.card.root / 'tmlab' / 'community.json'

    def device():
        c = browser.new_context()
        ctx.append(c)
        c.route(COMM, comm_route)
        p = c.new_page()
        p.goto('http://127.0.0.1:%d/' % srv.server_port)
        p.wait_for_function('statusData&&resinRowsLoaded')
        return p

    def library(p):
        p.evaluate("resinsGo('lib')")
        p.wait_for_function("commList&&commState===''")
        p.wait_for_timeout(500)

    try:
        pc = device()
        library(pc)
        assert not f.exists()                                    # only looking writes nothing to the card
        pc.evaluate("rzInstall('p0000000007')")
        pc.wait_for_function("resinRows.some(r=>r.display==='Elegoo Standard 2.0')")
        name = pc.evaluate("resinRows.find(r=>r.display==='Elegoo Standard 2.0').name")
        pc.evaluate("commSync()")
        assert json.loads(f.read_text('utf-8'))['from'][name]['by'] == 'mk3d' and not json.loads(f.read_text('utf-8'))['key']
        # a share sent from the computer, as the form leaves it
        MINE[:] = [dict(id='pmine000001', local_name='fast', display='Fast', status='published', reason='', created=1)]
        pc.evaluate("()=>{commLs('tmCommunityWait',['pmine000001']);return commSync()}")
        key = json.loads(f.read_text('utf-8'))['key']
        assert key == pc.evaluate('commKey()')

        tel = device()
        tel.evaluate('commAnswers()')
        tel.wait_for_function('commNews.length===1')             # the answer is here too, asked with the same key
        assert tel.evaluate('commKey()') == key and SENT[-1][1]['key'] == key
        library(tel)
        page = "([n])=>{resinsGo('lib',resinsOf(n));return $('rzBody').innerText}"
        assert 'by mk3d' in tel.evaluate(page, [name]) and 'Yours' not in tel.evaluate(page, [name])
        assert tel.evaluate("n=>rzOrig(rzP(n)).id", name) == 'p0000000007'   # so removing it says it can be installed again
        tel.evaluate("()=>{commSeen();return commSync()}")
        pc.evaluate("commSync()")
        assert pc.evaluate("commLs('tmCommunityWait')") == []    # read on the phone: not shown on the computer again

        # A phone that had shared with a key of its own before: that key is kept and asked with as well
        tel.evaluate("()=>{localStorage.setItem('tmCommunityKey','f'.repeat(32));localStorage.setItem('tmCommunityUsed','1');return commSync()}")
        assert tel.evaluate('commKey()') == key and json.loads(f.read_text('utf-8'))['old'] == ['f' * 32]
        SENT.clear()
        pc.evaluate("commLoad()")                                # read once more by itself: something has changed
        pc.wait_for_function("commState===''")
        assert {b['key'] for path, b in SENT if path == '/v1/mine'} == {key, 'f' * 32}
        f.write_text(json.dumps(dict(json.loads(f.read_text('utf-8')), **{'from': {name: {'id': 123}}})), 'utf-8')
        pc.evaluate("commSync()")                                # a broken entry is not believed
        assert json.loads(f.read_text('utf-8'))['from'][name]['id'] == 'p0000000007'

        # Unpublished: still that owner's profile, on both
        for p in (pc, tel):
            p.evaluate("commList=commList.filter(x=>x.id!=='p0000000007')")
            t = p.evaluate(page, [name])
            assert 'by mk3d' in t and 'Yours' not in t and p.locator('#rzBody [data-a^="like:"]').count() == 0

        # Removed on the phone: a resin of the same name made later is the user's own on the computer as well
        tel.evaluate("n=>commSetFrom(n,'')", name)
        pc.evaluate("commSync()")
        assert pc.evaluate("n=>!commFrom()[n]", name) and 'Yours' in pc.evaluate(page, [name])

        # The wizard never sees the file, and a card without it gets it back
        assert 'community.json' not in tel.evaluate("fetch('/api/lab/files').then(r=>r.text())")
        f.unlink()
        pc.evaluate("commSync()")
        assert json.loads(f.read_text('utf-8'))['key'] == key
    finally:
        for c in ctx:
            c.close()
        srv.shutdown()
