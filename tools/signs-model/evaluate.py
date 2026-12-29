"""Compară două modele de semne (cel publicat și cel nou) pe validarea setului Roboflow, cu aceleași
praguri ca aplicația (useSignRecognizer.ts). Iese cu eroare dacă modelul nou e mai slab, ca să nu
ajungă pe telefoane.

  python evaluate.py <val.json> <folder poze> <model vechi> <model nou>
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

import mtsd_classes as mc
from prepare_roboflow import label_of

DET, CLS, BACKGROUND, MIN_PX = 0.35, 0.75, 43, 24


def load(path: Path):
    try:
        from ai_edge_litert.interpreter import Interpreter
    except ImportError:
        import tensorflow as tf

        Interpreter = tf.lite.Interpreter
    it = Interpreter(str(path), num_threads=4)
    it.allocate_tensors()
    i, o = it.get_input_details()[0], it.get_output_details()[0]

    def run(x):
        it.set_tensor(i['index'], x)
        it.invoke()
        return it.get_tensor(o['index'])[0].copy()

    return run, i['shape']


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


def detect(run, shape, img):
    nchw = shape[1] == 3
    S = int(shape[2] if nchw else shape[1])
    W, H = img.size
    k = min(S / W, S / H)
    nw, nh = round(W * k), round(H * k)
    px, py = (S - nw) // 2, (S - nh) // 2
    sq = Image.new('RGB', (S, S), (114, 114, 114))
    sq.paste(img.resize((nw, nh), Image.NEAREST), (px, py))
    x = np.asarray(sq, dtype=np.float32) / 255
    out = run((x.transpose(2, 0, 1) if nchw else x)[None])
    if out.shape[0] > out.shape[1]:
        out = out.T
    cand = []
    for j in np.where(out[4:].max(0) >= DET)[0]:
        b = out[:4, j].astype(float)
        if b.max() <= 2:
            b = b * S
        cx, cy, w, h = b
        cand.append((float(out[4:, j].max()), ((cx - w / 2 - px) / k, (cy - h / 2 - py) / k, (cx + w / 2 - px) / k, (cy + h / 2 - py) / k)))
    cand.sort(reverse=True)
    keep = []
    for s, b in cand:
        if all(iou(b, q) <= 0.45 for q in keep):
            keep.append(b)
    return keep


def score(folder: Path, val, images: Path):
    det, dshape = load(folder / 'sign-detector.tflite')
    cls, _ = load(folder / 'sign-classifier.tflite')
    meta = json.loads((folder / 'signs-model.json').read_text())
    # clasele 74+ după eticheta lor, ca să comparăm modele cu liste diferite
    extra = {74 + i: e['mtsd'] for i, e in enumerate(meta.get('extra', []))}
    wrong = Counter()
    st = dict(real=0, found=0, right=0, limits=0, limits_right=0, false=0)
    for v in val:
        img = Image.open(images / v['image']).convert('RGB')
        used = set()
        reads = []
        for b in detect(det, dshape, img):
            mx, my = (b[2] - b[0]) * 0.05, (b[3] - b[1]) * 0.05
            c = img.crop((round(b[0] - mx), round(b[1] - my), round(b[2] + mx), round(b[3] + my))).resize((32, 32), Image.NEAREST)
            p = cls(np.asarray(c, dtype=np.float32)[None] / 255)
            i = int(p.argmax())
            reads.append((b, i if i != BACKGROUND and p[i] >= CLS else None))
        for name, *g in v['boxes']:
            hit = max(range(len(reads)), key=lambda r: iou(reads[r][0], g), default=None)
            ok = bool(hit is not None and iou(reads[hit][0], g) >= 0.5)
            if ok:
                used.add(hit)
            if min(g[2] - g[0], g[3] - g[1]) < MIN_PX:
                continue
            label = label_of(name)
            want = mc.mapped_class(label) if label else None
            st['real'] += 1
            st['found'] += int(ok)
            got = reads[hit][1] if ok else None
            right = got is not None and (got == want if want is not None else mc.base(extra.get(got, '?')) == label)
            st['right'] += int(right)
            if ok and not right:
                wrong[name, 'nimic' if got is None else extra.get(got, str(got))] += 1
            if name.startswith('forb_speed_over_'):
                st['limits'] += 1
                st['limits_right'] += int(right)
        # semne „inventate”: citite cu încredere unde setul nu are nimic
        st['false'] += sum(1 for r, (b, i) in enumerate(reads) if r not in used and i is not None and min(b[2] - b[0], b[3] - b[1]) >= MIN_PX)
    print(folder, 'găsite, dar citite altfel:', wrong.most_common(40))
    st = {k: int(x) for k, x in st.items()}
    return st


def main():
    val = json.loads(Path(sys.argv[1]).read_text())
    images, old, new = (Path(p) for p in sys.argv[2:5])
    res = {}
    for tag, folder in (('vechi', old), ('nou', new)):
        s = res[tag] = score(folder, val, images)
        print(f"{tag}: găsite {s['found']}/{s['real']}, citite corect {s['right']}/{s['real']}, "
              f"limite {s['limits_right']}/{s['limits']}, inventate {s['false']} în {len(val)} poze")
    (new / 'evaluation.json').write_text(json.dumps(res))
    if res['nou']['right'] <= res['vechi']['right'] or res['nou']['limits_right'] < res['vechi']['limits_right']:
        sys.exit('Modelul nou nu e mai bun decât cel publicat: nu îl public.')


if __name__ == '__main__':
    main()
