"""Detectorul pe YOLOX (Apache 2.0) în locul lui YOLOv8n (AGPL): o singură clasă („semn”), TFLite float32.

Intrările și ieșirile sunt cele din train_detector.py, deci aplicația nu se schimbă:
intrare [1, S, S, 3] float32 0..1 (RGB, letterbox gri 114), ieșire [1, 5, N]: cx, cy, w, h (0..1) și scorul.

Rețeaua și funcția de cost vin din pachetul yolox 0.3.0 (PyPI), pus în PYTHONPATH; bucla de antrenare e
aici, fiindcă cea din pachet cere CUDA.

  python train_detector_yolox.py <folder yolo> <out> --weights yolox_nano.pth --hours 4.6
"""
import argparse
import copy
import math
import random
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageEnhance
from torch.utils.data import DataLoader, Dataset
from yolox.models import YOLOPAFPN, YOLOX, YOLOXHead

# adâncime, lățime, convoluții separabile (ca în exps/default din YOLOX)
SIZES = {'nano': (0.33, 0.25, True), 'tiny': (0.33, 0.375, False)}
MAX_BOXES = 60
GRAY = (114, 114, 114)


class Detector(torch.nn.Module):
    """YOLOX cu intrare RGB 0..1; greutățile originale vor BGR 0..255."""

    def __init__(self, size: str):
        super().__init__()
        depth, width, dw = SIZES[size]
        ch = [256, 512, 1024]
        self.net = YOLOX(
            YOLOPAFPN(depth, width, in_channels=ch, depthwise=dw),
            YOLOXHead(1, width, in_channels=ch, depthwise=dw),
        )
        for m in self.net.modules():
            if isinstance(m, torch.nn.BatchNorm2d):
                m.eps, m.momentum = 1e-3, 0.03
        self.net.head.initialize_biases(1e-2)
        self.net.head.decode_in_inference = False

    def forward(self, x, targets=None):
        return self.net(x[:, [2, 1, 0]] * 255.0, targets)

    def load_coco(self, path: Path):
        src = torch.load(path, map_location='cpu', weights_only=True)
        src = src.get('model', src)
        own = self.net.state_dict()
        ok = {k: v for k, v in src.items() if k in own and own[k].shape == v.shape}
        # doar ultimul strat al claselor (80 -> 1) are voie să lipsească
        missing = [k for k in own if k not in ok and 'cls_preds' not in k]
        if missing:
            raise SystemExit(f'greutățile nu se potrivesc cu modelul: {missing[:5]}')
        self.net.load_state_dict(ok, strict=False)
        print(f'greutăți COCO: {len(ok)}/{len(own)} straturi')


class Export(torch.nn.Module):
    """[1, S, S, 3] RGB 0..1 -> [1, 5, N], normalizat la S, cu grila ca tabel fix."""

    def __init__(self, det: Detector, s: int):
        super().__init__()
        self.det, self.s = det, s
        grid, stride = [], []
        for st in (8, 16, 32):
            n = s // st
            yy, xx = torch.meshgrid(torch.arange(n), torch.arange(n), indexing='ij')
            grid.append(torch.stack((xx, yy)).reshape(1, 2, -1).float())
            stride.append(torch.full((1, 1, n * n), float(st)))
        self.register_buffer('grid', torch.cat(grid, 2))
        self.register_buffer('stride', torch.cat(stride, 2) / s)

    def forward(self, x):
        o = self.det(x.permute(0, 3, 1, 2)).permute(0, 2, 1)
        xy = (o[:, :2] + self.grid) * self.stride
        wh = torch.exp(o[:, 2:4]) * self.stride
        return torch.cat([xy, wh, o[:, 4:5] * o[:, 5:6]], 1)


def read_labels(txt: Path):
    rows = [l.split() for l in txt.read_text().splitlines()] if txt.exists() else []
    return np.array([[float(v) for v in r[1:5]] for r in rows if len(r) >= 5], dtype=np.float32).reshape(-1, 4)


