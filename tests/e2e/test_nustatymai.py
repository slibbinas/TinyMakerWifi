"""Settings: Print values and their limits, resin profiles, calibration,
Network and Notifications switches, boot animation, backup and restore, the
Update section. Cases that change the printer are stand only."""
import json

import pytest

WRITES = 'changes the printer settings'
CFG = "fetch('/api/config',{cache:'no-store'}).then(r=>r.json())"


def pane(p, name):
    p.click('#configViewButton')
    p.wait(500)
    p.click("#cfgNav a[data-pane='%s']" % name)
    p.wait(500)


def val(p, el_id):
    return p.js("document.getElementById(%r).value" % el_id)


def msg(p):
    return p.text('statusMsg')


def prompt(p, text):
    """Answer the dashboard's own text prompt by typing into it."""
    p.page.wait_for_selector('#promptModal:not(.hidden)', timeout=10000)
    p.type_into('#promptInput', text)
    p.click('#promptOk')
    p.wait(800)


# ---------- Print ----------

def test_print_reiksmes_is_printerio(namai):
    """Print skiltyje rodomos tos pačios reikšmės, kurias saugo printeris."""
    p = namai
    pane(p, 'print')
    c = p.js(CFG)
    shown = {k: float(val(p, i)) for k, i in (('layerHeight', 'cfgLayerHeight'), ('baseExposure', 'cfgBaseExposure'),
                                               ('regularExposure', 'cfgRegularExposure'), ('baseLayers', 'cfgBaseLayers'),
                                               ('vatMl', 'cfgVatMl'))}
    p.shot('Print', ('#configView',))
    assert shown == {k: float(c[k]) for k in shown}, (shown, c)


@pytest.mark.stendas(WRITES)
def test_riba_neleidzia_issaugoti(namai):
    """Reikšmė už ribų (ekspozicija 99 s) neišsaugoma: naršyklė parodo ribą, printerio reikšmė nepasikeičia."""
    p = namai
    pane(p, 'print')
    before = p.js(CFG)['regularExposure']
    p.type_into('#cfgRegularExposure', '99')
    p.click('#pane-print [type=submit]')
    p.wait(1000)
    assert p.js("document.getElementById('cfgRegularExposure').validationMessage")
    assert msg(p) != 'Config saved.'
    assert p.js(CFG)['regularExposure'] == before


@pytest.mark.stendas(WRITES)
def test_issaugoma_ir_islieka(namai):
    """„Save printer settings“ išsaugo naują reikšmę: grįžus į nustatymus ji ateina iš printerio."""
    p = namai
    pane(p, 'print')
    p.type_into('#cfgRegularExposure', '12.5')
    p.click('#pane-print [type=submit]')
    p.until("document.getElementById('statusMsg').textContent.includes('Config saved')")
    p.click('#homeViewButton')
    p.wait(500)
    pane(p, 'print')
    assert float(val(p, 'cfgRegularExposure')) == 12.5
    assert p.js(CFG)['regularExposure'] == 12.5


def test_pakeitimas_atmetamas(namai):
    """Pakeitus reikšmę atsiranda „Discard“; jį paspaudus grįžta profilio reikšmė (printeryje nieko neįrašoma)."""
    p = namai
    pane(p, 'print')
    before = val(p, 'cfgRegularExposure')
    p.type_into('#cfgRegularExposure', '9.5')
    assert p.visible('#resinDiscardButton')
    p.click('#resinDiscardButton')
    p.wait(400)
    assert val(p, 'cfgRegularExposure') == before
    assert not p.visible('#resinDiscardButton')


@pytest.mark.stendas(WRITES)
def test_derva_save_as(namai):
    """„Save as…“ paklausia vardo; įvedus jį ekrane esančios reikšmės išsaugomos naujame profilyje, ir jis tampa pasirinktu."""
    p = namai
    pane(p, 'print')
    p.type_into('#cfgRegularExposure', '10.5')
    p.click('#resinSaveAsButton')
    prompt(p, 'Mano derva')
    p.until("document.getElementById('statusMsg').textContent.includes('Saved as')")
    assert p.text('cfgResinName').startswith('Mano derva')
    assert '10.5s' in p.text('cfgResinName')
    assert p.visible('#resinRenameButton')
    p.shot('Naujas profilis', ('#configView',))


