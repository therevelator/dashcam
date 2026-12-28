"""Etichetele MTSD -> clasele modelului.

- cele care există deja (0–73) primesc pozele reale din MTSD (mai ales clasele 44–73, care până
  acum erau doar sintetice);
- restul etichetelor frecvente devin clase noi (74+), cu nume în română și „tipul” semnului
  (pentru pictograma generică din aplicație: interdicție / avertizare / informare / obligare).
"""
import re

# eticheta de bază (fără --gN) -> clasa existentă
EXACT = {
    'regulatory--end-of-maximum-speed-limit-80': 6,
    'regulatory--no-overtaking': 9,
    'regulatory--no-overtaking-by-heavy-goods-vehicles': 10,
    'warning--crossroads-with-priority-to-the-right': 11,
    'regulatory--priority-road': 12,
    'regulatory--yield': 13,
    'regulatory--stop': 14,
    'regulatory--road-closed-to-vehicles': 15,
    'regulatory--road-closed': 15,
    'regulatory--no-heavy-goods-vehicles': 16,
    'regulatory--no-entry': 17,
    'warning--other-danger': 18,
    'warning--curve-left': 19,
    'warning--curve-right': 20,
    'warning--double-curve-first-left': 21,
    'warning--double-curve-first-right': 21,
    'warning--uneven-road': 22,
    'warning--road-bump': 22,
    'warning--slippery-road-surface': 23,
    'warning--road-narrows': 24,
    'warning--road-narrows-right': 24,
    'warning--road-narrows-left': 24,
    'warning--roadworks': 25,
    'warning--traffic-signals': 26,
    'warning--pedestrians-crossing': 27,
    'warning--children': 28,
    'warning--bicycles-crossing': 29,
    'warning--icy-road': 30,
    'warning--wild-animals': 31,
    'regulatory--end-of-prohibition': 32,
    'regulatory--turn-right-ahead': 33,
    'regulatory--turn-right': 33,
    'regulatory--turn-left-ahead': 34,
    'regulatory--turn-left': 34,
    'regulatory--go-straight': 35,
    'regulatory--go-straight-or-turn-right': 36,
    'regulatory--go-straight-or-turn-left': 37,
    'regulatory--keep-right': 38,
    'regulatory--keep-left': 39,
    'regulatory--roundabout': 40,
    'regulatory--end-of-no-overtaking': 41,
    'regulatory--no-stopping': 47,
    'regulatory--no-parking': 48,
    'regulatory--no-parking-or-no-stopping': 47,
    'regulatory--one-way-straight': 49,
    'information--pedestrians-crossing': 50,
    'information--parking': 51,
    'regulatory--no-u-turn': 56,
    'regulatory--no-left-turn': 57,
    'regulatory--no-right-turn': 58,
    'regulatory--end-of-priority-road': 59,
    'regulatory--priority-over-oncoming-vehicles': 60,
    'regulatory--give-way-to-oncoming-traffic': 61,
    'information--dead-end': 62,
    'information--motorway': 63,
    'information--end-of-motorway': 64,
    'regulatory--no-pedestrians': 66,
    'regulatory--no-bicycles': 67,
    'regulatory--bicycles-only': 68,
    'information--bus-stop': 69,
    'warning--railroad-crossing': 70,
    'warning--railroad-crossing-with-barriers': 70,
    'warning--railroad-crossing-without-barriers': 70,
    'warning--domestic-animals': 71,
    'warning--steep-descent': 72,
    'warning--steep-ascent': 72,
    'warning--two-way-traffic': 73,
}
SPEED = {10: 54, 20: 0, 30: 1, 40: 44, 50: 2, 60: 3, 70: 4, 80: 5, 90: 45, 100: 7, 110: 55, 120: 8, 130: 46}

KIND = {'regulatory': 'reg', 'warning': 'warn', 'information': 'info', 'complementary': 'comp'}

