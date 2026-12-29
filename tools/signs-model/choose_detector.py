"""Alege detectorul bun de publicat, după ce evaluate_frames.py a scris rezultatele pe cadre.

  python choose_detector.py <val.json Roboflow> <poze> <folder cadre> <out> <vechi> <candidat> [<candidat> ...]

Un candidat trece dacă nu găsește mai puține semne decât modelul publicat, pe niciunul din cele trei seturi,
și nu inventează mai multe. Dintre cei care trec se ia cel care citește corect cele mai multe semne.
"""
import json
import shutil
import sys
from pathlib import Path

import evaluate as ev


def main():
    val, images, frames, out, old, *new = (Path(p) for p in sys.argv[1:])
    rf = {}
    vals = json.loads(val.read_text())
    for m in (old, *new):
        rf[str(m)] = r = ev.score(m, vals, images)
        print(m, 'Roboflow:', r)
    road = {k: json.loads((frames / f'frames-{k}.result.json').read_text()) for k in ('val', 'ro')}
    best = None
    for m in new:
        why = []
        a, b = rf[str(old)], rf[str(m)]
        if b['found'] < a['found'] * 0.99:
            why.append('găsește mai puține semne (Roboflow)')
        if b['false'] > a['false'] * 1.1:
            why.append('inventează mai multe (Roboflow)')
        for k, r in road.items():
            a, b = r[str(old)], r[str(m)]
            if b['gasite'] < a['gasite']:
                why.append(f'găsește mai puține semne ({k})')
            if b.get('limite inventate', 0) > a.get('limite inventate', 0) + 2:
                why.append(f'inventează mai multe limite ({k})')
            if b.get('gresit', 0) / max(1, b.get('bine', 0)) > a.get('gresit', 0) / max(1, a.get('bine', 0)):
                why.append(f'citește greșit mai des ({k})')
        right = sum(r[str(m)].get('bine', 0) for r in road.values())
        print(f'{m}: {right} citite corect pe drum; ' + ('; '.join(why) or 'trece'))
        if not why and (best is None or right > best[0]):
            best = (right, m)
    if not best:
        sys.exit('Niciun detector nu trece: nu public nimic.')
    out.mkdir(parents=True, exist_ok=True)
    for f in best[1].iterdir():
        shutil.copy(f, out / f.name)
    (out / 'evaluation-frames.json').write_text(json.dumps({'ales': str(best[1]), 'roboflow': rf, **road}, ensure_ascii=False))
    print('ales:', best[1])


if __name__ == '__main__':
    main()
