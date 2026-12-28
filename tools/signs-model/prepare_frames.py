"""Cadre reale de drum din Panoramax -> poze pentru detector, cu toate semnele încadrate.

  python prepare_frames.py frames-panoramax.json.gz <out>

Lista (făcută de list_frames.py) are adresa fiecărei poze, licența, autorul și cutiile semnelor. Din pozele
la 360° tăiem o fereastră cât vede camera telefonului (~70°), în jurul unui semn. Cutiile nesigure se
acoperă cu gri: detectorul nu învață din ele nici că e semn, nici că nu e.
Ieșire: out/images/{train,val,ro}/pan_*.jpg, out/labels/{train,val,ro}/pan_*.txt, out/frames-{val,ro}.json.
Verificarea primește secvențe întregi (alt drum), ca să nu vadă la antrenare același stâlp. Cadrele din România (`ro`) nu intră deloc la antrenare: sunt testul nostru.
"""
import argparse
import gzip
import hashlib
import json
import random
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None
PHONE_FOV = 70
OUT_W = 1280
MIN_PX = 10  # sub atât, la 1280 px lățime, semnul nu se vede în pătratul detectorului
SURE = 0.55


def boxes_of(an):
    """cutiile bune și cele nesigure, fără cele care înconjoară tot stâlpul și fără dubluri"""
    b = [(l, x1, y1, x2, y2, c if c is not None else 1.0, k) for l, x1, y1, x2, y2, c, k in an if x2 > x1 and y2 > y1]
    area = lambda q: (q[3] - q[1]) * (q[4] - q[2])  # noqa: E731
    out = []
    for q in sorted(b, key=lambda q: (q[0] == 'yes', -q[5])):
        inside = [r for r in b if r is not q and q[1] <= (r[1] + r[3]) / 2 <= q[3] and q[2] <= (r[2] + r[4]) / 2 <= q[4]]
        if any(area(r) < 0.6 * area(q) for r in inside):
            continue  # grup de semne
        dup = False
        for r in out:
            ix, iy = max(0, min(q[3], r[3]) - max(q[1], r[1])), max(0, min(q[4], r[4]) - max(q[2], r[2]))
            dup |= ix * iy > 0.5 * min(area(q), area(r))
        if not dup:
            out.append(q)
    return [q for q in out if q[0] != 'yes' or q[5] >= SURE], [q for q in out if q[0] == 'yes' and q[5] < SURE]


def window(f, W, H, good, rnd):
    """fereastra (x, y, lățime, înălțime) din poză, în jurul semnului pentru care am ales cadrul"""
    want = [q for q in good if q[0] in f['want']] or good
    _, x1, y1, x2, y2, *_ = rnd.choice(want)
    aspect = rnd.choice([16 / 9, 16 / 9, 4 / 3])
    if f['fov'] == 360 or W / H > 1.95:
        w = W * PHONE_FOV / 360 * rnd.uniform(0.75, 1.25)
    else:
        w = min(W, W * rnd.uniform(0.6, 1.0))
    # semnul întreg în fereastră
    w = max(w, (x2 - x1) * 3, (y2 - y1) * 3 * aspect)
    w = min(w, W, H * aspect)
    h = w / aspect
    fx, fy = rnd.uniform(0.15, 0.9), rnd.uniform(0.2, 0.65)
    x = min(max(0, (x1 + x2) / 2 - fx * w), W - w)
    y = min(max(0, (y1 + y2) / 2 - fy * h), H - h)
    return x, y, w, h


def fetch(url):
    for k in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'signs-dataset'})
            return urllib.request.urlopen(req, timeout=90).read()
        except OSError:
            time.sleep(3 * (k + 1))
    return None


def split_of(f) -> str:
    return 'ro' if f.get('ro') else 'val' if int(hashlib.md5(str(f['col']).encode()).hexdigest(), 16) % 7 == 0 else 'train'


def one(job):
    f, out = job
    rnd = random.Random(f['id'])
    good, unsure = boxes_of(f['an'])
    data = fetch(f['hd']) if good else None
    if not data:
        return None
    try:
        im = Image.open(BytesIO(data))
        im.load()
        im = im.convert('RGB')
    except OSError:
        return None
    W, H = im.size
    if f['size'] and f['size'][0] != W:
        return None  # poza a fost micșorată: cutiile nu s-ar mai potrivi
    if any(q[3] > W + 2 or q[4] > H + 2 for q in good):
        return None
    x, y, w, h = window(f, W, H, good, rnd)
    k = OUT_W / w
    c = im.resize((OUT_W, round(h * k)), Image.LANCZOS, box=(x, y, x + w, y + h))
    cw, ch = c.size
    d = ImageDraw.Draw(c)
    lines, kept = [], []
    for q in good + unsure:
        a = [(q[1] - x) * k, (q[2] - y) * k, (q[3] - x) * k, (q[4] - y) * k]
        b = [max(0, a[0]), max(0, a[1]), min(cw, a[2]), min(ch, a[3])]
        if b[2] <= b[0] or b[3] <= b[1]:
            continue
        part = (b[2] - b[0]) * (b[3] - b[1]) / ((a[2] - a[0]) * (a[3] - a[1]))
        if q in unsure or part < 0.6 or min(b[2] - b[0], b[3] - b[1]) < MIN_PX:
            d.rectangle(b, fill=(114, 114, 114))
            continue
        lines.append(f'0 {(b[0] + b[2]) / 2 / cw:.6f} {(b[1] + b[3]) / 2 / ch:.6f} {(b[2] - b[0]) / cw:.6f} {(b[3] - b[1]) / ch:.6f}')
        # numele îl dă clasificatorul Panoramax; sub 0,9 rămâne doar „semn”
        named = q[0] if q[0] != 'yes' and (q[6] is None or q[6] >= 0.9) else 'yes'
        kept.append([named, *(round(v, 1) for v in b)])
    split = split_of(f)
    name = f'pan_{f["id"]}'
    c.save(out / 'images' / split / f'{name}.jpg', quality=90)
    (out / 'labels' / split / f'{name}.txt').write_text('\n'.join(lines))
    return split, {'image': f'{name}.jpg', 'boxes': kept}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('list', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--only-ro', action='store_true')
    ap.add_argument('--only-check', action='store_true', help='doar cadrele de verificare și cele din România')
    a = ap.parse_args()
    frames = json.loads(gzip.decompress(a.list.read_bytes()))
    if a.only_ro:
        frames = [f for f in frames if split_of(f) == 'ro']
    if a.only_check:
        frames = [f for f in frames if split_of(f) != 'train']
    for s in ('train', 'val', 'ro'):
        for k in ('images', 'labels'):
            (a.out / k / s).mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(10) as ex:
        got = [r for r in ex.map(one, ((f, a.out) for f in frames)) if r]
    sets = {k: [v for s, v in got if s == k] for k in ('val', 'ro')}
    for k, v in sets.items():
        (a.out / f'frames-{k}.json').write_text(json.dumps(v))
    print(f'cadre Panoramax: {len(got)} din {len(frames)}, {len(sets["val"])} de verificare, {len(sets["ro"])} din România, {sum(len(v["boxes"]) for _, v in got)} semne')
    if len(got) < 0.7 * len(frames):
        raise SystemExit('prea multe poze nu s-au descărcat')


if __name__ == '__main__':
    main()