@pytest.mark.stendas(WRITES)
def test_derva_save_as_atsaukiamas(namai):
    """„Save as…“ ir „Cancel“: naujas profilis nesukuriamas."""
    p = namai
    pane(p, 'print')
    n = len(p.js("fetch('/api/resin-profile').then(r=>r.json())")['profiles'])
    p.click('#resinSaveAsButton')
    p.page.wait_for_selector('#promptModal:not(.hidden)')
    p.click('#promptCancel')
    p.wait(800)
    assert not p.visible('#promptModal')
    assert len(p.js("fetch('/api/resin-profile').then(r=>r.json())")['profiles']) == n


@pytest.mark.stendas(WRITES)
def test_derva_pervadinama(namai):
    """Savo profilį „Rename…“ pervadina: pasirinkta derva rodoma nauju vardu."""
    p = namai
    pane(p, 'print')
    p.click('#resinSaveAsButton')
    prompt(p, 'Mano derva')
    p.until("document.getElementById('resinRenameButton').offsetWidth>0")
    p.click('#resinRenameButton')
    prompt(p, 'Pervadinta')
    p.until("document.getElementById('statusMsg').textContent.includes('Renamed')")
    assert p.text('cfgResinName').startswith('Pervadinta')


@pytest.mark.stendas(WRITES)
def test_derva_save(namai):
    """„Save“ įrašo pakeistą reikšmę į pasirinktą profilį."""
    p = namai
    pane(p, 'print')
    p.type_into('#cfgRegularExposure', '9')
    p.click('#resinSaveButton')
    p.until("document.getElementById('statusMsg').textContent.includes('Saved into')")
    prof = [x for x in p.js("fetch('/api/resin-profile').then(r=>r.json())")['profiles'] if x['name'] == 'fast'][0]
    assert prof['regularExposure'] == 9


@pytest.mark.stendas(WRITES)
def test_vonele_pasverta(namai):
    """Kalibravimas: įvedus vonelės svorį rodomas likutis ml, o „Set“ jį perkelia į pradžios „Resin left“."""
    p = namai
    pane(p, 'print')
    p.type_into('#vatWeighG', '62')
    shown = p.text('vatWeighMl')
    assert shown not in ('', '-')
    p.click('#vatWeighButton')
    p.until("document.getElementById('vatValue').textContent.startsWith(%r)" % shown)


@pytest.mark.stendas(WRITES)
def test_numatytosios_klausia(namai):
    """„Reset to defaults“ klausia; „Cancel“ nieko nekeičia, „OK“ atstato be klaidos."""
    p = namai
    pane(p, 'backup')
    before = p.js(CFG)
    p.click('#configDefaultsButton')
    assert p.question().startswith('Reset config to defaults')
    p.answer('Cancel')
    p.wait(800)
    assert p.js(CFG) == before
    p.click('#configDefaultsButton')
    p.question()
    p.answer('OK')
    p.wait(1500)
    assert 'error' not in msg(p).lower()


# ---------- Network ----------

@pytest.mark.parametrize('box,fields', [('cfgMqttEnabled', 'mqttFields'), ('cfgConnectEnabled', 'connectFields')],
                         ids=['MQTT', 'Connect'])
def test_jungiklis_rodo_laukus(namai, box, fields):
    """Network: įjungus MQTT ar Connect atsiranda jų laukai, išjungus dingsta (neišsaugoma)."""
    p = namai
    pane(p, 'network')
    was = p.js("document.getElementById(%r).checked" % box)
    for _ in range(2):
        p.click('#' + box)
        p.wait(300)
        assert p.visible('#' + fields) == p.js("document.getElementById(%r).checked" % box)
    assert p.js("document.getElementById(%r).checked" % box) == was


@pytest.mark.stendas('a wrong answer would turn the printer network off')
@pytest.mark.parametrize('box,q', [('cfgWifiEnabled', 'Turn WiFi off?'), ('cfgWebDashboardEnabled', 'Turn web control off?')],
                         ids=['WiFi', 'Web control'])
def test_tinklo_isjungimas_klausia(namai, box, q):
    """Išjungiant WiFi ar Web control klausiama; „Cancel“ grąžina varnelę."""
    p = namai
    pane(p, 'network')
    p.click('#' + box)
    assert p.question().startswith(q)
    p.answer('Cancel')
    p.wait(400)
    assert p.js("document.getElementById(%r).checked" % box)


