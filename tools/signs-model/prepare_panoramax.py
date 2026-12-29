"""Seturile Panoramax (poze reale de pe drum, decupate și sortate pe semne) -> decupaje pentru clasificator.

  python prepare_panoramax.py <folder cu fr/ de/ nl/ be/, fiecare cu train/ și val/> <out>

Ieșire: out/crops/<etichetă>/*.png (antrenare) și out/val/<etichetă>/*.png (doar verificare), 32×32.
Etichetele sunt cele înțelese de mtsd_classes.py; `background` = semne pe care nu le arătăm, panouri,
clădiri, spatele semnelor: exemple reale de „nu e semn”.

Sursa: https://huggingface.co/Panoramax (FR: Etalab 2.0; DE, NL, BE: CC BY-SA 4.0).
"""
import argparse
import random
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 32
# Decupajele au în jurul semnului o margine mai mare decât cutia detectorului; aplicația ia cutia + 10%.
# La antrenare tăiem la întâmplare între marginile astea, la verificare folosim VAL_KEEP.
KEEP = (0.62, 0.95)
VAL_KEEP = (0.7, 0.8, 0.9)
MIN_PX = 24

R, W, I, C = 'regulatory--', 'warning--', 'information--', 'complementary--'
END_LIMIT = R + 'end-of-maximum-speed-limit'
BG = 'background'

