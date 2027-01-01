"""Detectorul de numere (aceleași greutăți ca pe Android) în Core ML, pentru iPhone.

Ieșire în out/: fișierele pachetului plate-detector.mlpackage puse „plat” (GitHub nu ține foldere în
release-uri: `Data/com.apple.CoreML/model.mlmodel` devine `pkg__Data__com.apple.CoreML__model.mlmodel`)
și coreml-manifest.json cu lista lor. Aplicația le descarcă și reface folderul, apoi îl compilează pe telefon.
Intrare: imagine RGB S×S (letterbox gri 114), ieșire [1, 5, N] ca la TFLite. Fără NMS în model.

  python export_coreml.py <plate-detector.pt> <out> --size nano --imgsz 640
"""
import argparse
import json
import shutil
import sys
from pathlib import Path

import coremltools as ct
import numpy as np
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'signs-model'))
from train_detector_yolox import SIZES, Detector, Export  # noqa: E402


class FromImage(torch.nn.Module):
    """Core ML dă imaginea [1, 3, S, S]; exportul nostru o vrea cu canalele la urmă."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, x):
        return self.net(x.permute(0, 2, 3, 1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pt', type=Path)
    ap.add_argument('out', type=Path)
    ap.add_argument('--size', choices=SIZES, default='nano')
    ap.add_argument('--imgsz', type=int, default=640)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    det = Detector(a.size)
    det.load_state_dict(torch.load(a.pt, map_location='cpu', weights_only=True))
    det.eval()
    det.net.head.use_l1 = False
    s = a.imgsz
    with torch.no_grad():
        traced = torch.jit.trace(FromImage(Export(det, s)).eval(), torch.rand(1, 3, s, s))
    model = ct.convert(
        traced,
        inputs=[ct.ImageType(name='image', shape=(1, 3, s, s), scale=1 / 255, color_layout=ct.colorlayout.RGB)],
        outputs=[ct.TensorType(name='boxes')],
        convert_to='mlprogram',
        compute_precision=ct.precision.FLOAT16,
        minimum_deployment_target=ct.target.iOS15,
    )
    pkg = a.out.parent / 'plate-detector.mlpackage'
    if pkg.exists():
        shutil.rmtree(pkg)
    model.save(str(pkg))
    spec = model.get_spec()
    print('inputs:', [(i.name, i.type.WhichOneof('Type')) for i in spec.description.input])
    print('outputs:', [(o.name, list(o.type.multiArrayType.shape)) for o in spec.description.output])
    files = []
    for f in sorted(p for p in pkg.rglob('*') if p.is_file()):
        rel = f.relative_to(pkg).as_posix()
        asset = 'pkg__' + rel.replace('/', '__')
        shutil.copy(f, a.out / asset)
        files.append({'path': rel, 'asset': asset, 'size': f.stat().st_size})
    if sys.platform == 'darwin':
        # Core ML rulează doar pe Mac: aceeași imagine trebuie să dea aceleași cutii ca în torch
        img = Image.fromarray(np.random.default_rng(0).integers(0, 255, (20, 20, 3), np.uint8)).resize((s, s), Image.BICUBIC)
        with torch.no_grad():
            want = traced(torch.from_numpy(np.asarray(img, np.float32)[None].transpose(0, 3, 1, 2) / 255)).numpy()
        got = model.predict({'image': img})['boxes']
        off = float(np.abs(got - want).max())
        print(f'diferență maximă față de torch: {off:.5f}')
        if got.shape != want.shape or off > 0.02:
            sys.exit('Core ML nu dă aceleași rezultate ca modelul antrenat')
    shutil.rmtree(pkg)
    manifest = {'version': 2, 'package': 'plate-detector.mlpackage', 'input': [s, s], 'files': files}
    (a.out / 'coreml-manifest.json').write_text(json.dumps(manifest, indent=1))
    print(json.dumps(manifest, indent=1))


if __name__ == '__main__':
    main()