# ---------- Notifications ----------

def test_pranesimu_kanalai(namai):
    """Notifications: Telegram, WhatsApp ir Discord kiekvienas rodo tik savo laukus, Off - jokių (neišsaugoma)."""
    p = namai
    pane(p, 'notif')
    for radio, shown in (('ntfTg', 'tgFields'), ('ntfWa', 'waFields'), ('ntfDc', 'dcFields'), ('ntfNone', None)):
        p.click('#' + radio)
        p.wait(300)
        vis = [f for f in ('tgFields', 'waFields', 'dcFields') if p.visible('#' + f)]
        assert vis == ([shown] if shown else []), radio


@pytest.mark.stendas('sends a message to a phone')
def test_bandomoji_zinute(namai):
    """Telegram: įvedus žetoną ir pokalbio ID „Send test message“ praneša, kad išsiųsta."""
    p = namai
    pane(p, 'notif')
    p.click('#ntfTg')
    p.type_into('#cfgTgToken', '123456:TEST-token-for-the-demo')
    p.type_into('#cfgTgChat', '987654')
    p.click('#tgTestButton')
    p.until("!/Sending/.test(document.getElementById('statusMsg').textContent)", timeout=15000)
    p.shot('Telegram', ('#configView',))
    assert 'error' not in msg(p).lower() and msg(p)


# ---------- Display ----------

@pytest.mark.stendas(WRITES)
def test_animacija_pasirenkama(namai):
    """Display: pasirinkus kitą įkrovos animaciją įsijungia „Save config“, o išsaugojus printeris ją įsimena."""
    p = namai
    pane(p, 'display')
    assert p.js("document.getElementById('bootAnimSaveButton').disabled")
    names = p.js("[...document.querySelectorAll('#bootAnimList > div > button:first-child')].map(b=>b.textContent)")
    i = next(i for i, t in enumerate(names) if t.startswith('Bunny'))
    p.click('#bootAnimList > div:nth-child(%d) > button:first-child' % (i + 1))
    p.wait(300)
    assert not p.js("document.getElementById('bootAnimSaveButton').disabled")
    p.click('#bootAnimSaveButton')
    p.until("fetch('/api/boot-anim').then(r=>r.json()).then(j=>j.selected==='bunny')")


# ---------- Backup ----------

@pytest.mark.stendas('the file would hold the printer\'s secrets')
def test_atsisiuntimas(namai, tmp_path):
    """„Download backup“ atsiunčia tinymaker-backup.json su nustatymais."""
    p = namai
    pane(p, 'backup')
    with p.page.expect_download() as d:
        p.click('#backupDownloadButton')
    f = tmp_path / d.value.suggested_filename
    d.value.save_as(f)
    data = json.loads(f.read_text())
    assert d.value.suggested_filename == 'tinymaker-backup.json'
    assert data['backupVersion'] >= 1 and 'regularExposure' in data


def restore(p, path):
    # EXCEPTION: the OS file dialog cannot be driven; the file goes to the
    # <input type=file> "Restore from file" opens, with the same change event.
    p.page.set_input_files('#restoreFile', str(path))


@pytest.mark.stendas(WRITES)
def test_atkurimas_is_failo(namai, tmp_path):
    """„Restore from file“ klausia ir, patvirtinus, nustatymai paimami iš failo."""
    p = namai
    pane(p, 'backup')
    with p.page.expect_download() as d:
        p.click('#backupDownloadButton')
    data = json.loads(open(d.value.path(), encoding='utf-8').read())
    data['regularExposure'] = 11.5
    f = tmp_path / 'atkurti.json'
    f.write_text(json.dumps(data))
    restore(p, f)
    assert p.question().startswith('Restore all settings from atkurti.json')
    p.answer('OK')
    p.until("fetch('/api/config').then(r=>r.json()).then(c=>c.regularExposure===11.5)")
    p.wait(800)
    assert 'error' not in msg(p).lower()


