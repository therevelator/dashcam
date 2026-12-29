"""Unelte pentru testele pe emulator: atingeri după text, GPS și senzori simulați, poze, jurnal."""
import io, json, os, re, signal, subprocess, threading, time, math, traceback
import uiautomator2 as u2
from PIL import Image

PKG = 'com.dashcam.app'
FILES = f'/data/data/{PKG}/files'


def adb(*a, timeout=60, binary=False):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=timeout)
    return r.stdout if binary else (r.stdout + r.stderr).decode('utf-8', 'replace')


def sh(cmd, timeout=60):
    for i in range(3):
        try:
            return adb('shell', cmd, timeout=timeout)
        except subprocess.TimeoutExpired:
            print('adb nu răspunde, întreb din nou:', cmd[:80], flush=True)
    return ''


class OldDevice:
    """Android 7: uiautomator2 se blochează la conectare, deci citim ecranul cu unealta din telefon"""
    def dump_hierarchy(self, *a, **k):
        for _ in range(3):
            sh('uiautomator dump /data/local/tmp/u.xml')
            x = sh('cat /data/local/tmp/u.xml; rm -f /data/local/tmp/u.xml')
            if x.startswith('<?xml'):
                return x
        return '<hierarchy/>'

    def window_size(self):
        w, h = map(int, re.search(r'cur=(\d+)x(\d+)', sh('dumpsys window displays')).groups())
        return w, h


