"""Test parts, generated in code: no binary files of unknown origin in the repo,
and every size the tests check is known exactly."""
import io
import math
import struct
import zipfile

from PIL import Image, ImageDraw


def _write(path, tris):
    with open(path, 'wb') as o:
        o.write(b'\0' * 80 + struct.pack('<I', len(tris)))
        for t in tris:
            o.write(struct.pack('<12fH', 0, 0, 0, *t[0], *t[1], *t[2], 0))
    return path


def kubas(path, a=10.0):
    """a x a x a cube, corner at the origin."""
    v = [(x, y, z) for x in (0, a) for y in (0, a) for z in (0, a)]
    f = [(0, 2, 3), (0, 3, 1), (4, 5, 7), (4, 7, 6), (0, 1, 5), (0, 5, 4),
         (2, 6, 7), (2, 7, 3), (0, 4, 6), (0, 6, 2), (1, 3, 7), (1, 7, 5)]
    return _write(path, [(v[i], v[j], v[k]) for i, j, k in f])


def prizme(path, w=12.0):
    """A bracket: 5-sided profile 20 x 16 mm extruded w mm. Its slanted face is a
    real flat face to stand the part on (Place on face), and it lies differently
    after every quarter turn, so Flip/Tilt/Rotate all change its size."""
    P = [(0, 0), (20, 0), (20, 6), (8, 16), (0, 16)]
    f = lambda i, z: (P[i][0], P[i][1], z)
    t = []
    for i in range(1, 4):
        t.append((f(0, 0), f(i + 1, 0), f(i, 0)))
        t.append((f(0, w), f(i, w), f(i + 1, w)))
    for i in range(5):
        j = (i + 1) % 5
        t.append((f(i, 0), f(j, 0), f(j, w)))
        t.append((f(i, 0), f(j, w), f(i, w)))
    return _write(path, t)


def sfera(path, r=12.0, n=160):
    """A UV sphere with 2*n*n triangles (n=160: ~51k, ~2.6 MB) - the 'big file' case."""
    t = []
    pt = lambda i, j: (r * math.sin(math.pi * i / n) * math.cos(2 * math.pi * j / n),
                       r * math.sin(math.pi * i / n) * math.sin(2 * math.pi * j / n),
                       r + r * math.cos(math.pi * i / n))
    for i in range(n):
        for j in range(n):
            a, b, c, d = pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)
            t.append((a, b, c))
            t.append((a, c, d))
    return _write(path, t)


def sl1(path, layers=20, spindulys=40):
    """A printable archive as the SD manager takes it: a ZIP holding one PNG per
    layer in a folder (the layout our browser slicer writes) - a disc that
    narrows towards the top, so the layer preview has something to show."""
    name = path.stem
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_STORED) as z:
        for i in range(1, layers + 1):
            im = Image.new('L', (160, 120), 0)
            r = spindulys * (1 - 0.75 * (i - 1) / max(1, layers - 1))
            ImageDraw.Draw(im).ellipse((80 - r, 60 - r, 80 + r, 60 + r), fill=255)
            b = io.BytesIO()
            im.save(b, 'PNG')
            z.writestr('%s/%05d.png' % (name, i), b.getvalue())
    return path
