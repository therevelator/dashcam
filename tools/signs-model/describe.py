"""signs-model.json pentru modelul v6.   python describe.py <classes-extra.json> <ieșire>"""
import json
import os
import sys
import time
from pathlib import Path

extra = json.loads(Path(sys.argv[1]).read_text())
Path(sys.argv[2]).write_text(json.dumps({
    'version': 6,
    'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
    'commit': os.environ.get('GITHUB_SHA', ''),
    'detector': 'sign-detector.tflite',
    'classifier': 'sign-classifier.tflite',
    'classes': 74 + len(extra),
    'background': 43,
    'source': 'Panoramax FR (Etalab 2.0), DE, NL, BE (CC BY-SA 4.0); Traffic Signs Detection Europe, radu-oprea-r4xnm (CC BY 4.0); GTSRB; GTSDB',
    'extra': extra,
}, ensure_ascii=False))
