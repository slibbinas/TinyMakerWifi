"""Slicer window: the shape tools on the 3D view (Fit, Lay flat, Place on face,
Flip, Tilt, Rotate, Scale, Angle). Each tool is pressed where it is drawn; the
result is the part's real size from the slicer module and the picture itself.

The test part is a 20 x 16 x 12 mm bracket (modeliai.prizme): its 5-sided side
(260 mm2) is the widest face, so it starts lying flat at 12 mm height."""
import pytest

from pultas import TOOL, changed

START = [20.0, 16.0, 12.0]


def close(a, b, tol=0.06):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


@pytest.fixture
def detale(pultas, modeliai):
    pultas.load(modeliai['prizme'])
    assert close(pultas.size(), START), pultas.size()
    return pultas


def test_rotate_suka_ant_plokstes(detale):
    """Rotate 90: detalė pasisuka ant plokštės - plotis ir gylis susikeičia, aukštis tas pats."""
    p = detale
    img0 = p.view_png()
    p.tool('rot')
    p.idle()
    assert close(p.size(), [16, 20, 12]), p.size()
    assert changed(img0, p.view_png()) > 0.01


def test_tilt_paverczia_ant_sono(detale):
    """Tilt 90: detalė virsta į priekį - keičiasi aukštis."""
    p = detale
    p.tool('tilt')
    p.idle()
    s = p.size()
    assert abs(s[2] - 12) > 1, s
    assert sorted(round(v) for v in s) == [12, 16, 20], s


def test_flip_apvercia(detale):
    """Flip: detalė apverčiama aukštyn kojom - matmenys tie patys, vaizdas kitas."""
    p = detale
    tr0, img0 = p.tr(), p.view_png()
    p.tool('flip')
    p.idle()
    assert p.tr() != tr0
    assert close(p.size(), START)
    assert changed(img0, p.view_png()) > 0.01


def test_lay_flat_grazina_ant_placiausio_sono(detale):
    """Lay flat po Tilt: detalė vėl guli ant plačiausio šono (aukštis 12 mm)."""
    p = detale
    p.tool('tilt')
    p.idle()
    assert abs(p.size()[2] - 12) > 1
    tr1 = p.tr()
    p.tool('flat')
    # idle() alone can come back before Lay flat has started (slow machine, full run).
    p.until("JSON.stringify(slicerTr)!==%r" % tr1)
    p.idle()
    assert abs(p.size()[2] - 12) < 0.06, p.size()


def test_fit_pastato_ir_sutalpina(detale):
    """Fit po Tilt: detalė paguldoma taip, kaip liepia „Fit by“ (flat), ir telpa plokštėje."""
    p = detale
    p.tool('tilt')
    p.idle()
    p.tool('fit')
    p.idle()
    assert abs(p.size()[2] - 12) < 0.06, p.size()
    assert 'Fits' in p.js("$('slicerInfo').textContent")


def test_scale_procentais(detale):
    """Scale: į % laukelį įrašius 150 ir Enter, detalė padidėja pusantro karto."""
    p = detale
    p.tool('scale')
    assert p.visible('#gl3dPopScale')
    p.type_into('#popScalePct', 150, enter=True)
    p.idle()
    assert close(p.size(), [30, 24, 18], 0.15), p.size()


def test_scale_milimetrais(detale):
    """Scale: į mm laukelį įrašius 6, detalės aukštis tampa 6 mm, proporcijos išlieka."""
    p = detale
    p.tool('scale')
    p.type_into('#popScaleMm', 6, enter=True)
    p.idle()
    assert close(p.size(), [10, 8, 6], 0.15), p.size()


def test_scale_slankiklis(detale):
    """Scale: paspaudus slankiklio vidurį pele, detalės dydis pasikeičia."""
    p = detale
    p.tool('scale')
    s0 = p.size()
    box = p.box('#popScaleRange')
    p.page.mouse.click(box['x'] + box['width'] * 0.3, box['y'] + box['height'] / 2)
    p.idle()
    assert not close(p.size(), s0), 'slider click did not change the size'


def test_scale_varnele_uzdaro(detale):
    """Scale langelis užsidaro varnele ✓ ir įrankių juosta vėl matoma."""
    p = detale
    p.tool('scale')
    assert p.visible('#gl3dPop')
    p.click('#popDone')
    p.wait(300)
    assert not p.visible('#gl3dPop')
    assert p.visible(TOOL % 'rot')


