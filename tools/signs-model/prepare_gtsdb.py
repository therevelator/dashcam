"""GTSDB (German Traffic Sign Detection Benchmark) -> set YOLO cu o singură clasă („semn”).

Intrare: folderul dezarhivat din FullIJCNN2013.zip (00000.ppm … 00899.ppm + gt.txt).
gt.txt: `00000.ppm;stânga;sus;dreapta;jos;clasă` (coordonate în pixeli).
Ieșire: out/images/{train,val}/*.jpg, out/labels/{train,val}/*.txt, out/data.yaml
Imaginile 0–599 merg la antrenare, 600–899 la validare (ca în benchmark-ul original).
Tot aici scoatem și decupaje de fundal (fără semne) pentru clasa „nu e semn” a clasificatorului.
"""
import argparse
import random
from collections import defaultdict
from pathlib import Path

from PIL import Image

import synth


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--background', type=Path, help='folder pentru decupajele de fundal (clasificator)')
    ap.add_argument('--bg-per-image', type=int, default=12)
    ap.add_argument('--synth', action='store_true', help='și câte o copie cu semne sintetice lipite (clasele 44+)')
    a = ap.parse_args()

    boxes = defaultdict(list)
    for line in (a.src / 'gt.txt').read_text().splitlines():
        parts = line.strip().split(';')
        if len(parts) != 6:
            continue
        name, x1, y1, x2, y2, _cls = parts
        boxes[name].append((int(x1), int(y1), int(x2), int(y2)))

    rnd = random.Random(1)
    if a.background:
        a.background.mkdir(parents=True, exist_ok=True)
    n_bg = 0
    for ppm in sorted(a.src.glob('*.ppm')):
        idx = int(ppm.stem)
        split = 'train' if idx < 600 else 'val'
        img = Image.open(ppm).convert('RGB')
        w, h = img.size
        (a.out / 'images' / split).mkdir(parents=True, exist_ok=True)
        (a.out / 'labels' / split).mkdir(parents=True, exist_ok=True)
        img.save(a.out / 'images' / split / f'{ppm.stem}.jpg', quality=95)
        lines = []
        for x1, y1, x2, y2 in boxes.get(ppm.name, []):
            cx, cy = (x1 + x2) / 2 / w, (y1 + y2) / 2 / h
            bw, bh = (x2 - x1) / w, (y2 - y1) / h
            lines.append(f'0 {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}')
        (a.out / 'labels' / split / f'{ppm.stem}.txt').write_text('\n'.join(lines))

        if a.synth:
            # aceeași poză cu 2–4 semne europene sintetice în plus (detectorul e o singură clasă)
            syn_img, pasted = synth.paste_signs(img, boxes.get(ppm.name, []), rnd, rnd.randint(2, 4))
            syn_img.save(a.out / 'images' / split / f'syn_{ppm.stem}.jpg', quality=92)
            syn_lines = list(lines)
            for x1, y1, x2, y2 in pasted:
                syn_lines.append(f'0 {(x1 + x2) / 2 / w:.6f} {(y1 + y2) / 2 / h:.6f} {(x2 - x1) / w:.6f} {(y2 - y1) / h:.6f}')
            (a.out / 'labels' / split / f'syn_{ppm.stem}.txt').write_text('\n'.join(syn_lines))

        if a.background and split == 'train':
            own = boxes.get(ppm.name, [])
            for _ in range(a.bg_per_image):
                s = rnd.randint(16, 128)
                x, y = rnd.randint(0, w - s), rnd.randint(0, h - s)
                if any(x < bx2 and x + s > bx1 and y < by2 and y + s > by1 for bx1, by1, bx2, by2 in own):
                    continue
                img.crop((x, y, x + s, y + s)).resize((32, 32), Image.BILINEAR).save(a.background / f'{ppm.stem}_{n_bg}.png')
                n_bg += 1

    (a.out / 'data.yaml').write_text(
        f'path: {a.out.resolve()}\ntrain: images/train\nval: images/val\nnames:\n  0: semn\n'
    )
    print(f'GTSDB: {sum(len(v) for v in boxes.values())} semne, {n_bg} decupaje de fundal')


if __name__ == '__main__':
    main()
