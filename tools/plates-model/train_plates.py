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
    ap.add_argument('--export-size', type=int, default=640)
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
    best = YOLO(str(best_pt))
    # float32 (exportul litert din ultralytics 8.4 nu mai face FP16)
    exported = Path(best.export(format='tflite', imgsz=a.export_size))
    folder = exported if exported.is_dir() else exported.parent
    cands = sorted(folder.rglob('*.tflite')) if not exported.is_file() else [exported]
    f32 = next((c for c in cands if 'float32' in c.name), cands[0] if cands else None)
    print('export:', exported, cands)
    shutil.copy(f32, a.out / 'plate-detector.tflite')
    if not a.data.exists():
        return
    metrics = best.val(data=str(a.data), imgsz=a.export_size, device='cpu', plots=False)
    print(f'plates mAP50={metrics.box.map50:.3f} mAP50-95={metrics.box.map:.3f}')
    (a.out / 'metrics.txt').write_text(f'mAP50={metrics.box.map50:.3f}\nmAP50-95={metrics.box.map:.3f}\n')


if __name__ == '__main__':
    main()
