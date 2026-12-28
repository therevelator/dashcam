"""Citește decupajele reale de verificare (prepare_panoramax.py: out/val) cu unul sau mai multe modele și
arată greșelile care contează pe drum. Aceleași praguri ca aplicația.

  python evaluate_real.py <out/val> <model> [<model nou>]

Cu două modele iese cu eroare dacă cel nou nu e destul de bun ca să fie publicat.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

import mtsd_classes as mc

CLS, BACKGROUND, TOWN, TOWN_CLS = 0.75, 43, (52, 53), 0.5
# semne pe care aplicația le tratează la fel
SAME = [
    {'class--65', 'regulatory--weight-limit', 'regulatory--weight-limit-7.5t', 'regulatory--axle-weight-limit'},
    {'class--6', 'regulatory--end-of-maximum-speed-limit', 'regulatory--end-of-speed-limit-zone', 'class--32'},
]


def interpreter(path):
    try:
        from ai_edge_litert.interpreter import Interpreter
    except ImportError:
        import tensorflow as tf

        Interpreter = tf.lite.Interpreter
    it = Interpreter(str(path), num_threads=4)
    i, o = it.get_input_details()[0], it.get_output_details()[0]

    def run(x):
        out = []
        for k in range(0, len(x), 256):
            b = x[k:k + 256]
            it.resize_tensor_input(i['index'], b.shape)
            it.allocate_tensors()
            it.set_tensor(i['index'], b)
            it.invoke()
            out.append(it.get_tensor(o['index']).copy())
        return np.concatenate(out)

    return run


def canon(label: str) -> str:
    c = mc.mapped_class(label)
    return f'class--{c}' if c is not None else mc.base(label)


def limit_of(name: str) -> int:
    """valoarea limitei arătate de aplicație pentru un semn; 0 = nu e limită"""
    for v, c in mc.SPEED.items():
        if name == f'class--{c}':
            return v
    m = re.fullmatch(r'regulatory--(?:maximum-speed-limit|speed-limit-zone)-(\d+)', name)
    return int(m.group(1)) if m else 0


def is_end(name: str) -> bool:
    return name in SAME[1]


def is_red(name: str) -> bool:
    """interdicție sau restricție (ce nu are voie să apară la un sfârșit de limită)"""
    m = re.fullmatch(r'class--(\d+)', name)
    if m:
        return int(m.group(1)) in {9, 10, 15, 16, 17, 47, 48, 56, 57, 58, 61, 65, 66, 67}
    return name.startswith('regulatory--no-') or name.endswith(('weight-limit', 'height-limit', 'width-limit', 'weight-limit-7.5t'))


def same(a: str, b: str) -> bool:
    return a == b or any(a in g and b in g for g in SAME) or (limit_of(a) > 0 and limit_of(a) == limit_of(b))


def score(folder: Path, val: Path, verbose=True):
    meta = json.loads((folder / 'signs-model.json').read_text())
    names = [f'class--{i}' for i in range(74)] + [mc.base(e['mtsd']) for e in meta.get('extra', [])]
    run = interpreter(folder / 'sign-classifier.tflite')
    t = Counter()
    per, errs = {}, Counter()
    ends = Counter()
    for d in sorted(val.iterdir()):
        want = 'background' if d.name == 'background' else canon(d.name)
        fs = sorted(d.glob('*.png'))
        if not fs:
            continue
        p = run(np.stack([np.asarray(Image.open(f).convert('RGB'), dtype=np.float32) for f in fs]) / 255)
        i = p.argmax(1)
        ok = (i != BACKGROUND) & (p[np.arange(len(i)), i] >= np.where(np.isin(i, TOWN), TOWN_CLS, CLS))
        n = Counter()
        for a, k in zip(ok, i):
            got = names[k] if a else ''
            what = 'nimic' if not got else 'bine' if want != 'background' and same(got, want) else 'gresit'
            n[what] += 1
            lim, wl = limit_of(got), limit_of(want)
            t['limite'] += wl > 0
            t['limite bine'] += wl > 0 and lim == wl
            t['limita cu alta cifra'] += wl > 0 and lim > 0 and lim != wl
            if want != 'background' and not wl:
                t['alte semne'] += 1
                t['alt semn citit limita'] += lim > 0
            if want in SAME[1]:
                kind = 'limita' if lim else 'sfarsit' if is_end(got) else 'interzis' if is_red(got) else 'nimic' if not got else 'altceva'
                ends[(d.name, kind)] += 1
                ends[(d.name, 'n')] += 1
            if what == 'gresit':
                errs[(d.name, got)] += 1
        per[d.name] = (len(fs), n['bine'] / len(fs), n['gresit'] / len(fs))
        t['fundal' if want == 'background' else 'semne'] += len(fs)
        t['fundal citit ca semn'] += n['gresit'] if want == 'background' else 0
        t['bine'] += n['bine']
        t['gresit'] += n['gresit'] if want != 'background' else 0
    r = {
        'citite bine': t['bine'] / t['semne'], 'citite gresit': t['gresit'] / t['semne'],
        'limite bine': t['limite bine'] / t['limite'], 'limita cu alta cifra': t['limita cu alta cifra'] / t['limite'],
        'alt semn citit limita': t['alt semn citit limita'] / t['alte semne'],
        'fundal citit ca semn': t['fundal citit ca semn'] / max(1, t['fundal']),
    }
    for name in sorted({a for a, _ in ends}):
        for kind in ('sfarsit', 'limita', 'interzis', 'altceva', 'nimic'):
            r[f'{name.split("--")[1]}: {kind}'] = ends[(name, kind)] / ends[(name, 'n')]
    r = {k: round(float(v), 4) for k, v in r.items()}
    if verbose:
        print(json.dumps(r, ensure_ascii=False, indent=1))
        print('cele mai slabe:', ', '.join(f'{k} {b:.0%}/{w:.0%} din {n}' for k, (n, b, w) in sorted(per.items(), key=lambda q: q[1][1])[:25] if k != 'background'))
        print('greșeli:', ', '.join(f'{a} -> {b} {n}' for (a, b), n in errs.most_common(30)))
    return r


END = 'end-of-maximum-speed-limit'


def main():
    val = Path(sys.argv[1])
    res = []
    for m in sys.argv[2:4]:
        print(f'== {m}')
        res.append(score(Path(m), val))
    if len(res) < 2:
        return
    old, new = res
    (Path(sys.argv[3]) / 'evaluation-real.json').write_text(json.dumps({'vechi': old, 'nou': new}, ensure_ascii=False))
    bad = [why for why, no in {
        'sfârșit de limită citit sub 90%': new[f'{END}: sfarsit'] < 0.9,
        'sfârșit de limită citit ca limită peste 1%': new[f'{END}: limita'] > 0.01,
        'sfârșit de limită citit ca interzis peste 0,5%': new[f'{END}: interzis'] > 0.005,
        'limitele mai slabe decât înainte': new['limite bine'] < old['limite bine'],
        'cifre greșite mai des decât înainte': new['limita cu alta cifra'] > old['limita cu alta cifra'],
        'mai multe semne greșite decât înainte': new['citite gresit'] > old['citite gresit'],
        'mai multe semne inventate decât înainte': new['fundal citit ca semn'] > old['fundal citit ca semn'],
    }.items() if no]
    if bad:
        sys.exit('Modelul nou nu trece: ' + '; '.join(bad))


if __name__ == '__main__':
    main()
