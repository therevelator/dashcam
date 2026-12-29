"""python3 tools/e2e/run.py <settings|themes|drive|offroad> app.apk out"""
import io, json, math, os, re, subprocess, sys, time
from PIL import Image
from driver import App, FILES, PKG, adb, part, sh

THEMES = ['slate', 'glass', 'carbon', 'neon', 'retro', 'military', 'timemachine', 'classic', 'avionics']


def setup(a, spare=False):
    """configurarea de la prima pornire, pas cu pas, cu proba de filmare"""
    a.start(); a.wait('Choose your language', 40); a.shot('limba')
    a.tap('^Română$'); a.tap('^Continuă$')
    a.wait('^Ce telefon e ăsta\\?$', 20); a.shot('setup-rol'); a.tap('^Un telefon vechi, lăsat în mașină$' if spare else '^Telefonul meu de zi cu zi$')
    a.check(bool(a.wait('^Permite$', 15)), 'configurarea: pasul cu permisiunile'); a.shot('setup-permisiuni'); a.tap('^Permite$', 2)
    # ferestrele de permisiuni vin la intervale neregulate pe un emulator lent; după ultima se trece singur mai departe
    allow, end = r'(?i)^(while using the app|allow|allow all)$', time.time() + 150
    after = '^Unde îl pui$' if spare else '^Ce poate opri filmarea$'
    while time.time() < end and not a.find(after):
        if a.find(allow): a.tap(allow, 1)
        time.sleep(2)
    a.check(bool(a.find(after)), 'cu toate permisiunile date se trece singur mai departe')
    if spare:
        a.shot('setup-locul'); a.scroll_to('^Mai departe$'); a.tap('^Mai departe$', 2)
    # pasul se ține minte: ieșită la jumătate, aplicația revine aici
    a.stop(); time.sleep(2); a.start(); a.check(bool(a.wait('^Ce poate opri filmarea$', 40)), 'închisă la jumătate, configurarea continuă de unde a rămas'); time.sleep(3)
    a.shot('setup-sistem'); a.say(a.texts()); a.scroll_to('^Mai departe( oricum)?$'); a.tap('^Mai departe( oricum)?$', 2)
    a.wait('^Cum vrei să filmeze$', 10); a.shot('setup-optiuni'); a.say(a.texts())
    a.check(not any(m['recordAudio'] for m in a.settings()['modes']), 'sunetul pornește oprit și se întreabă'); a.scroll_to('^Mai departe$'); a.tap('^Mai departe$', 2)
    if spare:
        a.check(bool(a.wait('^Alerte pe telefonul tău$', 10)), 'telefonul din mașină are pasul cu alertele'); a.shot('setup-telegram'); a.scroll_to('^Sari peste$'); a.tap('^Sari peste$', 2)
    a.check(bool(a.wait('^Filmează proba$', 15)), 'configurarea: proba'); time.sleep(6); a.tap('^Filmează proba$', 40); time.sleep(4); a.shot('setup-proba-merge')
    if int(sh('getprop ro.build.version.sdk')) < 30:
        # codorul video al emulatorului vechi nu dă imagine: proba spune că n-a mers, iar omul poate termina fără ea
        a.wait('^Termină fără probă$', 5); time.sleep(75); a.shot('setup-proba-fara-imagine'); a.say(a.texts())
        a.scroll_to('^(Termină fără probă|Se vede bine, gata)$'); a.tap('^(Termină fără probă|Se vede bine, gata)$', 3); time.sleep(3)
        a.check(a.settings().get('setupDone') and a.settings().get('role') == 'main', 'configurarea se termină și fără probă'); a.stop(); sh(f'rm -f {FILES}/loop/*'); a.start(); return
    a.check(bool(a.wait('^Se vede bine, gata$', 70)), 'proba de 10 secunde a filmat și se vede'); time.sleep(3); a.shot('setup-proba'); a.say('probă', a.clips()); a.say(a.texts())
    a.check(any(x[1] > 100_000 for x in a.clips()), 'clipul probei e în buclă'); a.scroll_to('^Se vede bine, gata$'); a.tap('^Se vede bine, gata$', 3)
    s = a.settings(); day = next(m for m in s['modes'] if m['id'] == 'zi')
    a.check(s.get('setupDone') and s.get('role') == ('spare' if spare else 'main'), 'configurarea s-a terminat și rolul e ținut minte')
    a.say({k: s.get(k) for k in ('role', 'loopGb4k', 'minBatteryPct', 'copyToGallery', 'autoOpen')}, day['videoResolution'], day['segmentSec'], s['parking'].get('autoMin'))
    a.check(day['videoResolution'] == '1080p' and s['minBatteryPct'] == (10 if spare else 20) and bool(s.get('autoOpen')) == spare and s['parking']['autoMin'] == 10, 'valorile rolului sunt puse')
    a.check(not json.loads(sh(f'cat {FILES}/trips.json 2>/dev/null') or '[]'), 'proba nu face o călătorie')
    # clipul probei nu încurcă testele care numără clipurile
    a.stop(); sh(f'rm -f {FILES}/loop/*'); a.start()


def first_run(a, spare=False):
    setup(a, spare)
    a.check(bool(a.wait('^Pornește$', 25)), 'ecranul camerei are butonul de înregistrare')
    time.sleep(6)
    a.shot('camera-prima-data'); a.say(a.texts())
    a.check(bool(a.wait('° [NS] · .*° [EV]', 20)), 'GPS-ul merge de la prima pornire, fără repornire')
    a.check(not a.clips(), 'la deschidere nu se înregistrează nimic')
    a.check(a.settings().get('activeModeId') in ('zi', 'noapte'), 'la deschidere nu e în Parcare')
    lv, pk = a.settings().get('live', {}), a.settings().get('parking', {})
    a.check(not lv.get('enabled') and not lv.get('tunnel') and not pk.get('liveLink'), 'la instalare nouă Live și linkul public sunt oprite')
    ar = a.settings().get('autoRecord', {}); a.check(ar.get('start') and ar.get('resume'), 'la instalare nouă Auto-record și Auto-resume sunt pornite')
    a.put(lambda s: None); a.wait('^Pornește$', 40); time.sleep(4)


def first_run_spare(a):
    first_run(a, True)


def themes(a):
    # nimic peste temă: fără nivelă, fără panoul de diagnostic, fără avertizarea despre baterie
    sh(f'dumpsys deviceidle whitelist +{PKG}')
    a.gps.kmh = 50
    clean = lambda s: (s.update(devOverlay=False), s['sensors'].update(horizon='off'))
    buttons = lambda: sorted({n['desc'] for n in a.nodes() if n['click'] and not re.search(r'\d', n['desc']) and re.match(r'(Acces rapid|Setări|Salvează|Pornește|Parcare|Fotografie|Oprește|Alerte|Microfon|OBD|GPS$|Telegram|Stare|Cameră)', n['desc'])})
    for th in THEMES:
        a.put(lambda s: (clean(s), s.update(uiTheme=th, orientation='auto')))
        a.land(False)
        a.wait('^Pornește$', 20); time.sleep(6)
        if a.find('Atinge pentru a ascunde'): a.tap('Atinge pentru a ascunde')
        a.shot(f'tema-{th}-portret'); p = buttons()
        a.land(True); time.sleep(1); a.shot(f'tema-{th}-landscape'); l = buttons()
        a.check(p == l, f'{th}: aceleași butoane în portret și în landscape')
        if p != l: a.say('  portret', p, '\n  landscape', l)
        for need in ('^Pornește$', '^Setări$', '^Acces rapid$', '^Fotografie$'):
            a.check(bool(a.find(need)), f'{th} landscape: buton {need}')
        a.land(False)
        for need in ('^Pornește$', '^Setări$', '^Acces rapid$', '^Fotografie$'):
            a.check(bool(a.find(need)), f'{th} portret: buton {need}')
    # overlay-ul verde: pornit din fabrică, se oprește din setări și rămâne oprit după repornire
    for v, want in (('normal', True), ('off', False), ('bright', True)):
        a.put(lambda s: s.update(uiTheme='avionics', avionicsHud=v)); a.wait('^Pornește$', 20); time.sleep(4)
        a.check(bool(a.find('^Overlay HUD$')) == want, f'avionics: overlay {v}')
        a.shot(f'avionics-overlay-{v}')
    # din Acces rapid, cu degetul
    a.tap('^Acces rapid$'); time.sleep(1)
    a.scroll_to('^Discret$'); a.shot('avionics-acces-rapid'); a.tap('^Discret$'); time.sleep(2)
    a.check(a.settings().get('avionicsHud') == 'dim', 'avionics: luminozitatea overlay-ului se schimbă din Acces rapid')
    a.back(); time.sleep(1); a.shot('avionics-overlay-discret')
    # cameră decupată în ecran: pastilele stau pe lângă ea, butoanele dedesubt
    for cut in ('hole', 'corner'):
        sh(f'cmd overlay enable-exclusive --category com.android.internal.display.cutout.emulation.{cut}'); time.sleep(4)
        for th in ('slate', 'glass', 'military', 'avionics'):
            a.put(lambda s: s.update(uiTheme=th)); a.wait('^Pornește$', 20); time.sleep(4)
            a.shot(f'decupaj-{cut}-{th}')
            for need in ('^Pornește$', '^Cameră$', '^Harta mică$'):
                a.check(bool(a.find(need)), f'decupaj {cut}, {th}: {need}')
        sh(f'cmd overlay disable com.android.internal.display.cutout.emulation.{cut}'); time.sleep(3)
    a.put(lambda s: s.update(uiTheme='slate', hudTextOnly=True)); a.wait('^Pornește$', 20); time.sleep(3)
    a.shot('doar-text-portret'); a.land(True); a.shot('doar-text-landscape'); a.land(False)
    a.put(lambda s: s.update(hudTextOnly=False))
    a.wait('^Pornește$', 20)


def settings_pages(a):
    a.tap('^Setări$'); a.shot('meniu')
    pages = ['Filmare', 'Impact și salvare', 'Export și confidențialitate', 'Viteză, limite și semne', 'Jurnal și scor', 'Offroad',
             'Parcare', 'OBD-II', 'Telegram', 'Live și Supraveghere', 'Ecran și temă', 'Sistem', 'Filmare: avansat']
    w, h = a.d.window_size()
    for p in pages:
        # zona „Parcare” are același nume ca pagina ei: titlul zonei nu se apasă, așa că o caut după descriere
        f = a.scroll_to('^Pornire automată, detecție, alerte, ore liniștite$' if p == 'Parcare' else f'^{re.escape(p)}$', 14)
        if not a.check(bool(f), f'Setări: găsesc pagina {p}'):
            # pe emulatorul lent o glisare rapidă poate conta ca atingere și deschide altă pagină
            for _ in range(8): sh(f'input swipe {w//2} {int(h*.3)} {w//2} {int(h*.85)} 500')
            time.sleep(1.5)
            for _ in range(3):
                if a.find('^Meniu$'): break
                a.back()
                if a.find('^Pornește$') and not a.find('^Meniu$'): a.tap('^Setări$')
            continue
        sh(f"input tap {w//3} {(f['b'][1]+f['b'][3])//2}"); time.sleep(1.2)
        a.shot('set-' + p.replace(' ', '-')); prev = None
        for i in range(8):
            t = a.texts()
            if t == prev: break
            prev = t
            sh(f'input swipe {w//2} {int(h*.8)} {w//2} {int(h*.25)} 400'); time.sleep(0.7)
            if a.texts() != t: a.shot(f"set-{p.replace(' ', '-')}-{i+2}")
        a.back()
        if not a.find('^Meniu$'):
            a.check(False, f'înapoi din {p} nu duce la meniu'); a.say(a.texts()[:20])
    a.land(True); a.shot('meniu-landscape'); a.land(False)
    a.back(); a.check(bool(a.wait('^Pornește$', 8)), 'înapoi din meniu duce la cameră')


def menu_screens(a):
    """căutarea din meniu găsește și ce deschide alt ecran; „Navigație” din meniu duce la căutarea de adrese"""
    a.put(lambda s: s['sensors'].update(horizon='off')); a.wait('^Pornește$', 40); time.sleep(4)
    def look(q):
        a.tap('^Setări$'); a.tap('^Caută în setări$'); time.sleep(1); sh('input text ' + q); time.sleep(2); a.shot('caut-' + q)
    def leave():
        # camera rămâne montată sub celelalte ecrane: butoanele ei se găsesc și când nu se văd
        for _ in range(5):
            if a.find('^Acces rapid$') and not a.find('^(Meniu|Înregistrări|Caută în setări|Navigație)$|Nu e ce căutai'): return
            a.back()
    for q, title in (('clipuri', 'Clipuri'), ('calatorii', 'Călătorii'), ('obd', 'Ecranul OBD'), ('panou', 'Panou de bord'), ('stare', 'Stare sistem'), ('logul', 'Trimite logul')):
        look(q); a.check(bool(a.find(f'^{title}$')), f'căutarea „{q}” găsește {title}'); leave()
    look('clipuri'); a.tap('^Clipuri$'); time.sleep(2); a.shot('caut-deschis'); a.check(not a.find('Nu e ce căutai'), 'rezultatul deschide ecranul'); leave()
    look('navig'); a.tap('^Navigație$'); time.sleep(3); a.shot('meniu-navigatie'); a.check(bool(a.find('^Descarcă$|^Trasee marcate$')), 'Navigația din meniu se deschide pe ecranul camerei'); leave()
    # la deschidere aplicația iese din Offroad, deci se intră din Acces rapid
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(8); a.tap('^Închide$', 3, must=False); a.check(bool(a.find('^Ieși din Offroad$')), 'e pe ecranul Offroad'); a.tap('^Setări$'); a.wait('^Setări Offroad$', 10)
    # pe emulatorul lent o tragere mișcă puțin lista: se notează unde a ajuns, ca să se vadă dacă sare înapoi
    for _ in range(8):
        if a.scroll_to('^Toate setările aplicației$', 10): break
        a.say('  lista:', a.texts()[-8:])
    a.tap('^Toate setările aplicației$'); a.scroll_to('^Navigație$', 8); a.tap('^Navigație$'); time.sleep(3)
    a.shot('meniu-navigatie-offroad'); a.check(bool(a.find('^Descarcă$|^Trasee marcate$')) and bool(a.find('^Ieși din Offroad$')), 'Navigația din meniu se deschide și pe ecranul Offroad')
    # la deschidere aplicația iese din Parcare, deci se intră din buton
    a.put(lambda s: s['offroad'].update(enabled=False)); a.wait('^Pornește$', 40); time.sleep(4); a.tap('^Parcare$'); time.sleep(4); a.check(a.settings().get('activeModeId') == 'parcare', 'e în Parcare'); a.tap('^Setări$'); a.scroll_to('^Panou de bord$', 8)
    a.shot('meniu-parcare'); a.check(not a.find('^Navigație$'), 'în Parcare meniul nu are Navigație'); a.put(lambda s: s.update(activeModeId='zi')); a.wait('^Pornește$', 40)


