"""Compară detectoarele de numere pe poze nevăzute la antrenare, exact ca în aplicație (PlateModel.kt): imagine de
1280 px pe latura lungă, o trecere pe tot cadrul plus bucăți, pragurile 0,12 (clip) și 0,25 (poză).

Pentru blur contează cât din număr rămâne acoperit după marginea pe care o adaugă aplicația, nu cutia exactă:
„acoperit” = cel puțin 90% din număr e sub blur. „false” = cutii care nu ating niciun număr, la 100 de poze.
Iese cu eroare dacă ultimul model (cel nou) acoperă mai puține numere decât primul.

  python check_plates.py <date> <rezultat.json> nume=model.tflite [nume=model.tflite ...] [--limit N]
"""
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

LONG_SIDE = 1280
THRESHOLDS = (0.05, 0.08, 0.12, 0.18, 0.25, 0.35)
VIDEO, PHOTO = 0.12, 0.25
MARGIN = (0.15, 0.30)  # pe fiecare parte, ca în PlateTracker
MIN_PX = 12  # sub atât, la 1280 px, numărul nu se poate citi
MAX_LOSS = 0.01


def iou(a, b):
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def nms(d, lim):
    keep = []
    for b in sorted(d, key=lambda b: -b[4]):
        if all(iou(b, k) <= lim for k in keep):
            keep.append(b)
        if len(keep) >= 32:
            break
    return keep


