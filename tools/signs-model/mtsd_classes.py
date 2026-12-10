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
    m = re.fullmatch(r'regulatory--maximum-speed-limit-(\d+)', b)
    if m and int(m.group(1)) in SPEED:
        return SPEED[int(m.group(1))]
    return None


def ro_name(label: str) -> str:
    b = base(label)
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
    m = re.fullmatch(r'regulatory--maximum-speed-limit-(\d+)', base(label))
    return int(m.group(1)) if m else None
