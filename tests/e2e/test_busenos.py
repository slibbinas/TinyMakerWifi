"""The state table: in each printer state every control of the dashboard is as the table says (busenos.json,
agreed with V), and after each action + event pair it lands where the table says. BUSENOS_RASYTI=<file> writes
what the page shows instead of checking it.

States no click can reach (Web control off, no SD card, a refill pause, a stop or an unpack in progress, a lost
connection) are set on the demo printer through its test hook tmDemo (scripts/dev/demo_shim.js): the environment,
not user input. The demo printer lives in the page, so a reload starts it afresh: there is no reload event."""
import json
import os
import pathlib

import pytest

from busenos import read

pytestmark = pytest.mark.stendas('starts prints and changes the demo printer')
SPEC = pathlib.Path(__file__).with_name('busenos.json')
ROW = '#filesList .file[data-n]'
STATE = "document.getElementById('stateValue').textContent.trim()"


def force(p, **kw):
    p.js('tmDemo.force=%s' % json.dumps(kw))


def start(p):
    row = p.js("document.querySelector(%r).dataset.n" % ROW)
    sel = "#filesList .file[data-n='%s']" % row
    p.click(sel)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % sel)
    p.click(sel + ' button.small')
    p.question()
    p.answer('OK')
    p.question()
    p.answer('Yes')
    p.until("['Homing','Printing'].includes(%s)" % STATE, timeout=30000)


def st_stovi(p):
    pass


def st_modelis(p):
    p.click(ROW)
    p.until('!!dashPreviewName', timeout=30000)


def st_sausas(p):
    p.click('#dryRunToggle')
    p.until("document.getElementById('dryRunToggle').dataset.on==='1'")


def st_homing(p):
    start(p)
    force(p, state='Homing', stateCode=0, currentLayer=0, layerText='0 / 118')


def st_spausdina(p):
    start(p)
    p.until("%s==='Printing'" % STATE)


def st_pauze(p):
    st_spausdina(p)
    p.click('#pauseButton')
    p.question()
    p.answer('OK')
    p.until("%s==='Paused'" % STATE)


def st_pauzuoja(p):
    st_spausdina(p)
    force(p, pausing=True, state='Pausing', stateCode=5, canPause=False)


def st_pildyti(p):
    st_pauze(p)
    force(p, refillPending=True, state='Refill resin', stateCode=10, vatLow=True)


def st_stabdo(p):
    st_spausdina(p)
    force(p, stopping=True, state='Canceling', stateCode=4, canPause=False, canResume=False, canStop=False)


def st_sausas_spaud(p):
    st_sausas(p)
    start(p)


def st_ispakuoja(p):
    force(p, busy=True, sdJob='import', sdJobName='Tooth.sl1')


def st_be_web(p):
    force(p, webControl=False)


def st_be_sd(p):
    force(p, sdReady=False, sdText='No card')


def st_be_dervos(p):
    force(p, resinSet=False)


def st_tesimas(p):
    p.until("!document.getElementById('resumeBanner').classList.contains('hidden')")


def st_be_rysio(p):
    p.js('tmDemo.offline=true')
    p.wait(8000)


STATES = [
    ('stovi', st_stovi), ('modelis', st_modelis), ('sausas', st_sausas), ('homing', st_homing),
    ('spausdina', st_spausdina), ('pauzuoja', st_pauzuoja), ('pauze', st_pauze), ('pildyti', st_pildyti),
    ('stabdo', st_stabdo), ('sausas_spaud', st_sausas_spaud), ('ispakuoja', st_ispakuoja),
    ('be_web', st_be_web), ('be_sd', st_be_sd), ('be_dervos', st_be_dervos),
    pytest.param('tesimas', st_tesimas, marks=pytest.mark.scenarijus('resume')),
    ('be_rysio', st_be_rysio),
]


def check(kind, name, got):
    out = os.environ.get('BUSENOS_RASYTI')
    if out:
        f = pathlib.Path(out)
        d = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
        d.setdefault(kind, {})[name] = got
        f.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
        return
    want = json.loads(SPEC.read_text(encoding='utf-8'))[kind][name]
    bad = ['%s: %s, turi būti %s' % (k, got.get(k), v) for k, v in want.items() if got.get(k) != v]
    assert not bad, name + ': ' + '; '.join(bad)


@pytest.mark.parametrize('name,setup', STATES)
def test_busena(namai, name, setup):
    """Printerio būsenoje kiekvienas pulto valdiklis toks, kaip sutarta būsenų lentelėje."""
    p = namai
    setup(p)
    p.wait(2500)
    p.shot(name)
    check('busenos', name, read(p))


def ev_stop(p):
    p.click('#stopButton')
    p.question()
    p.answer('OK')


def ev_nustatymai(p):
    p.click('#configViewButton')
    p.wait(1000)
    p.click('#homeViewButton')


def ev_baigesi(p):
    p.js('tmDemo.finish()')


def ev_rysys(p):
    p.js('tmDemo.offline=true')
    p.wait(6000)
    p.js('tmDemo.offline=false')


ACTIONS = [('spausdina', st_spausdina), ('pauze', st_pauze), ('sausas_spaud', st_sausas_spaud),
           pytest.param('tesimas', lambda p: (st_tesimas(p), p.click('#resumeAcceptButton'), p.question(),
                                              p.answer('OK')), marks=pytest.mark.scenarijus('resume'))]
EVENTS = [('stop', ev_stop), ('nustatymai', ev_nustatymai), ('baigesi', ev_baigesi),
          ('rysys', ev_rysys)]


@pytest.mark.parametrize('ev,event', EVENTS)
@pytest.mark.parametrize('act,setup', ACTIONS)
def test_ivykis(namai, act, setup, ev, event):
    """Po veiksmo ir įvykio pultas atsiduria ten, kur sutarta būsenų lentelėje."""
    p = namai
    setup(p)
    p.wait(1500)
    event(p)
    p.wait(4000)
    p.shot(act + '+' + ev)
    check('ivykiai', act + '+' + ev, read(p))