# ---------- Place on face ----------

def find_face(p):
    """Where on screen a flat face the part can stand on is drawn.
    Read-only: asks the page's own picker what lies under each pixel; the
    click itself is then a real mouse/finger event at that pixel."""
    return p.js("""(()=>{const c=[...document.querySelectorAll('#gl3d canvas')].find(e=>e.offsetWidth>0);
      const r=c.getBoundingClientRect();
      for(let y=0.2;y<0.85;y+=0.03)for(let x=0.15;x<0.85;x+=0.03){const X=r.left+r.width*x,Y=r.top+r.height*y;
        if(document.elementFromPoint(X,Y)!==c)continue;const h=gl3dFacePick(X,Y);if(!h)continue;
        const f=faceSienele(h.tri);const nz=f&&f.n?Math.abs(f.n.z!==undefined?f.n.z:f.n[2]):1;
        if(f&&f.stovi&&nz<0.99)return [X,Y]}
      return null})()""")


def arm_face(p):
    p.tool('face')
    p.wait(300)
    assert p.js("faceOn"), 'Place on face did not switch on'
    for _ in range(6):
        at = find_face(p)
        if at:
            return at
        x, y = p.center(0.5, 0.3)
        p.drag(x, y, 60, 15)       # look from another side, the way a user would
    pytest.fail('no standable face visible after turning the view')


def test_place_on_face_pele(detale):
    """Place on face: įjungus įrankį ir pele spustelėjus nuožulnią sienelę, detalė atsistoja ant jos."""
    p = detale
    s0 = p.size()
    x, y = arm_face(p)
    p.page.mouse.click(x, y)
    p.idle()
    assert not p.js("faceOn"), 'mode stayed on after placing'
    assert not close(p.size(), s0), 'part did not move'


def test_place_on_face_vilkimas_suka(detale):
    """Place on face režime tempiant pele vaizdas sukasi, detalė nepaguldoma, režimas lieka."""
    p = detale
    tr0 = p.tr()
    x, y = arm_face(p)
    c0 = p.cam()
    p.drag(x, y, 80, 20)
    assert p.cam() != c0
    assert p.tr() == tr0
    assert p.js("faceOn")


def test_place_on_face_isjungiamas(detale):
    """Place on face mygtukas antrą kartą paspaudus išsijungia, detalė nepajuda."""
    p = detale
    tr0 = p.tr()
    p.tool('face')
    assert p.js("faceOn")
    p.tool('face')
    p.wait(300)
    assert not p.js("faceOn")
    assert p.tr() == tr0


def test_place_on_face_pirstas(telefonas, modeliai):
    """Telefone: Place on face ir bakstelėjimas pirštu į sienelę - detalė atsistoja ant jos."""
    p = telefonas
    p.load(modeliai['prizme'])
    s0 = p.size()
    x, y = arm_face(p)
    p.tap_at(x, y)
    p.idle()
    assert not p.js("faceOn")
    assert not close(p.size(), s0)


# ---------- Angle (SL-rotate; on the slcr/angle branch until it is merged) ----------

@pytest.fixture
def kubas(pultas, modeliai):
    if pultas.page.locator(TOOL % 'angle').count() == 0:
        pytest.skip('Angle tool is not in this dashboard yet')
    pultas.load(modeliai['kubas'])
    return pultas


def test_angle_laukai_klaviatura(kubas):
    """Angle: Y laukelyje įvedus 45 ir Enter, 10 mm kubas pasisuka - plotis 14,14 mm."""
    p = kubas
    p.tool('angle')
    p.type_into('#popAngY', 45, enter=True)
    p.idle()
    assert close(p.size(), [14.14, 10, 14.14], 0.1), p.size()


def test_angle_ant_kampo(kubas):
    """Angle: mygtukas „ant kampo“ pastato kubą ant viršūnės - aukštis 17,32 mm."""
    p = kubas
    p.tool('angle')
    p.click('#popAngCorner')
    p.idle()
    assert abs(p.size()[2] - 17.32) < 0.1, p.size()


def test_angle_nepajuda_nieko_nekeitus(kubas):
    """Angle: atidarius ir uždarius varnele nieko nekeitus, detalė nepajuda."""
    p = kubas
    tr0 = p.tr()
    p.tool('angle')
    p.click('#popDone')
    p.idle()
    assert p.tr() == tr0
    assert p.visible(TOOL % 'rot')