@pytest.mark.stendas(WRITES)
def test_atkurimas_atsaukiamas(namai, tmp_path):
    """„Restore from file“ ir „Cancel“: nustatymai nepasikeičia."""
    p = namai
    pane(p, 'backup')
    before = p.js(CFG)
    f = tmp_path / 'atkurti.json'
    f.write_text(json.dumps({'backupVersion': 1, 'regularExposure': 11.5}))
    restore(p, f)
    p.question()
    p.answer('Cancel')
    p.wait(800)
    assert p.js(CFG) == before


@pytest.mark.stendas(WRITES)
def test_atkurimas_blogas_failas(namai, tmp_path):
    """Ne atsarginės kopijos failas atmetamas su aiškia klaida, nustatymai nepasikeičia."""
    p = namai
    pane(p, 'backup')
    before = p.js(CFG)
    f = tmp_path / 'ne-kopija.json'
    f.write_text('{"hello": 1}')
    restore(p, f)
    p.question()
    p.answer('OK')
    p.until("/backup file/i.test(document.getElementById('statusMsg').textContent)")
    assert p.js(CFG) == before


# ---------- Update ----------

def test_atnaujinimo_skiltis(namai):
    """Update skiltis rodo įdiegtą ir naujausią firmware bei slicerio modulio versiją ir būseną (ne „Checking…“)."""
    p = namai
    pane(p, 'update')
    p.until("!/Checking/.test(document.getElementById('updMsg').textContent)", timeout=30000)
    vals = {k: p.text(k) for k in ('updInstalled', 'updLatest', 'updMsg', 'slmLatest')}
    p.shot('Update', ('#configView',))
    assert all(v and v != '-' for v in vals.values()), vals


@pytest.mark.stendas('the demo printer is always up to date')
def test_naujausia_uzrakinta(namai):
    """Kai įdiegta naujausia versija, „Install latest“ neaktyvus."""
    p = namai
    pane(p, 'update')
    p.until("/up to date/.test(document.getElementById('updMsg').textContent)", timeout=30000)
    assert p.js("document.getElementById('updInstallLatest').disabled")


@pytest.mark.stendas('one wrong answer would flash the printer')
def test_firmware_failas_atsaukiamas(namai, tmp_path):
    """Firmware failo pasirinkimas klausia „Flash …?“; „Cancel“ nieko į printerį nesiunčia."""
    p = namai
    pane(p, 'update')
    sent = []
    p.page.on('request', lambda r: sent.append(r.url) if '/update' in r.url and r.method == 'POST' else None)
    f = tmp_path / 'firmware.bin'
    f.write_bytes(b'\xe9' + b'\0' * 4095)
    # The click is real; only the OS file dialog's answer comes from the test.
    with p.page.expect_file_chooser() as fc:
        p.click('#updUploadButton')
    fc.value.set_files(str(f))
    assert p.question().startswith('Flash firmware.bin')
    p.answer('Cancel')
    p.wait(1500)
    assert not sent
    assert not p.js("document.getElementById('updUploadButton').disabled")


# ---------- Even light ----------

EVEN = "fetch('/api/evenlight',{cache:'no-store'}).then(r=>r.json())"
EVEN_COUNTS = [3, 5, 6, 6, 4, 4, 6, 7, 7, 6, 4, 6, 7, 7, 6, 3, 5, 6, 6, 5]


EVEN_PCT = [100, 70, 60, 70, 83, 83, 50, 50, 50, 60, 83, 50, 50, 50, 50, 100, 60, 60, 60, 83]
EVEN_IDLE = "!statusData.busy&&!uiBusy()"


def even_do(p, act):
    p.click("#evenBody [data-a='%s']" % act)


def even_open(p, act='cal'):
    pane(p, 'print')
    p.until("!!document.querySelector('#evenBtns [data-ev=%s]')" % act)
    p.click('#evenBtns [data-ev=%s]' % act)
    p.until("!document.getElementById('evenModal').classList.contains('hidden')")


def even_counts(p, counts):
    """The marked place moves on by itself: only the numbers are tapped."""
    for n in counts:
        p.click("#evenBody [data-n='%d']" % n)
    assert p.js("JSON.stringify(evenUi.a)") == json.dumps(counts, separators=(',', ':'))


def even_seed(p, dates):
    """Calibrations already in the printer, the first date the newest and in use."""
    for d in reversed(dates):
        p.js("evenPost({pct:'%s',date:'%s',top_ds:100,enabled:1}).then(()=>1)" % (','.join(map(str, EVEN_PCT)), d))


