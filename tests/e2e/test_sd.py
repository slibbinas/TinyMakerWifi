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


TRASH_Q = 'Move "%s" to the trash? You can restore it until the trash is emptied.'


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_atsaukiamas(namai):
    """Delete pirma klausia; „Cancel“ palieka modelį sąraše."""
    p = namai
    name = rows(p)[0]
    p.hover(ROW % name)
    p.click(ROW % name + ' button.delete')
    assert p.question() == TRASH_Q % name
    p.answer('Cancel')
    p.wait(1500)
    assert name not in trash(p)
    assert name in rows(p)


def trash(p):
    return p.js("filesTrash.map(t=>t.name)")


@pytest.mark.stendas('deletes a model from the SD card')
def test_trynimas_i_siuksliadeze(namai):
    """Delete perkelia modelį į šiukšliadėžę iš karto; Restore jį grąžina."""
    p = namai
    name = rows(p)[0]
    p.hover(ROW % name)
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("!filesItems.some(i=>i.name===%r)" % name, timeout=10000)
    assert name in trash(p)
    assert 'Trash: 1' in p.js("document.getElementById('sdCountsText').textContent")
    p.click('#sdCountsText a:last-child')
    p.wait(300)
    p.shot('Šiukšliadėžė: ' + name)
    p.click('#sdExtra .sdxRow button')
    p.until("filesItems.some(i=>i.name===%r)" % name, timeout=10000)
    assert name not in trash(p)


@pytest.mark.stendas('empties the trash on the SD card')
def test_siuksliadezes_istustinimas(namai):
    """Empty trash: klausia, rodo eigą, o baigus šiukšliadėžė tuščia."""
    p = namai
    name = rows(p)[0]
    p.hover(ROW % name)
    p.click(ROW % name + ' button.delete')
    p.question()
    p.answer('Delete')
    p.until("filesTrashN===1", timeout=10000)
    p.click('#sdCountsText a:last-child')
    p.click('#sdExtra .sdxEmpty')
    assert p.question().startswith('Empty the trash? 1 item')
    p.answer('Empty trash')
    p.wait(1500)
    p.shot('Tuštinama')
    p.until("filesTrashN===0", timeout=30000)
    assert name not in rows(p)


def test_paslepti_irasai(namai):
    """„N hidden“ atveria sąrašą su priežastimi; trinti siūloma tik svetimus."""
    p = namai
    p.click('#sdCountsText a:first-child')
    p.wait(300)
    p.shot('Paslėpti įrašai')
    assert p.js("document.querySelectorAll('#sdExtra .sdxRow').length") == 4
    assert p.js("document.querySelectorAll('#sdExtra .sdxRow button.delete').length") == 2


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


def test_paskutinis_spaudinys(namai):
    """SD-last: prie paskutinio spausdinto modelio - žymė, kaip spaudinys baigėsi."""
    p = namai
    name = rows(p)[0]
    p.js("statusData.lastPrint={name:%r,result:'power',at:Math.round(Date.now()/1000)-7200};renderFiles();0" % name)
    p.wait(300)
    p.shot('Paskutinis spaudinys: ' + name)
    assert p.js("document.querySelector('#filesList .file .lastPill').textContent") == 'Last: power cut · 2h ago'
    assert p.js("document.querySelectorAll('#filesList .lastPill').length") == 1
