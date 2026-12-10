"""Mapillary Traffic Sign Dataset (MTSD, „fully annotated”) -> decupaje pentru clasificator și un
subset de poze pentru detector. Rulează pe bucăți (o arhivă de imagini odată), ca să încapă pe disc.

  python prepare_mtsd.py extract <folder_dezarhivat> <out> [--det-max 1200]
  python prepare_mtsd.py finalize <out>

Adnotări MTSD: annotations/<cheie>.json = {width, height, objects: [{label, bbox: {xmin, ymin,
xmax, ymax}, properties: {ambiguous, dummy, out-of-frame, occluded, ...}}]}; splits/{train,val}.txt.
Ieșire:
- out/crops/<etichetă MTSD>/<n>.png: decupaje 32×32 (cel mult --per-label pe etichetă)
- out/det/images/{train,val}/mtsd_<cheie>.jpg + out/det/labels/...: poze micșorate la 1360 px,
  toate semnele = clasa 0 (detectorul e „orice semn”)
- finalize: out/mtsd_labels.json cu numărul de decupaje pe etichetă
"""
import argparse
import json
import random
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None


def find_one(root: Path, pattern: str):
    return next(iter(sorted(root.rglob(pattern))), None)


def load_splits(root: Path):
    out = {}
    for name in ('train', 'val', 'test'):
        f = find_one(root, f'splits/{name}.txt')
        if f:
            for k in f.read_text().split():
                out[k.strip()] = name
    return out


def extract(a):
    root = a.src
    out = a.out
    rnd = random.Random(hash(str(root)) & 0xFFFF)
    ann_dir = None
    f = find_one(root, 'annotations/*.json')
    if f is None:
        # adnotările pot fi într-o arhivă separată, dezarhivată în alt folder
        f = find_one(a.ann or root, 'annotations/*.json')
    if f is None:
        sys.exit('nu găsesc annotations/*.json')
    ann_dir = f.parent
    splits = load_splits(ann_dir.parent)
    images = {p.stem: p for p in root.rglob('*.jpg')}
    print(f'MTSD: {len(images)} imagini în {root}, adnotări în {ann_dir}, {len(splits)} chei în split-uri')

    counts_f = out / 'counts.json'
    counts = json.loads(counts_f.read_text()) if counts_f.exists() else {}
    det_f = out / 'det_count.json'
    det_n = json.loads(det_f.read_text()) if det_f.exists() else {'train': 0, 'val': 0}
    keys = sorted(images)
    rnd.shuffle(keys)
    for key in keys:
        ann_path = ann_dir / f'{key}.json'
        if not ann_path.exists():
            continue
        ann = json.loads(ann_path.read_text())
        split = splits.get(key, 'train')
        if split == 'test':
            continue
        try:
            img = Image.open(images[key]).convert('RGB')
        except Exception as e:  # noqa: BLE001
            print('imagine stricată', key, e)
            continue
        W, H = img.size
        det_boxes = []
        for o in ann.get('objects', []):
            b = o.get('bbox') or {}
            x1, y1, x2, y2 = (float(b.get(k, 0)) for k in ('xmin', 'ymin', 'xmax', 'ymax'))
            if x2 <= x1 or y2 <= y1:
                continue
            props = o.get('properties') or {}
            # panorame: cutii care trec peste margine
            if b.get('cross_boundary') or x2 > W + 1:
                continue
            det_boxes.append((x1, y1, x2, y2))
            label = o.get('label', 'other-sign')
            if label == 'other-sign' or props.get('ambiguous') or props.get('dummy') or props.get('out-of-frame'):
                continue
            if x2 - x1 < 12 or y2 - y1 < 12:
                continue
            n = counts.get(label, 0)
            if n >= a.per_label:
                continue
            d = out / 'crops' / label.replace('/', '_')
            d.mkdir(parents=True, exist_ok=True)
            # ca în aplicație: cutia + margine 0–25%, la 32×32
            for _ in range(2 if n < a.per_label // 3 else 1):
                m = rnd.uniform(0.0, 0.25)
                dx, dy = (x2 - x1) * m / 2, (y2 - y1) * m / 2
                box = (max(0, x1 - dx), max(0, y1 - dy), min(W, x2 + dx), min(H, y2 + dy))
                img.crop(box).resize((32, 32), Image.BILINEAR).save(d / f'{n}.png')
                n += 1
            counts[label] = n
        # subset pentru detector: poze cu semne, micșorate ca GTSDB (1360 px lățime)
        cap = a.det_max if split == 'train' else a.det_max // 5
        if det_boxes and det_n[split] < cap:
            k = min(1.0, 1360 / W)
            small = img.resize((round(W * k), round(H * k)), Image.BILINEAR) if k < 1 else img
            sw, sh = small.size
            (out / 'det' / 'images' / split).mkdir(parents=True, exist_ok=True)
            (out / 'det' / 'labels' / split).mkdir(parents=True, exist_ok=True)
            small.save(out / 'det' / 'images' / split / f'mtsd_{key}.jpg', quality=90)
            lines = []
            for x1, y1, x2, y2 in det_boxes:
                lines.append(f'0 {(x1 + x2) / 2 / W:.6f} {(y1 + y2) / 2 / H:.6f} {(x2 - x1) / W:.6f} {(y2 - y1) / H:.6f}')
            (out / 'det' / 'labels' / split / f'mtsd_{key}.txt').write_text('\n'.join(lines))
            det_n[split] += 1
    counts_f.write_text(json.dumps(counts))
    det_f.write_text(json.dumps(det_n))
    print(f'MTSD: {len(counts)} etichete, {sum(counts.values())} decupaje, detector {det_n}')


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    e = sub.add_parser('extract')
    e.add_argument('src', type=Path)
    e.add_argument('out', type=Path)
    e.add_argument('--ann', type=Path, help='folderul cu adnotările, dacă nu e în src')
    e.add_argument('--per-label', type=int, default=1500)
    e.add_argument('--det-max', type=int, default=1200)
    f = sub.add_parser('finalize')
    f.add_argument('out', type=Path)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    if a.cmd == 'extract':
        extract(a)
    else:
        counts = json.loads((a.out / 'counts.json').read_text())
        for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
            print(f'{v:6d}  {k}')


if __name__ == '__main__':
    main()