@pytest.mark.stendas(WRITES)
def test_even_light_kalibravimas(namai):
    """Nekalibruotame printeryje varnelė užrakinta; „Next“ laukia visų 20 vietų, uždarytas langas
    skaičius išsaugo, „Turn on“ įrašo žemėlapį, o patikra jį pataiso ir senas lieka istorijoje."""
    p = namai
    even_open(p)
    assert p.js("document.getElementById('cfgEvenLight').disabled") and 'Not calibrated' in p.text('evenState')
    p.shot('Even light: testo spausdinimas', ('.evenCard',))
    even_do(p, 'have')
    for n in EVEN_COUNTS[:5]:
        p.click("#evenBody [data-n='%d']" % n)
    assert '5 of 20 counted' in p.text('evenBody') and p.js("document.querySelector(\"#evenBody [data-a='result']\").disabled")
    p.shot('Even light: skaičiavimas', ('.evenCard',))
    even_do(p, 'close')
    assert 'count the squares' in p.text('evenState') and 'the test is printed' in p.text('evenBanner')
    even_open(p, 'count')
    for n in EVEN_COUNTS[5:]:
        p.click("#evenBody [data-n='%d']" % n)
    assert p.js("JSON.stringify(evenUi.a)") == json.dumps(EVEN_COUNTS, separators=(',', ':'))
    even_do(p, 'result')
    assert '2.0× more light' in p.text('evenBody')
    p.shot('Even light: rezultatas', ('.evenCard',))
    even_do(p, 'on')
    p.until("document.getElementById('evenModal').classList.contains('hidden')")
    e = p.js(EVEN)
    assert e['calibrated'] and e['enabled'] and e['pct'][0] == 100 and e['pct'][7] == 51 and len(e['history']) == 1
    assert not p.js("document.getElementById('cfgEvenLight').disabled") and 'Calibrated' in p.text('evenState')
    p.shot('Even light: sukalibruota', ('.evenBox',))
    # the check: one corner still grows fewer squares, the middle more
    even_open(p, 'chk')
    even_do(p, 'have')
    even_counts(p, [5, 5, 5, 5, 4, 5, 6, 7, 6, 5, 5, 6, 6, 6, 5, 5, 5, 5, 5, 3])
    even_do(p, 'result')
    assert 'differ by 4 squares' in p.text('evenBody')
    even_do(p, 'fix')
    p.until("document.getElementById('evenModal').classList.contains('hidden')")
    f = p.js(EVEN)
    assert f['pct'][7] < e['pct'][7] and f['pct'][19] > e['pct'][19] and max(f['pct']) == 100
    assert len(f['history']) == 2 and f['history'][1]['pct'] == e['pct']


@pytest.mark.stendas(WRITES)
def test_even_light_sviesa_lygi(namai):
    """Lygi šviesa, kai senas kalibravimas dar įjungtas: „Cancel“ jį palieka, „Turn even light off“
    išjungia ir palieka istorijoje. Be įjungto kalibravimo langas siūlo tik „Done“."""
    p = namai
    even_seed(p, ['2026-12-30 14:20'])
    p.js("evenLoad()")
    for act, on in (('cancel', True), ('off', False)):
        even_open(p)
        even_do(p, 'have')
        even_counts(p, [5] * 20)
        even_do(p, 'result')
        assert 'from 2026-12-30 14:20 is still on' in p.text('evenBody')
        p.shot('Even light: šviesa lygi, senas kalibravimas įjungtas', ('.evenCard',))
        even_do(p, act)
        p.until("document.getElementById('evenModal').classList.contains('hidden')")
        e = p.js(EVEN)
        assert e['enabled'] is on and len(e['history']) == 1 and not p.js("!!evenJob()")
    assert not p.js("document.getElementById('cfgEvenLight').checked") and 'the same light everywhere' in p.text('evenState')
    # no "Redo" while even light is off: the window is opened as the settings button would
    p.js("evenOpen('cal')")
    p.until("!document.getElementById('evenModal').classList.contains('hidden')")
    even_do(p, 'have')
    even_counts(p, [5] * 20)
    even_do(p, 'result')
    assert 'Nothing to correct' in p.text('evenBody') and 'still on' not in p.text('evenBody')
    assert not p.js("!!document.querySelector(\"#evenBody [data-a='off']\")")
    even_do(p, 'cancel')


