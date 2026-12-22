"""TinyMaker Community, the part parts/community.js keeps: sharing a profile,
installing one (new or over an existing profile), the vote and the details
window. The list of resins is the Resins page and is tested there. The
community server answers with fixed data (marker `tinklas`) and remembers
what it was sent (SENT), so the tests see exactly what left the browser."""
import json

import pytest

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


def share(n, display, lh, t, nick='', up=0, down=0, verified=False, day=10):
    d = '2026-12-%02d' % day
    return dict(id='p%010d' % n, nick=nick, display=display, vals=vals(lh, t), notes='', model=None, photos=1,
                verified=verified, created=d, published=d, installs=0, up=up, down=down)


SHARES = [share(1, 'Sunlu Toughness', 0.05, 12, nick='printnerd'),
          share(2, 'Sunlu Toughness', 0.05, 14),
          share(7, 'Elegoo Standard 2.0', 0.05, 8.5, nick='mk3d', verified=True, day=20)]
SENT = []      # (path, body) of every POST the browser made
VOTES = {}     # profile id -> this printer's vote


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
            VOTES[path.split('/')[3]] = body['v']
    if path == '/v1/meta':
        return r.fulfill(json=META, headers=CORS)
    if path == '/v1/profiles':
        if r.request.method == 'POST':
            return r.fulfill(json={'ok': True, 'id': 'p9999999999'}, headers=CORS)
        return r.fulfill(json={'ok': True, 'profiles': SHARES}, headers=CORS)
    if path == '/v1/mine':
        acts = [{'pid': k, 'kind': 'v', 'v': v} for k, v in VOTES.items() if v]
        return r.fulfill(json={'ok': True, 'shares': [], 'acts': acts}, headers=CORS)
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


def loaded(p):
    p.js("commLoad(true)")
    p.until("commState===''&&commList&&commList.length===%d" % len(SHARES))


def modal(p):
    return p.js("document.querySelector('#commModal .modalCard').innerText")


def buttons(p):
    return p.js("[...document.querySelectorAll('#commModal .modalBtns button')].map(b=>b.textContent)")


@pytest.mark.tinklas(COMM, comm_route)
def test_busenos_tekstai(namai):
    """Dalijimosi būsena trumpai: peržiūroje, paskelbtas, patikrintas, nepaskelbtas, paslėptas."""
    got = namai.js("""[{status:'pending'},{status:'published'},{status:'published',verified:true},
        {status:'rejected'},{status:'hidden'}].map(commShareLabel)""")
    assert got == ['In review', 'Shared', 'Shared · verified', 'Not published', 'Hidden']


@pytest.mark.tinklas(COMM, comm_route)
def test_detales_langas(namai):
    """Detalių langas: patikrintas profilis be įspėjimo, nepatikrintas su įspėjimu; balso nėra, kol neįdiegta."""
    p = namai
    loaded(p)
    p.js("commDetail(commList.find(e=>e.id==='p0000000007'))")
    t = modal(p)
    assert 'Elegoo Standard 2.0' in t and 'verified by TinyMakerWiFi' in t and 'by mk3d' in t
    assert 'not tested by TinyMakerWiFi' not in t
    assert p.js("document.querySelectorAll('#commModal img').length") == 1
    p.js("commDetail(commList.find(e=>e.id==='p0000000002'))")
    t = modal(p)
    assert 'not tested by TinyMakerWiFi' in t and 'Printed with it?' not in t
    assert buttons(p) == ['Close', 'Install']
    p.page.keyboard.press('Escape')
    assert not p.visible('#commModal')


@pytest.mark.stendas('installs a profile on the printer')
@pytest.mark.tinklas(COMM, comm_route)
def test_idiegimas(namai):
    """commInstall: naujas profilis gauna laisvą vardą, su replace įrašoma ant esamo; commInstalledFrom randa šaltinį."""
    p = namai
    loaded(p)
    a = p.page.evaluate("async()=>{const n=resinRows.length;const s=await commInstall(commList[0]);await loadResinProfiles();"
                        "return {s,grew:resinRows.length-n,from:commInstalledFrom(s)&&commInstalledFrom(s).id}}")
    assert a['s'] == 'sunlu-toughness' and a['grew'] == 1 and a['from'] == 'p0000000001'
    b = p.page.evaluate("async()=>{const s=await commInstall(commList[1]);await loadResinProfiles();return s}")
    assert b == 'sunlu-toughness-2', 'a second install of the same resin must not overwrite the first'
    c = p.page.evaluate("async()=>{const n=resinRows.length;const s=await commInstall(commList[1],{replace:'sunlu-toughness'});"
                        "await loadResinProfiles();const r=resinById(s);"
                        "return {s,grew:resinRows.length-n,t:r.regularExposure,from:commInstalledFrom(s).id}}")
    assert c == {'s': 'sunlu-toughness', 'grew': 0, 't': 14, 'from': 'p0000000002'}
    assert [x[0] for x in SENT if x[0].endswith('/installed')] == [
        '/v1/profiles/p0000000001/installed', '/v1/profiles/p0000000002/installed', '/v1/profiles/p0000000002/installed']
    assert p.js("commInstalledFrom('no-such-profile')") is None


