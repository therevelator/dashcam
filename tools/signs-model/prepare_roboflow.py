"""Setul Roboflow „Traffic Signs Detection Europe” (55 de clase, CC BY 4.0) -> aceleași ieșiri ca
prepare_mtsd.py: decupaje pentru clasificator și poze cu o singură clasă pentru detector.

  ROBOFLOW_API_KEY=... python prepare_roboflow.py download <folder>
  python prepare_roboflow.py convert <folder> <out>

Ieșire: out/crops/<etichetă>/<n>.png, out/det/{images,labels}/{train,val}/rf_*, out/val.json
(cutiile și clasele din validare, pentru evaluate.py).
"""
import argparse
import ast
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image

import mtsd_classes as mc

WORKSPACE = 'radu-oprea-r4xnm'
PROJECT = 'traffic-signs-detection-europe'

# numele din set -> eticheta înțeleasă de mtsd_classes (clasa existentă sau una nouă, 74+)
LABELS = {
    'forb_ahead': 'regulatory--no-entry',
    'forb_left': 'regulatory--no-left-turn',
    'forb_overtake': 'regulatory--no-overtaking',
    'forb_right': 'regulatory--no-right-turn',
    'forb_stopping': 'regulatory--no-stopping',
    'forb_trucks': 'regulatory--no-heavy-goods-vehicles',
    'forb_u_turn': 'regulatory--no-u-turn',
    'forb_weight_over_3.5t': 'class--65',
    'forb_weight_over_7.5t': 'regulatory--weight-limit-7.5t',
    'info_bus_station': 'information--bus-stop',
    'info_crosswalk': 'information--pedestrians-crossing',
    'info_highway': 'information--motorway',
    'info_one_way_traffic': 'regulatory--one-way-straight',
    'info_parking': 'information--parking',
    'info_taxi_parking': 'information--taxi-rank',
    'mand_bike_lane': 'regulatory--bicycles-only',
    'mand_left': 'regulatory--turn-left',
    'mand_left_right': 'regulatory--turn-left-or-right',
    'mand_pass_left': 'regulatory--keep-left',
    'mand_pass_left_right': 'regulatory--pass-on-either-side',
    'mand_pass_right': 'regulatory--keep-right',
    'mand_right': 'regulatory--turn-right',
    'mand_roundabout': 'regulatory--roundabout',
    'mand_straigh_left': 'regulatory--go-straight-or-turn-left',
    'mand_straight': 'regulatory--go-straight',
    'mand_straight_right': 'regulatory--go-straight-or-turn-right',
    'prio_give_way': 'regulatory--yield',
    'prio_priority_road': 'regulatory--priority-road',
    'prio_stop': 'regulatory--stop',
    'warn_children': 'warning--children',
    'warn_construction': 'warning--roadworks',
    'warn_crosswalk': 'warning--pedestrians-crossing',
    'warn_cyclists': 'warning--bicycles-crossing',
    'warn_domestic_animals': 'warning--domestic-animals',
    'warn_other_dangers': 'warning--other-danger',
    'warn_poor_road_surface': 'warning--uneven-road',
    'warn_roundabout': 'warning--roundabout-ahead',
    'warn_slippery_road': 'warning--slippery-road-surface',
    'warn_speed_bumper': 'warning--road-bump',
    'warn_traffic_light': 'warning--traffic-signals',
    'warn_tram': 'warning--trams-crossing',
    'warn_two_way_traffic': 'warning--two-way-traffic',
    'warn_wild_animals': 'warning--wild-animals',
}


def label_of(name: str):
    if name.startswith('forb_speed_over_'):
        return f"regulatory--maximum-speed-limit-{name.rsplit('_', 1)[1]}"
    return LABELS.get(name)


def get_json(path: str, key: str):
    """(cod HTTP, răspuns). Adresa conține cheia, deci nu apare niciodată în mesajele de eroare."""
    try:
        with urllib.request.urlopen(f'https://api.roboflow.com/{path}?api_key={key}', timeout=60) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'Roboflow a răspuns {e.code} la {path} (cheie greșită sau fără acces?)')


def download(a):
    key = os.environ.get('ROBOFLOW_API_KEY', '').strip()
    if not key:
        sys.exit('Lipsește ROBOFLOW_API_KEY')
    _, info = get_json(f'{WORKSPACE}/{PROJECT}', key)
    # id-ul versiunii e „spațiu/proiect/număr”; luăm versiunea cu cele mai multe poze
    best = max(info['versions'], key=lambda v: v.get('images', 0))
    number = str(best['id']).rsplit('/', 1)[-1]
    print(f"versiunea {number}: {best.get('images')} poze, preprocesare {best.get('preprocessing')}")
    for _ in range(60):
        status, d = get_json(f'{WORKSPACE}/{PROJECT}/{number}/yolov8', key)
        link = (d.get('export') or {}).get('link')
        if status == 200 and link:
            break
        time.sleep(10)
    else:
        sys.exit('Exportul Roboflow nu s-a terminat în 10 minute')
    a.src.mkdir(parents=True, exist_ok=True)
    z = a.src / 'set.zip'
    urllib.request.urlretrieve(link, z)
    with zipfile.ZipFile(z) as f:
        f.extractall(a.src)
    z.unlink()


