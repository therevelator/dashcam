"""Detectorul de numere: YOLOv8n cu o clasă, exportat în TFLite (float16 și float32).

Ieșire: out/plate-detector.tflite (float16) — intrare [1, 3, S, S] float32 0..1 (RGB,
letterbox gri 114), ieșire [1, 5, N]: cx, cy, w, h (normalizate) și scorul.
Antrenarea are o limită de timp (runner-ul GitHub merge doar pe CPU).
"""
import argparse
import shutil
from pathlib import Path

from ultralytics import YOLO


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--hours', type=float, default=4.0)
    ap.add_argument('--imgsz', type=int, default=512)
    # „640” = pătrat; „544,960” = dreptunghi H,W (cadrul 16:9 întreg, fără bucăți, fără gri irosit)
    ap.add_argument('--export-size', type=str, default='640')
    ap.add_argument('--int8', action='store_true', help='și o variantă INT8 (calibrare pe data)')
    ap.add_argument('--from-pt', type=Path, default=None, help='doar export, din greutăți deja antrenate')
    a = ap.parse_args()
    if a.from_pt:
        export(a, a.from_pt)
        return

    model = YOLO('yolov8n.pt')
    model.train(
        data=str(a.data),
        imgsz=a.imgsz,
        epochs=60,
        time=a.hours,
        batch=16,
        device='cpu',
        workers=4,
        single_cls=True,
        patience=15,
        project=str((a.out / 'runs').resolve()),
        name='plates',
        exist_ok=True,
        plots=False,
        # pe dashcam numerele sunt mici și departe: micșorăm mult pozele, fără rotații mari
        scale=0.7,
        degrees=3,
        fliplr=0.0,
    )
    export(a, Path(model.trainer.best))


def export(a, best_pt: Path):
    a.out.mkdir(parents=True, exist_ok=True)
    if best_pt.resolve() != (a.out / 'plate-detector.pt').resolve():
        shutil.copy(best_pt, a.out / 'plate-detector.pt')
    size = [int(v) for v in a.export_size.split(',')]
    imgsz = size[0] if len(size) == 1 else size
    best = YOLO(str(best_pt))

    def one(name, **kw):
        exported = Path(best.export(format='tflite', imgsz=imgsz, **kw))
        folder = exported if exported.is_dir() else exported.parent
        cands = sorted(folder.rglob('*.tflite')) if not exported.is_file() else [exported]
        want = 'int8' if kw.get('int8') else 'float32'
        pick = next((c for c in cands if want in c.name and 'full_integer' not in c.name), cands[0] if cands else None)
        print('export:', name, exported, cands, '->', pick)
        shutil.copy(pick, a.out / name)

    # float32 (exportul litert din ultralytics 8.4 nu mai face FP16)
    one('plate-detector.tflite')
    if a.int8 and a.data.exists():
        try:
            # INT8 cu intrare/ieșire float (aceeași interfață), calibrat pe pozele de validare
            one('plate-detector-int8.tflite', int8=True, data=str(a.data), fraction=0.3)
        except Exception as e:  # noqa: BLE001
            print('INT8 a eșuat:', e)
    if not a.data.exists():
        return
    vs = max(size)
    metrics = best.val(data=str(a.data), imgsz=vs, device='cpu', plots=False)
    print(f'plates mAP50={metrics.box.map50:.3f} mAP50-95={metrics.box.map:.3f}')
    (a.out / 'metrics.txt').write_text(f'mAP50={metrics.box.map50:.3f}\nmAP50-95={metrics.box.map:.3f}\nexport={a.export_size}\n')


if __name__ == '__main__':
    main()