def stop_reason(a):
    """lângă „OPRIT” stă motivul cât ține problema; oprită de om, nimic"""
    pill = '^(Baterie mică|Fără spațiu|Camera nu răspunde)$'
    a.put(lambda s: None); a.wait('^Pornește$', 40); time.sleep(4)
    a.tap('^Pornește$'); a.wait('^Oprește$', 20); time.sleep(8); a.check(not a.find(pill), 'cât filmează nu e niciun motiv')
    a.stop_rec(); time.sleep(6); a.shot('oprit-de-mine'); a.check(not a.find(pill), 'oprită din buton: doar OPRIT')
    if a.find('^Rezumat călătorie$'): sh('input tap 540 200'); time.sleep(2)
    sh('dumpsys battery unplug'); sh('dumpsys battery set level 7'); time.sleep(12)
    # „Turn on Extreme Battery Saver?” e al sistemului și acoperă aplicația
    if not a.nodes(): a.back()
    a.check(bool(a.wait('^Baterie mică$', 30)), 'sub prag, scos din priză: „Baterie mică”'); time.sleep(20)
    a.shot('motiv-baterie'); a.check(bool(a.find('^Baterie mică$')), 'rămâne cât ține problema'); a.land(True); a.shot('motiv-baterie-landscape'); a.land(False)
    sh('dumpsys battery reset'); time.sleep(20); a.check(not a.find('^Baterie mică$'), 'pusă la încărcat: motivul dispare')
    # telefonul plin în timpul filmării
    a.tap('^Pornește$'); a.wait('^Oprește$', 20); time.sleep(5)
    free = int(sh('df -k /data | tail -1').split()[3]); sh(f'fallocate -l {(free - 40_000) * 1024} /data/local/tmp/plin', 120); a.say(sh('df -k /data | tail -1'))
    try: a.check(bool(a.wait('^Fără spațiu$', 150)), 'telefonul plin: „Fără spațiu”'); a.shot('motiv-spatiu'); a.say(a.texts()[:40])
    finally: sh('rm -f /data/local/tmp/plin')
    time.sleep(75); a.shot('spatiu-la-loc'); a.check(not a.find(pill) and bool(a.find('^Oprește$')), 'cu spațiu la loc, filmarea se reface și motivul dispare'); a.stop_rec(must=False); time.sleep(6)


def quick(a):
    a.tap('^Acces rapid$'); a.shot('acces-rapid'); a.say(a.texts())
    a.check(bool(a.find('^Salvează clipul$')), 'Accesul rapid are butonul Salvează clipul')
    a.land(True); a.shot('acces-rapid-landscape'); a.land(False); a.back()
    a.shot('dupa-inapoi-din-acces-rapid')
    a.check(bool(a.pid()) and not a.find('^Toate setările$|^Mod Offroad$') and bool(a.find('^Pornește$')), 'Înapoi închide Accesul rapid și rămâne în aplicație')


def record(a):
    a.gps.kmh = 0; a.land(False)
    a.put(lambda s: [m.update(segmentSec=60) for m in s['modes']])
    a.wait('^Pornește$', 25); time.sleep(5)
    a.tap('^Pornește$')
    a.check(bool(a.wait('^Oprește$', 12)), 'înregistrarea pornește')
    a.gps.kmh = 48; time.sleep(12); a.shot('mers-48')
    a.say(a.texts())
    a.check(any(t.isdigit() and 40 <= int(t) <= 60 for t in a.texts()), 'viteza de pe ecran e în jur de 48')
    a.say('buclă', a.clips())
    a.check(any(s > 100_000 for _, s in a.clips()), 'fișierul video crește')
    a.land(True); a.shot('mers-landscape'); a.land(False)
    a.tap('^Fotografie$'); time.sleep(4); a.shot('foto'); a.say('salvate', a.ls('saved'))
    a.check(any(n.endswith('.jpg') for n, _ in a.ls('saved')), 'poza se salvează')
    n0 = len([x for x in a.ls('saved') if x[0].endswith('.jpg')])
    w, h = a.d.window_size()
    # pe un emulator lent atingerile pot ajunge prea rar una de alta: încercăm de câteva ori
    for gap in (0.12, 0.05, 0.2):
        a.d.double_click(w // 2, int(h * .4), gap); time.sleep(5)
        if len([x for x in a.ls('saved') if x[0].endswith('.jpg')]) > n0: break
    a.check(len([x for x in a.ls('saved') if x[0].endswith('.jpg')]) > n0, 'dublu tap salvează captura de ecran'); a.shot('dublu-tap')
    a.check(not a.find('^Salvează clipul$|^Ecranul OBD$'), 'bara nu mai are salvarea și ecranul OBD')
    a.tap('^Acces rapid$'); a.tap('^Salvează clipul$'); time.sleep(1); a.check(not a.find('^Toate setările$'), 'după salvare se închide Accesul rapid'); a.shot('salvare'); time.sleep(22)
    a.check(len(a.clips('saved')) >= 1, 'butonul Salvează păstrează clipul'); a.say('salvate', a.clips('saved'))
    a.gps.kmh = 135; time.sleep(8); a.shot('mers-135')
    a.gps.kmh = 50; time.sleep(5)
    a.shock(); time.sleep(2); a.shot('impact'); time.sleep(22)
    a.say('impact', a.clips('impact')); a.check(len(a.clips('impact')) >= 1, 'impactul salvează clipul în Impact')
    # fundal și înapoi, în timpul filmării
    sh('input keyevent 3'); time.sleep(8); a.start(); time.sleep(8); a.shot('dupa-fundal')
    a.check(bool(a.wait('^Oprește$', 10)), 'după fundal înregistrarea continuă')
    time.sleep(65)
    a.say('buclă', a.clips()); a.check(len(a.clips()) >= 1, 'segmentele se închid și continuă')
    a.gps.kmh = 0; time.sleep(3)
    a.stop_rec()
    a.check(bool(a.wait('^Pornește$', 12)), 'Oprește oprește înregistrarea'); time.sleep(4); a.shot('rezumat'); a.say(a.texts())
    a.check(bool(a.find(r'\b1(3[0-9]|4[0-2])\b')), 'viteza maximă din rezumat e în jur de 135')


def packets(path, kind):
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', kind, '-show_entries', 'packet=pts_time,flags,data_hash', '-show_data_hash', 'md5', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout
    return [l.split(',') for l in out.splitlines() if l]


def joints(a):
    """între două clipuri nu lipsește niciun cadru: al doilea începe cu cadre care sunt și în primul"""
    a.put(lambda s: [m.update(segmentSec=20) for m in s['modes']])
    a.wait('^Pornește$', 25); time.sleep(5); before = {x[0] for x in a.clips()}
    if not a.tap('^Pornește$'): return
    if not a.wait('^Oprește$', 8): a.tap('^Pornește$')
    time.sleep(78); a.stop_rec(); time.sleep(8)
    names = sorted(x[0] for x in a.clips() if x[0] not in before); a.say('clipuri', names)
    a.say(*['\n  ' + l for l in sh(f'cat {FILES}/debug/*.log').splitlines() if 'segment' in l][-14:])
    os.makedirs('/tmp/clips', exist_ok=True); clips = []
    for n in names:
        adb('pull', f'{FILES}/loop/{n}', f'/tmp/clips/{n}')
        bad = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'/tmp/clips/{n}', '-f', 'null', '-'], capture_output=True, text=True).stderr
        bad = '\n'.join(l for l in bad.splitlines() if 'non monotonically' not in l and 'Last message repeated' not in l)
        a.check(not bad.strip(), f'{n} se redă fără erori'); bad and a.say(bad[:600])
        clips.append({k: packets(f'/tmp/clips/{n}', k) for k in 'va'})
        v = clips[-1]['v']; a.say(n, 'video', len(v), v[:1], v[-1:], 'audio', len(clips[-1]['a']), clips[-1]['a'][:1], clips[-1]['a'][-1:])
        a.check(bool(v) and float(v[0][0]) < 0.05 and 'K' in v[0][1], f'{n} începe cu un cadru-cheie la secunda 0')
    a.check(len(clips) >= 4, 'filmarea de 78 s are cel puțin 4 clipuri de 20 s')
    for n, x, y in zip(names[1:], clips, clips[1:]):
        for k, what in (('v', 'video'), ('a', 'sunet')):
            old, new = [q[-1] for q in x[k]], [q[-1] for q in y[k]]
            at = old.index(new[0]) if new and new[0] in old else -1
            same = at >= 0 and old[at:] == new[:len(old) - at]
            secs = float(x[k][-1][0]) - float(x[k][at][0]) if at >= 0 else 0
            a.say(what, 'suprapunere', len(old) - at if at >= 0 else 0, f'cadre, {secs:.2f} s')
            if x[k] or y[k]: a.check(same, f'{n}: {what} fără gol față de clipul dinainte')


