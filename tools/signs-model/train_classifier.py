"""Clasificatorul: CNN mic pe GTSRB (43 de semne, poze reale) + clasa 43 „nu e semn” (fundal din
GTSDB) + clasele 44+ (semne europene fără poze reale în GTSRB), sintetice din pictograme (synth.py).

Ieșire: out/sign-classifier.tflite — intrare [1, 32, 32, 3] float32 0..1 (RGB),
ieșire [1, N] probabilități (N = synth.N_CLASSES); indicele 43 = fundal.
GTSRB: GTSRB/Final_Training/Images/000NN/*.ppm cu GT-000NN.csv
(Filename;Width;Height;Roi.X1;Roi.Y1;Roi.X2;Roi.Y2;ClassId).
"""
import argparse
import csv
import random
from pathlib import Path

import numpy as np
from PIL import Image

import synth

SIZE = 32
N_CLASSES = synth.N_CLASSES
BACKGROUND = synth.BACKGROUND


def load_gtsrb(root: Path, rnd: random.Random):
    xs, ys = [], []
    for csv_path in sorted(root.glob('*/GT-*.csv')):
        with open(csv_path, newline='') as f:
            for row in csv.DictReader(f, delimiter=';'):
                img = Image.open(csv_path.parent / row['Filename']).convert('RGB')
                x1, y1, x2, y2 = (int(row[k]) for k in ('Roi.X1', 'Roi.Y1', 'Roi.X2', 'Roi.Y2'))
                w, h = img.size
                # în aplicație decupăm cutia detectorului + 10%; aici variem marginea 0–25%
                for _ in range(2):
                    m = rnd.uniform(0.0, 0.25)
                    dx, dy = (x2 - x1) * m / 2, (y2 - y1) * m / 2
                    box = (max(0, x1 - dx), max(0, y1 - dy), min(w, x2 + dx), min(h, y2 + dy))
                    xs.append(np.asarray(img.crop(box).resize((SIZE, SIZE), Image.BILINEAR), dtype=np.uint8))
                    ys.append(int(row['ClassId']))
    return xs, ys


# semnele care în România apar și pe fond galben (lucrări, limite temporare): limite și avertizări
YELLOW_CLASSES = {0, 1, 2, 3, 4, 5, 7, 8, 9, 44, 45, 54, 55, 46} | set(range(18, 32))


