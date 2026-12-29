"""Piesele temei Avionics, tăiate din pozele proprietarului: python3 avionics_sprites.py landscape.jpg portret.jpg iesire/
Textele, acele și pictogramele se șterg de pe ele (aplicația le desenează vii). Cere opencv, numpy și Pillow."""
import sys
import cv2
import numpy as np

L, P = cv2.imread(sys.argv[1]), cv2.imread(sys.argv[2])
OUT = sys.argv[3]
rng = np.random.default_rng(7)


def crop(img, x0, y0, x1, y1):
    return img[y0:y1, x0:x1].copy()


def heal(img, mask, r=5):
    """șterge ce e sub mască și pune la loc granulația"""
    m = (mask > 0).astype(np.uint8) * 255
    out = cv2.inpaint(img, m, r, cv2.INPAINT_TELEA)
    soft = cv2.GaussianBlur(out, (0, 0), 5)
    grain = rng.normal(0, 2.2, img.shape[:2])[..., None]
    a = cv2.GaussianBlur(m, (0, 0), 1.5)[..., None] / 255
    return np.clip(out * (1 - a) + (soft + grain) * a, 0, 255).astype(np.uint8)


def ink(img, box, level, grow=4):
    """pixelii mai luminoși decât `level` dintr-un dreptunghi (scris, pictograme)"""
    m = np.zeros(img.shape[:2], np.uint8)
    x0, y0, x1, y1 = box
    m[y0:y1, x0:x1] = (img[y0:y1, x0:x1].max(axis=2) > level) * 255
    return cv2.dilate(m, np.ones((2 * grow + 1,) * 2, np.uint8))


def rounded(h, w, r, pad=0):
    k = 4
    m = np.zeros((h * k, w * k), np.uint8)
    a, b, c, d, r = pad * k, pad * k, (w - pad) * k - 1, (h - pad) * k - 1, r * k
    cv2.rectangle(m, (a + r, b), (c - r, d), 255, -1)
    cv2.rectangle(m, (a, b + r), (c, d - r), 255, -1)
    for x in (a + r, c - r):
        for y in (b + r, d - r):
            cv2.circle(m, (x, y), r, 255, -1)
    return cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA)


def save(name, img, alpha=None, width=None):
    if alpha is not None:
        img = np.dstack([img, alpha])
    if width and img.shape[1] > width:
        img = cv2.resize(img, (width, round(img.shape[0] * width / img.shape[1])), interpolation=cv2.INTER_AREA)
    if alpha is None:
        cv2.imwrite(f'{OUT}/{name}.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 86])
        return
    from PIL import Image
    rgba = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA))
    rgba.save(f'{OUT}/{name}.png', optimize=True)


# --- tastele
k = crop(P, 95, 178, 253, 336)
k = heal(k, ink(k, (26, 36, 134, 124), 95, 5))
A = rounded(158, 158, 20, 1)
save('key', k, A)
lit = k.astype(np.float32)
cap = rounded(158, 158, 14, 20)[..., None] / 255
g = lit.mean(axis=2, keepdims=True)
save('key-on', np.clip(lit * (1 - cap) + cap * g * np.array([0.72, 1.75, 0.5]), 0, 255).astype(np.uint8), A)
k = crop(P, 870, 178, 1028, 334)
save('key-pale', heal(k, ink(k, (34, 34, 126, 122), 118, 5)), rounded(156, 158, 16, 1))


# --- REC
def dome(img, cx, cy, r):
    """capul roșu fără scris: culoarea fiecărei raze, mediana pe cerc"""
    out = img.astype(np.float32)
    yy, xx = np.mgrid[:img.shape[0], :img.shape[1]]
    d = np.hypot(xx - cx, yy - cy)
    text = (img[..., 1] > 75) & (d < r * 0.86)
    text = cv2.dilate(text.astype(np.uint8) * 255, np.ones((11, 11), np.uint8))
    return heal(img, text * (d < r * 0.9), 7)


def rec(img, name, c, r, alpha):
    off = dome(img, *c, r)
    save(name, off, alpha)
    yy, xx = np.mgrid[:img.shape[0], :img.shape[1]]
    d = np.hypot(xx - c[0], yy - c[1])
    w = np.clip((r - d) / 4, 0, 1)[..., None]
    glow = np.clip(1.3 - 0.25 * (d / r) ** 2, 1, 1.3)[..., None]
    on = off * (1 - w) + w * np.clip(off * glow + np.array([8, 10, 26]), 0, 255)
    save(name + '-on', on.astype(np.uint8), alpha)


