"""Verificare grosieră în CI: frazele sintetizate cu espeak-ng sunt găsite de model?

Vocea robotică e mai grea decât una reală, deci rezultatul e doar orientativ (nu oprește
workflow-ul). Fiecare wav: ce cuvinte-cheie s-au găsit, în ordine.

    python test_kws.py <folder-model> <wav-uri...>
"""
import sys
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx


def load(path: str) -> np.ndarray:
    with wave.open(path) as w:
        rate = w.getframerate()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        if w.getnchannels() > 1:
            data = data.reshape(-1, w.getnchannels()).mean(axis=1)
    if rate != 16000:
        n = int(len(data) * 16000 / rate)
        data = np.interp(np.linspace(0, len(data) - 1, n), np.arange(len(data)), data).astype(np.float32)
    return data


def main() -> None:
    d = Path(sys.argv[1])
    kws = sherpa_onnx.KeywordSpotter(
        tokens=str(d / "tokens.txt"),
        encoder=str(d / "encoder.onnx"),
        decoder=str(d / "decoder.onnx"),
        joiner=str(d / "joiner.onnx"),
        keywords_file=str(d / "keywords.txt"),
        num_threads=1,
        provider="cpu",
    )
    for wav in sys.argv[2:]:
        s = kws.create_stream()
        audio = load(wav)
        # 0,5 s de liniște înainte și după, ca la vorbire reală
        pad = np.zeros(8000, dtype=np.float32)
        s.accept_waveform(16000, np.concatenate([pad, audio, pad, pad]))
        s.input_finished()
        found = []
        while kws.is_ready(s):
            kws.decode_stream(s)
            r = kws.get_result(s)
            if r:
                found.append(r)
                kws.reset_stream(s)
        print(f"{Path(wav).name}: {found or 'nimic'}")


if __name__ == "__main__":
    main()
