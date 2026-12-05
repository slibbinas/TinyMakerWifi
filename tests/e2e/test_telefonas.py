"""Slicer window in a phone-sized window (412 x 915, touch): everything fits
and nothing covers anything."""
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
