"""Alege pragul pentru „hey dashcam”: voci sintetice piper (mai naturale decât espeak), cu și fără
zgomot de mașină aproximat (zgomot roz), pe fraze pozitive și negative, pentru mai multe praguri.

    python sweep.py <folder-model> <folder-voce-piper>...
"""
import sys
from pathlib import Path

import numpy as np
import sherpa_onnx

POS = [
    "hey dashcam",
    "hey dashcam, capture photo",
    "hey dashcam. capture video",
    "hey dash cam",
    "okay, hey dashcam, capture video please",
]
NEG = [
    "hey there, how are you",
    "capture the moment",
    "they dashed to the camp",
    "we are driving to the camping site, take the second exit",
    "hey damn, that car came out of nowhere",
    "the dash camera is on the windshield",
]


def tts_for(d: Path):
    model = next(d.glob("*.onnx"))
    cfg = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(
            vits=sherpa_onnx.OfflineTtsVitsModelConfig(
                model=str(model), tokens=str(d / "tokens.txt"), data_dir=str(d / "espeak-ng-data")
            ),
            num_threads=2,
        )
    )
    return sherpa_onnx.OfflineTts(cfg)


def to16k(samples, rate):
    x = np.asarray(samples, dtype=np.float32)
    if rate == 16000:
        return x
    n = int(len(x) * 16000 / rate)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def pink(n, rng):
    w = rng.standard_normal(n)
    f = np.fft.rfft(w)
    f /= np.sqrt(np.arange(1, len(f) + 1))
    p = np.fft.irfft(f, n)
    return (p / (np.abs(p).max() + 1e-9)).astype(np.float32)


def keywords_with(src: Path, dst: Path, th: float, score: float):
    lines = []
    for line in src.read_text().splitlines():
        if "@HEY_DASHCAM" in line:
            toks = [t for t in line.split() if not t.startswith((":", "#"))]
            line = " ".join(toks[:-1] + [f":{score}", f"#{th}", toks[-1]])
        lines.append(line)
    dst.write_text("\n".join(lines) + "\n")


def spot(kws, audio):
    s = kws.create_stream()
    pad = np.zeros(8000, dtype=np.float32)
    s.accept_waveform(16000, np.concatenate([pad, audio, pad, pad]))
    s.input_finished()
    out = []
    while kws.is_ready(s):
        kws.decode_stream(s)
        r = kws.get_result(s)
        if r:
            out.append(r)
            kws.reset_stream(s)
    return out


def main():
    model = Path(sys.argv[1])
    rng = np.random.default_rng(1)
    clips = []  # (pozitiv?, descriere, audio)
    for vd in sys.argv[2:]:
        tts = tts_for(Path(vd))
        for sid in range(min(tts.num_speakers, 3)):
            for speed in (0.9, 1.1):
                for text, pos in [(t, True) for t in POS] + [(t, False) for t in NEG]:
                    a = tts.generate(text, sid=sid, speed=speed)
                    x = to16k(a.samples, a.sample_rate)
                    x = x / (np.abs(x).max() + 1e-9) * 0.5
                    clips.append((pos, f"{Path(vd).name}/{sid}/{speed} curat: {text}", x))
                    rms = np.sqrt(np.mean(x**2))
                    noise = pink(len(x) + 24000, rng)[: len(x)]
                    noise *= rms / (np.sqrt(np.mean(noise**2)) + 1e-9) / (10 ** (10 / 20))  # SNR 10 dB
                    clips.append((pos, f"{Path(vd).name}/{sid}/{speed} zgomot: {text}", x + noise))
    npos = sum(1 for c in clips if c[0])
    nneg = len(clips) - npos
    print(f"{npos} clipuri pozitive, {nneg} negative")
    for score in (2.0, 3.0):
        for th in (0.25, 0.2, 0.15, 0.1, 0.07, 0.05):
            kf = Path(f"/tmp/kw-{score}-{th}.txt")
            keywords_with(model / "keywords.txt", kf, th, score)
            kws = sherpa_onnx.KeywordSpotter(
                tokens=str(model / "tokens.txt"),
                encoder=str(model / "encoder.onnx"),
                decoder=str(model / "decoder.onnx"),
                joiner=str(model / "joiner.onnx"),
                keywords_file=str(kf),
                num_threads=2,
            )
            hit = fa = 0
            missed = []
            for pos, desc, x in clips:
                got = "HEY_DASHCAM" in spot(kws, x)
                if pos and got:
                    hit += 1
                elif pos:
                    missed.append(desc)
                elif got:
                    fa += 1
                    print(f"  alarmă falsă (score {score}, prag {th}): {desc}")
            print(f"score {score} prag {th}: găsit {hit}/{npos}, alarme false {fa}/{nneg}")
            for m in missed[:4]:
                print(f"    ratat: {m}")


if __name__ == "__main__":
    main()
