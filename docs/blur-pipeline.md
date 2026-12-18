# Fast on-device anonymisation (plates + faces)

Status: 🚧 **proposal**. Current behaviour is in [overlay-export.md](overlay-export.md#plate-blur-). This page is the target architecture: GPU-resident pipeline, detect-and-track, two modes (`live-fast`, `export-strict`), faces added.

## 1. What exists today (found in code)

| Platform | Detection | Frames for detection | Blur | Output | Problems |
|---|---|---|---|---|---|
| Android 10+ | YOLOv8n plates, INT8 (`plates-model-v2`, 960 wide; v1 square + tiles every 2nd frame), **every frame** | `VideoFrames.kt`: MediaCodec → YUV `Image` → **CPU conversion to RGB** at 960/1280 | GPU mosaic in a Media3 `GlEffect` (`PlateBlurEffect.kt`, 10×3 cells per box, max 24 boxes) | ≤ 1080p, ~16 Mbps | CPU YUV→RGB + inference on every frame is the bottleneck; analysis and encode run in parallel but encode waits for boxes |
| Android 7–9 | ML Kit OCR on `MediaMetadataRetriever` frames (every 250 ms+) | `getFrameAtTime` → Bitmap (slow, full-res CPU) | Media3 `BitmapOverlay` with pre-pixelated patches | | OCR misses plates it can't read (by design), pixelates overlay text |
| iPhone | **Vision text recognition** (`VNRecognizeTextRequest`, `.accurate`), every 0.25 s; no plate detector model | `AVAssetImageGenerator` → `CGImage` | `CIPixellate` per box | `AVAssetExportSession` | text OCR ≠ plate detector: angled / dirty / small plates are missed; `.accurate` is slow |
| Live page, Telegram clips | **no blur** | | | | outbound video with readable plates and faces, see [privacy-security.md](privacy-security.md) |
| Faces | **not detected anywhere** | | | | |

Training data: plates from `keremberke/license-plate-object-detection` (CC BY 4.0, mostly non-EU plates). Domain gap for EU/RO plates is likely; not measured.

## 2. Target: two modes

| | `live-fast` | `export-strict` |
|---|---|---|
| Used for | Live page stream, Telegram clips (Parking alert 15 s, accident), optional live preview of what export will look like | **Send → Blur**, evidence packs shared publicly, Drive public links |
| Latency budget | ≤ 1 frame of added delay at 15–30 fps | none (offline); target ≤ 1.5× clip duration on Fold 8 |
| Detector rate | 5–10 Hz at 320–640 px | every frame or every 2nd, 640–960 px + tiles; **two passes** (forward + backward) |
| Tracker | causal (Kalman + IoU, optical flow in between) | non-causal: forward + backward tracks merged, gaps filled both ways |
| Padding | 25 % + velocity × latency | 15 % (tracks are accurate) |
| Blur | mosaic or Dual-Kawase, single pass | strong mosaic (≤ 6×2 cells per plate) or solid fill + noise |
| Miss policy | accept rare misses (stream is ephemeral, still not stored by us) | **review step**: low-confidence segments listed before saving |
| Note 8 (Android 9) | **off** (fallback: lower Live resolution, see §7) | runs, slower |

The local loop recording is never blurred: it's the evidence. Blur applies only to what leaves the phone or is exported.

## 3. Zero-copy GPU pipeline

Goal: the full-resolution frame never leaves the GPU. The CPU only touches a small detection image (≤ 640×360, ~0.7 MB RGBA) and box coordinates.

### Android (export)

```
MediaExtractor → MediaCodec decoder ──Surface──▶ SurfaceTexture (GL_TEXTURE_EXTERNAL_OES)
                                                  │
                          ┌───────────────────────┴──────────────────────┐
                          ▼                                              ▼
              downscale pass (FBO 640×360)                     blur pass (shader, boxes as uniforms)
                          │                                              │
     glReadPixels / PBO async (0.9 MB) or                       encoder input Surface (EGL)
     ImageReader(HardwareBuffer, GPU_SAMPLED|CPU_READ)                   │
                          │                                     MediaCodec encoder → MediaMuxer
                          ▼
             detector (LiteRT, GPU delegate / NNAPI / CPU XNNPACK)
                          ▼
                    tracker (CPU, µs)
```

- Media3 Transformer already does decoder → GL → encoder. Keep it and add the **downscale-and-read** as a second `GlEffect` (or a `GlShaderProgram` that renders to a small FBO and reads back with a PBO, 1–2 frames behind). This replaces `VideoFrames.kt`'s CPU YUV→RGB at 1280.
- Because the detection image is 1–2 frames behind the encoder, **export runs two passes**: pass 1 = decode + downscale + detect + track (no encode), pass 2 = decode + blur + encode with final tracks. Decoding twice on hardware is cheaper than CPU conversion once. Pass 1 at 640 px on Fold 8: *hypothesis* ≥ 120 fps decode-bound.
- LiteRT input from `AHardwareBuffer` without a CPU copy is possible with the newer LiteRT APIs (`CompiledModel` / `TensorBuffer` from AHB); verify in the LiteRT version we pin before relying on it. Fallback: PBO read of the 640 px image is cheap enough (~1 ms).
- HDR (HLG/HDR10 4K originals): tone-map in the same GL chain (today `ShareFormat.kt` already outputs SDR).
- Vulkan: not worth it now. GLES 3.x covers Fold 8 and Note 8, Media3 is GL-based, and Vulkan drivers on Android 9 Mali devices are unreliable.

### Android (live)

- Live MJPEG frames come from preview captures (`PreviewSampler.kt`). For `live-fast`: take the CameraX preview `SurfaceTexture` → small FBO for detection at 5–10 Hz + blur shader → JPEG encode of the output frame (on GPU via `HardwareBuffer` → `Bitmap.wrapHardwareBuffer` → compress, or a MediaCodec JPEG/H.264 encoder later).
- Telegram clips (15 s / 30 s, 720p, `ShareFormat.kt`): use the **export pipeline** with `live-fast` parameters (single pass, 720p). 15 s at 720p is small enough.

### iPhone

```
AVAssetReader (kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, IOSurface-backed CVPixelBuffer)
   ├─▶ vImage / CIContext(Metal) downscale → 640×360 CVPixelBuffer → Vision VNCoreMLRequest (Core ML, ANE)
   └─▶ CVMetalTextureCache → Metal compute kernel (mosaic / Kawase, boxes in a buffer)
          → AVAssetWriterInputPixelBufferAdaptor (pixel buffer pool) → AVAssetWriter (HEVC/H.264)
```

- Replaces `AVAssetImageGenerator` + `CGImage` (CPU copies) and `AVAssetExportSession` (no per-frame control).
- Detector: the same YOLO model converted to Core ML (`.mlpackage`, INT8 / palettised weights). Vision handles letterbox via `imageCropAndScaleOption = .scaleFit`.
- `VNRecognizeTextRequest` stays only for the optional OCR in clip details, not for blur.

## 4. Detect-and-track

### Detector

- One model, 2 classes: `plate`, `face`. YOLOv8n / YOLO11n-class size (~3 M params), input 640 (live) / 960 (export), INT8 (LiteRT) / FP16 or INT8 (Core ML).
- Data: current plate set + EU plates (need a licensed EU/RO set; own Fold 8 clips labelled in the dev build are the best source) + faces at dashcam scale (pedestrians 20–80 px). Check dataset licences for commercial use before training: the app is proprietary and aimed at the stores.
- Small objects: export uses tiles only in the regions where plates appear (lower 2/3 of the frame), not the sky.

### Tracker (both modes)

- State per track: box centre, size, velocity (constant-velocity Kalman on `[cx, cy, w, h, vx, vy, vw, vh]`).
- Association: IoU + centre distance, Hungarian or greedy; two-stage (ByteTrack style): high-score detections first, then low-score (≥ 0.1) ones to keep tracks alive. Today's `PlateTracker.kt` already does gap filling with 8-frame back-extension; keep its tests as a base.
- Between detector frames (`live-fast`): pyramidal Lucas-Kanade optical flow on 8–16 corners inside each box on the downscaled grey image; median shift moves the box. Falls back to Kalman prediction when flow is unreliable (few inliers, large forward-backward error).
- Track lifetime: start after 1 detection ≥ 0.35 or 2 ≥ 0.15; keep **0.7 s** without detection in `live-fast` (better a blurred empty patch than an exposed plate), 0.4 s in `export-strict` where the backward pass covers the start.

### Safety padding

`pad = base + |v_box| · latency`, with `base` 25 % of box size (`live-fast`) or 15 % (`export-strict`), `v_box` in px/frame, `latency` = frames since the last detection. Minimum box size for blur: 12 px tall (smaller is unreadable anyway, but blur costs nothing).

## 5. Blur choice

| Method | Cost (per box, GPU) | Strength | Use |
|---|---|---|---|
| Block mosaic (1 pass, N taps per cell) | lowest | moderate: coarse mosaics of known alphabets can be partly reversed by ML when cells are small | `live-fast` (≥ 8 px cells), today's 10×3 grid |
| Dual-Kawase (2–3 down + up passes on the box region) | low, independent of radius | smooth, looks better on faces | `live-fast` faces |
| Strong mosaic ≤ 6×2 cells per plate + per-cell random luminance jitter | low | strong | `export-strict` plates |
| Solid fill (average colour) + noise | lowest | strongest | `export-strict` option "maximum privacy", and fallback when a track is uncertain |

Today's Android mosaic uses 10 columns × 3 rows per plate box. That's about one cell per character, which is weak against de-pixelation attacks on a 36-symbol alphabet. `export-strict` should use ≤ 6×2 cells plus jitter.

## 6. Runtimes

| Runtime | Android | iPhone | Notes |
|---|---|---|---|
| LiteRT (TFLite) | ✅ today (`react-native-fast-tflite` for signs, native for plates) | possible | GPU delegate on Adreno/Mali; NNAPI is deprecated from Android 15, don't build on it |
| Core ML | — | **preferred** | ANE, best perf/W on iPhone |
| ExecuTorch | possible | possible | one model format for both; adds a dependency; consider only if LiteRT/Core ML conversion becomes a pain |

Keep one training source (PyTorch / Ultralytics) and export to `.tflite` (INT8, representative dataset from our own clips) and `.mlpackage`. Version both under one release tag (`anon-model-v1`).

## 7. Old devices (Note 8, Android 9)

- `live-fast`: off. Instead, the Live page offers 360p and the text "plates not blurred on this phone".
- `export-strict`: LiteRT CPU (XNNPACK, 4 threads) at 640 px, detector every 2nd frame, two passes. Expect *hypothesis* 3–5× clip duration. Show an ETA from the first 5 s of pass 1.
- Android 7: OCR fallback (exists), clearly labelled "basic".

## 8. Verification at export (`export-strict`)

1. After pass 1, compute per-second coverage: seconds with a track whose max confidence < 0.4, or with a detector-vs-tracker disagreement.
2. Show those seconds as red marks on a scrub bar. User can add a manual box (tap + drag) that is tracked like a detection.
3. Write `anonymisation.json` next to the export: model version, mode, thresholds, number of tracks, flagged seconds, manual boxes. Not a guarantee, a record of what was done.

## 9. Implementation steps

1. Android: split `VideoPlateBlur` into pass 1 (GL downscale + detect + track) and pass 2 (Media3 encode with `PlateBlurEffect`); drop `VideoFrames` CPU RGB on the main path. Keep it as fallback. 🚧
2. Two-class model (`plate`, `face`), INT8, benchmark vs current v2 on our clips. 🚧
3. iOS: `AVAssetReader` → Metal → `AVAssetWriter` pipeline + Core ML detector; remove text-OCR blur. 🚧
4. `export-strict` mosaic + review bar + `anonymisation.json`. 🚧
5. `live-fast` on Live frames and Telegram clips (Android first). 🚧

Benchmarks for each step: [testing-benchmark.md](testing-benchmark.md#4-blur).
