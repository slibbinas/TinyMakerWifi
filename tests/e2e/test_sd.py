"""SD manager and the model preview: the list, picking a model, its numbers and
3D picture, upload, delete, collapsing the card."""
import pytest

from pultas import changed

ROW = "#filesList .file[data-n='%s']"


def rows(p):
    return p.js("[...document.querySelectorAll('#filesList .file')].map(r=>r.dataset.n)")


def test_sarasas_rodo_modelius(namai):
    """SD sąraše matomi modeliai iš printerio kortelės, ir kiekviena eilutė turi vardą."""
    p = namai
    names = rows(p)
    p.shot('SD sąrašas')
    assert names and all(names)
    assert set(names) <= set(p.js("filesItems.map(i=>i.name)"))


@pytest.mark.stendas('writes a model to the SD card')
def test_tas_pats_vardas_kitas_modelis(namai, modeliai, tmp_path):
    """Tuo pačiu vardu įkėlus kitą modelį peržiūra rodo tik naująjį: sluoksnių prašoma
    nauju adresu (kitaip naršyklė paduotų senus), o pulto atmintyje senų pjūvių nelieka."""
    p = namai
    from modeliai import sl1
    # The same number of layers, another shape: the 3D mesh used to be kept by name
    # and layer count alone, so only an equal count catches the old one being drawn.
    antras = sl1(tmp_path / 'bandymas.sl1', spindulys=20)
    # EXCEPTION: which URLs the browser is asked for cannot be read off the screen.
    p.js("""(()=>{window.__layers=[];const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
      Object.defineProperty(HTMLImageElement.prototype,'src',{configurable:true,get:d.get,set(v){
        if(String(v).startsWith('/api/files/layer'))__layers.push(String(v));d.set.call(this,v);}});return 0})()""")
    versijos, plociai = [], []
    for failas in (modeliai['sl1'], antras):
        p.js("__layers.length=0")
        # EXCEPTION: the OS file dialog cannot be driven (see test_ikelimas).
        p.page.set_input_files('#uploadFile', str(failas))
        # The upload number in the list says it landed. Not the "Upload complete" line: the
        # next status poll overwrites it, and a busy page can miss it altogether (CI 12-12).
        p.until("!uploadBusy&&filesItems.some(i=>i.name==='bandymas'&&i.importSeq&&String(i.importSeq)!==%r)"
                % (versijos[-1] if versijos else ''), timeout=90000)
        if not versijos:            # the second time the open preview must reload by itself
            p.click(ROW % 'bandymas')
        p.until("slicesCache.name==='bandymas'&&slicesCache.slices.length===20"
                "&&slicesCache.ver===modelStamp('bandymas')&&!previewLoadingName", timeout=90000)
        v = set(p.js("__layers.filter(u=>u.includes('name=bandymas')).map(u=>(u.match(/[?&]v=([^&]+)/)||[])[1]||'')"))
        assert len(v) == 1 and '' not in v, v
        versijos.append(v.pop())
        # EXCEPTION: the width of the drawn mesh, in cells - a picture would not say whose it is.
        plociai.append(p.js("(()=>{const v=smMesh().verts;let a=1e9,b=-1e9;"
                            "for(let i=0;i<v.length;i+=3){a=Math.min(a,v[i]);b=Math.max(b,v[i]);}return b-a})()"))
    p.shot('Antras modelis tuo pačiu vardu')
    assert versijos[0] != versijos[1]
    assert plociai[1] < 0.7 * plociai[0], plociai
    # The same upload keeps its address after the list is read again, so the
    # browser cache still saves the printer from sending the layers twice.
    p.js("loadFiles()")
    p.wait(800)
    assert p.js("modelStamp('bandymas')") == versijos[1]


def test_vietos_juosta(namai):
    """Po sąrašu rodoma kortelės užimtumo eilutė ir juosta."""
    p = namai
    assert p.visible('#sdUsageBox')
    assert p.text('sdCountsText')
    assert p.js("document.getElementById('sdUsageBar').getBoundingClientRect().width") > 0


def test_eilute_atidaro_perziura(namai):
    """Paspaudus modelio eilutę ji pažymima, peržiūroje jo vardas, sluoksniai, laikas ir derva, o 3D vaizdas nupiešiamas."""
    p = namai
    name = rows(p)[0]
    before = p.page.locator('#printPreviewCard').screenshot()
    p.click(ROW % name)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % name)
    p.until("document.getElementById('modelLayersValue').textContent!=='-'")
    p.wait(2500)
    vals = {k: p.text(k) for k in ('modelLayersValue', 'modelTimeValue', 'modelResinValue')}
    p.shot('Peržiūra: ' + name)
    assert p.js("document.querySelector('#filesList .file.sel')?.dataset.n") == name
    assert all(v and v != '-' for v in vals.values()), vals
    assert changed(before, p.page.locator('#printPreviewCard').screenshot()) > 0.02