class Model:
    def __init__(self, path, threads=1):
        from ai_edge_litert.interpreter import Interpreter

        self.it = Interpreter(str(path), num_threads=threads)
        self.it.allocate_tensors()
        self.i, self.o = self.it.get_input_details()[0], self.it.get_output_details()[0]
        s = self.i['shape']
        self.nchw = s[1] == 3
        self.size = int(s[2])

    def run(self, x):
        self.it.set_tensor(self.i['index'], x.transpose(0, 3, 1, 2) if self.nchw else x)
        self.it.invoke()
        out = self.it.get_tensor(self.o['index'])[0]
        return out if out.shape[0] < out.shape[1] else out.T

    def detect(self, px, rx, ry, rw, rh):
        S = self.size
        k = min(S / rw, S / rh)
        nw, nh = min(S, round(rw * k)), min(S, round(rh * k))
        ox, oy = (S - nw) // 2, (S - nh) // 2
        xs = np.minimum(rw - 1, ((np.arange(nw) + 0.5) / k).astype(int)) + rx
        ys = np.minimum(rh - 1, ((np.arange(nh) + 0.5) / k).astype(int)) + ry
        x = np.full((1, S, S, 3), 114 / 255, np.float32)
        x[0, oy:oy + nh, ox:ox + nw] = px[ys][:, xs] / np.float32(255)
        o = self.run(x)
        o = o[:, o[4] >= THRESHOLDS[0]].copy()
        if o.size and o[:4].max() <= 2:
            o[:4] *= S
        cx, cy, w, h, s = o
        b = np.stack([(cx - w / 2 - ox) / k + rx, (cy - h / 2 - oy) / k + ry, (cx + w / 2 - ox) / k + rx, (cy + h / 2 - oy) / k + ry, s], 1)
        return nms(b.tolist(), 0.45)

    def frame(self, px):
        h, w = px.shape[:2]
        S = self.size
        out = self.detect(px, 0, 0, w, h)
        if max(w, h) / S > 1.25:
            tw, th = min(S, w), min(S, h)
            nx, ny = -(-w // tw), -(-h // th)
            if nx * ny <= 6:
                for j in range(ny):
                    for i in range(nx):
                        x = (w - tw) // 2 if nx == 1 else i * (w - tw) // (nx - 1)
                        y = (h - th) // 2 if ny == 1 else j * (h - th) // (ny - 1)
                        out += self.detect(px, x, y, tw, th)
        return nms(out, 0.4)


def covered(g, boxes):
    """cât din numărul g e sub blur, pe o grilă de 20×20"""
    gx, gy = np.meshgrid(np.linspace(g[0], g[2], 20), np.linspace(g[1], g[3], 20))
    m = np.zeros(gx.shape, bool)
    for a, b, c, d, _ in boxes:
        mx, my = (c - a) * MARGIN[0], (d - b) * MARGIN[1]
        m |= (gx >= a - mx) & (gx <= c + mx) & (gy >= b - my) & (gy <= d + my)
    return m.mean()


def part(job):
    path, files, root = job
    m, rows = Model(path), []
    for name in files:
        img = Image.open(root / 'images' / 'val' / f'{name}.jpg').convert('RGB')
        k = LONG_SIDE / max(img.size)
        if k < 1:
            img = img.resize((round(img.width * k), round(img.height * k)), Image.BILINEAR)
        W, H = img.size
        truth = [[float(v) for v in l.split()[1:]] for l in (root / 'labels' / 'val' / f'{name}.txt').read_text().splitlines()]
        truth = [((x - w / 2) * W, (y - h / 2) * H, (x + w / 2) * W, (y + h / 2) * H) for x, y, w, h in truth]
        det = m.frame(np.asarray(img))
        r = {'src': name[:2], 'plates': [], 'false': {}}
        for g in truth:
            if g[2] - g[0] >= MIN_PX:
                r['plates'].append([g[2] - g[0], {t: bool(covered(g, [b for b in det if b[4] >= t]) >= 0.9) for t in THRESHOLDS}])
        for t in THRESHOLDS:
            r['false'][t] = sum(1 for b in det if b[4] >= t and all(iou(b, g) < 0.05 for g in truth))
        rows.append(r)
    return rows


def main():
    args = sys.argv[1:]
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else 0
    models = [a.split('=', 1) for a in args[2:] if '=' in a]
    root = Path(args[0])
    files = sorted(p.stem for p in (root / 'images' / 'val').glob('*.jpg'))
    if limit:
        files = files[:: max(1, len(files) // limit)]
    res = {}
    for name, path in models:
        with ProcessPoolExecutor(4) as ex:
            rows = [r for c in ex.map(part, [(path, files[i::4], root) for i in range(4)]) for r in c]
        x = np.random.default_rng(0).random((1, (m := Model(path, 4)).size, m.size, 3), np.float32)
        ms = []
        for _ in range(25):
            t = time.perf_counter()
            m.run(x)
            ms.append(time.perf_counter() - t)
        res[name] = d = {'ms': round(sorted(ms)[12] * 1000, 1), 'size': m.size, 'poze': len(rows)}
        print(f"\n{name}: intrare {m.size}, {d['ms']} ms pe trecere (4 fire)")
        for t in THRESHOLDS:
            def share(keep):
                v = [c[t] for r in rows for w, c in r['plates'] if keep(r['src'], w)]
                return [sum(v), len(v)]
            d[str(t)] = q = {
                'toate': share(lambda s, w: True), 'openimages': share(lambda s, w: s == 'oi'), 'uc3m': share(lambda s, w: s == 'uc'),
                'mici<40px': share(lambda s, w: w < 40), '40-100px': share(lambda s, w: 40 <= w < 100), 'mari': share(lambda s, w: w >= 100),
                'false la 100': round(100 * sum(r['false'][t] for r in rows) / len(rows), 1),
            }
            print(f'  prag {t}: ' + ', '.join(f'{k} {v[0] / max(1, v[1]):.1%} din {v[1]}' if isinstance(v, list) else f'{k} {v}' for k, v in q.items()))
    Path(args[1]).write_text(json.dumps(res, indent=1))
    first, last = (res[models[i][0]] for i in (0, -1))
    for t in (VIDEO, PHOTO):
        a, b = (r[str(t)]['toate'] for r in (first, last))
        if b[0] / b[1] < a[0] / a[1] - MAX_LOSS:
            sys.exit(f'Modelul nou acoperă mai puține numere la pragul {t}: {b[0] / b[1]:.1%} față de {a[0] / a[1]:.1%}.')


if __name__ == '__main__':
    main()
