"""The print flow on the demo printer: Start with its questions, the running
print, Pause / Resume / Stop, dry run, what locks while printing, and the
resume-after-power-loss banner. Stand only: these start prints."""
import pytest

pytestmark = pytest.mark.stendas('starts a print')

ROW = "#filesList .file[data-n='%s']"
PRINTING = "['Homing','Printing'].includes(document.getElementById('stateValue').textContent.trim())"


def first_model(p):
    return p.js("document.querySelector('#filesList .file').dataset.n")


def press_start(p, name):
    p.click(ROW % name)
    p.until("document.querySelector(%r)?.classList.contains('sel')" % (ROW % name))
    p.click(ROW % name + ' button.small')


def start(p, name=None):
    """Start from the SD list and answer both questions with yes; returns the model."""
    name = name or first_model(p)
    press_start(p, name)
    assert p.question() == 'Start this print?'
    p.answer('OK')
    assert p.question() == 'VAT filled full?'
    p.answer('Yes')
    p.until(PRINTING, timeout=30000)
    return name


def layer(p):
    return int(p.text('layerValue').split('/')[0])


def test_start_atsaukiamas(namai):
    """Start klausia „Start this print?“; „Cancel“ nieko nepradeda."""
    p = namai
    press_start(p, first_model(p))
    assert p.question() == 'Start this print?'
    p.answer('Cancel')
    p.wait(2000)
    assert p.state() == 'Idle'
    assert not p.visible('#printControls')


def test_start_spausdina(namai):
    """Start, OK ir „VAT filled full? Yes“: būsena „Printing“, sluoksnis auga, atsiranda Pause ir Stop, peržiūroje modelio vardas."""
    p = namai
    name = start(p)
    p.until("document.getElementById('stateValue').textContent.trim()==='Printing'")
    a = layer(p)
    p.wait(3000)
    assert layer(p) > a
    assert p.visible('#pauseButton') and p.visible('#stopButton')
    assert name in p.text('printPreviewTitle')
    p.shot('Spausdina: ' + name)


def test_spausdinant_uzrakinta(namai):
    """Spausdinant užrakinami Start, derva, Dry run ir SD kortelės rodyklė, o nustatymų laukai neredaguojami."""
    p = namai
    start(p)
    p.wait(1500)
    locked = p.js("""({start:[...document.querySelectorAll('#filesList .rowActions button')].every(b=>b.disabled),
      resin:document.getElementById('homeResinButton').disabled, dry:document.getElementById('dryRunToggle').disabled,
      sd:document.getElementById('sdToggle').disabled})""")
    assert all(locked.values()), locked
    p.click('#configViewButton')
    p.wait(1500)
    p.shot('Nustatymai spausdinant', ('#configView',))
    assert p.js("document.getElementById('cfgLayerHeight').disabled")


def test_pauze_ir_tesimas(namai):
    """Pause klausia ir sustabdo: būsena „Paused“, sluoksnis nebeauga; Resume klausia ir tęsia."""
    p = namai
    start(p)
    p.click('#pauseButton')
    assert p.question() == 'Pause this print?'
    p.answer('OK')
    p.until("document.getElementById('stateValue').textContent.trim()==='Paused'")
    a = layer(p)
    p.wait(2500)
    assert layer(p) == a
    p.shot('Pauzė')
    p.click('#resumeButton')
    assert p.question() == 'Resume this print?'
    p.answer('OK')
    p.until("document.getElementById('stateValue').textContent.trim()==='Printing'")
    p.wait(2500)
    assert layer(p) > a


def test_stop_atsaukiamas(namai):
    """Stop klausia; „Cancel“ palieka spausdinti."""
    p = namai
    start(p)
    p.click('#stopButton')
    assert p.question() == 'Stop this print?'
    p.answer('Cancel')
    p.wait(2000)
    assert p.js(PRINTING)


