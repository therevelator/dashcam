"""Alege pragul pentru „hey dashcam”: voci sintetice piper (mai naturale decât espeak), cu și fără
zgomot de mașină aproximat (zgomot roz), pe fraze pozitive și negative, pentru mai multe praguri.

    python sweep.py <folder-model> <folder-voce-piper>...
"""
import os
import sys
from pathlib import Path

import numpy as np
import sherpa_onnx

# fraza de activare (cum o spune omul) -> textul pentru TTS
CANDIDATES = {
    "HEY DASHCAM": "hey dashcam",
    "HEY DASH CAM": "hey dash cam",
    "HEY CAMERA": "hey camera",
    "OKAY CAMERA": "okay camera",
    "HELLO CAMERA": "hello camera",
    "HEY RECORDER": "hey recorder",
}
POS_TEMPLATES = ["{w}", "{w}, capture photo", "{w}. capture video", "okay, {w}, capture video please"]
NEG = [
    "hey there, how are you",
    "capture the moment",
    "they dashed to the camp",
    "we are driving to the camping site, take the second exit",
    "hey damn, that car came out of nowhere",
    "the dash camera is on the windshield",
    "the camera is recording the road",
    "hey, can you hear me, came here yesterday",
    "okay, come here, we are almost there",
    "hello, can I record a message",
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


def tokenize(src: Path, phrases):
    return sherpa_onnx.text2token(
        phrases, tokens=str(src / "tokens.txt"), tokens_type="bpe", bpe_model=str(src / "bpe.model")
    )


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


def synth(voices, text, rng):
    out = []
    for name, tts in voices:
        for sid in range(min(tts.num_speakers, 3)):
            for speed in (0.9, 1.1):
                a = tts.generate(text, sid=sid, speed=speed)
                x = to16k(a.samples, a.sample_rate)
                x = x / (np.abs(x).max() + 1e-9) * 0.5
                out.append((f"{name}/{sid}/{speed} curat: {text}", x))
                rms = np.sqrt(np.mean(x**2))
                noise = pink(len(x) + 24000, rng)[: len(x)]
                noise *= rms / (np.sqrt(np.mean(noise**2)) + 1e-9) / (10 ** (10 / 20))  # SNR 10 dB
                out.append((f"{name}/{sid}/{speed} zgomot: {text}", x + noise))
    return out


def main():
    model = Path(sys.argv[1])
    raw_dir = Path(os.environ["KWS_SRC"])
    rng = np.random.default_rng(1)
    voices = [(Path(vd).name, tts_for(Path(vd))) for vd in sys.argv[2:]]
    neg = [c for t in NEG for c in synth(voices, t, rng)]
    cmd_lines = [l for l in (model / "keywords.txt").read_text().splitlines() if "@HEY_DASHCAM" not in l]
    print(f"{len(neg)} clipuri negative")
    for cand, spoken in CANDIDATES.items():
        pos = [c for t in POS_TEMPLATES for c in synth(voices, t.format(w=spoken), rng)]
        toks = " ".join(tokenize(raw_dir, [cand])[0])
        for score, th in ((1.0, 0.25), (2.0, 0.1), (3.0, 0.05)):
            kf = Path("/tmp/kw.txt")
            kf.write_text("\n".join([f"{toks} :{score} #{th} @HEY_DASHCAM"] + cmd_lines) + "\n")
            kws = sherpa_onnx.KeywordSpotter(
                tokens=str(model / "tokens.txt"),
                encoder=str(model / "encoder.onnx"),
                decoder=str(model / "decoder.onnx"),
                joiner=str(model / "joiner.onnx"),
                keywords_file=str(kf),
                num_threads=2,
            )
            hit = sum("HEY_DASHCAM" in spot(kws, x) for _, x in pos)
            fas = [d for d, x in neg if "HEY_DASHCAM" in spot(kws, x)]
            print(f"{cand!r} [{toks}] score {score} prag {th}: găsit {hit}/{len(pos)}, alarme false {len(fas)}/{len(neg)}")
            for d in fas[:3]:
                print(f"    alarmă falsă: {d}")


if __name__ == "__main__":
    main()
