"""Pregătește fișierele Android de publicat dintr-o antrenare (artifactul `plates-nano` sau `plates-tiny`).

Iese cu eroare dacă varianta aleasă acoperă mai puține numere decât modelul publicat (din check.json al antrenării).
Aplicația descarcă mereu `plate-detector-int8.tflite`; cu --kind float acolo ajunge varianta float32, care rulează
pe același drum (CPU), doar mai încet.

  python pick.py <antrenare> <out> --kind int8
"""
import argparse
import json
import shutil
import sys
from pathlib import Path

VERSION = 3
VIDEO, PHOTO = '0.12', '0.25'  # pragurile din aplicație
MAX_LOSS = 0.01


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('trained', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--kind', choices=['int8', 'float'], default='int8')
    a = ap.parse_args()
    res = json.loads((a.trained / 'check.json').read_text())
    new, old = res['nou-int8' if a.kind == 'int8' else 'nou'], res['vechi']
    found = {}
    for t in (VIDEO, PHOTO):
        (n, of), (o, _) = new[t]['toate'], old[t]['toate']
        found[t] = {'covered': round(n / of, 4), 'before': round(o / of, 4), 'plates': of}
        print(f'prag {t}: {n / of:.1%} acoperite, înainte {o / of:.1%}, din {of}')
        if n / of < o / of - MAX_LOSS:
            sys.exit('Modelul ales acoperă mai puține numere decât cel publicat.')
    a.out.mkdir(parents=True, exist_ok=True)
    f32, int8 = a.trained / 'plate-detector.tflite', a.trained / 'plate-detector-int8.tflite'
    shutil.copy(f32, a.out / f32.name)
    shutil.copy(int8 if a.kind == 'int8' else f32, a.out / int8.name)
    info = {'version': VERSION, 'net': 'YOLOX', 'license': 'Apache-2.0', 'input': [new['size']] * 2, 'kind': a.kind, 'check': found}
    (a.out / 'plates-model.json').write_text(json.dumps(info, indent=1))


if __name__ == '__main__':
    main()
