"""Slicer window: Slice, Stop, Discard, Send to printer, the layer slider and the
slice settings. 'Send' goes to the demo shim's fake printer - nothing real is
written anywhere."""
import pytest

from pultas import TOOL, changed

LAYERS = 240          # the 12 mm bracket at 0.05 mm


@pytest.fixture
def detale(pultas, modeliai):
    pultas.load(modeliai['prizme'])
    return pultas


@pytest.fixture
def supjaustyta(detale):
    detale.slice()
    return detale


def prog(p):
    return p.js("$('slicerProg').textContent")


def test_slice_rezultatas(supjaustyta):
    """Slice: rodoma sluoksnių eilutė, atsiranda Send ir Discard, įrankių juosta pasislepia, rodomas sluoksnių slankiklis."""
    p = supjaustyta
    p.shot('Po pjaustymo')
    assert 'layers' in prog(p)
    assert p.js("slicerOut.layers") >= LAYERS
    assert p.visible('#slicerSend')
    assert p.js("getComputedStyle($('slicerDiscardLink')).visibility") == 'visible'
    assert not p.visible(TOOL % 'rot'), 'shape tools still shown on a sliced result'
    assert p.visible('#gl3dLayerRange')


def test_stop_sustabdo(detale):
    """Stop: pjaustymo metu mygtukas rodo „Stop“; jį paspaudus pjaustymas nutraukiamas ir mygtukas vėl „Slice“."""
    p = detale
    p.slow_engine(2500)
    p.click('#slicerGo')
    p.page.wait_for_function("$('slicerGo').textContent==='Stop'", timeout=10000)
    p.shot('Pjaustoma - Stop mygtukas')
    p.click('#slicerGo')
    p.page.wait_for_function("!sliceRunning", timeout=20000)
    p.wait(800)
    assert 'stopped' in prog(p), prog(p)
    assert p.js("$('slicerGo').textContent") == 'Slice'
    assert not p.js("$('slicerGo').disabled")
    assert not p.js("!!slicerOut")
    assert p.visible(TOOL % 'rot'), 'shape tools did not come back'


def test_stop_ir_is_karto_slice(detale):
    """Stop ir iš karto vėl Slice: naujas pjaustymas baigiasi, mygtukas neužstringa ties „Stop“."""
    p = detale
    p.slow_engine(1500)
    p.click('#slicerGo')
    p.page.wait_for_function("$('slicerGo').textContent==='Stop'", timeout=10000)
    p.click('#slicerGo')
    p.page.wait_for_function("$('slicerGo').textContent==='Slice'&&!$('slicerGo').disabled", timeout=20000)
    p.click('#slicerGo')
    p.page.wait_for_function("!!slicerOut&&!sliceRunning", timeout=60000)
    p.wait(500)
    assert p.js("slicerOut.layers") >= LAYERS
    assert p.js("$('slicerGo').textContent") == 'Slice'


def test_discard(supjaustyta):
    """Discard: rezultatas išmetamas, grįžta įrankių juosta, Send pasislepia."""
    p = supjaustyta
    p.click('#slicerDiscardLink')
    p.wait(800)
    assert 'Discarded' in prog(p)
    assert not p.js("!!slicerOut")
    assert p.visible(TOOL % 'rot')
    assert not p.visible('#slicerSend')
    assert not p.visible('#gl3dLayerRange')


@pytest.mark.stendas('Send would save a model on the real printer SD card')
def test_send_nepavyko_ispakuoti(supjaustyta):
    """Printeris failo neišpakavo: nerašoma „is on the printer“, o modelis lieka sliceryje ir Send galima kartoti."""
    p = supjaustyta
    p.type_into('#slicerName', 'sugadintas')
    p.click('#slicerSend')
    p.until("$('slicerProg').textContent.includes('could not unpack')", timeout=30000)
    p.wait(2500)
    p.shot('Printeris neišpakavo')
    assert 'is on the printer' not in p.text('statusMsg')
    assert p.js("!!slicerOut")
    assert p.visible('#slicerSend')


@pytest.mark.stendas('Send would save a model on the real printer SD card')
def test_send_i_printeri(supjaustyta):
    """Send to printer: įvestu vardu modelis nusiunčiamas (netikram printeriui) ir pranešama „Saved as“."""
    p = supjaustyta
    p.type_into('#slicerName', 'e2e-testas')
    p.click('#slicerSend')
    p.page.wait_for_function("$('slicerProg').textContent.indexOf('Saved as')===0", timeout=60000)
    assert 'e2e-testas' in prog(p), prog(p)
    p.shot('Po siuntimo')


# ---------- layer slider ----------