FR = {
    # limite și sfârșituri
    **{f'B14-{v}': f'{R}maximum-speed-limit-{v}' for v in (5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 130)},
    **{f'B33-{v}': END_LIMIT for v in (30, 50, 70, 90)},
    'B31': R + 'end-of-prohibition', 'B34': R + 'end-of-no-overtaking', 'B34a': 'class--42',
    'B30': R + 'speed-limit-zone-30', 'B51': R + 'end-of-speed-limit-zone',
    'B52': I + 'living-street', 'B53': I + 'end-of-living-street',
    # interdicții
    'B0': R + 'road-closed-to-vehicles', 'B1': R + 'no-entry', 'B1j': R + 'no-entry',
    'B2a': R + 'no-left-turn', 'B2b': R + 'no-right-turn', 'B2c': R + 'no-u-turn',
    'B3': R + 'no-overtaking', 'B3a': R + 'no-overtaking-by-heavy-goods-vehicles',
    'B6a1': R + 'no-parking', 'B6a2': R + 'no-parking', 'B6a3': R + 'no-parking', 'B6d': R + 'no-stopping',
    'B7a': R + 'no-motor-vehicles', 'B7b': R + 'no-motor-vehicles', 'B8': R + 'no-heavy-goods-vehicles',
    'B9a': R + 'no-pedestrians', 'B9b': R + 'no-bicycles', 'B9d': R + 'no-agricultural-vehicles',
    'B9f': R + 'no-buses', 'B9h': R + 'no-motorcycles', 'B9g': R + 'no-mopeds',
    'B11': R + 'width-limit', 'B12': R + 'height-limit', 'B13': R + 'weight-limit', 'B13a': R + 'axle-weight-limit',
    'B15': R + 'give-way-to-oncoming-traffic', 'C18': R + 'priority-over-oncoming-vehicles',
    'B18a': R + 'no-vehicles-carrying-dangerous-goods', 'B18b': R + 'no-vehicles-carrying-dangerous-goods',
    'B18c': R + 'no-vehicles-carrying-dangerous-goods',
    # obligații
    'B21-1': R + 'turn-right', 'B21c1': R + 'turn-right-ahead', 'B21-2': R + 'turn-left', 'B21c2': R + 'turn-left-ahead',
    'B21a1': R + 'keep-right', 'B21a2': R + 'keep-left', 'B21b': R + 'go-straight',
    'B21d1': R + 'go-straight-or-turn-right', 'B21d2': R + 'go-straight-or-turn-left', 'B21e': R + 'turn-left-or-right',
    'B21z1': R + 'roundabout', 'B22a': R + 'bicycles-only', 'B40': R + 'end-of-bicycles-only',
    # prioritate
    'AB1': W + 'crossroads', 'AB2': 'class--11', 'AB3': R + 'yield', 'AB4': R + 'stop', 'AB6': R + 'priority-road',
    'AB7': R + 'end-of-priority-road', 'AB25': W + 'roundabout-ahead',
    # avertizări; AK* = aceleași, temporare, pe galben
    'A1a': W + 'curve-right', 'A1b': W + 'curve-left', 'A1c': W + 'double-curve-first-right', 'A1d': W + 'double-curve-first-left',
    'A2a': W + 'uneven-road', 'A2b': W + 'road-bump', 'AK2': W + 'uneven-road',
    'A3': W + 'road-narrows', 'A3a': W + 'road-narrows-right', 'A3b': W + 'road-narrows-left', 'AK3': W + 'road-narrows',
    'A4': W + 'slippery-road-surface', 'AK4': W + 'slippery-road-surface', 'A7': W + 'railroad-crossing-with-barriers',
    'A8': W + 'railroad-crossing-without-barriers', 'A9': W + 'trams-crossing', 'A13a': W + 'children',
    'A13b': W + 'pedestrians-crossing', 'A14': W + 'other-danger', 'AK14': W + 'other-danger',
    'A15a1': W + 'domestic-animals', 'A15a2': W + 'domestic-animals', 'A15b': W + 'wild-animals',
    'A16': W + 'steep-descent', 'A17': W + 'traffic-signals', 'AK17': W + 'traffic-signals', 'A18': W + 'two-way-traffic',
    'A19': W + 'falling-rocks-or-debris-right', 'A21': W + 'bicycles-crossing', 'AK5': W + 'roadworks',
    # informare
    'C1a': I + 'parking', 'C12': R + 'one-way-straight', 'C13a': I + 'dead-end', 'C20a': I + 'pedestrians-crossing',
    'C6': I + 'bus-stop', 'C207': I + 'motorway', 'C208': I + 'end-of-motorway', 'C107': I + 'limited-access-road',
    'C108': I + 'end-of-limited-access-road', 'EB10': 'class--52', 'EB20': 'class--53',
}
# comun Germania / Olanda / Belgia
EU = {
    **{f'maxspeed:{v}': f'{R}maximum-speed-limit-{v}' for v in (5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 120, 130)},
    'maxspeed:end': END_LIMIT, 'no:end': R + 'end-of-prohibition',
    'no_overtaking:end': R + 'end-of-no-overtaking', 'no_overtaking:hgv:end': 'class--42',
    **{f'zone:{v}': f'{R}speed-limit-zone-{v}' for v in (20, 30, 50, 60)},
    **{f'zone:{v}:end': R + 'end-of-speed-limit-zone' for v in (30, 50, 60)},
    'pedestrian:start': None, 'city:start': 'class--52', 'city:end': 'class--53',
    'no_way': R + 'road-closed-to-vehicles', 'no_entry': R + 'no-entry', 'no_overtaking': R + 'no-overtaking',
    'no_overtaking:hgv': R + 'no-overtaking-by-heavy-goods-vehicles', 'no_stop': R + 'no-stopping',
    'no_parking': R + 'no-parking', 'no_parking:1-15': R + 'no-parking', 'no_parking:16-31': R + 'no-parking',
    'no_hgv': R + 'no-heavy-goods-vehicles', 'no_pedestrian': R + 'no-pedestrians', 'no_bicycle': R + 'no-bicycles',
    'no_turn:left': R + 'no-left-turn', 'no_turn:right': R + 'no-right-turn', 'no_u_turn': R + 'no-u-turn',
    'no_car_motorcycle': R + 'no-motor-vehicles', 'no_motorcycle': R + 'no-motorcycles', 'no_bus': R + 'no-buses',
    'no_moped': R + 'no-mopeds', 'no_agriculture': R + 'no-agricultural-vehicles',
    'no_dangerous': R + 'no-vehicles-carrying-dangerous-goods',
    'maxweight': R + 'weight-limit', 'maxheight': R + 'height-limit', 'maxwidth': R + 'width-limit', 'maxaxleweight': R + 'axle-weight-limit',
    'give_way': R + 'yield', 'stop': R + 'stop', 'priority:start': R + 'priority-road', 'priority:end': R + 'end-of-priority-road',
    'priority:backward': R + 'give-way-to-oncoming-traffic', 'priority:forward': R + 'priority-over-oncoming-vehicles',
    'roundabout': R + 'roundabout', 'bicycle:start': R + 'bicycles-only', 'bicycle:end': R + 'end-of-bicycles-only',
    'arrow_right': R + 'turn-right', 'arrow_turn_right': R + 'turn-right-ahead', 'arrow_turn_left': R + 'turn-left-ahead',
    'arrow_left': R + 'turn-left', 'arrow_through': R + 'go-straight', 'arrow_turn_right_through': R + 'go-straight-or-turn-right',
    'arrow_turn_left_through': R + 'go-straight-or-turn-left', 'arrow_turn_left_right': R + 'turn-left-or-right',
    'arrow_right_down': R + 'keep-right', 'arrow_left_down': R + 'keep-left',
    'hazard': W + 'other-danger', 'hazard:school': W + 'children', 'hazard:pedestrian_crossing': W + 'pedestrians-crossing',
    'hazard:bicycle': W + 'bicycles-crossing', 'hazard:road_works': W + 'roadworks', 'hazard:slippery': W + 'slippery-road-surface',
    'hazard:bump': W + 'road-bump', 'hazard:bumps': W + 'uneven-road', 'hazard:wild_animals': W + 'wild-animals',
    'hazard:animals': W + 'domestic-animals', 'hazard:traffic_signal': W + 'traffic-signals', 'hazard:bothways': W + 'two-way-traffic',
    'hazard:left_turn': W + 'curve-left', 'hazard:right_turn': W + 'curve-right', 'hazard:zigzag': W + 'double-curve-first-right',
    'hazard:zigzag:left': W + 'double-curve-first-left', 'hazard:zigzag_left': W + 'double-curve-first-left',
    'hazard:narrow_both': W + 'road-narrows', 'hazard:narrow_left': W + 'road-narrows-left', 'hazard:narrow_right': W + 'road-narrows-right',
    'hazard:level_crossing': W + 'railroad-crossing-with-barriers', 'hazard:roundabout': W + 'roundabout-ahead',
    'hazard:tram': W + 'trams-crossing', 'hazard:rocks': W + 'falling-rocks-or-debris-right', 'hazard:ice': W + 'icy-road',
    'motorway:start': I + 'motorway', 'motorway:end': I + 'end-of-motorway', 'trunk:start': I + 'limited-access-road',
    'trunk:end': I + 'end-of-limited-access-road', 'pedestrian_crossing': I + 'pedestrians-crossing', 'parking': I + 'parking',
}
# clădiri, spatele semnelor, reclame, borne, numere de casă, semne pentru parcare etc.
FR_BG = {'A00', 'Azz', 'Bzz', 'zBAN', 'z0', 'z3', 'z4', 'z5', 'z7', 'z8', 'z-feux', 'PEI', 'SR3', 'J5', 'M9v', 'C24a', 'C24x', 'C24z', 'C50',
         'B19', 'B29', 'B45', 'B41', 'B55', 'B50a', 'B50c', 'B50d', 'B56', 'B57', 'CE2e', 'CE15i', 'CE52', 'CE14', 'CE4c', 'C4a', 'B17'}
