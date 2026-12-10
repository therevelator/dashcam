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
from PIL import Image, ImageEnhance, ImageFilter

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
    im = distort(icon(cid, rnd), rnd)
    bbox = im.getbbox() or (0, 0, im.width, im.height)
    im = im.crop(bbox)
    h = max(4, round(im.height * width / im.width))
    return im.resize((width, h), Image.LANCZOS)


def classifier_sample(cid: int, bg: Image.Image, rnd: random.Random, size: int = 32) -> np.ndarray:
    """Un decupaj ca în aplicație: semnul + margine 0–25%, pe fundal real, la 32×32."""
    s = rnd.randint(18, 110)
    patch = sign_patch(cid, s, rnd)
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