@pytest.mark.tinklas(COMM, comm_route)
def test_balsas(namai):
    """Įdiegus balsuojama vienu balsu: 👍 nusiunčia 1, antras paspaudimas balsą atšaukia (0)."""
    p = namai
    p.js("localStorage.setItem('tmCommunityInstalled',JSON.stringify({p0000000001:'sunlu-toughness'}))")
    loaded(p)
    p.js("commDetail(commList[0])")
    assert 'Printed with it?' in modal(p) and buttons(p)[-1] == 'Install again'
    p.click("#commModal button:has-text('Worked for me')")
    p.until("commVoteOf('p0000000001')===1")
    assert p.js("[...document.querySelectorAll('#commModal button')].find(b=>/Worked/.test(b.textContent)).style.borderColor") == 'var(--accent)'
    p.click("#commModal button:has-text('Worked for me')")
    p.until("commVoteOf('p0000000001')===0")
    assert [b['v'] for x, b in SENT if x.endswith('/vote')] == [1, 0]
    p.page.evaluate("()=>commVote(commList[1],-1)")
    assert p.js("commVoteOf('p0000000002')") == -1


@pytest.mark.tinklas(COMM, comm_route)
def test_dalijimasis(namai, tmp_path):
    """Dalijimosi langas: be varnelės ir be nuotraukos nesiunčia; su jomis išsiunčia profilį, nuotrauką ir testo modelį."""
    p = namai
    photo = tmp_path / 'test.png'
    photo.write_bytes(PNG)
    p.js("commShareForm(resinRows.find(r=>!r.builtin))")
    p.until("!!document.querySelector('#commModal input[type=checkbox]')")
    p.click("#commModal button:has-text('Share')")
    assert 'Tick the box above first.' in modal(p)
    p.click('#commModal input[type=checkbox]')
    p.click("#commModal button:has-text('Share')")
    assert 'Add a photo of the printed test model.' in modal(p)
    p.page.set_input_files("#commModal input[accept^='image']", str(photo))
    p.page.select_option('#commModal select >> nth=1', 'TM_laukimas')
    p.click("#commModal button:has-text('Share')")
    p.until("document.getElementById('commModal').classList.contains('hidden')")
    sent = [b for x, b in SENT if x == '/v1/profiles']
    assert len(sent) == 1
    body = sent[0]
    name = p.js("resinRows.find(r=>!r.builtin).name").encode()
    for part in (b'name="local_name"\r\n\r\n' + name, b'name="model_kind"\r\n\r\ntm',
                 b'name="model_ref"\r\n\r\nTM_laukimas', b'name="agree"\r\n\r\n1', b'name="photo"; filename="photo.jpg"'):
        assert part in body, part


@pytest.mark.tinklas(COMM, comm_route)
def test_dalijimasis_po_resin_lab(namai):
    """Resin lab ištestuota derva: testo nuotraukos rodomos su varnelėmis (dvi pažymėtos), pastabos matomame lauke, testų santrauka keliauja kartu."""
    p = namai
    p.js("""(()=>{const c=document.createElement('canvas');c.width=c.height=8;
      labCard='0.2.0';labUi={runs:()=>[{id:'r1',name:'x',from:resinRows.find(r=>!r.builtin).name,done:3,total:3,on:false,ph:'finished'}],
      share:async()=>{const b=await new Promise(k=>c.toBlob(k));return{photos:[b,b,b],notes:'Washed twice',lab:{v:'0.2.0',good:[],limits:[],notes:null,tests:[{key:'time',name:'Time',done:true,result:'12 s'}]}}}};
      commShareForm(resinRows.find(r=>!r.builtin))})()""")
    p.until("document.querySelectorAll('#commModal img').length===3")
    p.wait(300)
    ticks = "[...document.querySelectorAll('#commModal input[type=checkbox]')].map(c=>c.checked)"
    assert p.js(ticks) == [True, True, False, True, False]
    assert p.js("document.querySelector('#commModal textarea').value") == 'Washed twice' and p.js("document.querySelector('#commModal details').textContent") == 'What is in themTime: 12 s'
    p.shot('Po Resin lab', ('#commModal .modalCard',))
    p.click('#commModal input[type=checkbox] >> nth=1')
    p.click('#commModal input[type=checkbox] >> nth=4')
    p.click("#commModal button:has-text('Share')")
    p.until("document.getElementById('commModal').classList.contains('hidden')")
    body = [b for x, b in SENT if x == '/v1/profiles'][-1]
    assert body.count(b'name="photo"') == 1 and b'name="lab"' in body and b'Washed twice' in body


@pytest.mark.tinklas(COMM, comm_route)
def test_dvi_dalijimosi_formos(namai):
    """Kol kraunasi vienos dervos nuotraukos, atidaroma kitos forma: lieka tik antroji, su savo duomenimis."""
    p = namai
    p.js("""(()=>{const q=resinRows.find(r=>!r.builtin);window.LEISK=[];
      labCard='0.2.0';labUi={runs:()=>[{id:'r1',name:'x',from:q.name,done:3,total:3,on:false,ph:'finished'}],
      share:()=>new Promise(k=>LEISK.push(()=>k({photos:[],notes:'PIRMA',lab:null})))};
      commShareForm(q);})()""")
    p.until("LEISK.length===1")
    p.js("(()=>{commShareForm({...resinRows.find(r=>!r.builtin),name:'kita',display:'Kita derva'})})()")
    p.until("document.querySelectorAll('#commModal textarea').length===1")
    p.js("LEISK[0]()")
    p.wait(300)
    assert p.js("document.querySelectorAll('#commModal textarea').length") == 1
    assert p.js("document.querySelector('#commModal textarea').value") == '' and 'Kita derva' in modal(p)


@pytest.mark.tinklas(COMM, comm_down)
def test_serveris_nepasiekiamas(namai):
    """Serveris nepasiekiamas: dalijimosi langas tai pasako ir siūlo tik uždaryti."""
    p = namai
    p.js("commShareForm(resinRows.find(r=>!r.builtin))")
    p.until("/Could not reach/.test(document.querySelector('#commModal .modalCard').innerText)")
    assert buttons(p) == ['Close']