# cuvinte -> română, pentru numele claselor noi (restul rămân în engleză, lizibil)
WORDS = {
    'no': 'interzis', 'entry': 'intrarea', 'left': 'stânga', 'right': 'dreapta', 'turn': 'viraj',
    'turns': 'viraje', 'straight': 'înainte', 'go': '', 'only': 'doar', 'parking': 'parcare',
    'stopping': 'oprire', 'pedestrians': 'pietoni', 'pedestrian': 'pietoni', 'crossing': 'trecere',
    'bicycles': 'biciclete', 'bicycle': 'biciclete', 'motorcycles': 'motociclete', 'vehicles': 'vehicule',
    'heavy': 'grele', 'goods': 'marfă', 'trucks': 'camioane', 'buses': 'autobuze', 'bus': 'autobuz',
    'lane': 'bandă', 'lanes': 'benzi', 'road': 'drum', 'roads': 'drumuri', 'end': 'sfârșit', 'of': '',
    'maximum': 'maximă', 'minimum': 'minimă', 'speed': 'viteză', 'limit': 'limită', 'height': 'înălțime',
    'width': 'lățime', 'weight': 'masă', 'length': 'lungime', 'priority': 'prioritate', 'oncoming': 'sens opus',
    'traffic': 'circulație', 'one': '', 'way': 'sens unic', 'keep': 'ocolire', 'roundabout': 'sens giratoriu',
    'curve': 'curbă', 'double': 'dublă', 'junction': 'intersecție', 'crossroads': 'intersecție',
    'with': 'cu', 'without': 'fără', 'gate': 'barieră', 'barriers': 'bariere', 'railroad': 'cale ferată',
    'level': 'nivel', 'tunnel': 'tunel', 'bridge': 'pod', 'narrows': 'îngustare', 'falling': 'cădere',
    'rocks': 'pietre', 'animals': 'animale', 'wild': 'sălbatice', 'domestic': 'domestice', 'children': 'copii',
    'school': 'școală', 'zone': 'zonă', 'residential': 'rezidențială', 'area': 'zonă', 'hospital': 'spital',
    'gas': 'benzinărie', 'station': 'stație', 'food': 'restaurant', 'telephone': 'telefon', 'airport': 'aeroport',
    'tram': 'tramvai', 'taxi': 'taxi', 'u-turn': 'întoarcere', 'overtaking': 'depășire', 'horn': 'claxon',
    'dangerous': 'periculoasă', 'danger': 'pericol', 'other': 'alt', 'slippery': 'alunecos', 'surface': '',
    'uneven': 'denivelat', 'bump': 'denivelare', 'hump': 'limitator', 'steep': 'pantă', 'descent': 'coborâre',
    'ascent': 'urcare', 'side': 'lateral', 'wind': 'vânt', 'merge': 'confluență', 'added': 'adăugată',
    'closed': 'închis', 'detour': 'ocolire', 'exit': 'ieșire', 'highway': 'autostradă', 'motorway': 'autostradă',
    'expressway': 'drum expres', 'trucks-only': 'doar camioane', 'dead': 'fără ieșire', 'pass': 'treci',
    'either': 'oricare', 'and': 'și', 'or': 'sau', 'ahead': 'înainte', 'loading': 'încărcare', 'stop': 'stop',
    'yield': 'cedează', 'give': 'cedează', 'to': '', 'the': '', 'at': 'la', 'in': 'în', 'on': 'pe',
    'emergency': 'urgență', 'information': 'informare', 'disabled': 'persoane cu dizabilități', 'persons': '',
    'camp': 'camping', 'camping': 'camping', 'services': 'servicii', 'trailer': 'remorcă', 'flood': 'inundație',
    'construction': 'lucrări', 'roadworks': 'lucrări', 'traffic-signals': 'semafor', 'signals': 'semafor',
}


def base(label: str) -> str:
    return re.sub(r'--g\d+$', '', label)


def mapped_class(label: str):
    """Clasa existentă pentru eticheta MTSD, sau None."""
    b = base(label)
    if b in EXACT:
        return EXACT[b]
    # eticheta dă direct clasa (prepare_roboflow.py, semne fără echivalent în EXACT)
    m = re.fullmatch(r'class--(\d+)', b)
    if m:
        return int(m.group(1))
    m = re.fullmatch(r'regulatory--maximum-speed-limit-(\d+)', b)
    if m and int(m.group(1)) in SPEED:
        return SPEED[int(m.group(1))]
    return None


