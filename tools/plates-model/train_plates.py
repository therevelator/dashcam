"""Detectorul de numere: YOLOX (Apache 2.0), o singură clasă, exportat pentru Android (TFLite) și iPhone (Core ML).

Rețeaua, antrenarea și exportul sunt cele de la semne (tools/signs-model/train_detector_yolox.py).
Ieșire în out/: plate-detector.pt, plate-detector.tflite (float32) și plate-detector-int8.tflite. Ambele TFLite au
intrare [1, S, S, 3] float 0..1 (RGB, letterbox gri 114) și ieșire [1, 5, N]: cx, cy, w, h (0..1) și scorul.

  python train_plates.py <date> <out> --weights yolox_nano.pth --hours 4.8
  python train_plates.py <date> <out> --from-pt plate-detector.pt      # doar export
"""
import argparse
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'signs-model'))
from train_detector_yolox import SIZES, Detector, Export, train  # noqa: E402


def sample(path: Path, size: int) -> np.ndarray:
    """O poză ca în aplicație: letterbox gri, 0..1."""
    img = Image.open(path).convert('RGB')
    img.thumbnail((size, size), Image.BILINEAR)
    sq = Image.new('RGB', (size, size), (114, 114, 114))
    sq.paste(img, ((size - img.width) // 2, (size - img.height) // 2))
    return np.asarray(sq, np.float32)[None] / 255


# rețeaua pe INT8; ultimele convoluții și decodarea cutiilor rămân în float, altfel poziția s-ar rotunji la ~2,5 px
NET = r'^(?!.*(Conv2d_2;|YOLOXHead_head;|Export;|serving_default_output)).*$'
NET_OPS = ('CONV_2D', 'DEPTHWISE_CONV_2D', 'LOGISTIC', 'MUL', 'ADD', 'CONCATENATION', 'PAD', 'MAX_POOL_2D', 'RESIZE_NEAREST_NEIGHBOR', 'STRIDED_SLICE')


def to_int8(src: Path, dst: Path, images: list, size: int):
    """Varianta INT8 (intrare și ieșire tot float), calibrată pe pozele date."""
    from ai_edge_quantizer import qtyping, quantizer

    q = quantizer.Quantizer(str(src))
    for op in NET_OPS:
        q.add_static_config(NET, qtyping.TFLOperationName[op], activation_num_bits=8, weight_num_bits=8)
    from ai_edge_litert.interpreter import Interpreter

    sig = Interpreter(str(src)).get_signature_list()
    key = next(iter(sig))
    name = sig[key]['inputs'][0]
    stats = q.calibrate({key: [{name: sample(p, size)} for p in images]})
    q.quantize(stats).export_model(str(dst), overwrite=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--size', choices=SIZES, default='nano')
    ap.add_argument('--imgsz', type=int, default=640)
    ap.add_argument('--weights', type=Path, help='greutățile COCO din YOLOX')
    ap.add_argument('--from-pt', type=Path, help='doar export, din greutăți deja antrenate')
    ap.add_argument('--epochs', type=int, default=100)
    ap.add_argument('--hours', type=float, default=4.8)
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--mosaic', type=float, default=0.5)
    a = ap.parse_args()
    # pe drum numerele sunt mici și departe: pozele se micșorează mai mult decât la semne
    a.zoom = (0.35, 1.4)
    a.weights_name = 'plate-detector.pt'
    a.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(1)

    det = Detector(a.size)
    if a.from_pt:
        det.load_state_dict(torch.load(a.from_pt, map_location='cpu', weights_only=True))
        det.eval()
    else:
        det.load_coco(a.weights)
        det = train(det, a)
    det.net.head.use_l1 = False

    import litert_torch

    model = Export(det, a.imgsz).eval()
    val = sorted((a.data / 'images' / 'train').glob('*.jpg'))
    calib = val[:: max(1, len(val) // 120)]
    x = torch.from_numpy(sample(calib[0], a.imgsz))
    with torch.no_grad():
        want = model(x).numpy()
    lite = litert_torch.convert(model, (x,))
    f32 = a.out / 'plate-detector.tflite'
    lite.export(str(f32))
    off = float(np.abs(lite(x) - want).max())
    print(f'export: ieșire {want.shape}, diferență maximă față de torch {off:.5f}')
    if off > 0.01:
        raise SystemExit('exportul nu dă aceleași rezultate ca modelul antrenat')
    to_int8(f32, a.out / 'plate-detector-int8.tflite', calib, a.imgsz)
    for p in sorted(a.out.glob('*.tflite')):
        print(p.name, p.stat().st_size)


if __name__ == '__main__':
    main()