def names_of(yaml: Path):
    """Lista `names` din data.yaml (Roboflow o scrie pe un rând), fără dependență de PyYAML."""
    lines = yaml.read_text().splitlines()
    i = next(k for k, l in enumerate(lines) if l.startswith('names:'))
    rest = lines[i].split(':', 1)[1].strip()
    if rest:
        return ast.literal_eval(rest)
    out = []
    for l in lines[i + 1:]:
        if not l.strip().startswith('- '):
            break
        out.append(l.strip()[2:].strip("'\""))
    return out


def boxes_of(txt: Path, W: int, H: int):
    """(clasă, x1, y1, x2, y2) în pixeli; poligoanele devin dreptunghiul din jurul lor."""
    for line in txt.read_text().splitlines():
        v = line.split()
        if len(v) < 5:
            continue
        n = [float(x) for x in v[1:]]
        if len(n) == 4:
            cx, cy, w, h = n
            box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
        else:
            box = (min(n[0::2]), min(n[1::2]), max(n[0::2]), max(n[1::2]))
        x1, y1, x2, y2 = (min(1.0, max(0.0, q)) for q in box)
        if x2 > x1 and y2 > y1:
            yield int(v[0]), x1 * W, y1 * H, x2 * W, y2 * H


def convert(a):
    rnd = random.Random(5)
    names = names_of(a.src / 'data.yaml')
    unknown = [n for n in names if not label_of(n)]
    if unknown:
        print('clase fără corespondent, folosite doar la detector:', unknown)
    counts: dict = {}
    val = []
    # pozele de test nu se ating: rămân pentru o verificare de mână
    for folder, split in (('train', 'train'), ('valid', 'val')):
        for sub in ('images', 'labels'):
            (a.out / 'det' / sub / split).mkdir(parents=True, exist_ok=True)
        for p in sorted((a.src / folder / 'images').iterdir()):
            txt = a.src / folder / 'labels' / f'{p.stem}.txt'
            if not txt.exists():
                continue
            img = Image.open(p).convert('RGB')
            W, H = img.size
            boxes = list(boxes_of(txt, W, H))
            img.save(a.out / 'det' / 'images' / split / f'rf_{p.stem}.jpg', quality=92)
            (a.out / 'det' / 'labels' / split / f'rf_{p.stem}.txt').write_text('\n'.join(
                f'0 {(x1 + x2) / 2 / W:.6f} {(y1 + y2) / 2 / H:.6f} {(x2 - x1) / W:.6f} {(y2 - y1) / H:.6f}'
                for _, x1, y1, x2, y2 in boxes))
            if split == 'val':
                val.append({'image': f'rf_{p.stem}.jpg', 'boxes': [[names[c], *b] for c, *b in boxes]})
                continue
            for c, x1, y1, x2, y2 in boxes:
                label = label_of(names[c])
                if not label or x2 - x1 < 12 or y2 - y1 < 12:
                    continue
                d = a.out / 'crops' / label
                d.mkdir(parents=True, exist_ok=True)
                # ca în aplicație: cutia + margine 0–25%, la 32×32
                for _ in range(3):
                    m = rnd.uniform(0.0, 0.25)
                    dx, dy = (x2 - x1) * m / 2, (y2 - y1) * m / 2
                    box = (max(0, x1 - dx), max(0, y1 - dy), min(W, x2 + dx), min(H, y2 + dy))
                    n = counts.get(label, 0)
                    img.crop(box).resize((32, 32), Image.BILINEAR).save(d / f'{n}.png')
                    counts[label] = n + 1
    (a.out / 'val.json').write_text(json.dumps(val))
    print(f'Roboflow: {sum(counts.values())} decupaje în {len(counts)} etichete, {len(val)} poze de validare')
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f'{v:6d}  {k} -> {mc.mapped_class(k)}')


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    d = sub.add_parser('download')
    d.add_argument('src', type=Path)
    c = sub.add_parser('convert')
    c.add_argument('src', type=Path)
    c.add_argument('out', type=Path)
    a = ap.parse_args()
    (download if a.cmd == 'download' else convert)(a)


if __name__ == '__main__':
    main()