class App:
    def __init__(self, apk, out):
        self.out = out
        os.makedirs(out, exist_ok=True)
        self.n = 0
        self.log = open(f'{out}/steps.txt', 'w')
        self.fail = []
        adb('root'); time.sleep(3); adb('wait-for-device')
        print(adb('install', '-r', apk, timeout=300), flush=True)
        # ferestrele sistemului (mod ecran complet, „nu răspunde”) acoperă aplicația
        sh('settings put system screen_off_timeout 1800000; settings put secure immersive_mode_confirmations confirmed; settings put global hide_error_dialogs 1; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put secure location_mode 3')
        # după pornire, Android-ul din emulator descarcă și indexează minute în șir și poate cădea sub test
        for pkg in ('com.google.android.googlequicksearchbox', 'com.google.android.apps.youtube.music', 'com.google.android.dialer', 'com.android.vending'):
            sh(f'pm disable-user --user 0 {pkg}')
        for _ in range(24):
            if float(sh('cat /proc/loadavg').split()[0]) < 3: break
            time.sleep(5)
        print('încărcare la pornire', sh('cat /proc/loadavg'))
        sh('logcat -G 16M; logcat -c')
        # legătura adb poate cădea la rotirea ecranului: jurnalul se reia, altfel nu se vede ce a urmat
        self.lc = subprocess.Popen(['sh', '-c', 'exec 2>&1; adb logcat -v time; while sleep 2; do echo "--- jurnal reluat"; adb wait-for-device; adb logcat -v time -T 200; done'], stdout=open(f'{out}/logcat.txt', 'wb'), start_new_session=True)
        if int(sh('getprop ro.build.version.sdk')) < 26:
            self.d = OldDevice()
        else:
            self.d = u2.connect()
            self.d.jsonrpc.setConfigurator({'waitForIdleTimeout': 0, 'waitForSelectorTimeout': 0})
        self.gps = Gps()

    # ---- jurnal ----
    def say(self, *a):
        t = time.strftime('%H:%M:%S ') + ' '.join(str(x) for x in a)
        print(t, flush=True)
        self.log.write(t + '\n'); self.log.flush()

    def check(self, ok, what):
        self.say('OK  ' if ok else 'FAIL', what)
        if not ok:
            self.fail.append(what)
            self.shot('FAIL-' + re.sub(r'\W+', '-', what)[:40])
        return ok

    def shot(self, name):
        self.n += 1
        png = adb('exec-out', 'screencap', '-p', binary=True)
        try:
            im = Image.open(io.BytesIO(png)).convert('RGB')
            im.resize((im.width // 2, im.height // 2)).save(f'{self.out}/{self.n:03d}-{name}.jpg', quality=82)
        except Exception as e:
            self.say('poza nu a ieșit', name, e)

    def two_fingers(self, y1, y2, steps=14):
        """două degete alăturate, trase drept pe verticală (fracțiuni din ecranul în portret); `input` știe doar unul"""
        if not hasattr(self, 'touch'):
            # emulatorul are câte un ecran tactil pentru fiecare afișaj; primul e al nostru
            found = re.findall(r'add device \d+: (\S+)\s+name:\s+"([^"]*touch[^"]*)"', re.sub(r'[ \t]+', ' ', sh('getevent -p').replace('\r', '')))
            self.touch = min(found, key=lambda x: (len(x[1]), x[1]))[0]
            top = [int(x) for x in re.findall(r'(?:0035|0036)\s*: value \d+, min \d+, max (\d+)', sh(f'getevent -p {self.touch}'))]
            self.range = top[0], top[1]
            self.say('ecran tactil', self.touch, self.range, found[:3])
        w, h = self.range
        ev = lambda *e: f'sendevent {self.touch} ' + ' '.join(map(str, e))
        xs, out = (int(w * 0.35), int(w * 0.62)), []
        for k in range(steps + 1):
            y = int(h * (y1 + (y2 - y1) * k / steps))
            for slot, x in enumerate(xs):
                out.append(ev(3, 47, slot))
                if k == 0: out += [ev(3, 57, 100 + slot), ev(3, 48, 5), ev(3, 58, 100)]
                out += [ev(3, 53, x), ev(3, 54, y)]
            if k == 0: out.append(ev(1, 330, 1))
            out.append(ev(0, 0, 0))
        for slot in (0, 1): out += [ev(3, 47, slot), ev(3, 57, -1)]
        out += [ev(1, 330, 0), ev(0, 0, 0)]
        print(sh('; '.join(out)), flush=True)

    def film(self, name, s=8):
        """filmează ecranul: o poză nu arată dacă harta curge sau sare"""
        self.n += 1
        sh(f'screenrecord --time-limit {s} --size 360x760 /data/local/tmp/f.mp4', timeout=s + 30)
        adb('pull', '/data/local/tmp/f.mp4', f'{self.out}/{self.n:03d}-{name}.mp4')

    # ---- ecran ----
    def nodes(self):
        for _ in range(3):
            try:
                x = self.d.dump_hierarchy(compressed=False)
                break
            except Exception as e:
                err = e; time.sleep(1)
        else:
            self.say('dump', err); return []
        out = []
        for m in re.finditer(r'<node [^>]*>', x):
            a = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(0)))
            if a.get('package', PKG).startswith('com.android.systemui'):
                continue
            b = [int(v) for v in re.findall(r'-?\d+', a.get('bounds', ''))]
            if len(b) != 4:
                continue
            esc = lambda s: s.replace('&amp;', '&').replace('&quot;', '"').replace('&#10;', '\n').replace('&lt;', '<').replace('&gt;', '>')
            out.append({'text': esc(a.get('text', '')), 'desc': esc(a.get('content-desc', '')), 'b': b, 'click': a.get('clickable') == 'true', 'pkg': a.get('package'), 'cls': a.get('class')})
        return out

    def texts(self):
        return [n['text'] or n['desc'] for n in self.nodes() if n['text'] or n['desc']]

    def find(self, pat, nodes=None):
        r = re.compile(pat)
        w, h = self.d.window_size()
        hit = [n for n in (nodes or self.nodes()) if r.search(n['text']) or r.search(n['desc'])]
        hit = [n for n in hit if n['b'][2] > n['b'][0] and n['b'][3] > n['b'][1] and 0 <= (n['b'][0] + n['b'][2]) / 2 <= w and 0 <= (n['b'][1] + n['b'][3]) / 2 <= h]
        return hit[-1] if hit else None

    def wait(self, pat, sec=10):
        end = time.time() + sec
        while True:
            all = self.nodes()
            n = self.find(pat, all)
            if not n:
                # dialogurile altora: „X isn't responding”, precizia locației Google
                for t in ('Close app', 'NO THANKS', 'No, thanks', 'Got it', 'GOT IT'):
                    b = self.find(f'^{t}$', all)
                    if b:
                        self.say('închid dialogul sistemului', t)
                        sh(f"input tap {(b['b'][0] + b['b'][2]) // 2} {(b['b'][1] + b['b'][3]) // 2}")
            if n or time.time() > end:
                return n
            time.sleep(0.4)

    def tap(self, pat, sec=8, must=True):
        n = self.wait(pat, sec)
        if not n:
            if must:
                self.check(False, f'nu găsesc „{pat}”')
                self.say('  pe ecran:', self.texts()[:60])
            return False
        x, y = (n['b'][0] + n['b'][2]) // 2, (n['b'][1] + n['b'][3]) // 2
        # 90 ms, ca un deget: „input tap” ridică după 5 ms
        sh(f'input swipe {x} {y} {x} {y} 90')
        time.sleep(0.8)
        return True

    def scroll_to(self, pat, n=12):
        """derulează până apare; întoarce nodul"""
        w, h = self.d.window_size()
        for _ in range(n):
            f = self.find(pat)
            if f and f['b'][3] < h * .88:  # mai jos e bara de navigare
                return f
            sh(f'input swipe {w//2} {int(h*.75)} {w//2} {int(h*.4)} 700'); time.sleep(0.6)  # lent: fără inerție care sare peste rânduri
        return None

    def back(self):
        sh('input keyevent 4'); time.sleep(0.9)

    def land(self, on=True):
        # telefonul întors pe o parte: aplicația urmează senzorul, în afară de un traseu Offroad cu telefonul în suport
        o = self.settings().get('offroad', {})
        held = o.get('held') if o.get('enabled') and o.get('phoneIn') == 'mount' else None
        adb('emu', 'sensor', 'set', 'acceleration', '9.81:0:0' if on else '0:9.81:0')
        if held:
            time.sleep(5)
            w, h = self.d.window_size()
            return self.check((w > h) == held.startswith('LANDSCAPE'), f'pe traseu ecranul rămâne {held}')
        end = time.time() + 8
        while time.time() < end:
            w, h = self.d.window_size()
            if (w > h) == on:
                break
            time.sleep(0.4)
        time.sleep(1.2)
        w, h = self.d.window_size()
        self.check((w > h) == on, f'rotire în {"landscape" if on else "portret"}')

    def stop_rec(self, must=True):
        """Oprește, apoi confirmarea (altfel mai filmează 5 s, cât se poate anula)"""
        if self.tap('^Oprește$', must=must):
            self.tap('^Oprește acum$', 4, must=must)

    # ---- aplicație ----
    def start(self):
        sh(f'am start -W -n {PKG}/.MainActivity')

    def stop(self):
        sh(f'am force-stop {PKG}')

    def pid(self):
        return sh(f'pidof {PKG}').strip()

    def alive(self, where):
        return self.check(bool(self.pid()), f'aplicația e pornită ({where})')

    def settings(self):
        x = sh(f'cat {FILES}/settings.json')
        if 'denied' in x:
            # adb repornit își pierde drepturile, iar testele de după ar pica toate fără vina aplicației
            self.say('adb a repornit fără drepturi, le cer din nou', sh('uptime').strip()); adb('root'); time.sleep(3); adb('wait-for-device'); x = sh(f'cat {FILES}/settings.json')
        try:
            return json.loads(x)
        except Exception:
            self.say('setările nu se pot citi:', x[:200])
            return {}

    def put(self, fn):
        """schimbă settings.json cu aplicația oprită, apoi o pornește, cu camera pornită"""
        self.stop(); time.sleep(0.5)
        s = self.settings(); s.setdefault('cameraOff', {})['off'] = False
        # pornirea singură la plecare are suita ei (auto); în rest pornește doar ce apasă testul
        s['autoRecord'] = {'start': False, 'resume': False}; fn(s)
        open('/tmp/s.json', 'w').write(json.dumps(s))
        own = sh(f'stat -c %U:%G {FILES}').strip()
        for f in ('settings.json', 'settings.bak.json'):
            adb('push', '/tmp/s.json', f'{FILES}/{f}')
            sh(f'chown {own} {FILES}/{f}; chmod 600 {FILES}/{f}; restorecon {FILES}/{f}')
        self.start()

    def ls(self, d):
        r = []
        for l in sh(f'ls -l {FILES}/{d}').splitlines():
            p = l.split()
            if len(p) >= 8 and p[0].startswith('-'):
                r.append((p[-1], int(p[4])))
        return r

    def clips(self, d='loop'):
        return [x for x in self.ls(d) if x[0].endswith('.mp4')]

    def shock(self, g=3.5, ms=250, axis=2, base=(0, 9.81, 0)):
        """lovitură pe o axă a telefonului (z = față / spate când stă drept)"""
        v = list(base); v[axis] += g * 9.81
        adb('emu', 'sensor', 'set', 'acceleration', ':'.join(f'{x:.2f}' for x in v))
        time.sleep(ms / 1000)
        adb('emu', 'sensor', 'set', 'acceleration', ':'.join(str(x) for x in base))

    def end(self):
        self.gps.stop()
        lc = open(f'{self.out}/logcat.txt', 'rb').read().decode('utf-8', 'replace').splitlines()
        os.killpg(self.lc.pid, signal.SIGTERM)
        bad = [l for l in lc if re.search(r'FATAL EXCEPTION|ANR in com\.dashcam|Fatal signal|E/ReactNativeJS|W/ReactNativeJS|SoLoader.*Exception', l)]
        open(f'{self.out}/errors.txt', 'w').write('\n'.join(bad))
        if any('DeadSystemException' in l for l in lc):
            self.check(False, 'Android-ul din emulator a căzut în timpul testului: rezultatele de aici nu spun nimic despre aplicație')
        # unde stătea aplicația când sistemul a zis că nu răspunde
        adb('pull', '/data/anr', f'{self.out}/anr')
        self.check(not any('SteepCamera' in l for l in lc), 'harta 3D trece de 60 de grade')
        self.check(not [l for l in bad if re.search('FATAL|Fatal signal|ANR', l)], 'fără crash-uri în jurnal')
        self.say(f'{len(self.fail)} probleme:', *['\n  - ' + f for f in self.fail])