q = crop(P, 551, 82, 811, 381)
a = np.zeros(q.shape[:2], np.uint8)
a[52:, :] = rounded(q.shape[0] - 52, q.shape[1], 16, 1)
a[2:66, 16:243] = np.maximum(a[2:66, 16:243], rounded(64, 227, 6))
rec(q, 'rec-hinge', (131, 176), 85, a)
q = crop(L, 2287, 587, 2513, 817)
rec(q, 'rec', (113, 113), 75, rounded(q.shape[0], q.shape[1], 14, 1))
q = crop(P, 560, 407, 1042, 480)
a = np.zeros(q.shape[:2], np.uint8)
cv2.fillPoly(a, [np.array([(2, 0), (478, 0), (440, 70), (44, 70)])], 255, cv2.LINE_AA)
save('bracket', q, a)

# --- comutatoarele: cu manetă (landscape) și cu led (portret)
for name, x in (('toggle-up', 1548), ('toggle-down', 1663)):
    q = crop(L, x, 1355, x + 96, 1561)
    y0 = 128 if name.endswith('down') else 122
    save(name, heal(q, ink(q, (10, y0, 86, 184), 118, 4), 6), rounded(206, 96, 9, 1))
for name, x in (('switch-off', 183), ('switch-on', 314)):
    q = crop(P, x, 2329, x + 112, 2490)
    save(name, heal(q, ink(q, (16, 72, 96, 134), 120, 5), 6), rounded(161, 112, 10, 1))


# --- șuruburile
def disc(n, r):
    m = np.zeros((n * 4, n * 4), np.uint8)
    cv2.circle(m, (n * 2, n * 2), int(r * 4), 255, -1)
    return cv2.resize(m, (n, n), interpolation=cv2.INTER_AREA)


for name, (im, x, y, r) in {'screw-a': (P, 37, 177, 18), 'screw-b': (P, 1035, 363, 16), 'screw-c': (L, 2302, 345, 13), 'screw-d': (L, 2498, 345, 13)}.items():
    q = crop(im, x - 20, y - 20, x + 20, y + 20)
    save(name, q, disc(40, r))


# --- tabla: petice din poze, cusute pe drumul cel mai ascuns (image quilting)
def flat(img):
    f = img.astype(np.float32)
    low = cv2.GaussianBlur(f, (0, 0), 45)
    return f - low * 0.75 + np.array([80, 93, 88]) * 0.75


src = [flat(crop(im, *b)) for im, b in [
    (P, (810, 0, 1010, 175)), (P, (1075, 340, 1540, 385)), (P, (0, 200, 90, 345)), (P, (255, 175, 332, 390)), (P, (812, 180, 868, 385)),
    (P, (545, 4, 800, 80)), (P, (1185, 150, 1340, 176)), (L, (2280, 60, 2500, 122)), (L, (2278, 235, 2520, 310)), (L, (2280, 1450, 2510, 1530)),
    (L, (0, 1390, 170, 1590)), (L, (2275, 1130, 2320, 1240)), (L, (60, 70, 160, 170)), (L, (1890, 80, 1990, 175)), (P, (0, 2060, 60, 2230)), (L, (2280, 1330, 2325, 1450)),
]]
N, O = 44, 14


def patch():
    while True:
        s = src[rng.choice(len(src), p=AREA)]
        h, w = s.shape[:2]
        if h >= N and w >= N:
            y, x = rng.integers(0, h - N + 1), rng.integers(0, w - N + 1)
            q = s[y:y + N, x:x + N]
            q = q[:, ::-1] if rng.random() < 0.5 else q
            return q


AREA = np.array([s.shape[0] * s.shape[1] if min(s.shape[:2]) >= N else 0 for s in src], float)
AREA /= AREA.sum()


def seam(e):
    """drumul de cost minim, de sus în jos; adevărat = rămâne vechiul"""
    c = e.copy()
    for y in range(1, len(c)):
        left = np.r_[np.inf, c[y - 1, :-1]]
        right = np.r_[c[y - 1, 1:], np.inf]
        c[y] += np.minimum(np.minimum(left, c[y - 1]), right)
    keep = np.zeros(e.shape, bool)
    x = int(np.argmin(c[-1]))
    for y in range(len(c) - 1, -1, -1):
        keep[y, :x] = True
        if y:
            lo = max(0, x - 1)
            x = lo + int(np.argmin(c[y - 1, lo:x + 2]))
    return keep


W, H = 1500, 640
S = N - O
sheet = np.zeros((H + N, W + N, 3), np.float32)
for y in range(0, H, S):
    for x in range(0, W, S):
        spot = sheet[y:y + N, x:x + N]
        best = None
        for _ in range(60):
            q = patch()
            e = 0
            if x:
                e += ((q[:, :O] - spot[:, :O]) ** 2).mean()
            if y:
                e += ((q[:O] - spot[:O]) ** 2).mean()
            if best is None or e < best[0]:
                best = (e, q)
        q = best[1]
        old = np.zeros((N, N), bool)
        if x:
            old[:, :O] |= seam(((q[:, :O] - spot[:, :O]) ** 2).sum(2))
        if y:
            old[:O] |= seam(((q[:O] - spot[:O]) ** 2).sum(2).T).T
        m = cv2.GaussianBlur(old.astype(np.float32), (0, 0), 1)[..., None]
        sheet[y:y + N, x:x + N] = spot * m + q * (1 - m)
