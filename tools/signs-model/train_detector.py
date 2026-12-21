"""Detectorul: YOLOv8n cu o singură clasă („semn”), exportat în TFLite float32.

Ieșire: out/sign-detector.tflite — intrare [1, S, S, 3] float32 0..1 (RGB, letterbox gri 114),
ieșire [1, 5, N]: cx, cy, w, h (normalizate la S) și scorul.
"""
import argparse
import shutil
from pathlib import Path

from ultralytics import YOLO


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', type=Path, help='data.yaml din prepare_gtsdb.py')
    ap.add_argument('out', type=Path)
    ap.add_argument('--epochs', type=int, default=80)
    ap.add_argument('--imgsz', type=int, default=640)
    ap.add_argument('--weights', default='yolov8n.pt')
    ap.add_argument('--hours', type=float, default=None, help='limită de timp (runner-ul merge pe CPU); bate --epochs')
    a = ap.parse_args()

    model = YOLO(a.weights)
    model.train(
        data=str(a.data),
        imgsz=a.imgsz,
        epochs=a.epochs,
        time=a.hours,
        batch=16,
        device='cpu',
        workers=4,
        single_cls=True,
        patience=25,
        # cale absolută: una relativă e pusă de ultralytics sub folderul lui de rulări
        project=str((a.out / 'runs').resolve()),
        name='det',
        exist_ok=True,
        plots=False,
        # semnele sunt mici: zoom-out puternic, fără rotații mari
        scale=0.6,
        degrees=0,
        fliplr=0.5,
    )
    # calea reală vine de la trainer (ultralytics poate muta folderul de rulări)
    best_pt = Path(model.trainer.best)
    a.out.mkdir(parents=True, exist_ok=True)
    shutil.copy(best_pt, a.out / 'sign-detector.pt')
    best = YOLO(str(best_pt))
    exported = Path(best.export(format='tflite', imgsz=a.imgsz))
    tfl = next(exported.parent.glob('*_float32.tflite')) if exported.is_dir() else exported
    if tfl.is_dir():
        tfl = next(tfl.glob('*_float32.tflite'))
    a.out.mkdir(parents=True, exist_ok=True)
    shutil.copy(tfl, a.out / 'sign-detector.tflite')
    metrics = best.val(data=str(a.data), imgsz=a.imgsz, device='cpu', plots=False)
    print(f'detector mAP50={metrics.box.map50:.3f} mAP50-95={metrics.box.map:.3f}')


if __name__ == '__main__':
    main()
