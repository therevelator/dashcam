"""Setul pentru detectorul de numere de înmatriculare: images/ și labels/, ca la detectorul de semne.

Surse, ambele cu drept de folosire comercială:
 - Open Images V7 (Google): cutiile „Vehicle registration plate” sunt CC BY 4.0, pozele CC BY 2.0. Lista fixă
   openimages.json.gz ține autorul și adresa fiecărei poze (atribuirea cerută de licență) și are și poze
   verificate de oameni că NU au număr, ca detectorul să nu acopere orice text.
 - UC3M-LP (Universidad Carlos III de Madrid, CC BY 4.0, doi 10.1016/j.robot.2023.104608): numere spaniole, format european.

Validarea Open Images nu intră la antrenare, nici partea de test UC3M-LP.

  python prepare_plates.py <out> [--uc3m <folder dezarhivat>]
"""
import argparse
import gzip
import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
OPEN_IMAGES = 'https://open-images-dataset.s3.amazonaws.com/{}/{}.jpg'
LONG_SIDE = 1280


def save(img, boxes, out: Path, split: str, name: str):
    """boxes: x1, y1, x2, y2 în 0..1"""
    img = img.convert('RGB')
    img.thumbnail((LONG_SIDE, LONG_SIDE), Image.LANCZOS)
    img.save(out / 'images' / split / f'{name}.jpg', quality=92)
    lines = [f'0 {(a + c) / 2:.6f} {(b + d) / 2:.6f} {c - a:.6f} {d - b:.6f}' for a, b, c, d in boxes]
    (out / 'labels' / split / f'{name}.txt').write_text('\n'.join(lines))


def fetch(url: str) -> bytes:
    for k in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except OSError:
            if k == 3:
                raise
            time.sleep(2 ** k)
    raise AssertionError


def open_images(out: Path, limit: int):
    data = json.loads(gzip.open(HERE / 'openimages.json.gz').read())

    def one(job):
        split, (part, image_id, _author, _page, boxes) = job
        if (out / 'labels' / split / f'oi_{image_id}.txt').exists():
            return True
        try:
            save(Image.open(BytesIO(fetch(OPEN_IMAGES.format(part, image_id)))), boxes, out, split, f'oi_{image_id}')
            return True
        except OSError as e:
            print('lipsește', image_id, e)
            return False

    jobs = [(s, r) for s, rows in data.items() for r in (rows[:: max(1, len(rows) // limit)] if limit else rows)]
    with ThreadPoolExecutor(32) as ex:
        ok = sum(ex.map(one, jobs))
    print(f'Open Images: {ok}/{len(jobs)}')
    if ok < 0.98 * len(jobs):
        raise SystemExit('prea multe poze lipsă')


def uc3m(root: Path, out: Path):
    """Un .json lângă fiecare poză, cu lps[].poly_coord = colțurile numărului în pixeli."""
    done = {'train': 0, 'val': 0}
    files = [p for p in sorted(root.rglob('*.json')) if isinstance(d := json.loads(p.read_text()), dict) and 'lps' in d]
    for p in files:
        img_path = next((q for e in ('.jpg', '.png', '.jpeg', '.JPG') if (q := p.with_suffix(e)).exists()), None)
        if img_path is None:
            continue
        split = 'val' if 'test' in [x.lower() for x in p.relative_to(root).parts] else 'train'
        img = Image.open(img_path)
        W, H = img.size
        boxes = []
        for lp in json.loads(p.read_text())['lps']:
            xs, ys = zip(*lp['poly_coord'])
            boxes.append((max(0, min(xs) / W), max(0, min(ys) / H), min(1, max(xs) / W), min(1, max(ys) / H)))
        save(img, boxes, out, split, f'uc_{p.stem}')
        done[split] += 1
    print('UC3M-LP:', done)
    if min(done.values()) < 100:
        seen = [str(p.relative_to(root)) for p in root.rglob('*') if p.is_file()]
        sample = next((p for p in root.rglob('*.json')), None)
        raise SystemExit(f'UC3M-LP nu arată cum mă așteptam: {seen[:15]} … {sample.read_text()[:800] if sample else ""}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out', type=Path)
    ap.add_argument('--uc3m', type=Path)
    ap.add_argument('--limit', type=int, default=0, help='doar atâtea poze pe parte (probă)')
    a = ap.parse_args()
    for k in ('images', 'labels'):
        for s in ('train', 'val'):
            (a.out / k / s).mkdir(parents=True, exist_ok=True)
    if a.uc3m:
        uc3m(a.uc3m, a.out)
    open_images(a.out, a.limit)


if __name__ == '__main__':
    main()