sheet = sheet[:H, :W]
# pete mari de rugină și umbre, ca pe tabla din poză
low = cv2.resize(rng.normal(0, 1, (6, 14)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)[..., None]
sheet = sheet * (1 + low * 0.045)
rust = np.clip(cv2.resize(rng.normal(-0.7, 1, (9, 22)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC) + cv2.resize(rng.normal(0, 0.45, (60, 60)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC), 0, 1.4)[..., None]
sheet = sheet * (1 - 0.2 * rust) + np.array([38, 66, 92]) * 0.2 * rust
save('metal', np.clip(sheet, 0, 255).astype(np.uint8))


# --- carcasa cadranelor: fețele și becurile goale
def housing(name, img, dials, r, poly, width):
    out = img.copy()
    yy, xx = np.mgrid[:img.shape[0], :img.shape[1]]
    for cx, cy in dials:
        d = np.hypot(xx - cx, yy - cy)
        w = np.clip((r - d) / 2, 0, 1)[..., None]
        base = 38 - 11 * np.clip(d / r, 0, 1) ** 2 - (yy - cy) / r * 3
        face = base[..., None] * np.array([0.93, 1.0, 1.0]) + cv2.GaussianBlur(rng.normal(0, 5, img.shape[:2]), (0, 0), 1)[..., None]
        rim = np.clip((d - r * 0.93) / (r * 0.07), 0, 1)[..., None]
        out = out * (1 - w) + w * face * (1 - 0.45 * rim)
    a = np.zeros((img.shape[0] * 2, img.shape[1] * 2), np.uint8)
    cv2.fillPoly(a, [np.array(poly) * 2], 255, cv2.LINE_AA)
    a = cv2.GaussianBlur(cv2.resize(a, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA), (0, 0), 0.8)
    save(name, np.clip(out, 0, 255).astype(np.uint8), a, width)


def corner(cx, cy, rx, ry, a0, a1):
    return [(round(cx + rx * np.cos(np.radians(t))), round(cy + ry * np.sin(np.radians(t)))) for t in np.linspace(a0, a1, 14)]


q = crop(P, 60, 1790, 1540, 2290)
housing('housing-p', q, [(304, 267), (740, 267), (1176, 267)], 188, [*corner(98, 110, 92, 105, 180, 270), *corner(1380, 110, 94, 105, 270, 360), (1432, 414), (1418, 414), (1414, 475), (1390, 496), (90, 496), (66, 475), (62, 414), (48, 414)], 1200)
q = crop(L, 174, 1146, 1522, 1600)
housing('housing-l', q, [(287, 246), (671, 246), (1054, 246)], 166, [*corner(100, 132, 97, 127, 180, 270), *corner(1230, 132, 114, 127, 270, 360), (1306, 454), (42, 454)], 1200)

# --- piesele de pe cadrane
q = crop(P, 340, 2030, 420, 2085)
a = np.zeros(q.shape[:2], np.uint8)
cv2.circle(a, (25, 27), 18, 255, -1, cv2.LINE_AA)
cv2.line(a, (25, 25), (62, 18), 255, 16, cv2.LINE_AA)
cv2.circle(a, (62, 18), 11, 255, -1, cv2.LINE_AA)
save('hub', q, a)
q = crop(P, 310, 2134, 422, 2188)
v = q.max(axis=2).astype(np.float32)
save('jet', q, np.clip((v - 58) * 5, 0, 255).astype(np.uint8))

# --- plăcuțele stărilor: două capete și un mijloc care se întinde
def pill(name, q, r, cap):
    a = rounded(q.shape[0], q.shape[1], r, 1)
    w = q.shape[1]
    for part, (x0, x1) in {'l': (0, cap), 'm': (cap, w - cap), 'r': (w - cap, w)}.items():
        save(f'{name}-{part}', q[:, x0:x1], a[:, x0:x1])


q = crop(P, 34, 14, 358, 124)
m = np.zeros(q.shape[:2], np.uint8)
m[30:82, 24:300] = 255
pill('pill-rec', heal(q, m, 9), 12, 44)
q = crop(P, 376, 14, 496, 124)
pill('pill-plate', heal(q, ink(q, (26, 32, 94, 80), 125, 5)), 14, 34)
q = crop(P, 1156, 14, 1272, 124)
pill('pill-key', heal(q, ink(q, (28, 24, 88, 86), 95, 5)), 16, 34)