def test_kita_eilute_keicia_perziura(namai):
    """Paspaudus kitą eilutę peržiūra persijungia į tą modelį."""
    p = namai
    a, b = rows(p)[:2]
    p.click(ROW % a)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % a)
    p.click(ROW % b)
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % b)
    assert p.js("document.querySelector('#filesList .file.sel')?.dataset.n") == b


def test_eilute_klaviatura(namai):
    """Klaviatūra: eilutė pasiekiama fokusu, o Enter ją atidaro kaip paspaudimas."""
    p = namai
    name = rows(p)[1]
    p.page.locator(ROW % name).focus()
    p.key('Enter')
    p.until("document.getElementById('printPreviewTitle').textContent.includes(%r)" % name)


def test_veiksmai_po_pele(namai):
    """Užvedus pelę ant nepažymėtos eilutės, joje atsiranda Start ir Delete."""
    p = namai
    name = rows(p)[2]
    sel = ROW % name + ' .rowActions button'
    p.hover(ROW % name)
    assert p.js("[...document.querySelectorAll(%r)].map(b=>b.offsetWidth>0&&getComputedStyle(b).visibility!=='hidden'"
                "&&+getComputedStyle(b).opacity>0.5)" % sel) == [True, True]
    assert p.js("[...document.querySelectorAll(%r)].map(b=>b.textContent.trim())" % sel) == ['Start', 'Delete']


def test_suskleidimas(namai):
    """SD kortelės rodyklė suskleidžia sąrašą ir vėl jį išskleidžia."""
    p = namai
    p.click('#sdToggle')
    p.wait(500)
    assert p.js("document.getElementById('sdToggle').getAttribute('aria-expanded')") == 'false'
    assert not p.visible('#filesList .file')
    p.click('#sdToggle')
    p.wait(500)
    assert p.visible('#filesList .file')


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_atsaukiamas(namai):
    """Delete pirma klausia; „Cancel“ palieka modelį sąraše."""
    p = namai
    name = rows(p)[0]
    p.hover(ROW % name)
    p.click(ROW % name + ' button.delete')
    assert p.question() == 'Delete "%s"?' % name
    p.answer('Cancel')
    p.wait(1500)
    assert name in rows(p)


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas(namai):
    """Delete ir „OK“: rodoma trynimo eiga, o baigus modelis dingsta iš sąrašo."""
    p = namai
    name = rows(p)[0]
    p.hover(ROW % name)
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('OK')
    p.wait(1500)
    p.shot('Trinama: ' + name)
    p.until("!filesItems.some(i=>i.name===%r)" % name, timeout=30000)
    assert name not in rows(p)


@pytest.mark.stendas('writes a model to the SD card')
@pytest.mark.parametrize('vardas', ['sugadintas', 'sugadintas-ilgai'])
def test_nepavykes_importas(namai, tmp_path, vardas):
    """Printeriui nepavykus išpakuoti failo rašoma „Import failed“, ne „Unpacked“ ir ne amžinas „Uploading“ -
    ir kai darbas baigiasi iškart, ir kai pultas spėja jį pamatyti."""
    p = namai
    blogas = tmp_path / (vardas + '.zip')
    blogas.write_bytes(b'not a zip ' * 300)
    for _ in range(2):      # a second failure of the same file must be announced too
        p.page.set_input_files('#uploadFile', str(blogas))      # EXCEPTION: see test_ikelimas
        p.until("document.getElementById('statusMsg').textContent.includes('Uploading')")
        if 'ilgai' in vardas:
            p.until("document.getElementById('statusMsg').textContent.includes('Unpacking')")
        p.until("document.getElementById('statusMsg').textContent.includes('Import failed: sugadintas')", timeout=20000)
        p.shot('Nepavykęs importas')
    assert vardas not in rows(p)
    assert not p.js("uiBusy()")


@pytest.mark.stendas('writes a model to the SD card')
def test_labai_greitas_importas(namai, tmp_path):
    """Išpakavimas baigėsi greičiau, nei pultas spėjo jį pamatyti: vis tiek rašoma „Unpacked“, „Uploading“ nekabo."""
    from modeliai import sl1
    p = namai
    p.page.set_input_files('#uploadFile', str(sl1(tmp_path / 'greitas.sl1', layers=5)))      # EXCEPTION: see test_ikelimas
    p.until("document.getElementById('statusMsg').textContent.includes('Unpacked greitas')", timeout=20000)


@pytest.mark.stendas('writes a model to the SD card')
def test_ikelimas(namai, modeliai):
    """SL1 failo įkėlimas: eiga, „Upload complete“, ir modelis atsiranda SD sąraše."""
    p = namai
    # EXCEPTION: the OS file dialog cannot be driven; the file goes to the
    # <input type=file> the Upload button opens, with the same change event.
    p.page.set_input_files('#uploadFile', str(modeliai['sl1']))
    p.wait(1200)
    p.shot('Įkeliama')
    p.until("document.getElementById('uploadHint').textContent.includes('complete')", timeout=40000)
    p.until("filesItems.some(i=>i.name==='bandymas')", timeout=20000)
    p.shot('Įkelta')
