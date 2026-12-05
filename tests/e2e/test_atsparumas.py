"""Slicer window when things go wrong: no module, lost connection, a big file,
a file that is not an STL. The network is cut in the browser (Playwright route
abort) - the environment, not the user."""
import pytest


def info(p):
    return p.js("$('slicerInfo').textContent")


@pytest.mark.stendas('a real printer may hold the module on its card - then the message differs')
def test_modulis_nepasiekiamas(tuscias):
    """Modulio nėra nei kortelėje, nei internete: atidarius sliceri rodomas aiškus paaiškinimas, Slice užrakintas, pultas nelūžta."""
    p = tuscias
    p.page.wait_for_function("typeof window.gl3dFaceMode==='function'", timeout=60000)
    p.net.block = 'slicer-'
    p.click('#slicerToggle')
    p.page.wait_for_function("$('slicerInfo').textContent.indexOf('could not be reached')>0", timeout=30000)
    assert p.js("$('slicerGo').disabled")
    p.shot('Modulis nepasiekiamas', ('#slicerCard',))


def test_rysys_nutruksta_pjaustant(pultas, modeliai):
    """Nutrūkus ryšiui variklio krovimo metu, Slice parašo „could not be loaded“ ir lieka spaudžiamas; ryšiui grįžus pjausto."""
    p = pultas
    p.net.block = 'sla-web'
    p.load(modeliai['prizme'])
    p.click('#slicerGo')
    p.page.wait_for_function("$('slicerProg').textContent.indexOf('could not be loaded')>0", timeout=30000)
    assert not p.js("$('slicerGo').disabled")
    p.net.block = None
    p.slice()
    assert p.js("slicerOut.layers") >= 240


def test_didelis_modelis(pultas, modeliai):
    """Didelis failas (~51 tūkst. trikampių, 2,6 MB): įkeliamas ir supjaustomas be atramų, pultas nelūžta."""
    p = pultas
    p.load(modeliai['sfera'])
    assert '51,200 triangles' in p.js("$('slicerDims').textContent")
    # Without supports: this case is about a big mesh. A 24 mm ball WITH
    # supports takes over 2 minutes here - a separate question, not a file-size one.
    p.click("input[name=slicerSupType][value='no'] + span")
    p.slice(timeout=120000)
    assert p.js("slicerOut.layers") >= 480


def test_ne_stl_failas(pultas, modeliai):
    """Ne STL failas: rodoma „This does not look like an STL file“, Slice lieka užrakintas."""
    p = pultas
    p.page.set_input_files('#slicerFile', str(modeliai['ne_stl']))
    p.page.wait_for_function("$('slicerInfo').textContent.indexOf('STL')>0", timeout=15000)
    assert 'not look like an STL' in info(p)
    assert p.js("$('slicerGo').disabled")
