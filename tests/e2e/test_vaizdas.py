"""Slicer window: moving the 3D view with mouse, fingers and the on-view buttons.
Camera = gl3dCamInfo(): rotating changes the view direction, panning moves the
camera without turning it, zooming moves it along the view direction."""
import json

import pytest

from pultas import changed


def cam(p):
    return json.loads(p.cam())


def turned(a, b):
    return any(abs(a['dir'][k] - b['dir'][k]) > 0.01 for k in 'xyz')


def moved(a, b):
    return any(abs(a['pos'][k] - b['pos'][k]) > 0.01 for k in 'xyz')


def towards(a, b):
    """How far the camera moved along its view direction (+ = closer, zoom in)."""
    return sum((b['pos'][k] - a['pos'][k]) * a['dir'][k] for k in 'xyz')


@pytest.fixture
def vaizdas(pultas, modeliai):
    pultas.load(modeliai['prizme'])
    return pultas


def check_part_still(p, tr0):
    assert p.tr() == tr0, 'the part itself moved - only the view should'


def test_kairys_vilkimas_suka(vaizdas):
    """Kairiu pelės mygtuku tempiant per vaizdą jis pasisuka, detalė lieka vietoje."""
    p = vaizdas
    c0, tr0, img0 = cam(p), p.tr(), p.view_png()
    x, y = p.center()
    p.drag(x, y, 90, 25)
    c1 = cam(p)
    assert turned(c0, c1), 'view did not turn'
    assert changed(img0, p.view_png()) > 0.02, 'picture did not change'
    check_part_still(p, tr0)


def test_desinys_vilkimas_stumia(vaizdas):
    """Dešiniu pelės mygtuku tempiant vaizdas pasislenka, bet nepasisuka."""
    p = vaizdas
    c0, tr0 = cam(p), p.tr()
    x, y = p.center()
    p.drag(x, y, 70, 0, button='right')
    c1 = cam(p)
    assert moved(c0, c1) and not turned(c0, c1), (c0, c1)
    check_part_still(p, tr0)


def test_ratukas_artina_ir_tolina(vaizdas):
    """Pelės ratukas pirmyn priartina, atgal - nutolina."""
    p = vaizdas
    x, y = p.center()
    c0 = cam(p)
    p.wheel(x, y, -600)
    c1 = cam(p)
    assert towards(c0, c1) > 0.5, 'wheel forward did not zoom in'
    p.wheel(x, y, 600)
    assert towards(c1, cam(p)) < -0.5, 'wheel back did not zoom out'


def test_pele_be_mygtuko_nieko_nekeicia(vaizdas):
    """Pelė vedžiojama be paspausto mygtuko - vaizdas nejuda."""
    p = vaizdas
    c0 = p.cam()
    x, y = p.center()
    p.page.mouse.move(x, y)
    p.page.mouse.move(x + 120, y + 40, steps=10)
    p.wait(300)
    assert p.cam() == c0


@pytest.mark.parametrize('sel,what', [
    pytest.param("#gl3dRot [data-rot='l']", 'turn', id='sukti kairen'),
    pytest.param("#gl3dRot [data-rot='u']", 'turn', id='pakreipti aukstyn'),
    pytest.param("#gl3dPad [data-pan='r']", 'pan', id='stumti desinen'),
    pytest.param("#gl3dPad [data-pan='u']", 'pan', id='stumti aukstyn'),
    pytest.param("#gl3dZoomCorner [data-zoom='in']", 'in', id='artinti +'),
    pytest.param("#gl3dZoomCorner [data-zoom='out']", 'out', id='tolinti -'),
])
def test_vaizdo_mygtukai(vaizdas, sel, what):
    """Vaizdo mygtukai ant drobės (sukimas, stumdymas, artinimas) daro tai, ką rodo jų ženklas."""
    p = vaizdas
    c0 = cam(p)
    p.click(sel)
    p.wait(400)
    c1 = cam(p)
    if what == 'turn':
        assert turned(c0, c1)
    elif what == 'pan':
        assert moved(c0, c1) and not turned(c0, c1)
    elif what == 'in':
        assert towards(c0, c1) > 0.1
    else:
        assert towards(c0, c1) < -0.1


def test_centras_grazina_vaizda(vaizdas):
    """Pasukus ir pastūmus vaizdą, mygtukas ◎ grąžina jį į pradinę padėtį."""
    p = vaizdas
    c0 = p.cam()
    x, y = p.center()
    p.drag(x, y, 100, 30)
    p.drag(x, y, 50, 0, button='right')
    assert p.cam() != c0
    p.click("#gl3dPad [data-pan='c']")
    p.wait(500)
    assert p.cam() == c0


def test_pirstas_suka(telefonas, modeliai):
    """Telefone vienu pirštu braukiant vaizdas pasisuka."""
    p = telefonas
    p.load(modeliai['prizme'])
    c0, tr0 = cam(p), p.tr()
    x, y = p.center()
    p.finger_drag(x, y, 80, 20)
    assert turned(c0, cam(p))
    check_part_still(p, tr0)


def test_du_pirstai_stumia(telefonas, modeliai):
    """Telefone dviem pirštais braukiant vaizdas pasislenka, nepasisuka."""
    p = telefonas
    p.load(modeliai['prizme'])
    c0 = cam(p)
    x, y = p.center()
    p.two_fingers(x, y, 90, 90, dx=60)
    c1 = cam(p)
    assert moved(c0, c1) and not turned(c0, c1), (c0, c1)


def test_du_pirstai_artina(telefonas, modeliai):
    """Telefone pirštus išskečiant vaizdas priartėja, suglaudžiant - nutolsta."""
    p = telefonas
    p.load(modeliai['prizme'])
    # Mid-view and not too wide: near the on-view buttons Chrome's touch
    # adjustment hands the finger to the button, as a real phone does.
    x, y = p.center()
    c0 = cam(p)
    p.two_fingers(x, y, 50, 130)
    c1 = cam(p)
    assert towards(c0, c1) > 0.5, 'spreading fingers did not zoom in'
    p.two_fingers(x, y, 130, 50)
    assert towards(c1, cam(p)) < -0.5, 'pinching did not zoom out'
