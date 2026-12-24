"""Detectorul de numere (aceleași greutăți ca pe Android) în Core ML, pentru iPhone.

Ieșire în out/: fișierele pachetului plate-detector.mlpackage puse „plat” (GitHub nu ține foldere în
release-uri: `Data/com.apple.CoreML/model.mlmodel` devine `pkg__Data__com.apple.CoreML__model.mlmodel`)
și coreml-manifest.json cu lista lor. Aplicația le descarcă și reface folderul, apoi îl compilează pe telefon.
Intrare: imagine RGB 640×640 (0..1, letterbox gri 114), ieșire [1, 5, N] ca la TFLite. Fără NMS în model.
"""
import json
import shutil
import sys
from pathlib import Path

from ultralytics import YOLO


def main():
    pt, out = Path(sys.argv[1]), Path(sys.argv[2])
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 640
    out.mkdir(parents=True, exist_ok=True)
    pkg = Path(YOLO(str(pt)).export(format='coreml', imgsz=size, nms=False))
    print('export:', pkg)
    try:
        import coremltools as ct

        spec = ct.utils.load_spec(str(pkg))
        print('inputs:', [(i.name, i.type.WhichOneof('Type')) for i in spec.description.input])
        print('outputs:', [(o.name, list(o.type.multiArrayType.shape)) for o in spec.description.output])
    except Exception as e:  # noqa: BLE001
        print('nu pot citi descrierea:', e)
    files = []
    for f in sorted(p for p in pkg.rglob('*') if p.is_file()):
        rel = f.relative_to(pkg).as_posix()
        asset = 'pkg__' + rel.replace('/', '__')
        shutil.copy(f, out / asset)
        files.append({'path': rel, 'asset': asset, 'size': f.stat().st_size})
    manifest = {'version': 1, 'package': 'plate-detector.mlpackage', 'input': [size, size], 'files': files}
    (out / 'coreml-manifest.json').write_text(json.dumps(manifest, indent=1))
    print(json.dumps(manifest, indent=1))


if __name__ == '__main__':
    main()
