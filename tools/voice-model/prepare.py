"""Pregătește modelul pentru comenzile vocale (release voice-model-vN).

Din arhiva oficială sherpa-onnx KWS (zipformer GigaSpeech 3,3 M, engleză) alege variantele INT8,
le copiază cu nume fixe (encoder/decoder/joiner.onnx, tokens.txt) și împarte frazele din
keywords-raw.txt în token-uri BPE (keywords.txt), ca aplicația să nu aibă nevoie de sentencepiece.

    python prepare.py <folder-arhivă> <ieșire>
"""
import shutil
import subprocess
import sys
from pathlib import Path


def pick(src: Path, part: str) -> Path:
    cands = sorted(src.glob(f"{part}-*.onnx"))
    if not cands:
        raise SystemExit(f"lipsește {part}-*.onnx în {src}")
    int8 = [c for c in cands if ".int8." in c.name] or cands
    pref = [c for c in int8 if "chunk-16-left-64" in c.name] or int8
    return pref[0]


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for part in ("encoder", "decoder", "joiner"):
        f = pick(src, part)
        print(f"{part}: {f.name} ({f.stat().st_size} B)")
        shutil.copy(f, out / f"{part}.onnx")
    shutil.copy(src / "tokens.txt", out / "tokens.txt")
    here = Path(__file__).parent
    subprocess.run(
        [
            "sherpa-onnx-cli", "text2token",
            "--tokens", str(src / "tokens.txt"),
            "--tokens-type", "bpe",
            "--bpe-model", str(src / "bpe.model"),
            str(here / "keywords-raw.txt"),
            str(out / "keywords.txt"),
        ],
        check=True,
    )
    print((out / "keywords.txt").read_text())


if __name__ == "__main__":
    main()
