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
import time
from pathlib import Path

import numpy as np
from PIL import Image

import synth

SIZE = 32
N_CLASSES = synth.N_CLASSES
BACKGROUND = synth.BACKGROUND


END_LIMIT = 'regulatory--end-of-maximum-speed-limit'
TOWN_CLASSES = {52, 53}
# seturile reale nu spun câte tone scrie pe semn: toate devin „Masă maximă”, fără o cifră care poate fi greșită
WEIGHTS = {65, 'regulatory--weight-limit', 'regulatory--weight-limit-7.5t'}


def real_counts(root: Path) -> dict:
    import mtsd_classes as mc

    out: dict = {}
    for d in (root / 'crops').iterdir():
        c = mc.mapped_class(d.name)
        if c is not None:
            out[c] = out.get(c, 0) + sum(1 for _ in d.glob('*.png'))
    return out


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
    ap.add_argument('--width', type=int, nargs=3, default=(32, 64, 128), help='filtrele celor trei straturi')
    ap.add_argument('--epochs', type=int, default=20)
    ap.add_argument('--hours', type=float, help='limită de timp: după ea se termină epoca începută și rămâne cel mai bun model')
    ap.add_argument('--synth-bg', type=Path, help='poze de drum (GTSDB) pentru fundalul semnelor sintetice')
    ap.add_argument('--synth-per-class', type=int, default=1500)
    ap.add_argument('--synth-loads', type=int, default=3000, help='semne sintetice de tonaj / înălțime / lățime, pe fiecare')
    ap.add_argument('--mtsd', type=Path, help='decupajele MTSD (prepare_mtsd.py: <out>/crops/<etichetă>/)')
    ap.add_argument('--real', type=Path, help='decupaje reale Panoramax (prepare_panoramax.py: <out>/crops/<etichetă>/)')
    ap.add_argument('--real-enough', type=int, default=300, help='cu atâtea decupaje reale, clasa nu mai primește semne desenate')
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
        # numele de localități de la noi sunt pe alt fel de tablă decât în Franța sau Belgia: rămân și desenate
        real = real_counts(a.real) if a.real else {}
        drawn = [c for c in synth.SYNTH_CLASSES if c in TOWN_CLASSES or real.get(c, 0) < a.real_enough]
        bgs = [Image.open(p).convert('RGB') for p in sorted(a.synth_bg.glob('*.jpg')) if not p.name.startswith('syn_')]
        for cid in drawn:
            for _ in range(a.synth_per_class):
                xs.append(synth.classifier_sample(cid, rnd.choice(bgs), rnd, SIZE))
                ys.append(cid)
        # limitele desenate au stricat v5: cu poze reale nu mai e nevoie de ele
        for cid in () if a.real else synth.LIMITS:
            for _ in range(a.synth_loads // 4):
                xs.append(synth.limit_sample(cid, rnd.choice(bgs), rnd, SIZE))
                ys.append(cid)
        print(f'sintetice: {len(drawn)} clase {drawn} x {a.synth_per_class}')
    n_classes = N_CLASSES
    extra = []
    loads = {}
    if a.synth_bg and not a.real:
        # tonaj, înălțime, lățime: clase noi, ca să nu mai iasă limite de viteză
        loads = {b: [synth.load_sample(b, rnd.choice(bgs), rnd, SIZE) for _ in range(a.synth_loads)] for b in synth.LOADS}
    if a.mtsd or a.real:
        import mtsd_classes as mc

        # etichetele MTSD grupate pe eticheta de bază (variantele grafice --gN = același semn)
        groups: dict = {}
        for root in (a.mtsd, a.real):
            for d in sorted((root / 'crops').iterdir()) if root else []:
                b = mc.base(d.name)
                if a.real and (b in WEIGHTS or mc.mapped_class(b) in WEIGHTS):
                    b = 'regulatory--weight-limit'
                groups.setdefault(b, []).extend(sorted(d.glob('*.png')))
        for p in groups.pop('background', []):
            xs.append(np.asarray(Image.open(p).convert('RGB'), dtype=np.uint8))
            ys.append(BACKGROUND)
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
        if a.real:
            # „Sfârșit limită 80” din GTSRB intră la „Sfârșit limită”: pe ecran nu mai apare o cifră greșită
            end = N_CLASSES + next(i for i, e in enumerate(extra) if e['mtsd'] == END_LIMIT)
            ys = [end if c == 6 else c for c in ys]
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
    start = time.time()

    class TimeLimit(tf.keras.callbacks.Callback):
        def on_epoch_end(self, epoch, logs=None):
            if a.hours and (time.time() - start) / 3600 * (epoch + 2) / (epoch + 1) > a.hours:
                self.model.stop_training = True

    x = np.stack(xs)  # octeți: în float32 n-ar mai încăpea în memorie
    xs.clear()
    y = np.array(ys, dtype=np.int64)
    idx = np.random.default_rng(3).permutation(len(x))
    x, y = x[idx], y[idx]

    def batches(a_, b_, train):
        d = tf.data.Dataset.from_tensor_slices((a_, b_))
        d = d.shuffle(20000, seed=4) if train else d
        return d.batch(128).map(lambda p, q: (tf.cast(p, tf.float32) / 255.0, q), tf.data.AUTOTUNE).prefetch(tf.data.AUTOTUNE)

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
    for f in a.width:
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
        batches(x[n_val:], y[n_val:], True),
        validation_data=batches(x[:n_val], y[:n_val], False),
        epochs=a.epochs,
        callbacks=[
            TimeLimit(),
            # la final pași mici: fără ei scorurile sar de la o epocă la alta
            tf.keras.callbacks.ReduceLROnPlateau(monitor='val_loss', factor=0.3, patience=1, min_lr=2e-5),
            tf.keras.callbacks.EarlyStopping(patience=4, restore_best_weights=True),
        ],
        verbose=2,
    )
    _, acc = model.evaluate(batches(x[:n_val], y[:n_val], False), verbose=0)
    print(f'clasificator acuratețe validare={acc:.4f}')
    pred = model.predict(batches(x[:n_val], y[:n_val], False), verbose=0).argmax(1)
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