class Gps:
    """Trimite poziții la emulator, o dată pe secundă, ca o mașină care merge pe un drum drept."""
    def __init__(self):
        self.lat, self.lon, self.kmh, self.hdg, self.alt = 44.4350, 26.1025, 0.0, 0.0, 80.0
        self.slope = None  # panta drumului, %; None = fără barometru simulat
        self.path = None  # listă de (lat, lon): merge pe ea, nu drept
        self.on = True
        self.t = threading.Thread(target=self.run, daemon=True); self.t.start()

    def run(self):
        while self.on:
            t = time.time()
            d = self.kmh / 3.6
            if self.path:
                # fără salturi peste viraje: înaintează din punct în punct
                while self.path:
                    y, x = (self.path[0][0] - self.lat) * 111320, (self.path[0][1] - self.lon) * 111320 * math.cos(math.radians(self.lat))
                    m = math.hypot(x, y)
                    if m > 1: self.hdg = math.degrees(math.atan2(x, y)) % 360
                    if m > d: break
                    self.lat, self.lon = self.path.pop(0); d -= m
            self.lat += d * math.cos(math.radians(self.hdg)) / 111320
            self.lon += d * math.sin(math.radians(self.hdg)) / (111320 * math.cos(math.radians(self.lat)))
            if self.slope is not None:
                self.alt += d * self.slope / 100
                try:
                    adb('emu', 'sensor', 'set', 'pressure', f'{1013.25 * (1 - self.alt / 44330) ** 5.255:.3f}', timeout=5)
                except Exception:
                    pass
            try:
                adb('emu', 'geo', 'fix', f'{self.lon:.7f}', f'{self.lat:.7f}', f'{self.alt:.1f}', '10', f'{self.kmh / 1.852:.2f}', timeout=5)
            except Exception:
                pass
            time.sleep(max(0, 1 - (time.time() - t)))

    def stop(self):
        self.on = False


def part(app, fn):
    """un pas care pică nu oprește restul"""
    app.say('=====', fn.__name__)
    try:
        fn(app)
    except Exception:
        app.check(False, f'{fn.__name__}: excepție în test')
        app.say(traceback.format_exc())
    app.alive(fn.__name__)
