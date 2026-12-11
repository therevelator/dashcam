"""Setul pentru detectorul de numere de înmatriculare, în format YOLO.

Sursa: keremberke/license-plate-object-detection (Hugging Face, CC BY 4.0, ~8.800 de poze,
o clasă „license_plate”, adnotări COCO [x, y, w, h] în pixeli). Citim conversia oficială în
parquet (revizia refs/convert/parquet), ca să nu rulăm scriptul de încărcare al setului.

Ieșire: <out>/images/{train,val}, <out>/labels/{train,val}, <out>/data.yaml
"""
import argparse
import io
from pathlib import Path

import pyarrow.parquet as pq
from huggingface_hub import HfApi, hf_hub_download
from PIL import Image

REPO = 'keremberke/license-plate-object-detection'
REV = 'refs/convert/parquet'


def boxes_of(row):
    """Cutiile COCO dintr-un rând, oricum ar fi împachetate (listă de dicturi sau dict de liste)."""
    objs = row.get('objects')
    if objs is None:
        return []
    if isinstance(objs, dict):
        return list(objs.get('bbox') or [])
    return [o['bbox'] for o in objs if o.get('bbox') is not None]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out', type=Path)
    a = ap.parse_args()
    files = [f for f in HfApi().list_repo_files(REPO, repo_type='dataset', revision=REV) if f.endswith('.parquet')]
    # configurația „full” (nu „mini”)
    files = [f for f in files if '/mini/' not in f and not f.startswith('mini/')]
    print('parquet:', files)
    counts = {}
    for f in files:
        split = 'val' if ('valid' in f or 'test' in f) else 'train'
        local = hf_hub_download(REPO, f, repo_type='dataset', revision=REV)
        table = pq.read_table(local)
        if not counts:
            print('schema:', table.schema)
        img_dir = a.out / 'images' / split
        lbl_dir = a.out / 'labels' / split
        img_dir.mkdir(parents=True, exist_ok=True)
        lbl_dir.mkdir(parents=True, exist_ok=True)
        for i, row in enumerate(table.to_pylist()):
            im = row['image']
            data = im['bytes'] if isinstance(im, dict) else im
            img = Image.open(io.BytesIO(data)).convert('RGB')
            w, h = img.size
            lines = []
            for x, y, bw, bh in boxes_of(row):
                if bw < 2 or bh < 2:
                    continue
                cx = min(max((x + bw / 2) / w, 0), 1)
                cy = min(max((y + bh / 2) / h, 0), 1)
                lines.append(f'0 {cx:.6f} {cy:.6f} {min(bw / w, 1):.6f} {min(bh / h, 1):.6f}')
            name = f'{Path(f).stem}_{i:05d}'
            img.save(img_dir / f'{name}.jpg', quality=92)
            (lbl_dir / f'{name}.txt').write_text('\n'.join(lines))
            counts[split] = counts.get(split, 0) + 1
    print('poze:', counts)
    (a.out / 'data.yaml').write_text(
        f'path: {a.out.resolve()}\ntrain: images/train\nval: images/val\nnames:\n  0: plate\n'
    )


if __name__ == '__main__':
    main()