class Signs(Dataset):
    """Pozele de antrenare, cu mozaic / zoom / oglindire / culoare. Cutiile ies ca [0, cx, cy, w, h] în px."""

    def __init__(self, root: Path, size: int, mosaic: float, zoom=(0.5, 1.5)):
        self.files = sorted((root / 'images' / 'train').glob('*.jpg'))
        self.root, self.size, self.mosaic, self.zoom = root, size, mosaic, zoom

    def __len__(self):
        return len(self.files)

    def read(self, i: int, longest: float):
        """Poza la latura lungă dată și cutiile x1, y1, x2, y2 în pixelii ei."""
        p = self.files[i]
        im = Image.open(p)
        # JPEG citit direct mai mic: decodarea e partea scumpă pe pozele mari
        im.draft('RGB', (int(longest), int(longest)))
        im = im.convert('RGB')
        k = longest / max(im.size)
        w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
        im = im.resize((w, h), Image.BILINEAR)
        b = read_labels(self.root / 'labels' / 'train' / f'{p.stem}.txt')
        c, half = b[:, :2] * (w, h), b[:, 2:] * (w, h) / 2
        return im, np.concatenate([c - half, c + half], 1)

    def __getitem__(self, i: int):
        S, rnd = self.size, random.Random(torch.randint(0, 2**62, (1,)).item())
        canvas = Image.new('RGB', (S, S), GRAY)
        boxes = []
        # colțul din care pleacă fiecare poză: patru în jurul unui centru, sau una singură
        if rnd.random() < self.mosaic:
            cx, cy = (int(rnd.uniform(0.3, 0.7) * S) for _ in range(2))
            parts = [(i, 0, 0)] + [(rnd.randrange(len(self)), a, b) for a, b in ((1, 0), (0, 1), (1, 1))]
            for j, right, down in parts:
                im, b = self.read(j, S * rnd.uniform(*self.zoom))
                area = (cx if right else 0, cy if down else 0, S if right else cx, S if down else cy)
                # bucata din poză care intră în sfertul ei, aleasă la întâmplare
                x = area[0] - rnd.randint(0, max(0, im.width - (area[2] - area[0])))
                y = area[1] - rnd.randint(0, max(0, im.height - (area[3] - area[1])))
                boxes.append(self.paste(canvas, im, b, x, y, area))
        else:
            im, b = self.read(i, S * rnd.uniform(0.7, 1.4))
            x = rnd.randint(min(0, S - im.width), max(0, S - im.width))
            y = rnd.randint(min(0, S - im.height), max(0, S - im.height))
            boxes.append(self.paste(canvas, im, b, x, y, (0, 0, S, S)))
        b = np.concatenate(boxes)
        for enhance, lo, hi in ((ImageEnhance.Brightness, 0.6, 1.4), (ImageEnhance.Contrast, 0.7, 1.3), (ImageEnhance.Color, 0.4, 1.5)):
            canvas = enhance(canvas).enhance(rnd.uniform(lo, hi))
        x = np.array(canvas)
        if rnd.random() < 0.5:
            x = x[:, ::-1].copy()
            b = np.stack([S - b[:, 2], b[:, 1], S - b[:, 0], b[:, 3]], 1)
        out = np.zeros((MAX_BOXES, 5), dtype=np.float32)
        b = b[:MAX_BOXES]
        out[:len(b), 1:3], out[:len(b), 3:] = (b[:, :2] + b[:, 2:]) / 2, b[:, 2:] - b[:, :2]
        return torch.from_numpy(x).permute(2, 0, 1), torch.from_numpy(out)

    @staticmethod
    def paste(canvas, im, b, x, y, area):
        crop = im.crop((area[0] - x, area[1] - y, area[2] - x, area[3] - y))
        # în afara pozei crop dă negru; fundalul rămâne gri, ca la letterbox
        mask = Image.new('L', im.size, 255).crop((area[0] - x, area[1] - y, area[2] - x, area[3] - y))
        canvas.paste(crop, area[:2], mask)
        b = b + (x, y, x, y)
        c = np.stack([b[:, 0].clip(area[0], area[2]), b[:, 1].clip(area[1], area[3]),
                      b[:, 2].clip(area[0], area[2]), b[:, 3].clip(area[1], area[3])], 1)
        full = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
        left = (c[:, 2] - c[:, 0]) * (c[:, 3] - c[:, 1])
        # semn tăiat pe jumătate sau sub 4 px: nu mai e semn
        keep = (left > 0.5 * full) & (np.minimum(c[:, 2] - c[:, 0], c[:, 3] - c[:, 1]) >= 4)
        return c[keep].astype(np.float32)


