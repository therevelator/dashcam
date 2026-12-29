"""Semne sintetice pentru clasele care nu au poze reale în GTSRB/GTSDB (clasele 44+).

Pictogramele vin din tools/sign-icons/make_icons.py (aceleași ca în aplicație). Le „murdărim”
ca să semene cu o poză de pe drum: perspectivă, rotație mică, mărime, lumină/contrast/culoare,
blur (și de mișcare), zgomot, compresie JPEG, fundal real din GTSDB.
"""
import io
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'sign-icons'))
import make_icons  # noqa: E402

N_CLASSES = make_icons.N_CLASSES
BACKGROUND = make_icons.BACKGROUND
FIRST_SYNTH = 44
SYNTH_CLASSES = list(range(FIRST_SYNTH, N_CLASSES))

TOWNS = [
    'BRAȘOV', 'SIBIU', 'CLUJ-NAPOCA', 'IAȘI', 'ORADEA', 'ARAD', 'BACĂU', 'PITEȘTI', 'PLOIEȘTI', 'BUZĂU',
    'SUCEAVA', 'DEVA', 'ALBA IULIA', 'TÂRGU MUREȘ', 'CONSTANȚA', 'GALAȚI', 'SLATINA', 'ZALĂU', 'BRĂILA',
    'MEDIAȘ', 'SIGHIȘOARA', 'FĂGĂRAȘ', 'OTOPENI', 'VOLUNTARI', 'CHITILA', 'SNAGOV', 'MOGOȘOAIA', 'BUFTEA',
    'MÜNCHEN', 'WIEN', 'GRAZ', 'SZEGED', 'MAKÓ', 'RUSE', 'VARNA', 'NOVI SAD', 'KOŠICE', 'BRNO', 'LINZ',
]

_cache: dict = {}


def icon(cid: int, rnd: random.Random) -> Image.Image:
    """Pictograma la 512 px; tablele de localitate au nume aleator."""
    if cid in (52, 53):
        town = rnd.choice(TOWNS)
        key = (cid, town)
    else:
        town = 'LOCALITATE'
        key = (cid,)
    if key not in _cache:
        old = make_icons.OUT
        make_icons.OUT = 256
        try:
            _cache[key] = make_icons.make(cid, town) if cid in (52, 53) else make_icons.make(cid)
        finally:
            make_icons.OUT = old
    return _cache[key]


# Semne rotunde cu cifre care NU sunt limite de viteză: tonaj, înălțime, lățime. Fără ele în antrenare,
# „10 t” ieșea „Limită 10”, „5 t” ieșea „Limită 50”, iar „4 m” ieșea „Limită 40”.
LOADS = {
    'regulatory--weight-limit': 't',
    'regulatory--height-limit': 'h',
    'regulatory--width-limit': 'w',
}
# Limitele de viteză se desenează la fel, fără unitate. Altfel modelul ține minte fontul, nu litera: după
# prima antrenare cu tonaje, limitele desenate se citeau mai slab (66% față de 72%).
LIMITS = {0: 20, 1: 30, 2: 50, 3: 60, 4: 70, 5: 80, 7: 100, 8: 120, 44: 40, 45: 90, 46: 130, 54: 10, 55: 110}
_FONTS = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Bold.ttf',
]