def yellowed(im: np.ndarray, rnd: random.Random) -> np.ndarray:
    """Același decupaj cu albul semnului făcut galben / portocaliu, păstrând umbrele."""
    a = im.astype(np.float32)
    hi, lo = a.max(-1), a.min(-1)
    # alb = luminos față de restul decupajului și fără culoare (inelul roșu și simbolul rămân)
    m = (hi > np.percentile(hi, 55)) & (hi - lo < 0.25 * np.maximum(hi, 1))
    # doar în jurul centrului: cerul alb din colțuri nu face parte din semn
    yy, xx = np.mgrid[0:im.shape[0], 0:im.shape[1]]
    c = (im.shape[0] - 1) / 2
    m &= (yy - c) ** 2 + (xx - c) ** 2 < (im.shape[0] * 0.46) ** 2
    tint = np.array([1.0, rnd.uniform(0.62, 0.88), rnd.uniform(0.02, 0.3)], dtype=np.float32)
    a[m] = hi[m][:, None] * tint
    return np.clip(a, 0, 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('gtsrb', type=Path, help='GTSRB/Final_Training/Images')
    ap.add_argument('background', type=Path, help='decupajele de fundal din prepare_gtsdb.py')
    ap.add_argument('out', type=Path)
    ap.add_argument('--epochs', type=int, default=20)
    ap.add_argument('--synth-bg', type=Path, help='poze de drum (GTSDB) pentru fundalul semnelor sintetice')
    ap.add_argument('--synth-per-class', type=int, default=1500)
    ap.add_argument('--synth-loads', type=int, default=3000, help='semne sintetice de tonaj / înălțime / lățime, pe fiecare')
    ap.add_argument('--mtsd', type=Path, help='decupajele MTSD (prepare_mtsd.py: <out>/crops/<etichetă>/)')
    ap.add_argument('--mtsd-min', type=int, default=60, help='minim de decupaje ca o etichetă nouă să devină clasă')
    ap.add_argument('--mtsd-max-new', type=int, default=250)
    ap.add_argument('--yellow', type=float, default=0.25, help='ce parte din limite și avertizări primește o copie pe galben')
    a = ap.parse_args()

    import tensorflow as tf

    rnd = random.Random(2)
    xs, ys = load_gtsrb(a.gtsrb, rnd)
    for p in sorted(a.background.glob('*.png')):
        xs.append(np.asarray(Image.open(p).convert('RGB').resize((SIZE, SIZE)), dtype=np.uint8))
        ys.append(BACKGROUND)
    if a.synth_bg:
        bgs = [Image.open(p).convert('RGB') for p in sorted(a.synth_bg.glob('*.jpg')) if not p.name.startswith('syn_')]
        for cid in synth.SYNTH_CLASSES:
            for _ in range(a.synth_per_class):
                xs.append(synth.classifier_sample(cid, rnd.choice(bgs), rnd, SIZE))
                ys.append(cid)
        for cid in synth.LIMITS:
            for _ in range(a.synth_loads // 4):
                xs.append(synth.limit_sample(cid, rnd.choice(bgs), rnd, SIZE))
                ys.append(cid)
        print(f'sintetice: {len(synth.SYNTH_CLASSES)} clase x {a.synth_per_class}')
    n_classes = N_CLASSES
    extra = []
    loads = {}
    if a.synth_bg:
        # tonaj, înălțime, lățime: clase noi, ca să nu mai iasă limite de viteză
        loads = {b: [synth.load_sample(b, rnd.choice(bgs), rnd, SIZE) for _ in range(a.synth_loads)] for b in synth.LOADS}
    if a.mtsd:
        import mtsd_classes as mc

        # etichetele MTSD grupate pe eticheta de bază (variantele grafice --gN = același semn)
        groups: dict = {}
        for d in sorted((a.mtsd / 'crops').iterdir()):
            files = sorted(d.glob('*.png'))
            groups.setdefault(mc.base(d.name), []).extend(files)
        new = []
        mapped_n = 0
        for b, files in groups.items():
            cid = mc.mapped_class(b)
            if cid is None:
                if len(files) >= a.mtsd_min:
                    new.append((b, files))
                continue
            for p in files:
                xs.append(np.asarray(Image.open(p).convert('RGB'), dtype=np.uint8))
                ys.append(cid)
            mapped_n += len(files)
        new.sort(key=lambda bf: -len(bf[1]))
        new = new[: a.mtsd_max_new]
        have = {b for b, _ in new}
        new += [(b, []) for b in loads if b not in have]
        for i, (b, files) in enumerate(new):
            cid = N_CLASSES + i
            own = loads.get(b, [])
            info = {'label': mc.ro_name(b), 'kind': mc.kind_of(b), 'mtsd': b, 'n': len(files) + len(own)}
            sp = mc.speed_of(b)
            if sp:
                info['limit'] = sp
            extra.append(info)
            for p in files:
                xs.append(np.asarray(Image.open(p).convert('RGB'), dtype=np.uint8))
                ys.append(cid)
            xs.extend(own)
            ys.extend([cid] * len(own))
        # nume unice (aplicația caută semnele după nume)
        seen = {}
        for e in extra:
            k = e['label']
            if k in seen:
                seen[k] += 1
                e['label'] = f"{k} ({seen[k]})"
            else:
                seen[k] = 1
        n_classes = N_CLASSES + len(extra)
        print(f'MTSD: {mapped_n} poze reale pe clasele existente, {len(extra)} clase noi')
    # copii galbene ale pozelor reale și sintetice (GTSRB nu are niciun semn temporar)
    pool = [i for i, c in enumerate(ys) if c in YELLOW_CLASSES]
    picked = rnd.sample(pool, min(len(pool), int(len(pool) * a.yellow)))
    for i in picked:
        xs.append(yellowed(xs[i], rnd))
        ys.append(ys[i])
    print(f'galbene: {len(picked)} copii')
    import json as _json

    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / 'classes-extra.json').write_text(_json.dumps(extra, ensure_ascii=False))
    x = np.stack(xs).astype(np.float32) / 255.0
    y = np.array(ys, dtype=np.int64)
    idx = np.random.default_rng(3).permutation(len(x))
    x, y = x[idx], y[idx]
    n_val = max(1, len(x) // 10)
    print(f'clasificator: {len(x)} exemple, {int((y == BACKGROUND).sum())} de fundal')

    aug = tf.keras.Sequential([
        tf.keras.layers.RandomBrightness(0.3, value_range=(0, 1)),
        tf.keras.layers.RandomContrast(0.3),
        tf.keras.layers.RandomTranslation(0.08, 0.08),
        tf.keras.layers.RandomZoom(0.12),
        tf.keras.layers.RandomRotation(0.03),
    ])
    L = tf.keras.layers
    inp = L.Input((SIZE, SIZE, 3))
    t = aug(inp)
    for f in (32, 64, 128):
        t = L.Conv2D(f, 3, padding='same', activation='relu')(t)
        t = L.BatchNormalization()(t)
        t = L.Conv2D(f, 3, padding='same', activation='relu')(t)
        t = L.MaxPooling2D()(t)
        t = L.Dropout(0.2)(t)
    t = L.Flatten()(t)
    t = L.Dense(256, activation='relu')(t)
    t = L.Dropout(0.4)(t)
    out = L.Dense(n_classes, activation='softmax')(t)
    model = tf.keras.Model(inp, out)
    model.compile(optimizer='adam', loss='sparse_categorical_crossentropy', metrics=['accuracy'])
    model.fit(
        x[n_val:], y[n_val:],
        validation_data=(x[:n_val], y[:n_val]),
        epochs=a.epochs,
        batch_size=128,
        callbacks=[tf.keras.callbacks.EarlyStopping(patience=4, restore_best_weights=True)],
        verbose=2,
    )
    _, acc = model.evaluate(x[:n_val], y[:n_val], verbose=0)
    print(f'clasificator acuratețe validare={acc:.4f}')
    pred = model.predict(x[:n_val], verbose=0).argmax(1)
    yv = y[:n_val]
    real = yv < BACKGROUND
    syn = (yv > BACKGROUND) & (yv < N_CLASSES)
    new = yv >= N_CLASSES
    acc_of = lambda m: float((pred[m] == yv[m]).mean()) if m.any() else 0.0  # noqa: E731
    print(f'clasificator: 0–42 {acc_of(real):.4f}, 44–73 {acc_of(syn):.4f}, MTSD noi {acc_of(new):.4f}')
    # acuratețea pe fiecare clasă, pentru raport
    per = {int(c): round(acc_of(yv == c), 3) for c in np.unique(yv)}
    (a.out / 'classifier-per-class.json').write_text(_json.dumps(per))

    # la inferență augmentarea e inactivă; convertim doar graful de inferență
    infer = tf.keras.Model(inp, model(inp, training=False))
    conv = tf.lite.TFLiteConverter.from_keras_model(infer)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / 'sign-classifier.tflite').write_bytes(conv.convert())


if __name__ == '__main__':
    main()
