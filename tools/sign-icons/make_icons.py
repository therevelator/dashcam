"""Pictogramele celor 43 de semne GTSRB, desenate o singură dată (PIL) și puse în repo.

Rulare: python tools/sign-icons/make_icons.py
Ieșire:
- assets/signs/<id>.png (192 px) pentru ecranul live (React Native)
- modules/dashcam-storage/android/src/main/res/drawable-nodpi/dashcam_sign_<id>.png pentru exportul cu overlay
- src/lib/signIcons.ts cu lista de require()
Pictogramele interioare (mașină, cerb, bicicletă...) sunt siluete din Noto Color Emoji.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
S = 512
OUT = 192
RED = (200, 16, 30, 255)
BLUE = (0, 82, 160, 255)
WHITE = (255, 255, 255, 255)
BLACK = (20, 20, 20, 255)
GREY = (120, 120, 120, 255)
YELLOW = (250, 190, 0, 255)
DEJAVU = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
EMOJI = '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf'


def font(size):
    return ImageFont.truetype(DEJAVU, size)


def text(d, s, cx, cy, size, fill=BLACK):
    f = font(size)
    d.text((cx, cy), s, font=f, fill=fill, anchor='mm')


def emoji(ch, size, color=BLACK, flip=False):
    f = ImageFont.truetype(EMOJI, 109)
    im = Image.new('RGBA', (160, 160), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((80, 80), ch, font=f, embedded_color=True, anchor='mm')
    a = im.getchannel('A').crop(im.getbbox())
    if flip:
        a = a.transpose(Image.FLIP_LEFT_RIGHT)
    k = size / max(a.size)
    a = a.resize((max(1, int(a.width * k)), max(1, int(a.height * k))), Image.LANCZOS)
    sil = Image.new('RGBA', a.size, color)
    sil.putalpha(a)
    return sil


def paste(im, sil, cx, cy):
    im.alpha_composite(sil, (int(cx - sil.width / 2), int(cy - sil.height / 2)))


def circle(d, fill, ring=None, ring_w=0, r=S / 2 - 4):
    c = S / 2
    d.ellipse((c - r, c - r, c + r, c + r), fill=ring or fill)
    if ring:
        r2 = r - ring_w
        d.ellipse((c - r2, c - r2, c + r2, c + r2), fill=fill)


def prohibition(d):
    circle(d, WHITE, RED, 62)
    circle(d, WHITE, (255, 255, 255, 255), 0, S / 2 - 4) if False else None


def tri(d, up=True):
    m = 10
    if up:
        pts = [(S / 2, m + 10), (S - m, S - m - 40), (m, S - m - 40)]
    else:
        pts = [(m, m + 40), (S - m, m + 40), (S / 2, S - m - 10)]
    d.polygon(pts, fill=RED)
    # interior alb
    cx = sum(p[0] for p in pts) / 3
    cy = sum(p[1] for p in pts) / 3
    inner = [(cx + (x - cx) * 0.62, cy + (y - cy) * 0.62) for x, y in pts]
    d.polygon(inner, fill=WHITE)
    return cx, cy


def end_lines(d, color=BLACK, n=5):
    # dungi diagonale (sfârșit de restricție)
    for k in range(n):
        off = (k - (n - 1) / 2) * 26
        d.line([(110 + off, 400 + off), (400 + off, 110 + off)], fill=color, width=12)


def arrow(d, pts, w=46, head=1.0, color=WHITE):
    d.line(pts, fill=color, width=w, joint='curve')
    (x1, y1), (x2, y2) = pts[-2], pts[-1]
    a = math.atan2(y2 - y1, x2 - x1)
    L = w * 2.2 * head
    W = w * 1.6 * head
    tip = (x2 + math.cos(a) * L * 0.55, y2 + math.sin(a) * L * 0.55)
    b = (x2 - math.cos(a) * L * 0.45, y2 - math.sin(a) * L * 0.45)
    p1 = (b[0] + math.cos(a + math.pi / 2) * W, b[1] + math.sin(a + math.pi / 2) * W)
    p2 = (b[0] - math.cos(a + math.pi / 2) * W, b[1] - math.sin(a + math.pi / 2) * W)
    d.polygon([tip, p1, p2], fill=color)


def arc_pts(cx, cy, r, a0, a1, n=24):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def make(cid):
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    limits = {0: 20, 1: 30, 2: 50, 3: 60, 4: 70, 5: 80, 7: 100, 8: 120}
    if cid in limits:
        circle(d, WHITE, RED, 62)
        v = str(limits[cid])
        text(d, v, S / 2, S / 2 + 6, 200 if len(v) == 2 else 150)
    elif cid == 6:
        circle(d, WHITE, BLACK, 10)
        text(d, '80', S / 2, S / 2 + 6, 200, GREY)
        end_lines(d)
    elif cid in (9, 10, 41, 42):
        end = cid in (41, 42)
        if end:
            circle(d, WHITE, BLACK, 10)
        else:
            circle(d, WHITE, RED, 62)
        left = emoji('🚚' if cid in (10, 42) else '🚗', 150, GREY if end else RED, flip=True)
        right = emoji('🚗', 150, GREY if end else BLACK, flip=True)
        paste(im, left, S / 2 - 80, S / 2)
        paste(im, right, S / 2 + 80, S / 2)
        if end:
            end_lines(d)
    elif cid == 11:
        cx, cy = tri(d)
        cy += 22
        d.rectangle((cx - 18, cy - 100, cx + 18, cy + 100), fill=BLACK)
        d.rectangle((cx - 85, cy - 11, cx + 85, cy + 11), fill=BLACK)
    elif cid == 12:
        c = S / 2
        d.polygon([(c, 6), (S - 6, c), (c, S - 6), (6, c)], fill=BLACK)
        d.polygon([(c, 22), (S - 22, c), (c, S - 22), (22, c)], fill=WHITE)
        d.polygon([(c, 80), (S - 80, c), (c, S - 80), (80, c)], fill=YELLOW)
    elif cid == 13:
        tri(d, up=False)
    elif cid == 14:
        c = S / 2
        r = S / 2 - 4
        pts = [(c + r * math.cos(math.radians(22.5 + 45 * k)), c + r * math.sin(math.radians(22.5 + 45 * k))) for k in range(8)]
        d.polygon(pts, fill=WHITE)
        r2 = r - 14
        pts = [(c + r2 * math.cos(math.radians(22.5 + 45 * k)), c + r2 * math.sin(math.radians(22.5 + 45 * k))) for k in range(8)]
        d.polygon(pts, fill=RED)
        text(d, 'STOP', c, c + 4, 128, WHITE)
    elif cid == 15:
        circle(d, WHITE, RED, 62)
    elif cid == 16:
        circle(d, WHITE, RED, 62)
        paste(im, emoji('🚚', 230, BLACK, flip=True), S / 2, S / 2)
    elif cid == 17:
        circle(d, RED)
        d.rounded_rectangle((90, S / 2 - 42, S - 90, S / 2 + 42), 8, fill=WHITE)
    elif cid == 32:
        circle(d, WHITE, BLACK, 10)
        end_lines(d)
    elif 18 <= cid <= 31:
        cx, cy = tri(d)
        cy += 22
        if cid == 18:
            text(d, '!', cx, cy, 200)
        elif cid == 19:
            arrow(d, [(cx + 25, cy + 95), (cx + 25, cy + 10), (cx - 30, cy - 45)], 30, 1.0, BLACK)
        elif cid == 20:
            arrow(d, [(cx - 25, cy + 95), (cx - 25, cy + 10), (cx + 30, cy - 45)], 30, 1.0, BLACK)
        elif cid == 21:
            arrow(d, [(cx + 10, cy + 100), (cx + 10, cy + 60), (cx - 40, cy + 20), (cx + 25, cy - 30), (cx + 25, cy - 50)], 26, 1.0, BLACK)
        elif cid == 22:
            d.rectangle((cx - 110, cy + 40, cx + 110, cy + 60), fill=BLACK)
            d.pieslice((cx - 100, cy - 20, cx - 10, cy + 100), 180, 360, fill=BLACK)
            d.pieslice((cx + 10, cy - 20, cx + 100, cy + 100), 180, 360, fill=BLACK)
        elif cid == 23:
            paste(im, emoji('🚗', 120), cx, cy - 25)
            for k in (-1, 1):
                p = [(cx + k * 30 + 18 * math.sin(t / 3), cy + 40 + t * 3) for t in range(0, 20)]
                d.line(p, fill=BLACK, width=10)
        elif cid == 24:
            d.line([(cx - 50, cy + 95), (cx - 50, cy - 70)], fill=BLACK, width=22)
            d.line([(cx + 60, cy + 95), (cx + 60, cy + 20), (cx + 20, cy - 20), (cx + 20, cy - 70)], fill=BLACK, width=22, joint='curve')
        elif cid == 25:
            paste(im, emoji('🚶', 150, flip=True), cx - 30, cy + 10)
            d.polygon([(cx + 10, cy + 90), (cx + 100, cy + 90), (cx + 60, cy + 30)], fill=BLACK)
            d.line([(cx - 10, cy - 10), (cx + 50, cy + 70)], fill=BLACK, width=10)
        elif cid == 26:
            d.rounded_rectangle((cx - 40, cy - 100, cx + 40, cy + 100), 18, fill=BLACK)
            for k, col in enumerate([(220, 0, 0, 255), (250, 190, 0, 255), (0, 170, 60, 255)]):
                y = cy - 64 + k * 64
                d.ellipse((cx - 26, y - 26, cx + 26, y + 26), fill=col)
        elif cid == 27:
            paste(im, emoji('🚶', 180), cx, cy)
        elif cid == 28:
            paste(im, emoji('🚶', 150), cx - 35, cy + 5)
            paste(im, emoji('🚶', 115), cx + 40, cy + 22)
        elif cid == 29:
            paste(im, emoji('🚲', 190), cx, cy + 10)
        elif cid == 30:
            text(d, '❄', cx, cy, 190)
        elif cid == 31:
            paste(im, emoji('🦌', 190), cx, cy + 5)
    else:
        # semne de obligare: cerc albastru, săgeți albe
        circle(d, BLUE)
        c = S / 2
        if cid == 33:
            arrow(d, [(c - 60, c + 150), (c - 60, c - 20), (c + 70, c - 20)])
        elif cid == 34:
            arrow(d, [(c + 60, c + 150), (c + 60, c - 20), (c - 70, c - 20)])
        elif cid == 35:
            arrow(d, [(c, c + 160), (c, c - 90)])
        elif cid == 36:
            arrow(d, [(c - 40, c + 160), (c - 40, c - 90)], 40)
            arrow(d, [(c - 40, c + 50), (c + 90, c - 30)], 40)
        elif cid == 37:
            arrow(d, [(c + 40, c + 160), (c + 40, c - 90)], 40)
            arrow(d, [(c + 40, c + 50), (c - 90, c - 30)], 40)
        elif cid == 38:
            arrow(d, [(c - 90, c - 90), (c + 60, c + 60)])
        elif cid == 39:
            arrow(d, [(c + 90, c - 90), (c - 60, c + 60)])
        elif cid == 40:
            for k in range(3):
                a0 = 120 * k - 80
                p = arc_pts(c, c, 120, a0, a0 + 70, 10)
                arrow(d, p, 34, 0.9)
    return im.resize((OUT, OUT), Image.LANCZOS)


def main():
    assets = ROOT / 'assets' / 'signs'
    res = ROOT / 'modules' / 'dashcam-storage' / 'android' / 'src' / 'main' / 'res' / 'drawable-nodpi'
    assets.mkdir(parents=True, exist_ok=True)
    res.mkdir(parents=True, exist_ok=True)
    for cid in range(43):
        im = make(cid)
        im.save(assets / f'{cid}.png', optimize=True)
        im.save(res / f'dashcam_sign_{cid}.png', optimize=True)
    lines = [
        '// generat de tools/sign-icons/make_icons.py — nu edita de mână',
        'import type { ImageSourcePropType } from \'react-native\'',
        '',
        '/** pictograma fiecărei clase GTSRB (index = clasa) */',
        'export const SIGN_ICONS: ImageSourcePropType[] = [',
        *[f"  require('../../assets/signs/{cid}.png')," for cid in range(43)],
        ']',
        '',
    ]
    (ROOT / 'src' / 'lib' / 'signIcons.ts').write_text('\n'.join(lines))


if __name__ == '__main__':
    main()