def load_icon(label: str, rnd: random.Random, fonts=None, value: str | None = None) -> Image.Image:
    """Un semn de tonaj / înălțime / lățime la 256 px, cu valoare, font și scriere aleatoare."""
    kind = LOADS.get(label, 'v')
    if value is None:
        if kind == 't':
            # 3,5 și 7,5 au clasele lor
            value = rnd.choice(['1', '1,5', '2', '2,5', '3', '4', '5', '6', '7', '8', '9', '10', '10', '11', '12', '13', '14', '15', '16', '17', '18', '20', '24', '25', '30', '40'])
        elif kind == 'h':
            value = rnd.choice(['2', '3', '4', '5'] + [f'{a},{b}' for a in (1, 2, 3, 4, 5) for b in range(1, 10)])
        else:
            value = rnd.choice(['2', '3'] + [f'{a},{b}' for a in (1, 2, 3) for b in range(1, 10)])
    unit = {'t': 't', 'v': ''}.get(kind, 'm')
    have = [f for f in (fonts or _FONTS) if Path(f).exists()]
    path = rnd.choice(have)
    S = 256
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    red = (rnd.randint(170, 215), rnd.randint(15, 45), rnd.randint(20, 50), 255)
    d.ellipse((2, 2, S - 2, S - 2), fill=red)
    ring = rnd.randint(26, 40)
    d.ellipse((ring, ring, S - ring, S - ring), fill=(245, 245, 243, 255))
    black = (20, 20, 20, 255)
    c = S / 2
    room = (S - 2 * ring) * (0.92 if kind != 'w' else 0.7)
    size = rnd.randint(74, 122) if unit else rnd.randint(100, 165)
    small = rnd.uniform(0.55, 1.0)  # unitatea e des mai mică decât cifra
    gap = rnd.choice([0, 0, 0.12, 0.25]) if unit else 0
    while True:
        f, u = ImageFont.truetype(path, size), ImageFont.truetype(path, max(10, int(size * small)))
        wv, wu = f.getlength(value), u.getlength(unit)
        if wv + wu + gap * size <= room or size < 40:
            break
        size -= 4
    x = c - (wv + wu + gap * size) / 2
    base = c + size * 0.36
    d.text((x, base), value, font=f, fill=black, anchor='ls')
    d.text((x + wv + gap * size, base), unit, font=u, fill=black, anchor='ls')
    a = rnd.randint(14, 24)
    e = ring + 4
    if kind == 'h':
        d.polygon([(c - a, e), (c + a, e), (c, e + a * 1.5)], fill=black)
        d.polygon([(c - a, S - e), (c + a, S - e), (c, S - e - a * 1.5)], fill=black)
    elif kind == 'w':
        d.polygon([(e, c - a), (e, c + a), (e + a * 1.5, c)], fill=black)
        d.polygon([(S - e, c - a), (S - e, c + a), (S - e - a * 1.5, c)], fill=black)
    return im


def distort(im: Image.Image, rnd: random.Random) -> Image.Image:
    """Perspectivă + rotație mică, păstrând transparența din jur."""
    w, h = im.size
    j = 0.12
    quad = [
        (rnd.uniform(0, j) * w, rnd.uniform(0, j) * h),
        (rnd.uniform(0, j) * w, h - rnd.uniform(0, j) * h),
        (w - rnd.uniform(0, j) * w, h - rnd.uniform(0, j) * h),
        (w - rnd.uniform(0, j) * w, rnd.uniform(0, j) * h),
    ]
    im = im.transform((w, h), Image.QUAD, [c for p in quad for c in p], Image.BICUBIC)
    return im.rotate(rnd.uniform(-8, 8), Image.BICUBIC, expand=False)


def photo_look(rgb: Image.Image, rnd: random.Random) -> Image.Image:
    rgb = ImageEnhance.Brightness(rgb).enhance(rnd.uniform(0.45, 1.35))
    rgb = ImageEnhance.Contrast(rgb).enhance(rnd.uniform(0.55, 1.3))
    rgb = ImageEnhance.Color(rgb).enhance(rnd.uniform(0.6, 1.3))
    if rnd.random() < 0.6:
        rgb = rgb.filter(ImageFilter.GaussianBlur(rnd.uniform(0.2, 1.4)))
    if rnd.random() < 0.25:
        k = rnd.choice([3, 5])
        kernel = [0.0] * (k * k)
        row = rnd.randrange(k)
        for i in range(k):
            kernel[row * k + i] = 1.0 / k
        rgb = rgb.filter(ImageFilter.Kernel((k, k), kernel))
    a = np.asarray(rgb).astype(np.float32)
    # dominantă de culoare (lumina de seară, umbră) și zgomot de senzor
    a *= np.array([rnd.uniform(0.85, 1.15) for _ in range(3)], dtype=np.float32)
    a += np.random.default_rng(rnd.randrange(1 << 30)).normal(0, rnd.uniform(0, 9), a.shape)
    rgb = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if rnd.random() < 0.7:
        b = io.BytesIO()
        rgb.save(b, 'JPEG', quality=rnd.randint(35, 90))
        rgb = Image.open(io.BytesIO(b.getvalue())).convert('RGB')
    return rgb