EU_BG = {'bad', 'bad:windows', 'bad:round', 'bad:buildings', 'bad:back', 'other', 'other:multi', 'no:other', 'traffic_signal', 'exit',
         'lanes', 'bike_route', 'zone:no_parking', 'zone:no_parking:end', 'zone:other', 'zone:other:end', 'parking:sidewalk', 'speed',
         'parking:payment', 'parking:other', 'arrow:other:red', 'arrow:red', 'no:other:alcool', 'no:other:dog'}


def label_of(country: str, name: str):
    if name in (FR_BG if country == 'fr' else EU_BG):
        return BG
    return (FR if country == 'fr' else EU).get(name)


def dhash(im: Image.Image) -> int:
    a = np.asarray(im.convert('L').resize((9, 8), Image.BILINEAR), dtype=np.int16)
    return int(''.join('1' if b else '0' for b in (a[:, 1:] > a[:, :-1]).ravel()), 2)


def crop(im: Image.Image, keep: float, dx: float = 0, dy: float = 0) -> Image.Image:
    w, h = im.size
    x, y = w * (1 - keep) * (0.5 + dx), h * (1 - keep) * (0.5 + dy)
    return im.resize((SIZE, SIZE), Image.BILINEAR, box=(x, y, x + w * keep, y + h * keep))


def one(job):
    path, seed, n, train = job
    try:
        im = Image.open(path).convert('RGB')
    except OSError:
        return None
    if min(im.size) < MIN_PX:
        return None
    rnd = random.Random(seed)
    if train:
        out = [crop(im, rnd.uniform(*KEEP), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3)) for _ in range(n)]
    else:
        out = [crop(im, k) for k in VAL_KEEP]
    return dhash(im), [np.asarray(x) for x in out]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--per-label', type=int, default=2400, help='cam câte decupaje de antrenare pe etichetă')
    a = ap.parse_args()
    files: dict = {'train': {}, 'val': {}}
    for c in ('fr', 'de', 'nl', 'be'):
        for split in files:
            for d in sorted((a.src / c / split).iterdir()):
                lab = label_of(c, d.name)
                if lab:
                    files[split].setdefault(lab, []).extend(sorted(d.iterdir()))
    seen: dict = {}
    with ProcessPoolExecutor() as ex:
        # întâi validarea: din antrenare scoatem pozele aproape identice cu ea (același stâlp, cadrul vecin)
        for split in ('val', 'train'):
            total = dropped = 0
            for lab, fs in sorted(files[split].items()):
                # etichetele rare primesc mai multe tăieturi din aceeași poză, cele mari mai puține
                n = max(1, min(8, round(a.per_label / len(fs)))) if lab != BG else 1
                d = a.out / ('crops' if split == 'train' else 'val') / lab
                d.mkdir(parents=True, exist_ok=True)
                k = 0
                hashes = set()
                jobs = [(p, f'{lab}{i}', n, split == 'train') for i, p in enumerate(fs)]
                for r in ex.map(one, jobs, chunksize=64):
                    if r is None:
                        continue
                    h, crops = r
                    if h in hashes or (split == 'train' and any((h ^ q).bit_count() <= 5 for q in seen.get(lab, ()))):
                        dropped += 1
                        continue
                    hashes.add(h)
                    for j, x in enumerate(crops):
                        Image.fromarray(x).save(d / f'p{k:05d}_{j}.png')
                    k += 1
                if split == 'val':
                    seen[lab] = hashes
                total += k
                print(f'{split} {k:6d} poze ×{n if split == "train" else len(VAL_KEEP)}  {lab}')
            print(f'Panoramax {split}: {total} poze, {dropped} repetate sau prea asemănătoare scoase')


if __name__ == '__main__':
    sys.exit(main())