def train(det: Detector, a) -> Detector:
    data = Signs(a.data, a.imgsz, a.mosaic, getattr(a, 'zoom', (0.5, 1.5)))
    loader = DataLoader(data, a.batch, shuffle=True, num_workers=a.workers, drop_last=True)
    decay, rest = [], []
    for name, p in det.named_parameters():
        (decay if p.ndim > 1 else rest).append(p)
    base = 0.01 * a.batch / 64
    opt = torch.optim.SGD([{'params': decay, 'weight_decay': 5e-4}, {'params': rest}], lr=base, momentum=0.9, nesterov=True)
    ema = copy.deepcopy(det).eval()
    start, step, epoch, done = time.time(), 0, 0, 0.0
    warmup = min(2 * len(loader), 500)
    print(f'{len(data)} poze, {len(loader)} pași pe epocă', flush=True)
    while done < 1:
        # ultima parte fără mozaic și cu L1 pe cutii, ca în YOLOX: pozele arată iar ca pe drum
        if done > 0.85:
            data.mosaic, det.net.head.use_l1 = 0.0, True
        det.train()
        total, seen, t0 = 0.0, 0, time.time()
        for x, y in loader:
            done = max(step / (a.epochs * len(loader)), (time.time() - start) / (a.hours * 3600))
            if done >= 1:
                break
            lr = base * min(1.0, (step + 1) / warmup) ** 2 * (0.05 + 0.95 * (1 + math.cos(math.pi * min(1, done / 0.95))) / 2)
            for g in opt.param_groups:
                g['lr'] = lr
            loss = det(x.float() / 255, y)['total_loss']
            if not torch.isfinite(loss):
                raise SystemExit(f'costul a devenit {loss.item()} la pasul {step}')
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(det.parameters(), 35.0)
            opt.step()
            step += 1
            d = 0.9998 * (1 - math.exp(-step / 2000))
            with torch.no_grad():
                own = det.state_dict()
                for k, v in ema.state_dict().items():
                    if v.dtype.is_floating_point:
                        v.mul_(d).add_(own[k], alpha=1 - d)
                    else:
                        v.copy_(own[k])
            total, seen = total + loss.item(), seen + 1
        epoch += 1
        if seen:
            print(f'epoca {epoch}: cost {total / seen:.3f}, {time.time() - t0:.0f} s, {min(done, 1):.0%} din antrenare', flush=True)
            torch.save(ema.state_dict(), a.out / getattr(a, 'weights_name', 'sign-detector.pt'))
    return ema


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('data', type=Path, help='folderul cu images/ și labels/ (prepare_gtsdb.py)')
    ap.add_argument('out', type=Path)
    ap.add_argument('--size', choices=SIZES, default='nano')
    ap.add_argument('--imgsz', type=int, default=640)
    ap.add_argument('--weights', type=Path, help='greutățile COCO din YOLOX (yolox_nano.pth / yolox_tiny.pth)')
    ap.add_argument('--epochs', type=int, default=100)
    ap.add_argument('--hours', type=float, default=4.6, help='limita de timp; se oprește la prima atinsă')
    ap.add_argument('--batch', type=int, default=16)
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--mosaic', type=float, default=0.5)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(1)

    det = Detector(a.size)
    if a.weights:
        det.load_coco(a.weights)
    best = train(det, a)

    import litert_torch

    best.net.head.use_l1 = False
    x = torch.rand(1, a.imgsz, a.imgsz, 3)
    model = Export(best, a.imgsz).eval()
    with torch.no_grad():
        want = model(x).numpy()
    lite = litert_torch.convert(model, (x,))
    lite.export(str(a.out / 'sign-detector.tflite'))
    off = float(np.abs(lite(x) - want).max())
    print(f'export: ieșire {want.shape}, diferență maximă față de torch {off:.5f}')
    if off > 0.01:
        raise SystemExit('exportul nu dă aceleași rezultate ca modelul antrenat')


if __name__ == '__main__':
    main()
