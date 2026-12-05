"""Slicer window in a phone-sized window (412 x 915, touch): everything fits
and nothing covers anything."""
import pytest

from pultas import TOOL


def boxes_in_view(p, sel):
    """Each element matched by sel: inside the 3D view and not covered (the
    element at its centre is itself or its child)."""
    return p.js("""(()=>{const v=[...document.querySelectorAll('#gl3d canvas')].find(e=>e.offsetWidth>0).getBoundingClientRect();
      return [...document.querySelectorAll(%r)].filter(e=>e.offsetWidth>0).map(e=>{const r=e.getBoundingClientRect();
        const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return {k:e.dataset.tool||e.id,inside:r.left>=v.left-1&&r.right<=v.right+1&&r.top>=v.top-1&&r.bottom<=v.bottom+1,
                free:!!t&&(t===e||e.contains(t))}})})()""" % sel)


def test_juosta_telpa(telefonas, modeliai):
    """Telefone visi įrankių juostos mygtukai telpa vaizde ir nė vienas neuždengtas."""
    p = telefonas
    p.load(modeliai['prizme'])
    p.canvas()
    p.shot('Telefonas: įrankių juosta')
    bad = [b for b in boxes_in_view(p, '#gl3dTools button') if not (b['inside'] and b['free'])]
    assert not bad, bad


def test_scale_langelis_telpa(telefonas, modeliai):
    """Telefone Scale langelis telpa vaizde, jo laukeliai ir varnelė neuždengti."""
    p = telefonas
    p.load(modeliai['prizme'])
    p.tool('scale')
    p.wait(300)
    p.shot('Telefonas: Scale')
    bad = [b for b in boxes_in_view(p, '#gl3dPop input, #gl3dPop button') if not (b['inside'] and b['free'])]
    assert not bad, bad


def test_puslapis_neslenka_i_sona(telefonas, modeliai):
    """Telefone su įkeltu ir supjaustytu modeliu puslapis neslenka į šoną."""
    p = telefonas
    p.load(modeliai['prizme'])
    p.slice()
    w = p.js("[document.documentElement.scrollWidth, window.innerWidth]")
    assert w[0] <= w[1], w


def test_irankiai_veikia_pirstu(telefonas, modeliai):
    """Telefone Rotate 90 bakstelėjus pirštu detalė pasisuka (mygtukas pasiekiamas pirštu)."""
    p = telefonas
    p.load(modeliai['prizme'])
    s0 = p.size()
    p.tool('rot')
    p.idle()
    assert p.size() != s0
    assert p.visible(TOOL % 'flip')


# ---------- the rest of the dashboard on a phone ----------
FITS = "document.scrollingElement.scrollWidth<=innerWidth+1"
PANES = ['print', 'network', 'notif', 'display', 'backup', 'update', 'about']


def test_vaizdai_telpa(namai_tel):
    """Telefone pirštu atidaromi Dashboard, Settings ir Statistics, ir nė vienas neslenka į šoną."""
    p = namai_tel
    for btn, view in (('configViewButton', 'configView'), ('statsViewButton', 'statsView'), ('homeViewButton', 'homeView')):
        p.click('#' + btn)
        p.wait(600)
        assert p.visible('#' + view), view
        assert p.js(FITS), view
        p.shot('Telefonas: ' + view)


def test_nustatymu_skiltys_telpa(namai_tel):
    """Telefone kiekviena nustatymų skiltis atsidaro pirštu ir neslenka į šoną."""
    p = namai_tel
    p.click('#configViewButton')
    p.wait(500)
    wide = []
    for pane in PANES:
        p.click("#cfgNav a[data-pane='%s']" % pane)
        p.wait(400)
        assert p.visible('#pane-' + pane), pane
        if not p.js(FITS):
            wide.append(pane)
    assert not wide, wide


@pytest.mark.xfail(reason='radinys 4: homeResinButton 37 px, dashShareButton ir stageOpen 25 px, SD ir slicerio antraštės 22 px (printerio pusė)', strict=False)
def test_mygtukai_pirstui(namai_tel):
    """Telefone pradžios mygtukų pataikymo plotas ne žemesnis nei 40 px (kortelės rodyklei - visa jos antraštė)."""
    p = namai_tel
    small = p.js("""[...document.querySelectorAll('#homeView button')].filter(b=>b.offsetWidth>0).map(b=>{
      const t=['sdToggle','slicerToggle'].includes(b.id)?b.closest('.cardHead'):b;
      return {t:(b.id||b.textContent.trim()).slice(0,30),h:Math.round(t.getBoundingClientRect().height)}}).filter(b=>b.h<40)""")
    p.shot('Telefonas: pradžia')
    assert not small, small


def test_dervos_langas_telpa(namai_tel):
    """Telefone dervos langas atsidaro pirštu, telpa ekrane ir užsidaro mygtuku Close."""
    p = namai_tel
    p.click('#homeResinButton')
    p.wait(500)
    r = p.js("(()=>{const b=document.querySelector('#resinModal .modalCard').getBoundingClientRect();"
             "return b.left>=0&&b.right<=innerWidth+1&&b.width>0})()")
    p.shot('Telefonas: dervos langas')
    assert r
    p.click('#resinModalClose')
    p.wait(400)
    assert not p.visible('#resinModal')
