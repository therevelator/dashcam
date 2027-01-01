"""Detectorul de numere (aceleași greutăți ca pe Android) în Core ML, pentru iPhone.

Ieșire în out/: fișierele pachetului plate-detector.mlpackage puse „plat” (GitHub nu ține foldere în
release-uri: `Data/com.apple.CoreML/model.mlmodel` devine `pkg__Data__com.apple.CoreML__model.mlmodel`)
și coreml-manifest.json cu lista lor. Aplicația le descarcă și reface folderul, apoi îl compilează pe telefon.
Intrare: imagine RGB S×S (letterbox gri 114), ieșire [1, 5, N] ca la TFLite. Fără NMS în model.

  python export_coreml.py <plate-detector.pt> <out> --size nano --imgsz 640
"""
import argparse
import gzip
import io
import json
import shutil
import sys
import urllib.request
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


def compare(model, traced, s, photos=30):
    """Core ML rulează doar pe Mac: pe poze de test cu numere, cutiile găsite trebuie să fie cele din torch."""
    rows = [r for r in json.loads(gzip.open(Path(__file__).parent / 'openimages.json.gz').read())['val'] if r[4]][:photos]
    box, score, found = 0.0, 0.0, 0
    for split, name, *_ in rows:
        with urllib.request.urlopen(f'https://open-images-dataset.s3.amazonaws.com/{split}/{name}.jpg', timeout=60) as f:
            img = Image.open(io.BytesIO(f.read())).convert('RGB')
        img.thumbnail((s, s), Image.BILINEAR)
        sq = Image.new('RGB', (s, s), (114, 114, 114))
        sq.paste(img, ((s - img.width) // 2, (s - img.height) // 2))
        with torch.no_grad():
            want = traced(torch.from_numpy(np.asarray(sq, np.float32)[None].transpose(0, 3, 1, 2) / 255)).numpy()[0]
        got = model.predict({'image': sq})['boxes'][0]
        keep = np.maximum(want[4], got[4]) >= 0.12  # pragul aplicației
        if keep.any():
            found += 1
            box = max(box, float(np.abs(got[:4, keep] - want[:4, keep]).max()))
            score = max(score, float(np.abs(got[4, keep] - want[4, keep]).max()))
    print(f'Core ML față de torch, {found} poze cu cutii din {len(rows)}: cutie {box * s:.2f} px din {s}, scor {score:.4f}')
    if found < len(rows) // 2 or box * s > 2 or score > 0.05:
        sys.exit('Core ML nu dă aceleași rezultate ca modelul antrenat')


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
        compare(model, traced, s)
    shutil.rmtree(pkg)
    manifest = {'version': 2, 'package': 'plate-detector.mlpackage', 'input': [s, s], 'files': files}
    (a.out / 'coreml-manifest.json').write_text(json.dumps(manifest, indent=1))
    print(json.dumps(manifest, indent=1))


if __name__ == '__main__':
    main()
