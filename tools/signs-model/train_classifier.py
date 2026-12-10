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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('gtsrb', type=Path, help='GTSRB/Final_Training/Images')
    ap.add_argument('background', type=Path, help='decupajele de fundal din prepare_gtsdb.py')
    ap.add_argument('out', type=Path)
    ap.add_argument('--epochs', type=int, default=20)
    ap.add_argument('--synth-bg', type=Path, help='poze de drum (GTSDB) pentru fundalul semnelor sintetice')
    ap.add_argument('--synth-per-class', type=int, default=1500)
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
        print(f'sintetice: {len(synth.SYNTH_CLASSES)} clase x {a.synth_per_class}')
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
    out = L.Dense(N_CLASSES, activation='softmax')(t)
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
    syn = yv > BACKGROUND
    print(f'clasificator: semne reale (GTSRB) {float((pred[real] == yv[real]).mean()):.4f}, '
          f'sintetice {float((pred[syn] == yv[syn]).mean()) if syn.any() else 0:.4f}')

    # la inferență augmentarea e inactivă; convertim doar graful de inferență
    infer = tf.keras.Model(inp, model(inp, training=False))
    conv = tf.lite.TFLiteConverter.from_keras_model(infer)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / 'sign-classifier.tflite').write_bytes(conv.convert())


if __name__ == '__main__':
    main()
