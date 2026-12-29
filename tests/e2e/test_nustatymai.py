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


def even_open(p):
    pane(p, 'print')
    p.until("document.getElementById('evenBtns').children.length>0")
    p.click('#evenBtns button')
    p.until("!document.getElementById('evenModal').classList.contains('hidden')")


def even_counts(p, key, counts):
    """Tap every place and pick its number, as a person does."""
    for i, n in enumerate(counts):
        p.click("#evenBody [data-z='%d']" % i)
        p.click("#evenBody [data-n='%d']" % n)
    assert p.js("JSON.stringify(evenUi.%s)" % key) == json.dumps(counts, separators=(',', ':'))


@pytest.mark.stendas(WRITES)
def test_even_light_kalibravimas(namai):
    """Nekalibruotame printeryje „Even light“ varnelė užrakinta; suvedus atspausdinto testo
    kvadratėlius ir paspaudus „Turn on even light“, printeris gauna žemėlapį, o patikros
    skaičiai jį pataiso."""
    p = namai
    pane(p, 'print')
    p.until("document.getElementById('evenBtns').children.length>0")
    assert p.js("document.getElementById('cfgEvenLight').disabled") and 'Not calibrated' in p.text('evenState')
    p.shot('Even light: nekalibruota', ('.evenBox',))
    p.click('#evenBtns button')
    p.until("!document.getElementById('evenModal').classList.contains('hidden')")
    p.shot('Even light: testo spausdinimas', ('.evenCard',))
    p.click("#evenBody [data-a='have']")
    even_counts(p, 'v', EVEN_COUNTS)
    p.click("#evenBody [data-a='result']")
    assert '2.0× more light' in p.text('evenBody')
    p.shot('Even light: rezultatas', ('.evenCard',))
    p.click("#evenBody [data-a='on']")
    p.until("evenUi.s===4")
    e = p.js(EVEN)
    assert e['calibrated'] and e['enabled'] and max(e['pct']) == 100 and e['pct'][0] == 100 and e['pct'][7] == 51
    # the check: one corner still grows fewer squares, the middle more
    p.click("#evenBody [data-a='have2']")
    even_counts(p, 'w', [5, 5, 5, 5, 4, 5, 6, 7, 6, 5, 5, 6, 6, 6, 5, 5, 5, 5, 5, 3])
    assert 'differ by 4 squares' in p.text('evenBody')
    p.click("#evenBody [data-a='fix']")
    p.until("evenUi.s===7")
    f = p.js(EVEN)
    assert f['pct'][7] < e['pct'][7] and f['pct'][19] > e['pct'][19] and max(f['pct']) == 100
    p.click("#evenBody [data-a='done']")
    p.click("#evenBody [data-a='close']")
    assert not p.js("document.getElementById('cfgEvenLight').disabled") and 'Calibrated' in p.text('evenState')
    p.shot('Even light: sukalibruota', ('.evenBox',))


@pytest.mark.stendas(WRITES)
def test_even_light_testo_spausdinimas(namai):
    """„Print the test“ pats nusiunčia testo modelį į kortelę, išjungia išlyginimą matavimui ir
    paklausia, ar pradėti spausdinti; per trumpas ar per ilgas laikas siūlo kartoti su kitu."""
    p = namai
    even_open(p)
    # the packed model must be a zip a plain reader opens: every entry of the directory points at its file
    z = p.js("""(async()=>{const u=new Uint8Array(await evenZip().arrayBuffer()),v=new DataView(u.buffer),e=u.length-22;
      let cd=v.getUint32(e+16,true),n=v.getUint16(e+10,true),ok=0,names=[];
      for(let k=0;k<n;k++){const nl=v.getUint16(cd+28,true),lo=v.getUint32(cd+42,true),nm=new TextDecoder().decode(u.subarray(cd+46,cd+46+nl));
        if(v.getUint32(lo,true)===0x04034b50&&new TextDecoder().decode(u.subarray(lo+30,lo+30+nl))===nm)ok++;names.push(nm);cd+=46+nl;}
      return [n,ok,names[0],names[38],names[39]].join(',')})()""")
    assert z == '40,40,1.png,39.png,config.ini'
    p.click("#evenBody [data-a='print']")
    p.until("!document.getElementById('confirmModal').classList.contains('hidden')", 40000)
    assert 'Start this print' in p.text('confirmText')
    assert 'Even-light-test' in p.js("fetch('/api/files').then(r=>r.json()).then(j=>j.items.map(i=>i.name).join(','))")
    assert p.js(EVEN)['enabled'] is False
    p.js("(()=>{uiConfirmClose(false);return 1})()")
    even_open(p)
    p.click("#evenBody [data-a='have']")
    even_counts(p, 'v', [0] + EVEN_COUNTS[1:])
    p.click("#evenBody [data-a='result']")
    assert '1 place has no squares' in p.text('evenBody') and 'Print again at 16.0 s' in p.text('evenBody')
    p.click("#evenBody [data-a='back2']")
    even_counts(p, 'v', [8] + EVEN_COUNTS[1:])
    p.click("#evenBody [data-a='result']")
    assert 'all 8 squares grew' in p.text('evenBody') and 'Print again at 7.5 s' in p.text('evenBody')