@pytest.mark.stendas(WRITES)
def test_even_light_istorija(namai):
    """Istorijoje galima grįžti į senesnį kalibravimą, į numatytąją šviesą ir ištrinti įrašą;
    naudojamo ištrinti negalima, o varnelė veikia iškart."""
    p = namai
    even_seed(p, ['2026-12-30 14:05', '2026-12-28', '2026-11-14'])
    p.js("loadConfig().then(()=>1)")
    even_open(p, 'hist')
    assert 'Default' in p.text('evenBody') and p.js("document.querySelectorAll('#evenBody [data-d]').length") == 2
    p.shot('Even light: istorija', ('.evenCard',))
    p.click("#evenBody [data-h='1']")
    even_do(p, 'use')
    p.until("evenInfo.use===1")
    assert '2026-12-28' in p.text('evenState')
    even_open(p, 'hist')
    p.click("#evenBody [data-h='-1']")
    even_do(p, 'use')
    p.until("!evenInfo.enabled")
    assert 'Default' in p.text('evenState') and not p.js("document.getElementById('cfgEvenLight').checked")
    p.shot('Even light: numatytoji šviesa', ('.evenBox',))
    # back to the one that was on, not to the newest; the history marks the same one
    assert '2026-12-28' in p.text('evenBtns')
    even_open(p, 'hist')
    assert p.js("[...document.querySelectorAll('#evenBody [data-h]')].filter(b=>b.textContent.includes('Last calibration')).map(b=>b.dataset.h).join()") == '1'
    even_do(p, 'close')
    p.click('#evenBtns [data-ev=last]')
    p.until("evenInfo.enabled&&evenInfo.use===1")
    even_open(p, 'hist')
    p.click("#evenBody [data-d='2']")
    even_do(p, 'keep')
    p.click("#evenBody [data-d='2']")
    p.shot('Even light: ar trinti', ('.evenCard',))
    even_do(p, 'del')
    p.until("evenInfo.history.length===2")
    even_do(p, 'close')
    p.click('#cfgEvenLight')
    p.until("!evenInfo.enabled")
    # the oldest goes, but never the one that was in use
    even_seed(p, ['2027-01-0%d' % d for d in (3, 2, 1)])
    p.js("evenPost({use:4,date:'2026-12-28'}).then(()=>1)")
    even_seed(p, ['2027-01-04'])
    assert [h['date'] for h in p.js(EVEN)['history']] == ['2027-01-04', '2027-01-03', '2027-01-02', '2027-01-01', '2026-12-28']


@pytest.mark.stendas(WRITES)
def test_even_light_testo_spausdinimas(namai):
    """„Print the test“ nusiunčia testo modelį, palaukia, kol printeris laisvas, ir paleidžia spausdinti
    be antro klausimo; geltonas pranešimas rodomas spausdinant ir kviečia skaičiuoti pabaigus."""
    p = namai
    even_seed(p, ['2026-12-28'])
    # the packed model must be a zip a plain reader opens: every entry of the directory points at its file
    z = p.js("""(async()=>{const u=new Uint8Array(await evenZip().arrayBuffer()),v=new DataView(u.buffer),e=u.length-22;
      let cd=v.getUint32(e+16,true),n=v.getUint16(e+10,true),ok=0,names=[];
      for(let k=0;k<n;k++){const nl=v.getUint16(cd+28,true),lo=v.getUint32(cd+42,true),nm=new TextDecoder().decode(u.subarray(cd+46,cd+46+nl));
        if(v.getUint32(lo,true)===0x04034b50&&new TextDecoder().decode(u.subarray(lo+30,lo+30+nl))===nm)ok++;names.push(nm);cd+=46+nl;}
      return [n,ok,names[0],names[38],names[39]].join(',')})()""")
    assert z == '40,40,1.png,39.png,config.ini'
    p.js("loadConfig().then(()=>1)")
    even_open(p)
    even_do(p, 'send')
    p.until("evenUi.stage<2&&!!document.querySelector('#evenBody .evenBar')")
    p.shot('Even light: testas siunčiamas', ('.evenCard',))
    p.until("evenUi.stage===2", 40000)
    assert p.js(EVEN)['measure'] is True and p.js(EVEN)['enabled'] is True
    p.shot('Even light: paruošta spausdinti', ('.evenCard',))
    even_do(p, 'start')
    assert p.question().startswith('VAT filled full')
    p.answer('No')
    p.until("statusData.busy&&statusData.model==='Even-light-test'", 15000)
    p.until("!document.getElementById('evenBanner').classList.contains('hidden')")
    assert 'calibration print' in p.text('evenBanner')
    p.shot('Even light: testas spausdinamas', ('#evenBanner',))
    p.js("(()=>{tmDemo.finish();return 1})()")
    p.until("document.getElementById('evenBanner').textContent.includes('Count the squares')", 20000)
    p.shot('Even light: laikas skaičiuoti', ('#evenBanner',))
    p.click('#evenBanner [data-ev=count]')
    p.until("!document.getElementById('evenModal').classList.contains('hidden')")
    even_counts(p, [0] + EVEN_COUNTS[1:])
    even_do(p, 'result')
    assert '1 place has no squares' in p.text('evenBody') and 'Print again at 16.0 s' in p.text('evenBody')
    even_do(p, 'count')
    p.click("#evenBody [data-z='0']")
    p.click("#evenBody [data-n='8']")
    even_do(p, 'result')
    assert 'all 8 squares grew' in p.text('evenBody') and 'Print again at 7.5 s' in p.text('evenBody')
    even_do(p, 'cancel')
    assert p.js(EVEN)['enabled'] is True and p.js("document.getElementById('evenBanner').classList.contains('hidden')")