def test_stop(namai):
    """Stop ir „OK“: spausdinimas baigiasi, būsena „Idle“, Pause ir Stop dingsta, sąrašas vėl veikia."""
    p = namai
    start(p)
    p.click('#stopButton')
    p.question()
    p.answer('OK')
    p.until("document.getElementById('stateValue').textContent.trim()==='Idle'", timeout=30000)
    p.until("document.getElementById('printControls').classList.contains('hidden')")
    p.until("[...document.querySelectorAll('#filesList .rowActions button')].some(b=>!b.disabled)")
    p.shot('Sustabdyta')


def test_sausas_spausdinimas(namai):
    """Su įjungtu Dry run spaudinys eina, juosta „Dry run“ matoma, o sunaudota derva lieka 0."""
    p = namai
    p.click('#dryRunToggle')
    p.until("document.getElementById('dryRunToggle').dataset.on==='1'")
    start(p)
    p.wait(4000)
    assert p.visible('#dryRunBanner')
    assert p.text('resinValue').startswith('0.0')
    p.shot('Sausas spaudinys')


@pytest.mark.scenarijus('resume')
def test_tesimo_juosta_tesia(namai):
    """Po elektros dingimo: juosta rodo nutrauktą spaudinį; „Resume print“ su patvirtinimu tęsia nuo baigto sluoksnio."""
    p = namai
    p.until("!document.getElementById('resumeBanner').classList.contains('hidden')")
    assert '42 of 118' in p.text('resumeBannerInfo')
    p.shot('Tęsimo juosta')
    p.click('#resumeAcceptButton')
    assert p.question().startswith('Resume the interrupted print?')
    p.answer('OK')
    p.until(PRINTING, timeout=30000)
    p.until("document.getElementById('resumeBanner').classList.contains('hidden')")
    assert layer(p) >= 42


@pytest.mark.scenarijus('resume')
@pytest.mark.parametrize('btn,q', [('resumeLiftButton', 'Lift the plate'), ('resumeDiscardButton', 'Discard the interrupted')],
                         ids=['tik pakelti', 'atmesti'])
def test_tesimo_juosta_atmeta(namai, btn, q):
    """„Lift plate only“ ir „Discard“ klausia, o patvirtinus juosta dingsta ir spaudinys nepradedamas."""
    p = namai
    p.until("!document.getElementById('resumeBanner').classList.contains('hidden')")
    p.click('#' + btn)
    assert p.question().startswith(q)
    p.answer(p.js("[...document.querySelectorAll('#confirmButtons > *')].pop().textContent.trim()"))
    p.until("document.getElementById('resumeBanner').classList.contains('hidden')")
    p.wait(1500)
    assert p.state() == 'Idle'


def test_start_anyway_kai_mazai_dervos(namai):
    """Printeriui įspėjus apie mažą dervos likutį, „OK“ antrame klausime tikrai paleidžia spausdinimą."""
    p = namai
    p.js("""(()=>{const f=window.fetch;window.__st=[];window.fetch=(u,o)=>{u=String(u);
      if(u.includes('/api/print/start')){__st.push(u);
        if(!u.includes('force'))return Promise.resolve(new Response(JSON.stringify({ok:true,warning:'low_resin',vatRemainingMl:1})));}
      return f(u,o)};return 1})()""")
    n = p.js("api('/api/files').then(r=>r.items.find(i=>i.type==='model').name)")
    p.js("(()=>{startPrint(%r);return 1})()" % n)
    assert p.question().startswith('Start this print')
    p.js("(()=>{uiConfirmClose(true);return 1})()")
    p.until("document.getElementById('confirmText').textContent.startsWith('VAT filled')")
    p.answer('No')
    p.until("document.getElementById('confirmText').textContent.startsWith('Low resin')&&!document.getElementById('confirmModal').classList.contains('hidden')", 20000)
    p.js("(()=>{uiConfirmClose(true);return 1})()")
    p.until("statusData.busy", 15000)
    assert p.js("__st.length") == 2 and 'force=1' in p.js("__st[1]")
