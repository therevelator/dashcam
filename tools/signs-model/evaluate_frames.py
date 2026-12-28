"""Verificarea pe cadre întregi de drum (prepare_frames.py), cu detector și clasificator, ca pe telefon:
câte semne găsește, câte citește corect și ce iese dintr-un sfârșit de limită.

  python evaluate_frames.py <frames-val.json> <folder poze> <model> [<model nou> ...]

`<model>` = folder cu sign-detector.tflite, sign-classifier.tflite și signs-model.json.
Numele semnelor din cadre vin de la clasificatorul Panoramax, deci pot avea și ele mici greșeli.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

import evaluate as ev
import evaluate_real as er
import mtsd_classes as mc
import prepare_panoramax as pp


def wanted(name: str):
    m = re.fullmatch(r'FR:([A-Za-z0-9]+)(?:\[(\d+)\])?.*', name)
    if not m:
        return None
    code = re.sub(r'^AB3[ab]$', 'AB3', m.group(1))
    lab = pp.FR.get(f'{code}-{m.group(2)}') or pp.FR.get(code)
    return er.canon(lab) if lab else None


def score(folder: Path, frames, images: Path):
    det, shape = ev.load(folder / 'sign-detector.tflite')
    cls = er.interpreter(folder / 'sign-classifier.tflite')
    meta = json.loads((folder / 'signs-model.json').read_text())
    names = [f'class--{i}' for i in range(74)] + [mc.base(e['mtsd']) for e in meta.get('extra', [])]
    t = Counter()
    errs = Counter()
    for f in frames:
        img = Image.open(images / f['image']).convert('RGB')
        boxes = ev.detect(det, shape, img)
        crops = []
        for b in boxes:
            mx, my = (b[2] - b[0]) * 0.05, (b[3] - b[1]) * 0.05
            c = img.crop((round(b[0] - mx), round(b[1] - my), round(b[2] + mx), round(b[3] + my))).resize((32, 32), Image.NEAREST)
            crops.append(np.asarray(c, dtype=np.float32) / 255)
        p = cls(np.stack(crops)) if crops else np.zeros((0, 1))
        used = set()
        for name, *g in f['boxes']:
            if min(g[2] - g[0], g[3] - g[1]) < ev.MIN_PX:
                continue
            hit = max(range(len(boxes)), key=lambda r: ev.iou(boxes[r], g), default=None)
            found = hit is not None and ev.iou(boxes[hit], g) >= 0.5
            if found:
                used.add(hit)
            want = wanted(name)
            end = want in er.SAME[1]
            t['semne'] += 1
            t['gasite'] += found
            t['sfarsit'] += end
            t['sfarsit gasite'] += end and found
            if not want:
                continue
            t['cu nume'] += 1
            i = int(p[hit].argmax()) if found else er.BACKGROUND
            got = names[i] if i != er.BACKGROUND and p[hit][i] >= (er.TOWN_CLS if i in er.TOWN else er.CLS) else ''
            if got:
                ok = er.same(got, want)
                t['bine' if ok else 'gresit'] += 1
                if not ok:
                    errs[(name, got)] += 1
                if end:
                    t['sfarsit bine'] += ok
                    t['sfarsit ca limita'] += er.limit_of(got) > 0
                    t['sfarsit ca interzis'] += er.is_red(got)
        for r, b in enumerate(boxes):
            if r in used or min(b[2] - b[0], b[3] - b[1]) < ev.MIN_PX or any(ev.iou(b, g[1:]) > 0.1 for g in f['boxes']):
                continue
            t['cutii in plus'] += 1
            i = int(p[r].argmax())
            t['semne inventate'] += i != er.BACKGROUND and p[r][i] >= er.CLS
            t['limite inventate'] += p[r][i] >= er.CLS and er.limit_of(names[i]) > 0
    print({k: int(v) for k, v in t.items()})
    print('  greșeli:', errs.most_common(12))
    return {k: int(v) for k, v in t.items()}


def main():
    frames = json.loads(Path(sys.argv[1]).read_text())
    images = Path(sys.argv[2])
    res = {}
    for m in sys.argv[3:]:
        print(f'== {m}: {len(frames)} cadre')
        res[m] = score(Path(m), frames, images)
    Path(sys.argv[1]).with_suffix('.result.json').write_text(json.dumps(res, ensure_ascii=False))


if __name__ == '__main__':
    main()
