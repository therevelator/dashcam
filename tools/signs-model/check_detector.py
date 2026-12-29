"""Compară doar detectoarele, pe validarea setului Roboflow: câte semne găsește fiecare, câte cutii pune
unde nu e nimic și cât durează o poză. Pe câteva praguri, fiindcă scorurile YOLOX nu se întind la fel ca
cele YOLOv8, iar aplicația are pragul fix 0,35. Iese cu eroare dacă detectorul nou pierde semne.

  python check_detector.py <val.json> <folder poze> <detector vechi.tflite> <detector nou.tflite> [rezultat.json]
"""
import json
import sys
import time
from pathlib import Path

from PIL import Image

import evaluate as ev

THRESHOLDS = (0.2, 0.25, 0.3, 0.35, 0.4, 0.5)
APP = 0.35
# atât din semne are voie să piardă față de cel vechi
MAX_LOSS = 0.01


def measure(path: Path, val, images: Path):
    run, shape = ev.load(path)
    spent = []

    def timed(x):
        t = time.perf_counter()
        out = run(x)
        spent.append(time.perf_counter() - t)
        last[0] = out
        return out

    last = [None]
    res = {t: dict(real=0, found=0, false=0) for t in THRESHOLDS}
    for v in val:
        img = Image.open(images / v['image']).convert('RGB')
        truth = [g for _, *g in v['boxes']]
        for n, t in enumerate(THRESHOLDS):
            ev.DET = t
            # rețeaua rulează o dată pe poză; pragurile doar taie altfel aceeași ieșire
            boxes = ev.detect(timed if n == 0 else lambda _x: last[0], shape, img)
            r = res[t]
            for g in truth:
                if min(g[2] - g[0], g[3] - g[1]) < ev.MIN_PX:
                    continue
                r['real'] += 1
                r['found'] += any(ev.iou(b, g) >= 0.5 for b in boxes)
            r['false'] += sum(1 for b in boxes if min(b[2] - b[0], b[3] - b[1]) >= ev.MIN_PX
                              and all(ev.iou(b, g) < 0.5 for g in truth))
    ms = sorted(spent)[len(spent) // 2] * 1000
    return {'ms': round(ms, 1), 'thresholds': {str(t): r for t, r in res.items()}}


def main():
    val = json.loads(Path(sys.argv[1]).read_text())
    images = Path(sys.argv[2])
    out = {}
    for tag, path in (('vechi', sys.argv[3]), ('nou', sys.argv[4])):
        out[tag] = m = measure(Path(path), val, images)
        print(f"{tag}: {m['ms']} ms pe poză")
        for t, r in m['thresholds'].items():
            print(f"  prag {t}: găsite {r['found']}/{r['real']} ({r['found'] / max(1, r['real']):.1%}), false {r['false']}")
    if len(sys.argv) > 5:
        Path(sys.argv[5]).write_text(json.dumps(out))
    share = [out[k]['thresholds'][str(APP)] for k in ('vechi', 'nou')]
    old, new = (r['found'] / max(1, r['real']) for r in share)
    if new < old - MAX_LOSS:
        sys.exit(f'Detectorul nou găsește mai puține semne la pragul aplicației: {new:.1%} față de {old:.1%}.')


if __name__ == '__main__':
    main()
