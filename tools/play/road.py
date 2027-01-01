"""python3 tools/play/road.py drum.mp4: un drum desenat care vine spre cameră, pentru camera emulatorului (suita e2e `play`)."""
import math, random, subprocess, sys
from PIL import Image, ImageDraw

W, H, FPS, N, HOR = 1280, 960, 15, 300, 430
LOOP = 120.0  # metri până se repetă desenul; N cadre = un număr întreg de ture, deci bucla nu sare
V = LOOP * 2 / N


def px(x, z, y=0.0):
    f = 900 / z
    return W / 2 + x * f, HOR + (1.3 - y) * f


sky = Image.new('RGB', (W, H))
d = ImageDraw.Draw(sky)
for y in range(HOR): d.line([(0, y), (W, y)], fill=(110 + y * 100 // HOR, 160 + y * 65 // HOR, 215 + y * 25 // HOR))
d.rectangle([0, HOR, W, H], fill=(92, 122, 66))
d.polygon([(0, HOR)] + [(x, HOR - 45 - 30 * math.sin(x / 170) - 18 * math.sin(x / 67)) for x in range(0, W + 20, 20)] + [(W, HOR)], fill=(104, 128, 128))
d.polygon([px(-5.2, 1.5), px(-5.2, 400), px(5.2, 400), px(5.2, 1.5)], fill=(74, 76, 80))
for s in (-1, 1): d.polygon([px(s * 4.5, 1.5), px(s * 4.5, 400), px(s * 4.65, 400), px(s * 4.65, 1.5)], fill=(225, 225, 220))
random.seed(7)
trees = [(random.choice((-1, 1)) * random.uniform(8, 22), random.uniform(0, LOOP), random.uniform(4, 8)) for _ in range(26)]

p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', sys.argv[1]], stdin=subprocess.PIPE)
for n in range(N):
    im = sky.copy(); d = ImageDraw.Draw(im); at = n * V
    for k in range(24):
        z = k * 10 - at % 10 + 1.5
        if z > 1.5: d.polygon([px(-.08, z), px(-.08, z + 4), px(.08, z + 4), px(.08, z)], fill=(235, 235, 230))
    for x, z0, h in sorted(((x, (z - at) % LOOP + 2 + LOOP * r, h) for x, z, h in trees for r in (0, 1)), key=lambda t: -t[1]):
        (a, b), (c, e) = px(x - .15, z0), px(x + .15, z0, h * .4)
        d.rectangle([a, e, c, b], fill=(88, 66, 46))
        (a, b), (c, e) = px(x - h * .3, z0, h * .3), px(x + h * .3, z0, h)
        d.ellipse([a, e, c, b], fill=(48, 92 + int(h * 3), 48))
    # mașina din față, la distanță care variază încet
    z = 24 + 5 * math.sin(2 * math.pi * n / N)
    (a, b), (c, e) = px(1.0, z), px(2.9, z, 1.45)
    u = (c - a) / 19
    d.rounded_rectangle([a, e + 5 * u, c, b - u], u * 1.5, fill=(150, 36, 34)); d.polygon([(a + 2 * u, e + 5 * u), (a + 4 * u, e), (c - 4 * u, e), (c - 2 * u, e + 5 * u)], fill=(40, 48, 58))
    for s in (a + u, c - 4 * u): d.rectangle([s, e + 6 * u, s + 3 * u, e + 8 * u], fill=(235, 70, 50)); d.rectangle([s, b - 1.5 * u, s + 2.5 * u, b], fill=(25, 25, 25))
    p.stdin.write(im.tobytes())
p.stdin.close(); sys.exit(p.wait())