@pytest.mark.stendas(WRITES)
def test_even_light_atsaukus_ir_sustabdzius(namai):
    """Atšaukus siuntimą ar sustabdžius testą nieko nelieka: išlyginimas ir kalibravimas tokie, kokie buvo."""
    p = namai
    even_seed(p, ['2026-12-28'])
    p.js("loadConfig().then(()=>1)")
    even_open(p)
    even_do(p, 'send')
    even_do(p, 'cancel')
    p.wait(4000)
    assert p.js("document.getElementById('evenModal').classList.contains('hidden')&&!evenJob()")
    p.until(EVEN_IDLE, 20000)
    even_open(p, 'chk')
    even_do(p, 'send')
    p.until("evenUi.stage===2", 40000)
    assert p.js(EVEN)['measure'] is False
    even_do(p, 'start')
    assert p.question().startswith('VAT filled full')
    p.answer('No')
    p.until("statusData.busy&&!document.getElementById('evenBanner').classList.contains('hidden')", 15000)
    assert 'check print' in p.text('evenBanner')
    p.js("api('/api/print/stop',{method:'POST'}).then(()=>1)")
    p.until("!evenJob()", 25000)
    assert p.js(EVEN)['enabled'] is True and p.js("document.getElementById('evenBanner').classList.contains('hidden')")


@pytest.mark.stendas(WRITES)
def test_even_light_pakeista_kitur(namai):
    """Kitame įrenginyje sukalibruota ar paleista: pultas nelūžta su sena istorija, o testas,
    paleistas iš SD sąrašo su išjungtu „Even light“, laikomas matavimu, ne patikra."""
    p = namai
    p.js("evenLoad()")
    assert p.js("evenInfo.history.length") == 0
    # another browser calibrates and turns the evening off; this one only reloads its settings
    p.js("api('/api/evenlight',{method:'POST',body:new URLSearchParams({pct:'%s',date:'2026-12-28',top_ds:100,enabled:0})}).then(()=>1)" % ','.join(map(str, EVEN_PCT)))
    p.js("evenFromConfig({evenLightCalibrated:true,evenLight:false,evenLightDate:'2026-12-28'})")
    assert p.js("evenInfo.history===undefined") and 'Calibrated' in p.text('evenState')
    p.js("evenLoad()")
    assert 'Default' in p.text('evenState')
    p.js("evenUpload(evenZip()).then(()=>1)")
    p.until("!uiBusy()&&!statusData.busy", 20000)
    p.wait(3000)
    p.js("evenPost({measure:0,top_ds:90}).then(()=>1)")
    p.js("api('/api/print/start?name=Even-light-test',{method:'POST'}).then(()=>1)")
    p.until("!!evenJob()", 20000)
    assert p.js("evenJob().k") == 'cal' and p.js("evenJob().top") == 9
