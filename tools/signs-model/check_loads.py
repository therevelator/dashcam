"""Câte semne de tonaj / înălțime / lățime trec drept limite de viteză și câte limite se mai citesc bine,
pentru două modele (vechi, nou). Semnele sunt desenate aici, cu alt „noroc” decât la antrenare.

  python check_loads.py <folder poze de fundal> <model vechi> <model nou>
Iese cu eroare dacă modelul nou confundă peste 5% sau citește limitele mai slab decât cel vechi.
"""
import json
import random
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

import synth
from evaluate import CLS, load

SPEED = set(synth.LIMITS)
VALUES = {
    'regulatory--weight-limit': ['5', '10', '16', '20', '30'],
    'regulatory--height-limit': ['2,5', '3,5', '4', '4,2'],
    'regulatory--width-limit': ['2', '2,2', '3'],
}


def main():
    bgs = [Image.open(p).convert('RGB') for p in sorted(Path(sys.argv[1]).glob('*.jpg'))[:80]]
    rnd = random.Random(991)
    loads = [(v, synth.load_sample(b, rnd.choice(bgs), rnd, value=v)) for b, vs in VALUES.items() for v in vs for _ in range(80)]
    limits = [(c, synth.classifier_sample(c, rnd.choice(bgs), rnd)) for c in sorted(SPEED) for _ in range(80)]
    res = {}
    for name, root in (('vechi', sys.argv[2]), ('nou', sys.argv[3])):
        run, _ = load(Path(root) / 'sign-classifier.tflite')
        read = lambda im: run((im.astype(np.float32) / 255)[None])  # noqa: E731
        speed = {i for i in SPEED}
        extra = json.load(open(Path(root) / 'signs-model.json')).get('extra', [])
        speed |= {74 + i for i, e in enumerate(extra) if 'speed-limit' in e.get('mtsd', '')}
        wrong = right = 0
        for _, im in loads:
            p = read(im)
            wrong += int(p.argmax()) in speed and p.max() >= CLS
        got: dict = {}
        for c, im in limits:
            p = read(im)
            i = int(p.argmax())
            right += i == c and p.max() >= CLS
            what = 'nesigur' if p.max() < CLS else synth.LIMITS.get(i) or (extra[i - 74]['mtsd'] if i >= 74 else i)
            got.setdefault(synth.LIMITS[c], Counter())[what] += 1
        print(name, {k: v.most_common(3) for k, v in got.items()})
        res[name] = {'drept limită de viteză': round(wrong / len(loads), 4), 'limite citite bine': round(right / len(limits), 4)}
    print(json.dumps(res, ensure_ascii=False, indent=1))
    n, v = res['nou'], res['vechi']
    if n['drept limită de viteză'] > 0.05 or n['limite citite bine'] < v['limite citite bine'] - 0.01:
        sys.exit('modelul nou nu trece verificarea')


if __name__ == '__main__':
    main()