def background(a):
    """altă aplicație în față și ecran stins: filmarea, GPS-ul, senzorii și călătoria merg mai departe"""
    keep = lambda: 'KeepAliveService' in sh(f'dumpsys activity services {PKG}')
    trips = lambda: json.loads(sh(f'cat {FILES}/trips.json 2>/dev/null') or '[]')
    log = lambda: sh(f'cat {FILES}/debug/*.log')
    cam = lambda: PKG in sh('dumpsys media.camera | grep -A3 "Active Camera Clients"')
    sh(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS')
    a.put(lambda s: [m.update(segmentSec=20) for m in s['modes']])
    a.wait('^Pornește$', 25); time.sleep(5); before = {x[0] for x in a.clips()}; n0 = len(trips()); imp0 = len(a.clips('impact'))
    a.gps.kmh = 50; a.tap('^Pornește$')
    if not a.wait('^Oprește$', 8): a.tap('^Pornește$')
    t0 = time.time(); time.sleep(12); a.check(keep(), 'serviciul de înregistrare pornește odată cu filmarea')
    a.say(sh(f'dumpsys activity services {PKG} | grep -i -E "foreground|types"'))
    # altă aplicație în față
    sh('input keyevent 3'); time.sleep(3); sh('am start -a android.settings.SETTINGS'); time.sleep(45); a.shot('alta-aplicatie')
    a.check('settings' in sh('dumpsys activity activities | grep -i topResumed').lower(), 'altă aplicație e pe ecran')
    a.check(cam(), 'camera e folosită de aplicație din fundal')
    n1 = {x[0] for x in a.clips()} - before; a.say('clipuri', n1); a.check(len(n1) >= 3, 'în fundal clipurile se închid și continuă')
    adb('emu', 'sensor', 'set', 'acceleration', '0:9.81:0'); time.sleep(1); a.shock(); time.sleep(25)
    a.check(len(a.clips('impact')) > imp0, 'lovitura cu aplicația în fundal salvează clipul')
    # ecran stins
    n2 = len({x[0] for x in a.clips()} - before)
    sh('input keyevent 26'); time.sleep(2); a.say(sh('dumpsys power | grep mWakefulness=')); time.sleep(45)
    a.check(len({x[0] for x in a.clips()} - before) >= n2 + 2, 'cu ecranul stins filmarea continuă')
    sh('input keyevent 224'); time.sleep(1); sh('input keyevent 82'); time.sleep(1); a.start(); time.sleep(6); a.shot('intors')
    a.check(bool(a.wait('^Oprește$', 10)), 'la întoarcere înregistrarea e tot pornită')
    # imaginea camerei revine: nu e neagră și se mișcă de la o poză la alta nu se poate cere (scena stă), deci doar luminozitatea
    im = Image.open(io.BytesIO(adb('exec-out', 'screencap', '-p', binary=True))).convert('L'); w, h = im.size
    lum = sum(im.crop((w // 4, int(h * .35), w * 3 // 4, int(h * .6))).resize((20, 20)).getdata()) / 400
    a.check(lum > 12, f'imaginea camerei se vede la întoarcere (luminozitate {lum:.0f})')
    # oprirea din notificare
    sh('input keyevent 3'); time.sleep(3); sh('cmd statusbar expand-notifications'); time.sleep(3); a.shot('notificare')
    b = a.d(text='Oprește')
    if not b.exists: b = a.d(textMatches='(?i)oprește')
    if not b.exists and a.d(textContains='Se înregistrează').exists: a.d(textContains='Se înregistrează').swipe('down'); time.sleep(2); a.shot('notificare-deschisa')
    a.check(b.exists, 'notificarea are butonul Oprește'); b.exists and b.click(); time.sleep(12); ran = time.time() - t0
    a.check(not cam(), 'Oprește din notificare închide camera'); time.sleep(20)
    a.check(not keep(), 'după oprire serviciul și notificarea dispar'); sh('cmd statusbar collapse')
    n = trips(); a.check(len(n) == n0 + 1, 'călătoria s-a încheiat din fundal')
    if len(n) > n0:
        km, want = max(n, key=lambda x: x.get('start', 0)).get('distance', 0) / 1000, 50 * (ran - 12) / 3600
        a.say(f'drum {km:.2f} km, așteptat cam {want:.2f}'); a.check(km > want * .8, 'drumul are și kilometrii din fundal')
    # ce e în clipuri: fără goluri în imagine la ieșire, la întoarcere și cu ecranul stins
    os.makedirs('/tmp/bg', exist_ok=True)
    for n in sorted({x[0] for x in a.clips()} - before):
        adb('pull', f'{FILES}/loop/{n}', f'/tmp/bg/{n}'); v = [float(p[0]) for p in packets(f'/tmp/bg/{n}', 'v')]
        gap = max((y - x for x, y in zip(v, v[1:])), default=99); a.say(n, len(v), 'cadre', f'{v[-1] if v else 0:.1f} s', f'cel mai mare gol {gap:.2f} s')
        a.check(len(v) > 10 and gap < 2, f'{n}: imagine fără goluri')
    a.say(*['\n  ' + l for l in log().splitlines() if re.search('segment|fundal|cameră|aplicați', l)][-60:])
    # Parcare în fundal
    a.gps.kmh = 0; a.start(); a.wait('^Pornește$', 25); time.sleep(3); a.shot('rezumat-dupa-oprire')
    # rezumatul călătoriei acoperă ecranul: prima atingere îl închide
    if a.find('^Rezumat călătorie$'): sh('input tap 540 300'); time.sleep(2)
    a.tap('^Parcare$'); time.sleep(8)
    a.check(a.settings().get('activeModeId') not in ('zi', 'noapte'), 'după oprirea din notificare, P pornește Parcarea')
    p0 = len(a.clips() + a.clips('impact'))
    sh('input keyevent 3'); time.sleep(8); a.check(cam(), 'Parcarea ține camera și în fundal')
    a.shock(); time.sleep(40); a.check(len(a.clips() + a.clips('impact')) > p0, 'lovitura în Parcare, cu aplicația în fundal, face un clip')
    a.gps.kmh = 30; time.sleep(20); a.check(a.settings().get('activeModeId') in ('zi', 'noapte'), 'la plecare trece pe condus din fundal')
    n3 = len(a.clips()); time.sleep(25); a.check(len(a.clips()) > n3, 'la plecare filmează din fundal')
    # camera s-a reconfigurat fără ecran: la întoarcere imaginea trebuie să apară, iar filmarea să continue
    a.start(); time.sleep(8); a.shot('intors-dupa-schimbare'); a.check(bool(a.wait('^Oprește$', 10)), 'filmarea din fundal continuă la întoarcere')
    im = Image.open(io.BytesIO(adb('exec-out', 'screencap', '-p', binary=True))).convert('L'); w, h = im.size
    lum = sum(im.crop((w // 4, int(h * .4), w * 3 // 4, int(h * .6))).resize((20, 20)).getdata()) / 400
    a.check(lum > 12, f'imaginea revine după schimbarea din fundal (luminozitate {lum:.0f})')
    n4 = len(a.clips()); time.sleep(25); a.check(len(a.clips()) > n4, 'clipurile continuă după întoarcere'); a.shot('intors-mai-tarziu')
    a.say(*['\n  ' + l for l in log().splitlines()][-60:])
    # închisă din lista de aplicații recente
    sh(f'am stack list'); tid = re.search(r'taskId=(\d+): ' + PKG.replace('.', r'\.'), sh('am stack list'))
    if tid: sh(f'am stack remove {tid.group(1)}'); time.sleep(35); a.check(not keep(), 'închisă din recente: serviciul se oprește')
    a.gps.kmh = 0; a.start(); a.check(bool(a.wait('^Pornește$', 40)), 'după închidere se deschide fără să filmeze'); a.shot('redeschisa')


def auto_drive(a):
    """„Plug in. Drive. Unplug. Done.”: pornește la plecare, nu se oprește la benzinărie, reia singură, bateria, camera căzută"""
    log = lambda: sh(f'cat {FILES}/debug/*.log')
    names = lambda: {x[0] for x in a.clips()}
    size = lambda: sum(x[1] for x in a.clips())
    grows = lambda s=8: (lambda n: (time.sleep(s), size() > n)[1])(size())
    trips = lambda: json.loads(sh(f'cat {FILES}/trips.json 2>/dev/null') or '[]')
    keep = lambda: 'KeepAliveService' in sh(f'dumpsys activity services {PKG}')
    close = lambda: a.find('^Rezumat călătorie$') and (sh('input tap 540 200'), time.sleep(2))
    sh(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS'); sh('dumpsys battery reset'); a.gps.kmh = 0
    a.put(lambda s: (s.update(autoRecord={'start': True, 'resume': True}, minBatteryPct=10), s['parking'].update(autoMin=0), [m.update(segmentSec=20) for m in s['modes']]))
    a.wait('^Pornește$', 40); time.sleep(12); a.check(not grows(6), 'pe loc nu pornește nimic singur')
    # Auto-record
    a.gps.kmh = 50; a.check(bool(a.wait('^Oprește$', 25)) and grows(), 'la plecare filmarea pornește singură'); a.shot('auto-record'); time.sleep(60)
    # benzinărie: 6 min pe loc, scos din priză, telefonul pe altă aplicație
    a.gps.kmh = 0; sh('dumpsys battery unplug'); sh('input keyevent 3'); time.sleep(365)
    a.check(grows(), 'după 6 minute pe loc, scos din priză și din fundal, tot filmează'); a.check(a.settings().get('activeModeId') in ('zi', 'noapte'), 'nu a trecut singură pe Parcare')
    a.check('călătoria e în pauză, filmarea continuă' in log(), 'călătoria intră în pauză'); a.gps.kmh = 50; time.sleep(15); a.check('călătoria continuă' in log().split('călătoria e în pauză')[-1], 'la plecare călătoria continuă')
    a.start(); time.sleep(5); sh('dumpsys battery reset')
    # oprirea se poate anula
    # emulatorul caută pe ecran mai încet de 5 s: aflăm întâi unde sunt butoanele, apoi atingem din memorie
    hit = lambda n: n and sh('input swipe {0} {1} {0} {1} 90'.format((n['b'][0] + n['b'][2]) // 2, (n['b'][1] + n['b'][3]) // 2))
    stop = a.wait('^Oprește$'); hit(stop); more = a.wait('^Continuă filmarea$', 4); hit(more); a.check(bool(more), 'oprirea întreabă'); time.sleep(8); close()
    if a.find('^Pornește$'): a.tap('^Pornește$'); time.sleep(10)
    stops = log().count('butonul REC'); hit(stop); time.sleep(1.5); a.shot('oprire-intreaba') if not more else hit(more); time.sleep(9)
    a.check(log().count('butonul REC') == stops and bool(a.find('^Oprește$')) and grows(), 'oprirea anulată: filmează mai departe, fără întrerupere')
    a.tap('^Oprește$'); a.check(bool(a.wait('^Pornește$', 15)), 'fără anulare se oprește după 5 s'); time.sleep(20); close()
    a.check(not grows(), 'oprită din mers rămâne oprită cât merge mașina'); a.check(keep(), 'serviciul așteaptă plecarea')
    # Auto-resume din fundal
    a.gps.kmh = 0; sh('input keyevent 3'); time.sleep(4); sh('cmd statusbar expand-notifications'); time.sleep(2); a.shot('notificare-asteapta'); sh('cmd statusbar collapse'); sh('am start -a android.settings.SETTINGS'); time.sleep(20)
    a.check(not grows(), 'pe loc nu reia'); n = names(); a.gps.kmh = 50; time.sleep(50); a.check(len(names() - n) >= 2, 'la plecare reia singură, cu altă aplicație pe ecran')
    a.check('Nu s-a filmat' in log() and 'butonul REC' in log(), 'golul și cine a oprit sunt în jurnal'); a.start(); a.check(bool(a.wait('^Oprește$', 15)), 'la întoarcere se vede că filmează'); a.shot('auto-resume')
    # serviciul camerei din Android cade: paznicul reface filmarea
    sh('pkill cameraserver'); time.sleep(75); a.shot('dupa-camera-cazuta'); a.check(grows(10) and bool(a.find('^Oprește$')), 'camera căzută: filmarea se reface singură')
    a.say(*['\n  ' + l for l in log().splitlines() if re.search('Recorder|Camera|camera|Nu se|filmat|segment', l)][-40:])
    # baterie sub prag, scos din priză
    sh('dumpsys battery unplug'); sh('dumpsys battery set level 9'); time.sleep(20); a.shot('baterie-mica')
    # Android întreabă de economisirea bateriei, peste aplicație
    if not a.nodes(): a.back(); time.sleep(2)
    a.check(bool(a.wait('^Pornește$', 10)) and not grows(), 'la 9% scos din priză filmarea se oprește'); close()
    a.check('baterie 9%' in log(), 'motivul e în jurnal'); time.sleep(25); a.check(not grows(), 'sub prag nu pornește nici în mers')
    a.tap('^Pornește$'); time.sleep(1); a.shot('baterie-refuz'); a.check(not grows(), 'sub prag nu pornește nici din buton')
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(8); a.shot('baterie-offroad'); a.check('current' not in sh(f'ls {FILES}/offroad 2>/dev/null') and not a.find('^Stop$'), 'sub prag nu pornește traseul Offroad')
    a.tap('^Ieși din Offroad$', must=False); time.sleep(3); a.back(); time.sleep(2)
    a.put(lambda s: (s.update(autoRecord={'start': True, 'resume': True}), s['offroad'].update(enabled=False))); a.wait('^Pornește$', 40); time.sleep(5); a.check(not grows(), 'redeschisă sub prag, în mers: nu pornește')
    sh('dumpsys battery set ac 1'); a.check(bool(a.wait('^Oprește$', 45)) and grows(), 'pusă la încărcat, în mers: pornește')
    sh('dumpsys battery reset'); a.gps.kmh = 0; a.stop_rec(must=False); time.sleep(8); a.say(trips()[:3])


def route_only(a):
    """camera oprită + Record: drumul și parametrii, fără niciun clip; camera oprită și pornită din mers nu rupe drumul"""
    trips = lambda: json.loads(sh(f'cat {FILES}/trips.json 2>/dev/null') or '[]')
    cam = lambda: PKG in sh('dumpsys media.camera | grep -A3 "Active Camera Clients"')
    keep = lambda: 'KeepAliveService' in sh(f'dumpsys activity services {PKG}')
    allclips = lambda: {x[0] for x in a.clips() + a.clips('impact')}
    last = lambda: max(trips(), key=lambda x: x.get('start', 0), default={})
    close = lambda: a.find('^Rezumat călătorie$') and (a.shot('rezumat'), a.say(a.texts()), sh('input tap 540 200'), time.sleep(2))
    sh(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS')
    a.put(lambda s: ([m.update(segmentSec=20) for m in s['modes']], s.setdefault('cameraOff', {}).update(view='map'))); a.wait('^Oprește camera$', 25); time.sleep(5)
    a.gps.kmh = 50; a.tap('^Oprește camera$'); time.sleep(9); c0, n0 = allclips(), len(trips())
    a.check(not cam(), 'camera e închisă'); a.tap('^Pornește$'); time.sleep(3); a.shot('drum-fara-video')
    a.check(bool(a.find('^DRUM ')) and bool(a.find('^Oprește$')), 'cu camera oprită Record pornește drumul'); a.check(not cam(), 'Record lasă camera oprită')
    a.check(keep(), 'drumul fără video are serviciul de fundal'); time.sleep(20)
    adb('emu', 'sensor', 'set', 'acceleration', '0:9.81:0'); time.sleep(1); a.shock(); time.sleep(2); a.shot('impact-fara-video')
    sh('input keyevent 3'); time.sleep(40); a.start(); time.sleep(5); a.land(True); time.sleep(3); a.shot('drum-landscape'); a.land(False)
    a.stop_rec(); time.sleep(8); close()
    a.check(len(trips()) == n0 + 1, 'drumul fără video e salvat în Călătorii'); t = last(); a.say(t)
    a.check(t.get('noVideo') is True and t.get('distance', 0) > 650, 'drumul are kilometrii și din fundal și spune că nu are video'); a.check(t.get('impacts', 0) >= 1, 'lovitura e în drum')
    a.check(allclips() == c0, 'niciun clip nou')
    # același buton pe panoul cu senzori
    a.tap('^Panou cu senzori$'); time.sleep(3); a.shot('panou-oprit'); a.tap('^Pornește$'); time.sleep(4); a.shot('panou-drum'); a.check(bool(a.find('^DRUM ')) or bool(a.find('^Oprește$')), 'panoul pornește drumul')
    a.land(True); time.sleep(3); a.shot('panou-drum-landscape'); a.land(False)
    # Parcare din drumul fără video, apoi plecare: continuă fără video, același drum
    n1 = len(trips()); time.sleep(40); a.gps.kmh = 0; a.tap('^Parcare$'); time.sleep(12); a.shot('parcare'); a.check(a.settings().get('activeModeId') not in ('zi', 'noapte'), 'Parcare din drumul fără video')
    a.gps.kmh = 40; time.sleep(22); a.shot('plecare'); a.check(a.settings().get('activeModeId') in ('zi', 'noapte') and bool(a.wait('^Oprește$', 8)), 'la plecare drumul continuă'); a.check(not cam(), 'la plecare camera rămâne oprită')
    # camera pornită din mers: filmează în același drum
    a.tap('^Pornește camera$'); time.sleep(12); a.shot('camera-din-mers'); a.check(cam() and bool(a.wait('^Oprește$', 5)) and len(allclips()) > len(c0), 'camera pornită din mers filmează')
    a.check(len(trips()) == n1, 'drumul nu s-a rupt la pornirea camerei')
    a.tap('^Oprește camera$'); time.sleep(12); a.shot('camera-oprita-din-mers'); a.check(not cam() and bool(a.find('^Oprește$')) and len(trips()) == n1, 'camera oprită din mers lasă drumul să continue')
    a.stop_rec(); time.sleep(8); close(); t = last(); a.say(t)
    a.check(len(trips()) == n1 + 1 and not t.get('noVideo') and bool(t.get('pauses')), 'un singur drum, cu pauza din Parcare și cu video')
    # aplicația ține minte camera oprită, apoi pe cea pornită
    a.stop(); time.sleep(1); a.start(); a.check(bool(a.wait('^Pornește camera$', 30)), 'redeschisă, camera rămâne oprită'); time.sleep(6); a.shot('redeschisa-camera-oprita')
    a.check(not cam() and bool(a.find('^Pornește$')), 'camera chiar e închisă și nimic nu înregistrează'); a.tap('^Pornește$'); time.sleep(5); a.check(bool(a.find('^Oprește$')) and not cam(), 'Record după redeschidere pornește drumul fără video')
    a.stop_rec(); time.sleep(6); close(); a.tap('^Pornește camera$'); time.sleep(6); a.check(cam(), 'butonul pornește camera')
    a.stop(); time.sleep(1); a.start(); a.check(bool(a.wait('^Oprește camera$', 30)), 'redeschisă, camera rămâne pornită'); time.sleep(5); a.check(cam(), 'camera chiar merge')
    a.gps.kmh = 0


def killed(a):
    """aplicația închisă în plin drum: la pornire drumul e în Călătorii și nu pornește nimic singur"""
    import json
    trips = lambda: json.loads(sh(f'cat {FILES}/trips.json 2>/dev/null') or '[]')
    a.wait('^Pornește$', 25); n0 = len(trips())
    # prima atingere poate doar să închidă rezumatul drumului dinainte
    a.gps.kmh = 60; a.tap('^Pornește$')
    if not a.wait('^Oprește$', 8): a.tap('^Pornește$')
    # copia se scrie la 30 s, iar drumurile sub un minut nu se păstrează
    time.sleep(110)
    a.check('trip-open.json' in sh(f'ls {FILES}'), 'drumul în curs are copie de siguranță')
    a.stop(); time.sleep(2); a.gps.kmh = 0; a.start()
    a.check(bool(a.wait('^Pornește$', 40)), 'după închidere forțată nu filmează singură'); a.shot('dupa-inchidere-fortata')
    after = trips(); a.say(after[:1])
    a.check(len(after) == n0 + 1, 'drumul întrerupt e în Călătorii')
    a.check('trip-open.json' not in sh(f'ls {FILES}'), 'copia de siguranță e ștearsă')


def plates_gone(a):
    """citirea numerelor a fost scoasă: ce au salvat versiunile vechi dispare, restul traseului rămâne; blurul merge"""
    a.gps.kmh = 48; a.put(lambda s: [m.update(segmentSec=60) for m in s['modes']]); a.wait('^Pornește$', 40); time.sleep(5)
    a.tap('^Fotografie$'); time.sleep(5); a.check(any(n.endswith('.jpg') for n, _ in a.ls('saved')), 'poza de probă e salvată')
    a.tap('^Pornește$'); a.check(bool(a.wait('^Oprește$', 12)), 'înregistrarea pornește'); time.sleep(10); a.gps.kmh = 0; a.stop_rec(); a.wait('^Pornește$', 15); time.sleep(6)
    a.stop(); name = next((n for n, _ in a.ls('loop') if n.endswith('.json')), None)
    if not a.check(bool(name), 'clipul are fișier de traseu'): return
    path = f'{FILES}/loop/{name}'; before = json.loads(sh(f'cat {path}')); own = sh(f'stat -c %U:%G {path}').strip()
    open('/tmp/t.json', 'w').write(json.dumps({**before, 'plates': [[1000, 'B123ABC']]}, separators=(',', ':'))); adb('push', '/tmp/t.json', path); sh(f'chown {own} {path}; chmod 600 {path}; restorecon {path}; rm -f {FILES}/plates-purged')
    a.check('B123ABC' in sh(f'cat {path}'), 'traseul vechi are un număr salvat')
    def old(s):
        s['plates'] = {'save': True, 'autoOnSave': True, 'blurOutgoing': True}; s['journal']['plates'] = True; s['privacy']['platesDays'] = 0
    a.put(old); a.check(bool(a.wait('^Pornește$', 40)), 'aplicația pornește cu setările vechi'); time.sleep(35)
    after = json.loads(sh(f'cat {path}')); a.check('plates' not in after, 'numărul vechi e șters din traseu'); a.check(after == before, 'restul traseului e neatins')
    a.check('plates-purged' in sh(f'ls {FILES}'), 'curățarea e însemnată ca făcută')
    a.tap('^Setări$'); a.scroll_to('^Export și confidențialitate$', 14); a.tap('^Export și confidențialitate$'); time.sleep(1.5)
    a.check(bool(a.scroll_to('^Blur pe numere în Live și Telegram$', 12)), 'comutatorul de blur a rămas'); a.shot('setari-blur'); a.check(not a.find('Salvează numerele găsite|Caută automat la fiecare clip'), 'setările de citire au dispărut')
    def flip():
        # se apasă comutatorul, nu eticheta: primul Switch de sub începutul rândului
        y = a.find('^Blur pe numere în Live și Telegram$')['b'][1]
        b = min((n['b'] for n in a.nodes() if n['cls'].endswith('Switch') and n['b'][3] > y), key=lambda b: b[1])
        x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2; sh(f'input swipe {x} {y} {x} {y} 90'); time.sleep(2)
    flip(); s = a.settings(); a.say('plates', s.get('plates'))
    a.check(s.get('plates') == {'blurOutgoing': False}, 'din setările vechi rămâne doar blurul, iar comutatorul merge')
    a.check('plates' not in s.get('journal', {}) and 'platesDays' not in s.get('privacy', {}), 'cheile vechi au ieșit din jurnal și retenție'); flip(); a.check(a.settings().get('plates') == {'blurOutgoing': True}, 'blurul se pornește la loc')
    a.back(); a.scroll_to('^Clipuri$'); a.tap('^Clipuri$'); time.sleep(3); a.shot('clipuri')
    # butoanele clipului sunt doar iconițe: textul lor e semnul din fontul Ionicons
    # detaliile (ⓘ) apar doar la clipurile păstrate, deci îl salvez întâi
    a.tap(chr(0xf1a9)); time.sleep(8); a.shot('clip-salvat')
    a.tap(chr(0xf399)); time.sleep(3); a.shot('detalii-clip'); seen = []
    w, h = a.d.window_size()
    for _ in range(8):
        t = a.texts(); seen += t; sh(f'input swipe {w//2} {int(h*.8)} {w//2} {int(h*.25)} 400'); time.sleep(0.8)
        if a.texts() == t: break
    a.shot('detalii-clip-jos'); a.check('Detalii clip' in seen and 'Semne de circulație' in seen, 'detaliile clipului se deschid, cu semnele')
    a.check(not any(re.search('înmatriculare|numere', x, re.I) for x in seen), 'detaliile clipului nu mai vorbesc de numere')
    a.back(); time.sleep(1)
    def blur(pick, what, sec):
        # clipul e primul în listă, poza (făcută înaintea lui) ultima
        b = pick([n['b'] for n in a.nodes() if n['text'] == chr(0xf575)], key=lambda b: b[1]); x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2
        sh(f'input swipe {x} {y} {x} {y} 90'); time.sleep(2); a.shot('trimite-' + what); a.tap('^Blur numere$'); time.sleep(3); a.shot('blur-merge-' + what)
        n = a.wait('Nu s-au găsit numere|^Finalizat|Exportul nu a mers', sec); a.shot('blur-gata-' + what); a.say('blur', what, n and (n['text'] or n['desc']))
        return n and (n['text'] or n['desc'])
    # fără placă video, detectorul de pe emulator are nevoie de vreo 45 s pentru o secundă de clip
    got = blur(min, 'clip', 1200); a.check(bool(got) and 'nu a mers' not in got, 'exportul unui clip cu blur se termină')
    if not got: a.tap('^Anulează$', must=False)
    time.sleep(4); a.back()
    if not a.find('^Blur numere$|' + chr(0xf575)): a.start(); time.sleep(4)
    got = blur(max, 'poza', 120); a.check(bool(got) and 'nu a mers' not in got, 'exportul unei poze cu blur se termină')


def cut_impact(a):
    """aplicația omorâtă la o clipă după lovitură: clipul e pe listă, la pornire ajunge în Impact, se redă, iar motivul e spus"""
    prot = lambda: json.loads(sh(f'cat {FILES}/protected.json 2>/dev/null') or '[]')
    a.put(lambda s: [m.update(segmentSec=60) for m in s['modes']]); a.wait('^Pornește$', 40); time.sleep(5); imp0 = {x[0] for x in a.clips('impact')}
    a.gps.kmh = 50; a.tap('^Pornește$'); a.wait('^Oprește$', 30); time.sleep(35)
    a.shock(); time.sleep(3); a.say('listă', prot()); a.check(len(prot()) >= 1, 'clipul e scris pe lista de păstrat din clipa loviturii')
    pid = a.pid(); a.gps.kmh = 0; sh(f'kill -9 {pid}'); time.sleep(4); a.say('în buclă', a.clips()); a.start(); a.wait('^Pornește$', 40); a.shot('dupa-omorare')
    a.check(bool(a.find('Filmarea s-a întrerupt la')), 'la pornire se spune că filmarea s-a întrerupt'); a.say([t for t in a.texts() if 'întrerupt' in t]); time.sleep(25)
    got = [x for x in a.clips('impact') if x[0] not in imp0]; a.say('impact', got); a.check(len(got) >= 1, 'clipul loviturii a ajuns în Impact după repornire'); a.check(not prot(), 'lista e goală')
    a.check(all(x[0].replace('.mp4', '.json') in sh(f'ls {FILES}/impact') for x in got), 'clipul are și traseul lui')
    os.makedirs('/tmp/cut', exist_ok=True)
    for n, _ in got:
        adb('pull', f'{FILES}/impact/{n}', f'/tmp/cut/{n}'); v = packets(f'/tmp/cut/{n}', 'v'); a.say(n, 'cadre', len(v), v[-1:]); a.check(len(v) > 200, f'{n}: clipul întrerupt se poate reda')
    a.tap('^Setări$'); a.scroll_to('^Stare sistem$', 14); a.tap('^Stare sistem$', 4); a.scroll_to('^Ultima întrerupere$', 8); a.shot('ultima-intrerupere'); a.check(bool(a.find('^Ultima întrerupere$')), 'Stare sistem arată ultima întrerupere'); a.put(lambda s: None); a.wait('^Pornește$', 40)


def auto_park(a):
    """pe loc, cu telefonul în suport: Parcare singură; la plecare iese și filmează; din buzunar rămâne pe condus"""
    log = lambda: sh(f'cat {FILES}/debug/*.log'); mode = lambda: a.settings().get('activeModeId')
    sh('dumpsys battery reset'); a.gps.kmh = 0; a.put(lambda s: (s.update(autoRecord={'start': True, 'resume': True}), s['parking'].update(autoMin=5), [m.update(segmentSec=20) for m in s['modes']])); a.wait('^Pornește$', 40); time.sleep(8)
    a.gps.kmh = 50; a.check(bool(a.wait('^Oprește$', 30)), 'pleacă și filmează'); time.sleep(20)
    a.gps.kmh = 0; time.sleep(240); a.check(mode() != 'parcare', 'la 4 minute pe loc încă filmează la condus'); time.sleep(85)
    a.check(mode() == 'parcare', 'la 5 minute pe loc trece singură pe Parcare'); a.shot('parcare-singura'); a.check('trecere pe Parcare' in log(), 'trecerea e în jurnal')
    n = {x[0] for x in a.clips()}; a.gps.kmh = 50; time.sleep(30); a.check(mode() in ('zi', 'noapte'), 'la plecare revine la condus'); a.check(bool({x[0] for x in a.clips()} - n) and bool(a.find('^Oprește$')), 'și filmează din nou'); a.shot('plecat-din-parcare')
    # scos din priză și cu ecranul pe altceva: poate fi în buzunar
    a.gps.kmh = 0; sh('dumpsys battery unplug'); sh('input keyevent 3'); time.sleep(325); a.check(mode() != 'parcare', 'scos din priză și cu altă aplicație pe ecran: nu trece pe Parcare')
    sh('dumpsys battery reset'); time.sleep(20); a.check(mode() == 'parcare', 'pus la încărcat: trece și din fundal'); a.start(); time.sleep(5); a.put(lambda s: s.update(activeModeId='zi')); a.wait('^Pornește$', 40)


def auto_open(a):
    """telefonul lăsat în mașină: se deschide la curent, după omorâre și după repornire; închis de om rămâne închis"""
    top = lambda: PKG in sh('dumpsys activity activities | grep -i topResumed'); ran = lambda: sh('dumpsys jobscheduler | grep -c 4203')
    home = lambda: (sh('input keyevent 3'), time.sleep(3)); job = lambda: a.say(sh(f'cmd jobscheduler run -f {PKG} 4203'))
    a.gps.kmh = 0; sh(f'appops set {PKG} SYSTEM_ALERT_WINDOW allow'); a.put(lambda s: s.update(autoOpen=True)); a.wait('^Pornește$', 40); time.sleep(5); a.say('lucrarea', ran())
    sh('dumpsys battery unplug'); home(); time.sleep(3); a.check(not top(), 'fără curent stă închisă'); sh('dumpsys battery set ac 1'); time.sleep(10); a.check(top(), 'primește curent: se deschide'); a.shot('deschisa-la-curent')
    home(); sh(f'kill -9 {a.pid()}'); time.sleep(3); job(); time.sleep(12); a.check(top(), 'omorâtă de sistem, la încărcat: se deschide'); a.wait('^Pornește$', 40); a.shot('deschisa-dupa-omorare')
    home(); sh(f'kill -9 {a.pid()}'); time.sleep(3); sh(f'am broadcast -a android.intent.action.BOOT_COMPLETED -p {PKG}'); time.sleep(12); a.check(top(), 'telefonul repornit la încărcat: se deschide'); a.wait('^Pornește$', 40)
    home(); tid = re.search(r'taskId=(\d+): ' + PKG.replace('.', r'\.'), sh('am stack list')); a.check(bool(tid), 'aplicația e în recente')
    if tid: sh(f'am stack remove {tid.group(1)}'); time.sleep(8); job(); time.sleep(12); a.check(not top(), 'închisă de om din recente: nu se redeschide')
    a.start(); a.wait('^Pornește$', 40); a.put(lambda s: s.update(autoOpen=False)); a.wait('^Pornește$', 40); time.sleep(3); home(); sh('dumpsys battery unplug'); time.sleep(2); sh('dumpsys battery set ac 1'); time.sleep(8); a.check(not top(), 'oprită din Setări: nu se mai deschide'); sh('dumpsys battery reset'); a.start(); a.wait('^Pornește$', 40)


def role_change(a):
    """rolul din Setări pune valorile lui, iar „Revino la setările dinainte” le aduce înapoi; configurarea se poate relua"""
    keys = lambda: (lambda s: (s.get('role'), s['loopGb4k'], s['minBatteryPct'], next(m for m in s['modes'] if m['id'] == 'zi')['videoResolution']))(a.settings())
    a.put(lambda s: (s.update(minBatteryPct=5, loopGb4k=64, loopGb1080=64), [m.update(videoResolution='720p') for m in s['modes']])); a.wait('^Pornește$', 40); time.sleep(4); was = keys()
    a.tap('^Setări$'); a.scroll_to('^Sistem$', 14); a.tap('^Sistem$', 2); a.scroll_to('^Un telefon vechi, lăsat în mașină$', 8); a.tap('^Un telefon vechi, lăsat în mașină$', 2); a.shot('rol-schimbat'); a.say(keys())
    a.check(keys()[0] == 'spare' and keys()[3] == '1080p', 'rolul nou pune valorile lui'); a.scroll_to('^Revino la setările dinainte$', 6); a.shot('rol-inapoi'); a.tap('^Revino la setările dinainte$', 2); a.check(keys() == was, 'înapoi la valorile dinainte'); a.say(keys(), was)
    a.scroll_to('^Reia configurarea de la început$', 6); a.tap('^Reia configurarea de la început$', 3); a.check(bool(a.find('^Ce telefon e ăsta\\?$')), 'configurarea se poate relua'); a.shot('setup-reluat'); a.put(lambda s: s.update(setupDone=True)); a.check(bool(a.wait('^Pornește$', 40)), 'și ecranul principal e la loc')


def clips_screen(a):
    a.put(lambda s: None); a.wait('^Pornește$', 25)
    a.tap('^Setări$')
    for page, tabs in (('Călătorii', ('Drumuri', 'Scor șofer', 'Gropi')), ('Clipuri', ('Toate', 'Salvate', 'Impact', 'Parcare', 'Offroad'))):
        a.scroll_to(f'^{page}$'); a.tap(f'^{page}$'); time.sleep(2.5)
        for tab in tabs:
            # Impact are și numărul în etichetă; „Salvate” e și în legenda listei, iar filtrul e cel de sus
            hits = [n for n in a.nodes() if re.match(f'{tab}( \\d+)?$', n['text'])]
            if not a.check(bool(hits), f'{page}: filtrul {tab}'): continue
            b = min(hits, key=lambda n: n['b'][1])['b']; x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2; sh(f'input swipe {x} {y} {x} {y} 90')
            time.sleep(10 if tab == 'Gropi' else 2.5); a.shot(f"{page}-{tab.replace(' ', '-')}"); a.say(tab, a.texts()[:50])
        a.back(); a.check(bool(a.find('^Meniu$')), f'înapoi din {page} duce la meniu')
    a.scroll_to('^Călătorii$'); a.tap('^Călătorii$'); time.sleep(2)
    n = a.find(r'→|drum .*km|· \d+ min · ')
    if a.check(bool(n), 'călătoria apare în listă'):
        sh(f"input tap {(n['b'][0]+n['b'][2])//2} {(n['b'][1]+n['b'][3])//2}"); time.sleep(5); a.shot('calatorie')
        w, h = a.d.window_size(); prev = None
        for i in range(12):
            t = a.texts(); a.say(t)
            if t == prev: break
            prev = t
            sh(f'input swipe {w//2} {int(h*.8)} {w//2} {int(h*.25)} 400'); time.sleep(1); a.shot(f'calatorie-{i+2}')


def parking(a):
    a.put(lambda s: s['live'].update(tunnel=False)); a.wait('^Pornește$', 25); time.sleep(4)
    a.tap('^Parcare$'); time.sleep(5); a.shot('parcare-negru')
    a.check(a.settings().get('activeModeId') not in ('zi', 'noapte'), 'P pornește Parcarea')
    w, h = a.d.window_size(); sh(f'input tap {w//2} {h//2}'); time.sleep(2); a.shot('parcare-trezit'); a.say(a.texts())
    n0 = len(a.clips()) + len(a.clips('impact'))
    a.shock(); time.sleep(75); a.say(a.clips(), a.clips('impact'))
    a.check(any(x[0].startswith('PARCARE') for x in a.clips() + a.clips('impact')), 'lovitura în parcare face un clip')
    a.gps.kmh = 30; time.sleep(12); a.shot('plecare')
    a.check(a.settings().get('activeModeId') in ('zi', 'noapte'), 'la plecare revine pe condus')
    a.check(bool(a.wait('^Oprește$', 12)), 'la plecare filmează'); a.gps.kmh = 0
    a.stop_rec(must=False); time.sleep(3)


def live(a):
    a.put(lambda s: s['live'].update(enabled=True, tunnel=False)); a.wait('^Pornește$', 25); time.sleep(6)
    import urllib.request
    s = a.settings()['live']; adb('forward', 'tcp:18080', f"tcp:{s['port']}")
    try:
        r = urllib.request.urlopen(f"http://127.0.0.1:18080/?k={s['key']}", timeout=10); b = r.read()
        a.check(r.status == 200 and len(b) > 5000, f'pagina Live răspunde ({len(b)} octeți)')
    except Exception as e:
        # cheia stă în Keystore, nu în setări: 403 de la telefon înseamnă că serverul merge și refuză străinii
        a.check('403' in str(e), f'serverul Live răspunde și cere cheia ({e})')


def press_zero(a):
    """„Pune la zero” de pe cartela de nivel, nu cel de pe ecranul din spatele ei: ordinea lor în listă diferă de la o rulare la alta"""
    all = a.nodes(); shut = a.find('^Închide$', all)
    hit = [n for n in all if n['text'] == 'Pune la zero' and shut and abs(n['b'][1] + n['b'][3] - shut['b'][1] - shut['b'][3]) < 60]
    if not a.check(bool(hit), 'cartela de nivel are butonul Pune la zero'): return
    b = hit[0]['b']; x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2; sh(f'input swipe {x} {y} {x} {y} 90')


def tilt_alert(a):
    """mașina se lasă încet pe o parte, peste unghiul de alertă: ecran roșu, fără sunet din start"""
    lean = lambda deg: adb('emu', 'sensor', 'set', 'acceleration', f'{9.81 * math.sin(math.radians(deg)):.2f}:{9.81 * math.cos(math.radians(deg)):.2f}:0')
    o = a.settings()['offroad']
    a.check(o.get('tiltAlerts') is not False and not o.get('tiltSound'), 'ecranul roșu pornit, sunetul oprit de la început')
    # senzorii simulați sar fără ca giroscopul să simtă rotirea: filtrul crede accelerometrul abia după 20 s
    time.sleep(25)
    a.tap('^Pune la zero$', must=False); a.wait('^Orizont drept$', 60); a.shot('nivel'); press_zero(a); time.sleep(3); a.tap('^Închide$', must=False, sec=2)
    a.check(bool(a.settings()['offroad'].get('zero')), 'înclinometrul e pus la zero')
    for d in range(4, 37, 4): lean(d); time.sleep(1.5)
    time.sleep(25)
    a.check(bool(a.wait('^PERICOL DE RĂSTURNARE$', 25)), 'peste unghiul ales apare alerta')
    for i in range(4): a.shot(f'ecran-rosu-{i}'); time.sleep(.3)
    a.say(a.texts()); a.tap('^Oprește ecranul roșu$', must=False); time.sleep(2); a.shot('ecran-rosu-oprit')
    a.check(a.settings()['offroad'].get('tiltAlerts') is False, 'ecranul roșu se oprește de pe mesaj')
    for d in range(32, -1, -4): lean(d); time.sleep(.6)
    time.sleep(3); n = a.wait('^Alarmă oprită$', 5)
    if n: a.tap('^Alarmă oprită$', must=False); time.sleep(1); a.check(a.settings()['offroad'].get('tiltSound') is True, 'butonul pornește sunetul'); a.shot('alarma-pornita')


def in_mount(a, on):
    """butonul „Telefon în suport”, mai jos pe ecranul Offroad; cu telefonul liber ecranul se rotește din nou"""
    a.tap('^Închide$', must=False, sec=2); a.scroll_to('^Telefon în suport$'); a.tap('^Telefon în suport$')
    w, h = a.d.window_size()
    for _ in range(3): sh(f'input swipe {w//2} {int(h*.62)} {w//2} {int(h*.85)} 250'); time.sleep(.5)
    a.check(a.settings()['offroad'].get('phoneIn') == ('mount' if on else 'free'), f'telefon {"în suport" if on else "liber"}')


def offroad(a):
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(6); a.shot('offroad-intrare'); a.say(a.texts())
    a.back() if a.find('nivel|Nivel') is None else None
    a.shot('offroad-1'); a.gps.kmh = 12; time.sleep(20); a.shot('offroad-mers'); a.say(a.texts())
    a.check(a.settings()['offroad'].get('held') == 'PORTRAIT_UP', 'pe traseu ecranul e blocat în portret')
    a.land(True); a.shot('offroad-blocat'); a.land(False); in_mount(a, False)
    a.land(True); time.sleep(2); a.shot('offroad-landscape'); a.say(a.texts()); a.land(False); time.sleep(3); a.shot('offroad-portret')
    # un colț de drum, ca întoarcerea să aibă ce urma; fără cartela de nivel, ascunsă din mers
    a.gps.kmh = 40; time.sleep(25); a.gps.hdg = 90; time.sleep(25)
    # camera e în busolă: butonul din colț deschide imaginea, iar de acolo harta
    a.tap('^Camera pe tot ecranul$'); time.sleep(2); a.tap('^Harta pe tot ecranul$'); time.sleep(10); a.shot('harta-mare-portret'); a.say(a.texts())
    a.land(True); time.sleep(5); a.shot('harta-mare-landscape'); a.say(a.texts()); a.land(False)
    a.tap('^Drumul înapoi$'); a.gps.hdg = 270; a.gps.kmh = 20; time.sleep(10); a.shot('harta-mare-intoarcere-portret'); a.say(a.texts())
    a.check(bool(a.find('până la start')), 'harta mare arată drumul înapoi')
    w, h = a.d.window_size(); n = a.find('^Oprește$')
    a.check(bool(n) and n['b'][1] > h * .7, 'săgeata și Oprește stau jos')
    a.land(True); time.sleep(5); a.shot('harta-mare-intoarcere-landscape'); a.say(a.texts())
    w, h = a.d.window_size(); n = a.find('^Busolă: ')
    a.check(bool(n) and n['b'][3] <= h and n['b'][1] > h * .6, 'busola-bandă încape jos în landscape')
    a.land(False); a.tap('^Oprește$'); a.back(); time.sleep(2); a.back(); time.sleep(2); a.shot('offroad-dupa-harta')
    a.check(bool(a.find('^Stop$')), 'Înapoi din harta mare duce la ecranul Offroad'); a.gps.kmh = 0
    in_mount(a, True); time.sleep(3); a.check(bool(a.settings()['offroad'].get('held')), 'înapoi în suport: blocat din nou')
    tilt_alert(a)
    a.tap('^(Stop|Ieși din Offroad)$', must=False); time.sleep(3); a.shot('offroad-incheie'); a.say(a.texts())
    a.tap('(?i)^Stop$', must=False); time.sleep(30); a.shot('offroad-rezumat'); a.say(a.texts())
    a.back(); time.sleep(4); a.shot('offroad-dupa')
    n0 = sum(x[1] for x in a.clips()); time.sleep(12)
    a.check(sum(x[1] for x in a.clips()) == n0, 'după Finish nu mai filmează nimic')
    a.check(a.settings().get('activeModeId') in ('zi', 'noapte'), 'după Finish nu pornește alt mod')


def way(a):
    """drumul înapoi și harta 3D: întâi pe drum (Zi), apoi în Offroad; munte, ca să se vadă relieful"""
    a.gps.lat, a.gps.lon = 45.4130, 25.5350; a.gps.hdg = 0; a.gps.kmh = 0; time.sleep(4)
    both = lambda n, wait=3: (time.sleep(wait), a.shot(f'{n}-portret'), a.say(a.texts()), a.land(True), time.sleep(wait), a.shot(f'{n}-landscape'), a.land(False), time.sleep(2))
    a.tap('^Acces rapid$'); a.shot('acces-rapid'); a.tap('^Arată drumul înapoi$'); time.sleep(1); a.shot('fara-drum')
    a.check(not a.find('până la start'), 'fără drum înregistrat nu se inventează o întoarcere')
    a.tap('^Pornește$'); a.gps.kmh = 50; time.sleep(25); a.gps.hdg = 90; time.sleep(20)
    a.tap('^Acces rapid$'); a.tap('^Arată drumul înapoi$'); time.sleep(3); a.shot('drum-intoarce-masina'); a.say(a.texts())
    a.check(bool(a.find('până la start')), 'pe drum pornește întoarcerea'); a.check(bool(a.find('întoarce mașina')), 'cu spatele la drum spune să întorci')
    a.gps.hdg = 270; time.sleep(5); both('drum-inapoi', 1)
    a.tap('^Harta pe tot ecranul$'); both('drum-harta-3d', 10)
    a.gps.kmh = 60; time.sleep(4); a.film('harta-mers'); a.gps.hdg = 0; a.film('harta-curba', 5); a.gps.hdg = 270
    a.check(bool(a.find('^Harta plată$')), 'harta se deschide 3D'); a.tap('^Harta plată$'); time.sleep(4); a.shot('drum-harta-2d')
    a.check(a.settings()['offroad'].get('map3d') is False, '2D se ține minte'); a.tap('^Harta 3D$')
    a.back(); time.sleep(2); a.check(bool(a.find('^Acces rapid$')), 'Înapoi din hartă duce la cameră')
    a.tap('^Oprește întoarcerea$', must=False); time.sleep(1); a.check(not a.find('până la start'), 'întoarcerea se oprește')
    a.tap('^Oprește$', must=False); a.gps.kmh = 0; time.sleep(4)
    # Offroad: busolă, imagine pe tot ecranul, hartă
    a.wait('^Acces rapid$', 20)
    # prima apăsare poate închide rezumatul călătoriei abia oprite
    a.gps.hdg = 0; a.shot('dupa-oprire'); a.say(a.texts()); a.tap('^Acces rapid$')
    if not a.find('Mod Offroad'): a.shot('acces-rapid-inchis'); a.tap('^Acces rapid$')
    a.tap('Mod Offroad'); time.sleep(6); in_mount(a, False)
    a.gps.kmh = 40; time.sleep(25); a.gps.hdg = 90; time.sleep(20); a.shot('offroad')
    a.tap('^Întoarcere$'); a.gps.hdg = 270; a.gps.kmh = 25; time.sleep(5); both('offroad-busola', 1)
    a.tap('^Camera pe tot ecranul$'); both('offroad-camera', 2)
    a.check(bool(a.find('^Fă o poză$')) and bool(a.find('^Busolă: ')), 'camera pe tot ecranul are butoane și busolă')
    a.tap('^Harta pe tot ecranul$'); both('offroad-harta-3d', 8)
    a.tap('^Arată camera$'); time.sleep(3); a.shot('offroad-camera-din-harta'); a.check(bool(a.find('^Fă o poză$')), 'din hartă se trece la cameră')
    a.back(); time.sleep(2); a.check(bool(a.find('^Stop$')), 'Înapoi duce la ecranul Offroad'); a.shot('offroad-la-loc')


def camp(a):
    """noaptea la cort: Stop, aplicația închisă, dimineața înapoi pe traseul salvat, de la jumătatea lui"""
    a.gps.lat, a.gps.lon = 45.4130, 25.5350; a.gps.hdg = 0; a.gps.kmh = 0; time.sleep(4)
    size = lambda: sum(x[1] for x in a.clips())
    close_level = lambda: a.tap('^Închide$', must=False, sec=3)
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(6)
    a.gps.kmh = 40; time.sleep(30); a.gps.hdg = 90; time.sleep(30); a.gps.kmh = 0; time.sleep(4); close_level()
    a.check(not a.find('^Pauză$'), 'nu mai există pauză')
    a.tap('^Stop$'); time.sleep(2); a.shot('intrebare'); a.tap('(?i)^Stop$'); time.sleep(20); a.shot('rezumat'); a.say(a.texts())
    a.check(bool(a.wait('^Întoarce-te pe traseu$', 15)), 'rezumatul are butonul de întoarcere')
    a.land(True); a.land(False)
    n0 = size(); time.sleep(12); a.check(size() == n0, 'după Stop nu filmează')
    # noaptea: aplicația închisă de tot; dimineața telefonul e la jumătatea traseului
    a.stop(); time.sleep(4); a.gps.hdg = 270; a.gps.kmh = 40; time.sleep(18); a.gps.kmh = 0
    a.start(); time.sleep(15); a.shot('dimineata')
    a.check(bool(a.wait('^Pornește$', 20)), 'dimineața nimic nu e pornit')
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(8); close_level()
    a.tap('^Întoarcere$'); time.sleep(6); a.shot('alege-traseul'); a.say(a.texts())
    a.check(bool(a.find('ești pe el|de tine')), 'traseul salvat apare cu distanța până la el')
    a.tap('ești pe el|de tine'); a.gps.kmh = 25; time.sleep(8); a.shot('inapoi-de-la-jumatate'); a.say(a.texts())
    a.check(bool(a.wait('până la start', 10)), 'întoarcerea pornește de la jumătatea traseului salvat')
    # aplicația închisă în plină întoarcere
    a.stop(); time.sleep(3); a.start(); time.sleep(15); a.shot('intoarcere-dupa-repornire'); a.say(a.texts())
    a.check(bool(a.wait('până la start', 20)), 'drumul înapoi continuă după repornire')
    a.gps.kmh = 0


def mini_drag(a):
    """ținută apăsat, harta mică merge după deget, rămâne acolo după repornire și se apasă în continuare"""
    at = lambda: (lambda n: n and ((n['b'][0] + n['b'][2]) // 2, (n['b'][1] + n['b'][3]) // 2))(a.find('^Harta pe tot ecranul$'))
    w, h = a.d.window_size(); start = at()
    if not a.check(bool(start), 'harta mică e pe ecran înainte de mutare'): return
    sh(f'input swipe {start[0]} {start[1]} {start[0]} {start[1] - h // 5} 200'); time.sleep(2)
    a.check(at() == start and not a.settings().get('miniMapPos'), 'o tragere scurtă nu o mută')
    to = (int(w * .7), int(h * .4)); sh(f'input draganddrop {start[0]} {start[1]} {to[0]} {to[1]} 1200'); time.sleep(3); a.shot('mica-mutata')
    now = at(); a.say('harta mică', start, to, now, a.settings().get('miniMapPos'))
    a.check(bool(now) and abs(now[0] - to[0]) < w * .06 and abs(now[1] - to[1]) < h * .06, 'ținută apăsat, harta mică merge unde o duc')
    a.check(not a.find('^Harta plată$'), 'mutarea nu deschide harta mare')
    a.tap('^Harta pe tot ecranul$'); a.check(bool(a.wait('^Harta plată$', 15)), 'imediat după mutare, apăsarea deschide harta mare'); a.back(); time.sleep(3)
    a.land(True); time.sleep(3); a.shot('mica-mutata-landscape'); a.check(bool(at()), 'în landscape harta mică are locul ei'); a.land(False); time.sleep(2)
    a.put(lambda s: None); a.wait('^Harta pe tot ecranul$', 25); time.sleep(4); again = at()
    a.check(bool(again and now) and abs(again[0] - now[0]) < 12 and abs(again[1] - now[1]) < 12, 'locul se ține minte după repornire')
    a.tap('^Harta pe tot ecranul$'); a.check(bool(a.wait('^Harta plată$', 15)), 'mutată, apăsarea deschide tot harta mare'); a.back(); time.sleep(3)
    a.put(lambda s: s.pop('miniMapPos', None))


def mini_map(a):
    """harta mică peste cameră în fiecare temă, apoi camera oprită: 2D / 3D, perspectiva cu două degete, ținute minte"""
    a.wait('^Harta mică$', 25); a.gps.kmh = 50; time.sleep(4)
    a.check(not a.find('^Harta pe tot ecranul$'), 'harta mică e oprită din start')
    a.tap('^Harta mică$'); time.sleep(12); a.shot('mica'); a.check(bool(a.find('^Harta pe tot ecranul$')), 'butonul arată harta mică')
    a.check(a.settings().get('miniMap') is True, 'harta mică se ține minte')
    a.tap('^Harta pe tot ecranul$'); time.sleep(8); a.shot('mica-deschisa'); a.check(bool(a.find('^Harta plată$')), 'apăsată, harta mică se deschide mare')
    a.back(); time.sleep(3)
    mini_drag(a)
    for th in THEMES:
        a.put(lambda s: s.update(uiTheme=th)); a.check(bool(a.wait('^Harta pe tot ecranul$', 25)), f'{th}: harta mică e la loc după repornire')
        time.sleep(9); a.shot(f'mica-{th}-portret'); a.land(True); time.sleep(8); a.shot(f'mica-{th}-landscape'); a.land(False); time.sleep(1)
    a.put(lambda s: (s.update(uiTheme='carbon'), s.setdefault('cameraOff', {}).update(view='map'))); a.wait('^Oprește camera$', 25); time.sleep(4)
    a.tap('^Oprește camera$'); time.sleep(12); a.shot('oprita-3d'); a.check(not a.find('^Harta mică$'), 'cu camera oprită harta e deja mare')
    tilt = lambda: a.settings()['offroad'].get('mapView', {}).get('tilt')
    a.two_fingers(0.40, 0.48); time.sleep(4); a.shot('inclinare-putin'); one = tilt(); a.say('înclinare', one)
    a.check(one is not None and 40 < one < 75, 'două degete în jos coboară perspectiva')
    a.check(not a.find('^Înapoi la mașină$'), 'cu două degete harta rămâne pe mașină')
    a.two_fingers(0.40, 0.55); time.sleep(4); a.shot('fara-cer'); two = tilt(); a.say('înclinare', two)
    a.check(None not in (one, two) and two < one - 5, 'mai jos: se vede tot mai de sus')
    a.two_fingers(0.62, 0.34); time.sleep(4); a.shot('cer-la-loc'); up = tilt(); a.say('înclinare', up); a.check(None not in (up, two) and up > max(two + 5, 60), 'în sus trece de 60 de grade, cerul se întoarce')
    a.two_fingers(0.40, 0.50); time.sleep(4); last = tilt()
    a.put(lambda s: None); a.wait('^Oprește camera$|^Pornește camera$', 25); time.sleep(4)
    if a.find('^Oprește camera$'): a.tap('^Oprește camera$')
    time.sleep(12); a.shot('dupa-repornire'); a.check(tilt() == last, 'înclinarea se ține minte după repornire')
    a.tap('^Harta plată$'); time.sleep(4); a.shot('oprita-2d'); a.check(a.settings()['offroad'].get('map3d') is False, 'butonul 2D merge și cu camera oprită')
    a.land(True); time.sleep(4); a.shot('oprita-2d-landscape'); a.tap('^Harta 3D$'); time.sleep(5); a.shot('oprita-3d-landscape'); a.land(False)


def line(s):
    """polyline cu 6 zecimale, cum o dă Valhalla"""
    out, i, v = [], 0, [0, 0]
    while i < len(s):
        for k in (0, 1):
            r = shift = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << shift; shift += 5
                if b < 32: break
            v[k] += ~(r >> 1) if r & 1 else r >> 1
        out.append((v[0] / 1e6, v[1] / 1e6))
    return out


def navigate(a):
    """descarcă rutele, caută vf. Leaota, alege drumul, merge pe el, iese de pe el; trasee marcate; apoi la fel în Offroad, lângă vârf"""
    sample = json.load(open(os.path.join(os.path.dirname(__file__), '../nav-app/sample.json')))
    road = line(json.loads(sample['route'])['trip']['legs'][0]['shape'])
    walk = line(json.loads(sample['walk'])['trip']['legs'][0]['shape'])
    a.gps.lat, a.gps.lon = road[0]; a.gps.alt = 700; a.gps.kmh = 0; time.sleep(5)
    both = lambda n, wait=2: (time.sleep(wait), a.shot(f'{n}-portret'), a.say(a.texts()), a.land(True), time.sleep(wait), a.shot(f'{n}-landscape'), a.land(False), time.sleep(1))
    field = lambda: next((n for n in a.nodes() if 'EditText' in (n['cls'] or '')), None)
    def write(q):
        n = a.wait('^Caută', 5) or field(); sh(f"input tap {(n['b'][0] + n['b'][2]) // 2} {(n['b'][1] + n['b'][3]) // 2}"); time.sleep(2)
        sh('input text ' + q.replace(' ', '%s')); time.sleep(3)
    a.tap('^Acces rapid$'); a.scroll_to('^Navigație$', 6); a.tap('^Navigație$'); time.sleep(3); a.shot('fara-fisier'); a.say(a.texts())
    a.tap('^Descarcă$'); time.sleep(5); a.shot('descarcare')
    if not a.check(bool(a.wait('^Trasee marcate$', 400)), 'fișierul de navigație se descarcă'): a.say(a.texts()); return
    a.say(sh(f'ls -la {FILES}/offroad-map')); a.shot('cautare')
    # o adresă întreagă: numărul casei nu e pe hartă și nu are voie să golească lista
    write('bd Unirii nr 10 Bucuresti'); a.shot('cautare-adresa'); a.say(a.texts())
    a.check(bool(a.find('Bulevardul Unirii')), 'găsește strada dintr-o adresă cu număr'); a.check(bool(a.find('Bulevardul Unirii 10|numere de case|nu e pe hartă')), 'găsește numărul casei sau spune că nu îl are')
    sh('input keyevent KEYCODE_MOVE_END ' + 'KEYCODE_DEL ' * 30); time.sleep(2)
    write('vf Leaota'); a.shot('cautare-leaota'); a.say(a.texts())
    a.check(bool(a.find(r'2\.?133')), 'găsește vf. Leaota, 2133 m'); a.land(True); time.sleep(2); a.shot('cautare-landscape'); a.land(False)
    a.tap(', Leaota, Vârf'); t0 = time.time(); ok = a.wait('^Recomandat$', 90); a.say(f'rutele în {time.time() - t0:.0f} s')
    a.check(bool(ok), 'calculează drumurile'); time.sleep(6); both('alegere')
    a.say(sh(f'ls -la {FILES}/offroad-map; du -sm {FILES}/offroad-map'))
    a.check(bool(a.find('^Cu mașina, apoi pe jos$')), 'recomandă mașina, apoi pe jos')
    n = a.scroll_to('^Pornește navigația$', 6); a.check(bool(n), 'are butonul de pornire'); a.tap('^Pornește navigația$'); time.sleep(3)
    a.check(bool(a.find('până la Leaota')), 'navigația pornește'); a.gps.path = road[1:]; a.gps.kmh = 30; both('mers', 25)
    a.check(bool(a.wait('DJ725|DN72A', 60)), 'spune virajul următor'); a.shot('viraj'); a.tap('^Harta pe tot ecranul$'); both('mers-harta', 8); a.back(); time.sleep(2)
    time.sleep(20); a.shot('dupa-viraj'); a.say(a.texts())
    # ieșit de pe drum: trebuie alt drum, nu cel vechi
    a.gps.path = None; a.gps.hdg = 200; a.gps.kmh = 60; seen = []
    for _ in range(25): seen += a.texts(); time.sleep(1)
    a.shot('iesit'); a.say(sorted(set(seen))); a.check(any(re.search('DC|DJ|50 m: ', t) and 'DN72A' not in t for t in seen) or any('dreapta pentru a rămâne' in t for t in seen), 'ieșit de pe rută, primește alte indicații'); a.gps.kmh = 0
    # capătul drumului, apoi poteca
    a.tap('^Oprește navigația$'); time.sleep(2); a.check(not a.find('până la Leaota'), 'navigația se oprește')
    a.gps.lat, a.gps.lon = road[-12]; time.sleep(5)
    a.tap('^Acces rapid$'); a.scroll_to('^Navigație$', 6); a.tap('^Navigație$'); time.sleep(4); a.shot('cautare-a-doua'); write('vf Leaota'); a.tap(', Leaota, Vârf'); a.wait('^Recomandat$', 60); time.sleep(4); a.shot('aproape'); a.say(a.texts())
    a.back(); time.sleep(1); a.check(bool(a.find('^Trasee marcate$')), 'Înapoi duce la căutare'); a.tap('^Trasee marcate$'); time.sleep(3); a.shot('trasee'); a.say(a.texts())
    a.tap('Vârful Leaota', 40); a.check(bool(a.wait('^Recomandat$', 60)), 'drumul până la traseul marcat'); time.sleep(5); a.shot('traseu-marcat'); a.say(a.texts()); a.back()
    if not a.find('^Acces rapid$'): a.back(); time.sleep(1)
    a.check(bool(a.find('^Acces rapid$')), 'Înapoi închide căutarea')
    # locurile peste imagine, în Zi și în Offroad, cu mașina aleasă
    a.gps.alt = 1900; a.gps.path = road[-12:] + walk; a.gps.kmh = 8; time.sleep(12); both('fara-repere-pe-drum', 1)
    a.put(lambda s: s['offroad'].update(vehicle={'id': 'jeep-wrangler-4', 'color': 'orange', 'drive': '4x4'})); a.wait('^Acces rapid$', 30); time.sleep(4)
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(10); a.tap('^Închide$', must=False); a.check(bool(a.find('^Navigație$')), 'navigația are buton pe ecranul Offroad'); both('offroad'); a.tap('^Alege mașina$'); time.sleep(2); both('masina'); a.back(); time.sleep(1); in_mount(a, False)
    if a.find('^Schimbă mașina$'): a.tap('^Închide$', must=False)
    a.tap('^Camera pe tot ecranul$'); both('offroad-camera'); a.tap('^Ascunde vârfurile și reperele$'); time.sleep(1); a.shot('offroad-fara-repere'); a.check(a.settings()['nav']['sights'] is False, 'reperele se opresc de pe camera din Offroad'); a.tap('^Harta pe tot ecranul$', must=False); time.sleep(8); a.shot('offroad-harta'); a.say(a.texts())
    if a.tap('^Navigație$'): time.sleep(3); both('offroad-cautare')


def sights(a):
    """vârfurile pe camera din Offroad pornind fără fișierul lor, ca la prima folosire; apoi marca și modelul mașinii"""
    field = lambda: next((n for n in a.nodes() if 'EditText' in (n['cls'] or '')), None)
    car = lambda: a.settings()['offroad'].get('vehicle', {})
    # pe Leaota, mergând încet: vârful Omu și refugiile sunt în jur
    a.gps.lat, a.gps.lon, a.gps.alt, a.gps.kmh = 45.3170, 25.3060, 2050, 8
    time.sleep(5); a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(10); a.tap('^Închide$', must=False); a.shot('offroad'); a.say(a.texts())
    a.tap('^Camera pe tot ecranul$'); a.check(bool(a.wait('au nevoie de fișierul de navigație', 15)), 'camera spune că lipsește fișierul cu vârfuri'); a.shot('fara-fisier')
    a.check(bool(a.find('^Arată vârfurile și reperele$')), 'fără fișier, butonul e stins'); a.tap('^Arată vârfurile și reperele$')
    a.check(bool(a.wait('^Navigație, România$', 8)), 'butonul duce la descărcare'); a.shot('descarcare'); a.back(); time.sleep(1)
    a.back(); time.sleep(2); a.tap('^Vârfuri pe imaginea camerei$'); a.check(bool(a.wait('^Navigație, România$', 8)), 'butonul de lângă busolă duce la descărcare')
    a.tap('^Descarcă$'); ok = a.wait('^Deschide camera pe tot ecranul$', 400)
    if not a.check(bool(ok), 'fișierul se descarcă'): a.shot('descarcare-esuata'); a.say(a.texts()); return
    a.shot('descarcat'); a.scroll_to('^Deschide camera pe tot ecranul$', 4); a.tap('^Deschide camera pe tot ecranul$')
    a.check(bool(a.wait('^Ascunde vârfurile și reperele$', 10)), 'cu fișierul, butonul e aprins')
    seen = []
    for hdg in range(0, 360, 45):
        a.gps.hdg = hdg; time.sleep(6); seen += [t for t in a.texts() if re.search(r' m · [\d.,]+ k?m$', t)]
        a.shot(f'varfuri-{hdg}')
        if len(set(seen)) > 2: break
    a.say(sorted(set(seen))); a.check(bool(seen), 'numele vârfurilor apar peste imagine'); a.land(True); time.sleep(3); a.shot('varfuri-landscape'); a.land(False); time.sleep(2)
    # aceleași vârfuri la orizontul hărții 3D
    a.tap('^Harta pe tot ecranul$|^Harta mică$', must=False); time.sleep(12); on = lambda: [t for t in a.texts() if re.search(r' m · [\d.,]+ k?m$', t)]
    a.check(bool(a.find('^Ascunde vârfurile$')), 'harta 3D are butonul de vârfuri')
    # prima apăsare le ascunde și închide oferta de descărcare, sub care nu s-ar vedea
    a.tap('^Ascunde vârfurile$'); time.sleep(1); a.tap('^Arată vârfurile$'); time.sleep(4); a.shot('harta-varfuri'); a.say(on()); a.check(bool(on()), 'vârfurile apar la orizontul hărții')
    a.land(True); time.sleep(6); a.shot('harta-varfuri-landscape'); a.say(on()); a.land(False); time.sleep(3)
    a.tap('^Ascunde vârfurile$'); time.sleep(2); a.check(not on(), 'butonul le ascunde'); a.tap('^Arată vârfurile$'); time.sleep(2); a.check(bool(on()), 'butonul le arată la loc'); a.back(); time.sleep(2)
    if a.find('^Ascunde vârfurile și reperele$'): a.back(); time.sleep(2)
    a.gps.kmh = 0
    # marca, apoi modelul
    a.tap('^Alege mașina$'); a.check(bool(a.wait('^Marca$', 8)), 'lista mărcilor e deschisă'); a.shot('marci')
    a.tap('^Dacia$'); time.sleep(2); a.shot('modele'); a.scroll_to('^Spring$', 6); a.tap('^Spring$'); time.sleep(2); a.shot('masina-aleasa')
    a.check(car().get('id') == 'dacia-spring', 'modelul ales se salvează')
    # un model care nu e în listă
    a.tap('^Schimbă mașina$'); time.sleep(1); n = field(); sh(f"input tap {(n['b'][0] + n['b'][2]) // 2} {(n['b'][1] + n['b'][3]) // 2}"); time.sleep(2); sh('input text Rover%s75'); time.sleep(2); a.shot('model-scris')
    a.scroll_to('^Alt model: îl scriu eu$', 4); a.tap('^Alt model: îl scriu eu$'); time.sleep(2); a.scroll_to('^Sedan$', 6); a.tap('^Sedan$'); time.sleep(2); a.shot('masina-scrisa')
    a.check(car().get('id') == 'any-sedan' and car().get('name') == 'Rover 75', 'modelul scris de mână se salvează')
    a.back(); time.sleep(1); a.shot('offroad-masina'); a.land(True); time.sleep(2); a.shot('offroad-masina-landscape'); a.land(False)


def flow(a):
    """harta în mers, filmată: ecran mic și camera oprită, ca emulatorul fără placă video să apuce să deseneze"""
    a.put(lambda s: s.setdefault('cameraOff', {}).update(view='map')); a.wait('^Oprește camera$', 25); time.sleep(4)
    a.tap('^Oprește camera$'); sh('wm size 360x760; wm density 160'); time.sleep(8)
    a.gps.kmh = 60; time.sleep(25); a.shot('harta-3d'); a.film('mers-3d', 10)
    a.gps.hdg = 40; a.film('curba-3d', 6)
    a.put(lambda s: s['offroad'].update(map3d=False)); a.wait('^Oprește camera$|^Pornește camera$', 25); time.sleep(4)
    if a.find('^Oprește camera$'): a.tap('^Oprește camera$')
    time.sleep(15); a.shot('harta-2d'); a.film('mers-2d', 10)
    sh('wm size reset; wm density reset')


def slope(a):
    """„4x4 recomandat”: aceeași urcare de 18% fără hartă (prag 20%) și cu harta descărcată (drum de pământ, prag 15%)"""
    def climb(percent):
        # un drum de pământ drept, de 775 m, din drum.pmtiles (bucată din harta României)
        a.gps.kmh = 0; a.gps.lat, a.gps.lon, a.gps.hdg, a.gps.alt, a.gps.slope = 45.65438, 25.47400, -57.4, 700.0, 0
        time.sleep(8); a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(6)
        a.gps.kmh = 12; time.sleep(25); a.gps.slope = percent; seen = []
        for _ in range(14):
            seen += [t for t in a.texts() if '4x4 recomandat' in t]; time.sleep(1)
            if seen: break
        time.sleep(1); a.say(percent, seen[:2]); return seen[0] if seen else ''
    def again(fn=lambda s: None):
        a.gps.kmh = 0; a.gps.slope = 0
        a.put(lambda s: (s['offroad'].update(enabled=False), fn(s))); sh(f'rm -f {FILES}/offroad/current.csv'); a.wait('^Acces rapid$', 25); time.sleep(4)
    got = climb(18); a.shot('panta-18-fara-harta'); a.check(not got, 'fără hartă, 18% nu dă mesaj')
    again(); got = climb(24); a.shot('panta-24-fara-harta'); a.check('urcare de 2' in got and 'drum' not in got, 'fără hartă, 24% dă „4x4 recomandat”')
    own = sh(f'stat -c %U:%G {FILES}').strip(); d = f'{FILES}/offroad-map'; size = os.path.getsize('tools/e2e/drum.pmtiles')
    sh(f'mkdir -p {d}'); adb('push', 'tools/e2e/drum.pmtiles', f'{d}/romania-proba.pmtiles')
    open('/tmp/state.json', 'w').write(json.dumps({'file': {'version': 'proba', 'bytes': size}})); adb('push', '/tmp/state.json', f'{d}/state.json')
    sh(f'chown -R {own} {d}; chmod 700 {d}; restorecon -R {d}')
    again(); got = climb(18); a.shot('panta-18-pamant'); a.land(True); a.shot('panta-18-pamant-landscape'); a.land(False)
    a.check('urcare de 1' in got and 'drum de pământ' in got, 'pe drum de pământ din hartă, 18% dă mesajul')
    a.gps.slope = 0; time.sleep(45); a.shot('dupa-panta'); a.check(not a.find('4x4 recomandat'), 'după pantă mesajul dispare')
    again(lambda s: s['offroad'].update(fourByFour=False)); got = climb(24); a.check(not got, 'oprit din setări, tace')
    a.tap('^Setări$'); a.scroll_to('^Offroad$', 14); a.tap('^Offroad$'); time.sleep(2); a.scroll_to('^Anunță când e recomandat 4x4$', 10); a.shot('setarea')
    # același drum, cu GPS-ul 4 m alături: linia și mașina trebuie să stea pe el
    a.back(); again(); a.gps.lat, a.gps.lon = 45.65438 + 3.03e-5, 25.47400 + 2.77e-5; time.sleep(6)
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(6); a.gps.kmh = 25; time.sleep(50); a.tap('^Arată harta în busolă$'); time.sleep(3); a.tap('^Harta pe tot ecranul$'); time.sleep(8); a.shot('linia-pe-drum-3d')
    a.tap('^Harta plată$'); time.sleep(3)
    for _ in range(3): a.tap('^Apropie$', must=False); time.sleep(1)
    time.sleep(3); a.shot('linia-pe-drum-2d'); a.land(True); a.shot('linia-pe-drum-landscape'); a.land(False)
    a.gps.kmh = 0; a.gps.slope = None


def old_roots(a):
    """rădăcinile de certificate din Android 7.0 în locul celor din emulator: serverele Let's Encrypt trebuie să meargă
    doar cu cele puse în aplicație (dashcam_roots.crt). Emulatorul Android 7 nu pornește pe GitHub."""
    d = '/tmp/a7roots'; os.makedirs(d, exist_ok=True)
    subprocess.run(f'curl -fsSL https://android.googlesource.com/platform/system/ca-certificates/+archive/refs/tags/android-7.0.0_r1/files.tar.gz | tar xz -C {d}', shell=True, check=True)
    adb('push', d, '/data/local/tmp/'); store = '/system/etc/security/cacerts'
    a.say(sh(f'mount -t tmpfs tmpfs {store} && cp /data/local/tmp/a7roots/* {store}/ && chmod 755 {store} && chmod 644 {store}/* && chcon -R u:object_r:system_file:s0 {store}; ls {store} | wc -l'))
    first_run(a)


def old_tls(a):
    seen = sh(f'ls /proc/{a.pid()}/root/system/etc/security/cacerts | wc -l').strip(); a.say('rădăcini văzute de aplicație', seen)
    a.check(seen == str(len(os.listdir('/tmp/a7roots'))), 'aplicația vede doar rădăcinile din Android 7.0')
    a.put(lambda s: s['offroad'].update(enabled=False)); a.wait('^Setări$', 25); time.sleep(4)
    a.tap('^Setări$'); a.scroll_to('^Sistem$', 14); a.tap('^Sistem$'); time.sleep(2); a.scroll_to('^Descarcă$', 6); a.shot('harta-inainte'); a.tap('^Descarcă$'); time.sleep(3)
    if a.find('^Descarci pe datele mobile'): a.tap('^DESCARCĂ$|^Descarcă$'); time.sleep(3)
    got = a.wait('se descarcă: [1-9]', 60); time.sleep(2); a.shot('harta-se-descarca'); a.say([t for t in a.texts() if 'descarc' in t.lower() or 'fetch' in t])
    a.check(bool(got), 'harta se descarcă de pe GitHub (ISRG Root X1)')


def no_frames(a):
    """pe emulatorul cu Android 9 codorul video nu primește cadre: aplicația trebuie să observe, nu să arate REC degeaba"""
    a.wait('^Pornește$', 25); a.tap('^Pornește$'); time.sleep(40); a.shot('fara-cadre'); a.say(a.texts()); a.say('buclă', a.clips())
    seen = 'Recorder blocat' in open(f'{a.out}/logcat.txt', 'rb').read().decode('utf-8', 'replace')
    a.check(bool(a.clips()) or seen, 'fără imagine de la cameră, aplicația observă și reface camera')
    a.stop_rec(must=False); time.sleep(8)


def camera_off(a):
    """camera oprită: poza neterminată nu dă eroare, apoi harta sau panoul, în toate modurile; jurnalul de debug"""
    a.wait('^Pornește$', 25); time.sleep(6); a.gps.kmh = 45
    a.tap('^Fotografie$'); a.tap('^Oprește camera$'); seen = []
    for _ in range(6): seen += a.texts(); time.sleep(0.5)
    a.shot('oprita-dupa-poza'); a.check(not any('Eroare la poză' in t for t in seen), 'camera oprită în timpul pozei nu dă eroare')
    time.sleep(14); a.shot('harta-portret'); a.say(a.texts())
    a.check(bool(a.find('^Panou cu senzori$')), 'camera oprită arată harta')
    a.land(True); time.sleep(3); a.shot('harta-landscape'); a.land(False)
    a.tap('^Panou cu senzori$'); time.sleep(4); a.shot('panou-portret'); a.say(a.texts())
    a.check(bool(a.find('^Arată harta$')) and bool(a.find('Altitudine')), 'panoul cu senzori se vede')
    n, m = a.find('^Telefon: '), a.find('^Precizie GPS: ')
    a.check(bool(n) and bool(m) and abs(n['b'][1] - m['b'][1]) < 4, 'ultima pastilă stă pe rândul ei')
    a.check(not a.find('OBD|Turație'), 'fără OBD nu apare nimic de la mașină')
    # mutarea casetelor cu degetul ținut apăsat; o derulare scurtă nu mută nimic
    mid = lambda n: ((n['b'][0] + n['b'][2]) // 2, (n['b'][1] + n['b'][3]) // 2)
    (x, y), (x2, y2) = mid(a.find('^Altitudine: ')), mid(a.find('^Precizie GPS: '))
    sh(f'input swipe {x} {y} {x} {y - 200} 150'); time.sleep(1)
    a.check(not a.settings()['cameraOff'].get('order'), 'derularea nu mută casetele')
    (x, y), (x2, y2) = mid(a.find('^Altitudine: ')), mid(a.find('^Precizie GPS: '))
    sh(f'input draganddrop {x} {y} {x2} {y2} 1500'); time.sleep(2); a.shot('caseta-mutata')
    order = a.settings()['cameraOff'].get('order') or []; a.say('ordine', order)
    a.check('altitude' in order and 'gps' in order and order.index('altitude') > order.index('gps'), 'caseta mutată cu degetul rămâne la locul nou')
    n, m = a.find('^Altitudine: '), a.find('^Precizie GPS: '); a.check(bool(n) and bool(m) and n['b'][1] > m['b'][1], 'caseta se vede la locul nou')
    a.land(True); time.sleep(3); a.shot('panou-landscape'); a.land(False)
    a.put(lambda s: (s['obd'].update(enabled=True), s['cameraOff'].update(tiles={'clock': True, 'storage': True}))); time.sleep(3)
    a.wait('^Oprește camera$|^Pornește camera$', 25); time.sleep(4)
    if a.find('^Oprește camera$'): a.tap('^Oprește camera$'); time.sleep(5)
    w, h = a.d.window_size(); a.shot('panou-plin-portret'); sh(f'input swipe {w//2} {int(h*.85)} {w//2} {int(h*.4)} 400'); time.sleep(1); a.shot('panou-plin-jos'); a.check(bool(a.find('OBD neconectat')), 'cu OBD pornit apar valorile mașinii')
    a.land(True); time.sleep(3); a.shot('panou-plin-landscape'); a.land(False)
    a.put(lambda s: (s['obd'].update(enabled=False), s['cameraOff'].update(view='map', tiles={})))
    # bordul OBD: ales din Acces rapid; fără mașină rămâne harta, cu mașina (simulată în build-ul de test) apar cadranele, iar după deconectare iar harta
    off = lambda: (a.wait('^Oprește camera$|^Pornește camera$', 25), time.sleep(4), a.find('^Oprește camera$') and a.tap('^Oprește camera$'), time.sleep(6))
    off(); a.tap('^Acces rapid$'); time.sleep(2); a.shot('acces-rapid-camera-oprita'); a.tap('^Bord OBD$'); time.sleep(1); a.shot('acces-rapid-bord-obd')
    a.check(a.settings()['cameraOff'].get('view') == 'obd' and bool(a.find('Mașina nu e conectată prin OBD')), 'Acces rapid alege bordul OBD și spune că mașina lipsește')
    a.back(); time.sleep(3); a.check(bool(a.find('^Panou cu senzori$')) and not a.find('^Turație: '), 'fără mașină conectată se vede harta')
    a.put(lambda s: s['obd'].update(enabled=True, address='e2e-75', name='test')); off(); a.shot('bord-obd-portret'); a.say(a.texts())
    a.check(bool(a.find(r'^Turație: \d')) and bool(a.find('^Viteză: 62')), 'cu mașina conectată se vede bordul OBD'); a.check(not a.find('^Altitudine'), 'bordul OBD nu are senzorii telefonului')
    a.land(True); time.sleep(3); a.shot('bord-obd-landscape'); a.land(False); time.sleep(75); a.shot('bord-obd-deconectat')
    a.check(not a.find('^Turație: ') and bool(a.find('^Panou cu senzori$')), 'după deconectare revine harta')
    a.put(lambda s: (s['obd'].update(enabled=False, address='', name=''), s['cameraOff'].update(view='map')))
    # harta sub fiecare temă
    for th in THEMES:
        a.put(lambda s: s.update(uiTheme=th)); a.wait('^Oprește camera$|^Pornește camera$', 25); time.sleep(3)
        if a.find('^Oprește camera$'): a.tap('^Oprește camera$')
        time.sleep(9); a.shot(f'harta-{th}-portret'); a.land(True); time.sleep(2); a.shot(f'harta-{th}-landscape'); a.land(False)
    a.put(lambda s: s.update(uiTheme='slate'))
    # fără internet și fără hartă descărcată: panoul, singur
    sh('svc wifi disable'); sh('svc data disable'); time.sleep(3)
    a.wait('^Oprește camera$|^Pornește camera$', 25)
    if a.find('^Oprește camera$'): a.tap('^Oprește camera$')
    a.check(bool(a.wait('^Arată harta$', 40)), 'fără internet harta lasă locul panoului'); a.shot('fara-internet'); sh('svc wifi enable'); sh('svc data enable'); time.sleep(5)
    # Offroad: harta în busolă, panoul peste ecran
    a.put(lambda s: s['cameraOff'].update(view='map')); a.wait('^Oprește camera$', 25); time.sleep(4); a.gps.kmh = 25
    a.tap('^Acces rapid$'); a.tap('Mod Offroad'); time.sleep(8); a.shot('offroad-camera')
    a.tap('^Oprește camera$'); time.sleep(12); a.shot('offroad-harta-in-busola'); a.say(a.texts())
    a.tap('^Panou cu senzori$'); time.sleep(4); a.shot('offroad-panou-portret'); a.check(bool(a.find('Înclinarea mașinii')), 'panoul Offroad arată și înclinarea')
    a.land(True); time.sleep(3); a.shot('offroad-panou-landscape'); a.land(False)
    a.back(); time.sleep(2); a.check(bool(a.find('^Panou cu senzori$')), 'Înapoi din panou duce la Offroad')
    a.tap('^Pornește camera$'); time.sleep(5); a.shot('offroad-camera-la-loc')


def debug_log(a):
    a.put(lambda s: s['offroad'].update(enabled=False)); a.wait('^Setări$', 25); time.sleep(4)
    log = sh(f'cat {FILES}/debug/*.log'); a.say('jurnal', len(log)); a.say(log[-3000:])
    a.check('pornire, versiunea' in log and 'cameră' in log, 'jurnalul de debug se scrie')
    a.tap('^Setări$'); a.scroll_to('^Trimite logul$', 14); a.shot('trimite-logul'); a.tap('^Trimite logul$'); time.sleep(8); a.shot('mail'); a.say(a.texts()); a.say(sh('dumpsys activity activities | grep -i resumed'))
    out = sh(f"head -c 600 {FILES.rsplit('/', 1)[0]}/cache/debug-log.txt"); a.say(out); a.check('IronGate Drive' in out, 'fișierul debug-log.txt e gata de trimis')


def exposure(a):
    """expunerea Auto: măsoară imaginea, mișcă EV-ul, iar valoarea ajunge la cameră (întrebăm Android-ul, nu aplicația)"""
    def log():
        time.sleep(4)
        return [l for l in sh(f'cat {FILES}/debug/*.log').splitlines() if ' expunere: ' in l]
    def index():
        got = re.findall(r'aeExposureCompensation \([0-9a-f]+\): int32\[1\]\s*\[(-?\d+)', sh('dumpsys media.camera'))
        return [int(x) for x in got]
    a.wait('^Pornește$', 25); time.sleep(12); first = log(); a.shot('auto-zi'); a.say(*['\n  ' + l for l in first[-12:]]); a.say('la cameră', index())
    a.check(any('drum ' in l for l in first), 'Auto are măsurători din imagine')
    a.check(any('camera a luat' in l for l in first), 'camera confirmă valoarea primită')
    a.check(not any('cerut' in l and 'camera are' in l for l in first), 'camera are valoarea cerută')
    a.check(bool(a.find('Auto')), 'pastila arată Auto')
    seen = {}
    for name, comp, mode in (('mai-luminos', 1.5, 'zi'), ('mai-intunecat', -1.5, 'zi'), ('noapte', None, 'noapte')):
        a.put(lambda s: (s.update(activeModeId=mode), s['exposureCtl'].update(comp=comp))); a.wait('^Pornește$', 25)
        evs = []
        for _ in range(8): time.sleep(2); evs += index()[:1]
        a.shot(name); a.say(name, 'la cameră', evs, *['\n  ' + l for l in log()[-10:]]); a.say(a.texts())
        seen[name] = evs
        if comp is None: a.check(bool(a.find('Auto')), f'{name}: Auto e pornit')
        else: a.check(len(set(evs)) == 1 and not a.find('^☀ Auto'), f'{name}: valoarea aleasă rămâne pe loc, Auto e oprit')
        a.check(bool(evs), f'{name}: Android spune ce compensare are camera')
    if seen['mai-luminos'] and seen['mai-intunecat']:
        a.check(min(seen['mai-luminos']) > 0 > max(seen['mai-intunecat']), 'rigla mută expunerea camerei în ambele sensuri')
    moves = [m.groups() for l in log() if (m := re.search(r'expunere: (\S+) -> (\S+) EV', l))]
    a.check(any(x != y for x, y in moves), 'Auto a schimbat singur expunerea după imagine')
    a.put(lambda s: (s.update(activeModeId='zi'), s['exposureCtl'].update(comp=None)))



def signs(a):
    """semnele pe bune: modelul publicat se descarcă, rulează pe camera emulatorului și citește semnul din poza de test"""
    log = lambda: (time.sleep(3), sh(f'cat {FILES}/debug/*.log'))[1]
    moved = lambda: log().count('se analizează imaginea de pe ecran')
    off = lambda: 'Semnele s-au oprit' in log()
    # fără internet: prima descărcare pică, iar când revine netul o reia singură aplicația, fără nicio atingere
    sh('cmd connectivity airplane-mode enable'); time.sleep(5)
    a.put(lambda s: s['signs'].update(enabled=True)); a.wait('^Pornește$', 40)
    a.check(bool(a.wait('^Semne: descărcarea a eșuat$', 120)), 'fără internet scrie pe ecran că descărcarea a eșuat'); a.shot('fara-internet')
    sh('cmd connectivity airplane-mode disable'); t0 = time.time()
    ok = a.wait('^Semne active$', 800)
    a.say('după', round(time.time() - t0), 's', a.texts()); a.shot('semne-active')
    a.check(bool(ok), 'modelul se descarcă singur după ce revine internetul, iar pastila arată Semne active')
    if not ok:
        a.start(); a.stop(); a.start(); a.wait('^Semne active$', 180)
    # telefonul chiar analizează, din cadrele camerei
    n0 = moved(); a.say('treceri pe imaginea de pe ecran', n0, 'oprite de aplicație', off())
    a.check(n0 == 0, 'semnele citesc cadrele camerei, nu imaginea de pe ecran')
    # în fundal și înapoi, de trei ori: camera nu trebuie declarată moartă la revenire
    for s in (15, 40, 75):
        sh('input keyevent 3'); time.sleep(s); a.start(); time.sleep(16)
        n = moved(); a.check(n == n0, f'după {s} s în fundal rămâne pe cadrele camerei'); n0 = n
        a.check(bool(a.wait('^Semne active$', 25)), f'după {s} s în fundal semnele merg din nou'); a.shot(f'inapoi-{s}')
    a.say('oprite de aplicație', off(), *['\n  ' + l for l in log().splitlines() if 'emn' in l][-25:])
    # modelul citește trecerea de pietoni din poza de test
    a.tap('^Setări$'); a.scroll_to('^Viteză, limite și semne$', 14); a.tap('^Viteză, limite și semne$')
    a.check(bool(a.scroll_to('^Testează modelul$', 14)), 'Setări: butonul Testează modelul'); a.tap('^Testează modelul$')
    r = a.wait('^Autotest: ', 120); a.say([t for t in a.texts() if 'odel' in t or 'Autotest' in t]); a.shot('autotest')
    a.check(bool(r) and bool(a.find('^Autotest: OK$')), 'modelul descărcat citește semnul din poza de test')


SUITES = {
    'expo': [first_run, exposure],
    'camoff': [first_run, camera_off, debug_log],
    'bg': [first_run, background],
    'route': [first_run, route_only],
    'auto': [first_run, auto_drive],
    'trip': [first_run, killed],
    'plates': [first_run, plates_gone],
    'guard': [first_run, cut_impact, role_change],
    'spare': [first_run_spare, auto_open, auto_park],
    'old': [first_run, quick, settings_pages, offroad, no_frames],
    'settings': [first_run, quick, settings_pages, menu_screens, stop_reason],
    'themes': [first_run, themes],
    'drive': [first_run, record, joints, killed, clips_screen, parking, live],
    'offroad': [first_run, offroad],
    'map': [first_run, offroad],
    'way': [first_run, way],
    'camp': [first_run, camp],
    'slope': [first_run, slope],
    'tls': [old_roots, old_tls],
    'flow': [first_run, flow],
    'nav': [first_run, navigate],
    'mini': [first_run, mini_map],
    'sights': [first_run, sights],
    'signs': [first_run, signs],
}
if __name__ == '__main__':
    suite, apk, out = sys.argv[1:4]
    a = App(apk, out)
    for fn in SUITES[suite]:
        part(a, fn)
    a.end()
