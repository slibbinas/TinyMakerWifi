"""Model for the light-zone test (trial build): python zonu_modelis.py <out.zip> [view.png]

9 full layers, then 30 layers of 5 x 4 places x 8 squares. The firmware (src/UVLED.ino,
zoneTestModel) blanks the squares one step at a time, so the numbers are read from there.
"""
import io, re, sys, zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

W, H = 320, 240
src = (Path(__file__).parents[2] / 'src' / 'UVLED.ino').read_text(encoding='utf-8')


def nums(name):
    return [int(v) for v in re.search(name + r'\[\w+\] = \{([^}]*)\}', src).group(1).split(',')]


def num(name):
    return int(re.search(name + r' = (\d+)', src).group(1))


X, Y, MS = nums('zoneX'), nums('zoneY'), nums('zoneStepMs')
PLATE, N, Q, P = num('ZONE_PLATE_LAYERS'), num('ZONE_LAYERS'), num('ZONE_SQ'), num('ZONE_PITCH')
ARROW = 11                                    # layers, lower than the squares


def hand(arrow):                              # the part in the hand, arrow up
    im = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(im)
    for y in Y:
        for x in X:
            for k in range(8):
                a, b = x + k % 4 * P, y + k // 4 * P
                d.rectangle([a, b, a + Q - 1, b + Q - 1], fill=255)
    if arrow:
        for i in range(12):
            d.rectangle([W // 2 - i - 1, H // 2 - 13 + i, W // 2 + i, H // 2 - 13 + i], fill=255)
        d.rectangle([W // 2 - 4, H // 2 - 1, W // 2 + 3, H // 2 + 12], fill=255)
    return im


def png(im):
    f = io.BytesIO()
    im.save(f, 'PNG', optimize=True)
    return f.getvalue()


def layer(n):
    return Image.new('L', (W, H), 255) if n <= PLATE else ImageOps.flip(hand(n <= PLATE + ARROW))


if __name__ == '__main__':
    with zipfile.ZipFile(sys.argv[1], 'w') as z:
        for n in range(1, N + 1):
            z.writestr(f'{n}.png', png(layer(n)))
        z.writestr('config.ini', f'layerHeight = 0.05\njobDir = tinymaker\nnumFast = {N}\n')
    if len(sys.argv) > 2:
        S = 4
        v = Image.new('RGB', (W * S, H * S), '#6b6f78')
        d = ImageDraw.Draw(v)
        f = ImageFont.truetype('arialbd.ttf', 21)
        for y in Y:
            for x in X:
                for k in range(8):
                    a, b, t = (x + k % 4 * P) * S, (y + k // 4 * P) * S, k / 7
                    d.rectangle([a, b, a + Q * S - 1, b + Q * S - 1],
                                fill=(int(240 - 110 * t), int(130 + 70 * t), int(30 + 200 * t)))
                    d.text((a + Q * S / 2, b + Q * S / 2), f'{MS[k] / 1000:g}', fill='black', font=f, anchor='mm')
        m = hand(True).crop((W // 2 - 13, H // 2 - 14, W // 2 + 13, H // 2 + 14))
        m = m.resize((m.width * S, m.height * S), 0)
        v.paste('white', ((W // 2 - 13) * S, (H // 2 - 14) * S), m)
        v.save(sys.argv[2])