def sign_patch(cid: int, width: int, rnd: random.Random) -> Image.Image:
    """Semnul gata de lipit: RGBA, lățimea dată."""
    return fit_patch(icon(cid, rnd), width, rnd)


def fit_patch(im: Image.Image, width: int, rnd: random.Random) -> Image.Image:
    im = distort(im, rnd)
    bbox = im.getbbox() or (0, 0, im.width, im.height)
    im = im.crop(bbox)
    h = max(4, round(im.height * width / im.width))
    return im.resize((width, h), Image.LANCZOS)


def classifier_sample(cid: int, bg: Image.Image, rnd: random.Random, size: int = 32) -> np.ndarray:
    """Un decupaj ca în aplicație: semnul + margine 0–25%, pe fundal real, la 32×32."""
    return on_background(sign_patch(cid, rnd.randint(18, 110), rnd), bg, rnd, size)


def load_sample(label: str, bg: Image.Image, rnd: random.Random, size: int = 32, fonts=None, value=None) -> np.ndarray:
    return on_background(fit_patch(load_icon(label, rnd, fonts, value), rnd.randint(18, 110), rnd), bg, rnd, size)


def limit_sample(cid: int, bg: Image.Image, rnd: random.Random, size: int = 32) -> np.ndarray:
    return load_sample('', bg, rnd, size, value=str(LIMITS[cid]))


def on_background(patch: Image.Image, bg: Image.Image, rnd: random.Random, size: int) -> np.ndarray:
    m = rnd.uniform(0.0, 0.25)
    cw = int(patch.width * (1 + m)) + 2
    chh = int(patch.height * (1 + m)) + 2
    bx = rnd.randint(0, max(0, bg.width - cw))
    by = rnd.randint(0, max(0, bg.height - chh))
    canvas = bg.crop((bx, by, bx + cw, by + chh)).convert('RGBA')
    canvas.alpha_composite(patch, ((cw - patch.width) // 2 + rnd.randint(-2, 2), (chh - patch.height) // 2 + rnd.randint(-2, 2)))
    rgb = photo_look(canvas.convert('RGB'), rnd)
    return np.asarray(rgb.resize((size, size), Image.BILINEAR), dtype=np.uint8)


def paste_signs(img: Image.Image, own: list, rnd: random.Random, n: int):
    """Lipește n semne sintetice într-o poză GTSDB, fără să acopere semnele reale. Întoarce cutiile."""
    img = img.convert('RGBA')
    w, h = img.size
    boxes = []
    taken = list(own)
    for _ in range(n * 4):
        if len(boxes) >= n:
            break
        cid = rnd.choice(SYNTH_CLASSES)
        sw = rnd.randint(16, 120)
        patch = sign_patch(cid, sw, rnd)
        # semnele stau de obicei în jumătatea de sus și pe margini
        x = rnd.randint(0, w - patch.width)
        y = rnd.randint(0, int(h * 0.7) - patch.height)
        x2, y2 = x + patch.width, y + patch.height
        if any(x < bx2 and x2 > bx1 and y < by2 and y2 > by1 for bx1, by1, bx2, by2 in taken):
            continue
        # lumina semnului potrivită cu a pozei
        rgb = photo_look(patch.convert('RGB'), rnd)
        rgba = rgb.convert('RGBA')
        rgba.putalpha(patch.getchannel('A'))
        img.alpha_composite(rgba, (x, y))
        taken.append((x, y, x2, y2))
        boxes.append((x, y, x2, y2))
    return img.convert('RGB'), boxes