def layer_no(p):
    t = p.js("$('gl3dLayerNo').textContent")          # "n / N"
    n, total = (int(v) for v in t.split('/'))
    return n, total


def test_sluoksniai_klaviatura(supjaustyta):
    """Sluoksnių slankiklis klaviatūra: spustelėjus jį ir spaudžiant ↓, rodomas žemesnis sluoksnis ir vaizdas keičiasi."""
    p = supjaustyta
    n0, total = layer_no(p)
    assert n0 == total
    img0 = p.view_png()
    p.click('#gl3dLayerRange')
    n1, _ = layer_no(p)
    p.key('ArrowDown', 20)
    n2, _ = layer_no(p)
    assert n2 < n1, (n1, n2)
    assert changed(img0, p.view_png()) > 0.005


def test_sluoksniai_pele(supjaustyta):
    """Sluoksnių slankiklis pele: nutempus rankenėlę žemyn, sluoksnio numeris sumažėja."""
    p = supjaustyta
    b = p.box('#gl3dLayerRange')
    n0, total = layer_no(p)
    # vertical slider, top = last layer
    x = b['x'] + b['width'] / 2
    p.drag(x, b['y'] + 3, 0, b['height'] * 0.6, steps=10)
    n1, _ = layer_no(p)
    assert n1 < n0 * 0.8, (n0, n1)


def test_sluoksniai_pirstas(telefonas, modeliai):
    """Telefone sluoksnių slankiklis pirštu: bakstelėjus jo vidurį, rodomas maždaug vidurinis sluoksnis."""
    p = telefonas
    p.load(modeliai['prizme'])
    p.slice()
    b = p.box('#gl3dLayerRange')
    p.tap_at(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2)
    n, total = layer_no(p)
    assert 0.2 * total < n < 0.8 * total, (n, total)


# ---------- settings ----------

DEFAULTS = dict(slicerSupType='regular', slicerSupDens='1', slicerPlace='auto', slicerTip='0',
                slicerRaft='3', slicerSmooth='on', slicerFitBy='flat', slicerSize='keep')


def checked(p, name):
    return p.js("(document.querySelector('input[name=%s]:checked')||{}).value" % name)


def pick(p, name, value):
    # The radio itself is hidden; people press its label.
    p.click("input[name=%s][value='%s'] + span" % (name, value))
    p.wait(300)


def test_nustatymai_pradiniai(detale):
    """Nustatymai: atidarius sliceri pažymėtos numatytosios reikšmės."""
    p = detale
    assert {k: checked(p, k) for k in DEFAULTS} == DEFAULTS


def test_nustatymas_po_pjaustymo(supjaustyta):
    """Pakeitus nustatymą po pjaustymo, rezultatas išmetamas, rašoma „slice again“, Send pasislepia."""
    p = supjaustyta
    pick(p, 'slicerSupType', 'tree')
    assert checked(p, 'slicerSupType') == 'tree'
    assert 'slice again' in prog(p)
    assert not p.visible('#slicerSend')


def test_be_atramu(detale):
    """Atramos „no“: supjaustyta be atramų ir be pado - taip ir parašyta faktų sąraše."""
    p = detale
    pick(p, 'slicerSupType', 'no')
    p.slice()
    assert p.js("$('slicerSupports').textContent").startswith('Supports off'), p.js("$('slicerSupports').textContent")


def test_reset_grazina_numatytuosius(detale):
    """Reset to defaults: pakeitus kelis nustatymus, nuoroda grąžina visus numatytuosius."""
    p = detale
    pick(p, 'slicerSupType', 'tree')
    pick(p, 'slicerSupDens', '1.4')
    pick(p, 'slicerRaft', '6')
    pick(p, 'slicerSmooth', 'off')
    p.click('#slicerParamsReset')
    p.wait(500)
    assert {k: checked(p, k) for k in DEFAULTS} == DEFAULTS


def test_fit_by_supports_perstato(pultas, modeliai):
    """„Fit by: supports“ iškart perstato įkeltą kubą ir parašo verdiktą, lygindamas su „Fit flat“."""
    p = pultas
    p.load(modeliai['kubas'])
    tr0 = p.tr()
    pick(p, 'slicerFitBy', 'supports')
    p.page.wait_for_function("$('slicerPlaceNote').textContent.indexOf('Fit for supports')===0", timeout=60000)
    p.idle()
    assert p.tr() != tr0


def test_size_max_padidina(detale):
    """„Size: max“ iškart padidina detalę iki didžiausios, kuri telpa plokštėje."""
    p = detale
    s0 = p.size()
    pick(p, 'slicerSize', 'max')
    p.idle()
    s1 = p.size()
    assert s1[0] > s0[0] + 1, (s0, s1)
    assert 'Fits' in p.js("$('slicerInfo').textContent")