def ro_name(label: str) -> str:
    b = base(label)
    if b in RO_NAMES:
        return RO_NAMES[b]
    kind, _, rest = b.partition('--')
    m = re.fullmatch(r'maximum-speed-limit-(\d+)', rest)
    if m:
        return f'Limită {m.group(1)}'
    m = re.fullmatch(r'end-of-maximum-speed-limit-(\d+)', rest)
    if m:
        return f'Sfârșit limită {m.group(1)}'
    m = re.fullmatch(r'minimum-speed-(\d+)', rest)
    if m:
        return f'Viteză minimă {m.group(1)}'
    words = []
    for w in rest.split('-'):
        t = WORDS.get(w, w)
        if t:
            words.append(t)
    s = ' '.join(words).strip() or rest
    return s[0].upper() + s[1:]


def kind_of(label: str) -> str:
    return KIND.get(label.split('--', 1)[0], 'info')


def speed_of(label: str):
    m = re.fullmatch(r'regulatory--(?:maximum-speed-limit|speed-limit-zone)-(\d+)', base(label))
    return int(m.group(1)) if m else None


# numele verificate de mână pentru clasele noi din modelul v3
RO_NAMES = {
    "regulatory--weight-limit-7.5t": "Interzis peste 7,5 t",
    "regulatory--axle-weight-limit": "Masă maximă pe axă",
    "regulatory--end-of-maximum-speed-limit": "Sfârșit limită",
    "regulatory--speed-limit-zone-20": "Limită 20 (zonă)",
    "regulatory--speed-limit-zone-30": "Limită 30 (zonă)",
    "regulatory--speed-limit-zone-50": "Limită 50 (zonă)",
    "regulatory--speed-limit-zone-60": "Limită 60 (zonă)",
    "regulatory--no-mopeds": "Interzis mopedelor",
    "regulatory--no-agricultural-vehicles": "Interzis tractoarelor",
    "information--end-of-living-street": "Sfârșit zonă rezidențială",
    "information--end-of-limited-access-road": "Sfârșit drum cu acces limitat",
    "regulatory--turn-left-or-right": "Viraj stânga sau dreapta",
    "information--taxi-rank": "Stație taxi",
    "warning--trams-crossing": "Tramvai",
    "warning--roundabout-ahead": "Presemnalizare sens giratoriu",
    "complementary--chevron-left": "Săgeată curbă stânga",
    "complementary--chevron-right": "Săgeată curbă dreapta",
    "regulatory--one-way-left": "Sens unic spre stânga",
    "complementary--distance": "Panou distanță",
    "regulatory--one-way-right": "Sens unic spre dreapta",
    "warning--texts": "Avertizare cu text",
    "complementary--obstacle-delineator": "Delimitator obstacol",
    "warning--junction-with-a-side-road-perpendicular-right": "Intersecție cu drum lateral dreapta",
    "complementary--go-right": "Panou direcție dreapta",
    "warning--traffic-merges-right": "Banda se unește din dreapta",
    "regulatory--height-limit": "Înălțime maximă",
    "warning--crossroads": "Intersecție",
    "regulatory--pass-on-either-side": "Ocolire pe ambele părți",
    "complementary--go-left": "Panou direcție stânga",
    "complementary--keep-left": "Ocolire pe stânga (panou)",
    "warning--junction-with-a-side-road-perpendicular-left": "Intersecție cu drum lateral stânga",
    "information--tram-bus-stop": "Stație tramvai/autobuz",
    "regulatory--no-turn-on-red": "Viraj interzis pe roșu",
    "warning--roundabout": "Sens giratoriu în față",
    "warning--school-zone": "Zonă școlară",
    "regulatory--maximum-speed-limit-25": "Limită 25",
    "warning--narrow-bridge": "Pod îngust",
    "regulatory--shared-path-pedestrians-and-bicycles": "Pistă comună pietoni și biciclete",
    "warning--turn-right": "Viraj la dreapta",
    "regulatory--pedestrians-only": "Doar pietoni",
    "regulatory--weight-limit": "Masă maximă",
    "warning--divided-highway-ends": "Sfârșit drum cu sens despărțit",
    "complementary--chevron-right-unsure": "Săgeată curbă dreapta (2)",
    "warning--winding-road-first-left": "Drum șerpuit, prima la stânga",
    "warning--height-restriction": "Înălțime limitată",
    "warning--stop-ahead": "Stop în față",
    "warning--winding-road-first-right": "Drum șerpuit, prima la dreapta",
    "complementary--turn-left": "Panou viraj stânga",
    "regulatory--maximum-speed-limit-35": "Limită 35",
    "complementary--extent-of-prohibition-area-both-direction": "Zona interdicției, ambele sensuri",
    "warning--pass-left-or-right": "Ocolire stânga sau dreapta",
    "information--hospital": "Spital",
    "information--disabled-persons": "Persoane cu dizabilități",
    "regulatory--maximum-speed-limit-55": "Limită 55",
    "warning--falling-rocks-or-debris-right": "Cădere de pietre",
    "complementary--maximum-speed-limit-45": "Panou limită 45",
    "regulatory--maximum-speed-limit-45": "Limită 45",
    "regulatory--no-motor-vehicles-except-motorcycles": "Interzis autovehiculelor, exceptând motocicletele",
    "regulatory--stop-here-on-red-or-flashing-light": "Oprește aici pe roșu",
    "regulatory--no-motorcycles": "Interzis motocicletelor",
    "warning--trucks-crossing": "Traversare camioane",
    "complementary--tow-away-zone": "Zonă de ridicare auto",
    "warning--railroad-intersection": "Intersecție cu calea ferată",
    "complementary--maximum-speed-limit-30": "Panou limită 30",
    "complementary--maximum-speed-limit-35": "Panou limită 35",
    "warning--junction-with-a-side-road-acute-left": "Intersecție cu drum lateral oblic stânga",
    "warning--turn-left": "Viraj la stânga",
    "warning--kangaloo-crossing": "Traversare canguri",
    "complementary--maximum-speed-limit-20": "Panou limită 20",
    "information--telephone": "Telefon",
    "regulatory--no-vehicles-carrying-dangerous-goods": "Interzis transporturilor periculoase",
    "regulatory--reversible-lanes": "Benzi reversibile",
    "information--limited-access-road": "Drum cu acces limitat",
    "regulatory--mopeds-and-bicycles-only": "Doar mopede și biciclete",
    "complementary--both-directions": "Panou ambele sensuri",
    "complementary--trucks": "Panou camioane",
    "regulatory--end-of-speed-limit-zone": "Sfârșit zonă cu limită de viteză",
    "warning--traffic-merges-left": "Banda se unește din stânga",
    "regulatory--lane-control": "Semnalizare benzi",
    "information--road-bump": "Limitator de viteză",
    "information--airport": "Aeroport",
    "regulatory--radar-enforced": "Control radar",
    "warning--horizontal-alignment-right": "Curbă la dreapta (panou)",
    "regulatory--left-turn-yield-on-green": "Viraj stânga, cedează pe verde",
    "regulatory--no-straight-through": "Interzis înainte",
    "warning--trail-crossing": "Traversare traseu",
    "information--highway-exit": "Ieșire de pe autostradă",
    "information--end-of-built-up-area": "Ieșire din localitate (panou)",
    "complementary--maximum-speed-limit-15": "Panou limită 15",
    "information--safety-area": "Zonă de siguranță",
    "information--bike-route": "Traseu pentru biciclete",
    "information--food": "Restaurant",
    "warning--junction-with-a-side-road-acute-right": "Intersecție cu drum lateral oblic dreapta",
    "regulatory--maximum-speed-limit-5": "Limită 5",
    "complementary--maximum-speed-limit-25": "Panou limită 25",
    "complementary--one-direction-right": "Panou sens dreapta",
    "complementary--one-direction-left": "Panou sens stânga",
    "complementary--turn-right": "Panou viraj dreapta",
    "warning--emergency-vehicles": "Vehicule de urgență",
    "regulatory--u-turn": "Întoarcere permisă",
    "information--children": "Copii",
    "warning--t-roads": "Intersecție în T",
    "complementary--maximum-speed-limit-55": "Panou limită 55",
    "warning--road-widens-right": "Drumul se lărgește la dreapta",
    "complementary--keep-right": "Panou ocolire dreapta",
    "complementary--pass-right": "Panou trecere pe dreapta",
    "complementary--trucks-turn-right": "Panou camioane viraj dreapta",
    "information--living-street": "Zonă rezidențială",
    "regulatory--maximum-speed-limit-led-100": "Limită 100 (electronic)",
    "regulatory--buses-only": "Doar autobuze",
    "regulatory--wrong-way": "Sens greșit",
    "warning--hairpin-curve-right": "Serpentină la dreapta",
    "warning--horizontal-alignment-left": "Curbă la stânga (panou)",
    "complementary--except-bicycles": "Exceptând bicicletele",
    "complementary--maximum-speed-limit-40": "Panou limită 40",
    "information--gas-station": "Benzinărie",
    "regulatory--dual-lanes-go-straight-on-left": "Benzi: înainte pe stânga",
    "warning--hairpin-curve-left": "Serpentină la stânga",
    "regulatory--maximum-speed-limit-led-60": "Limită 60 (electronic)",
    "warning--flaggers-in-road": "Semnalizator în drum",
    "warning--double-reverse-curve-right": "Curbe succesive la dreapta",
    "information--emergency-facility": "Punct de urgență",
    "regulatory--dual-path-bicycles-and-pedestrians": "Pistă dublă biciclete și pietoni",
    "regulatory--parking-restrictions": "Restricții de parcare",
    "warning--dual-lanes-right-turn-or-go-straight": "Benzi: dreapta sau înainte",
    "information--trailer-camping": "Camping rulote",
    "regulatory--end-of-maximum-speed-limit-70": "Sfârșit limită 70",
    "regulatory--do-not-block-intersection": "Nu bloca intersecția",
    "regulatory--end-of-bicycles-only": "Sfârșit pistă biciclete",
    "warning--double-turn-first-right": "Curbă dublă, prima la dreapta",
    "warning--playground": "Loc de joacă",
    "regulatory--no-motor-vehicles": "Interzis autovehiculelor",
    "warning--road-widens": "Drumul se lărgește",
    "warning--added-lane-right": "Bandă adăugată pe dreapta",
    "complementary--maximum-speed-limit-70": "Panou limită 70",
    "regulatory--dual-lanes-go-straight-on-right": "Benzi: înainte pe dreapta",
    "regulatory--triple-lanes-turn-left-center-lane": "Trei benzi: stânga pe mijloc",
    "complementary--maximum-speed-limit-75": "Panou limită 75",
    "regulatory--no-buses": "Interzis autobuzelor",
    "warning--y-roads": "Bifurcație în Y",
    "regulatory--end-of-no-parking": "Sfârșit parcare interzisă",
    "regulatory--maximum-speed-limit-led-80": "Limită 80 (electronic)",
    "complementary--buses": "Panou autobuze",
    "regulatory--passing-lane-ahead": "Bandă de depășire în față",
    "regulatory--stop-signals": "Semafor",
    "warning--wombat-crossing": "Traversare vombați",
    "information--interstate-route": "Drum interstatal",
    "regulatory--width-limit": "Lățime maximă",
    "warning--slippery-motorcycles": "Alunecos pentru motociclete",
    "warning--dip": "Denivelare (adâncitură)",
    "warning--accidental-area-unsure": "Zonă cu accidente",
    "warning--bus-stop-ahead": "Stație de autobuz în față",
    "regulatory--text-four-lines": "Semn cu text"
}
