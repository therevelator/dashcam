import { N_ } from '../../i18n'
/**
 * PID-urile standard OBD-II (SAE J1979, mod 01) pe care le citim, cu formula oficială.
 * Nimic estimat aici: dacă mașina nu declară PID-ul (bitmask-ul din 0100/0120/…), nu-l cerem
 * și nu-l arătăm.
 */

export interface PidDef {
  pid: string
  /** cheia din valorile live */
  key: ObdKey
  label: string
  unit: string
  /** câți octeți de date are răspunsul */
  bytes: number
  decode: (d: number[]) => number
  /** cât de des: rapid = la fiecare ciclu, lent = cel mult o dată la 2 s */
  fast?: boolean
  digits?: number
  /** eticheta scurtă din widgetul de pe ecranul principal / overlay (majuscule, 3–8 litere) */
  short: string
  /** felul graficului: arc (turometru), procent, temperatură, tensiune, semnat (±), linie, doar cifra */
  kind: MetricKind
  /** scala graficului (se lărgește singură dacă valoarea iese din ea) */
  range: [number, number]
  /** pragul de avertizare (portocaliu) și de alarmă (roșu), pe direcția „mai mare e mai rău” */
  warn?: number
  alarm?: number
}

export type MetricKind = 'tach' | 'speed' | 'percent' | 'temp' | 'volt' | 'signed' | 'line' | 'number'

export type ObdKey =
  | 'load'
  | 'coolant'
  | 'map'
  | 'rpm'
  | 'speed'
  | 'intake'
  | 'maf'
  | 'throttle'
  | 'runtime'
  | 'milDistance'
  | 'fuelLevel'
  | 'baro'
  | 'moduleVoltage'
  | 'ambient'
  | 'hybridBattery'
  | 'oilTemp'
  | 'fuelRate'
  | 'odometer'
  | 'adapterVoltage'
  | 'pedal'
  | 'timing'
  | 'stft'
  | 'ltft'
  | 'railPressure'
  | 'catTemp'
  | 'relThrottle'

const u16 = (d: number[]) => d[0] * 256 + d[1]

export const PIDS: PidDef[] = [
  { pid: '0C', key: 'rpm', label: N_('Turație'), short: 'RPM', unit: 'rpm', bytes: 2, decode: (d) => u16(d) / 4, fast: true, kind: 'tach', range: [0, 7000] },
  { pid: '0D', key: 'speed', label: N_('Viteză (mașină)'), short: 'KM/H', unit: 'km/h', bytes: 1, decode: (d) => d[0], fast: true, kind: 'speed', range: [0, 200] },
  { pid: '04', key: 'load', label: N_('Sarcină motor'), short: N_('SARCINĂ'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, fast: true, kind: 'percent', range: [0, 100] },
  { pid: '11', key: 'throttle', label: N_('Clapetă'), short: N_('CLAPETĂ'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, fast: true, kind: 'percent', range: [0, 100] },
  { pid: '49', key: 'pedal', label: N_('Pedală accelerație'), short: N_('PEDALĂ'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, fast: true, kind: 'percent', range: [0, 100] },
  { pid: '45', key: 'relThrottle', label: N_('Clapetă relativă'), short: N_('CLAP. REL'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, fast: true, kind: 'percent', range: [0, 100] },
  { pid: '05', key: 'coolant', label: N_('Lichid răcire'), short: N_('MOTOR'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 130], warn: 105, alarm: 112 },
  { pid: '5C', key: 'oilTemp', label: N_('Ulei'), short: N_('ULEI'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 150], warn: 125, alarm: 135 },
  { pid: '0F', key: 'intake', label: N_('Aer admisie'), short: N_('ADMISIE'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 80], warn: 60, alarm: 70 },
  { pid: '46', key: 'ambient', label: N_('Temperatură afară'), short: N_('AFARĂ'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 45] },
  { pid: '3C', key: 'catTemp', label: N_('Catalizator'), short: N_('CATALIZ.'), unit: '°C', bytes: 2, decode: (d) => u16(d) / 10 - 40, kind: 'temp', range: [0, 900], warn: 850, alarm: 900 },
  { pid: '0B', key: 'map', label: N_('Presiune admisie'), short: 'MAP', unit: 'kPa', bytes: 1, decode: (d) => d[0], fast: true, kind: 'line', range: [0, 250] },
  { pid: '10', key: 'maf', label: N_('Debit aer (MAF)'), short: 'MAF', unit: 'g/s', bytes: 2, decode: (d) => u16(d) / 100, digits: 1, fast: true, kind: 'line', range: [0, 100] },
  { pid: '5E', key: 'fuelRate', label: N_('Consum instantaneu'), short: 'L/H', unit: 'L/h', bytes: 2, decode: (d) => u16(d) / 20, digits: 1, fast: true, kind: 'line', range: [0, 20] },
  { pid: '0E', key: 'timing', label: N_('Avans aprindere'), short: N_('AVANS'), unit: '°', bytes: 1, decode: (d) => d[0] / 2 - 64, digits: 1, fast: true, kind: 'signed', range: [-20, 40] },
  { pid: '06', key: 'stft', label: N_('Corecție amestec scurtă'), short: 'STFT', unit: '%', bytes: 1, decode: (d) => d[0] / 1.28 - 100, digits: 1, kind: 'signed', range: [-25, 25] },
  { pid: '07', key: 'ltft', label: N_('Corecție amestec lungă'), short: 'LTFT', unit: '%', bytes: 1, decode: (d) => d[0] / 1.28 - 100, digits: 1, kind: 'signed', range: [-25, 25] },
  { pid: '23', key: 'railPressure', label: N_('Presiune rampă (diesel)'), short: N_('RAMPĂ'), unit: 'bar', bytes: 2, decode: (d) => u16(d) / 10, fast: true, kind: 'line', range: [0, 2000] },
  { pid: '2F', key: 'fuelLevel', label: N_('Nivel combustibil'), short: N_('REZERV.'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, kind: 'percent', range: [0, 100] },
  { pid: '42', key: 'moduleVoltage', label: N_('Tensiune modul (ECU)'), short: 'ECU V', unit: 'V', bytes: 2, decode: (d) => u16(d) / 1000, digits: 1, kind: 'volt', range: [10, 15.5] },
  { pid: '5B', key: 'hybridBattery', label: N_('Baterie hibrid/EV (PID 5B)'), short: 'HV %', unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255, kind: 'percent', range: [0, 100] },
  { pid: '33', key: 'baro', label: N_('Presiune atmosferică'), short: 'BARO', unit: 'kPa', bytes: 1, decode: (d) => d[0], kind: 'line', range: [80, 105] },
  { pid: '1F', key: 'runtime', label: N_('De la pornirea motorului'), short: N_('PORNIT'), unit: 's', bytes: 2, decode: u16, kind: 'number', range: [0, 3600] },
  { pid: '21', key: 'milDistance', label: N_('Km cu Check Engine aprins'), short: 'MIL KM', unit: 'km', bytes: 2, decode: u16, kind: 'number', range: [0, 1000] },
  {
    pid: 'A6',
    key: 'odometer',
    label: N_('Kilometraj'),
    short: 'ODO',
    unit: 'km',
    bytes: 4,
    decode: (d) => (d[0] * 2 ** 24 + d[1] * 2 ** 16 + d[2] * 256 + d[3]) / 10,
    kind: 'number',
    range: [0, 500000],
  },
]

/** Tensiunea bateriei măsurată de adaptor (ATRV, pinul 16): nu e PID, dar se afișează la fel. */
export const ADAPTER_VOLTAGE: PidDef = {
  pid: 'RV',
  key: 'adapterVoltage',
  label: N_('Baterie 12 V (adaptor)'),
  short: N_('BATERIE'),
  unit: 'V',
  bytes: 0,
  decode: () => 0,
  digits: 1,
  kind: 'volt',
  range: [10, 15.5],
}

/** Toate valorile care se pot afișa (PID-uri + tensiunea de la adaptor). */
export const METRICS: PidDef[] = [...PIDS, ADAPTER_VOLTAGE]

export const PID_BY_KEY = Object.fromEntries(METRICS.map((p) => [p.key, p])) as Record<ObdKey, PidDef | undefined>

/** PID 51: tipul combustibilului declarat de mașină (tabelul J1979). */
export function fuelFromPid51(v: number): 'petrol' | 'diesel' | 'ev' | 'unknown' {
  if ([1, 9, 17].includes(v)) return 'petrol'
  if ([4, 19, 23].includes(v)) return 'diesel'
  if (v === 8) return 'ev'
  return 'unknown'
}

/** Benzină: AFR stoechiometric 14,7 și densitate ~745 g/L. Motorina merge sărac: MAF-ul nu dă consumul. */
export function litersPerHour(values: Partial<Record<ObdKey, number>>, fuel: string): number | null {
  if (values.fuelRate != null) return values.fuelRate
  if (fuel === 'petrol' && values.maf != null) return (values.maf * 3600) / (14.7 * 745)
  return null
}

// ---- coduri de eroare (mod 03 / 07) ----

const DTC_LETTER = ['P', 'C', 'B', 'U']

export function decodeDtc(a: number, b: number): string {
  return `${DTC_LETTER[a >> 6]}${(a >> 4) & 3}${(a & 15).toString(16).toUpperCase()}${(b >> 4).toString(16).toUpperCase()}${(b & 15).toString(16).toUpperCase()}`
}

/** Câteva coduri generice frecvente, ca să nu fie doar un cod sec; restul au link de căutare. */
export const DTC_TEXT: Record<string, string> = {
  P0100: N_('Senzor debit aer (MAF): circuit'),
  P0101: N_('Senzor debit aer (MAF): valori în afara plajei'),
  P0110: N_('Senzor temperatură aer admisie: circuit'),
  P0115: N_('Senzor temperatură lichid răcire: circuit'),
  P0117: N_('Senzor temperatură lichid răcire: semnal mic'),
  P0118: N_('Senzor temperatură lichid răcire: semnal mare'),
  P0120: N_('Senzor poziție clapetă: circuit'),
  P0128: N_('Termostat: motorul nu se încălzește destul'),
  P0130: N_('Sondă lambda (B1 S1): circuit'),
  P0133: N_('Sondă lambda (B1 S1): răspuns lent'),
  P0171: N_('Amestec prea sărac (B1)'),
  P0172: N_('Amestec prea bogat (B1)'),
  P0190: N_('Senzor presiune rampă combustibil: circuit'),
  P0201: N_('Injector cilindrul 1: circuit'),
  P0234: N_('Supra-presiune turbo'),
  P0299: N_('Presiune turbo prea mică'),
  P0300: N_('Rateuri aleatorii / pe mai mulți cilindri'),
  P0301: N_('Rateuri cilindrul 1'),
  P0302: N_('Rateuri cilindrul 2'),
  P0303: N_('Rateuri cilindrul 3'),
  P0304: N_('Rateuri cilindrul 4'),
  P0335: N_('Senzor poziție arbore cotit: circuit'),
  P0340: N_('Senzor poziție ax cu came: circuit'),
  P0380: N_('Bujii incandescente: circuit'),
  P0400: N_('EGR: debit'),
  P0401: N_('EGR: debit insuficient'),
  P0420: N_('Catalizator: eficiență sub prag (B1)'),
  P0440: N_('Sistem evaporare (EVAP): defect'),
  P0455: N_('Sistem evaporare (EVAP): scurgere mare'),
  P0500: N_('Senzor viteză vehicul'),
  P0505: N_('Control ralanti'),
  P0560: N_('Tensiune sistem'),
  P0562: N_('Tensiune sistem mică'),
  P0563: N_('Tensiune sistem mare'),
  P0603: N_('Memorie internă ECU'),
  P0700: N_('Cutie de viteze: defect raportat de TCM'),
  P2002: N_('Filtru particule (DPF): eficiență sub prag'),
  P2463: N_('Filtru particule (DPF): acumulare funingine'),
  P242F: N_('Filtru particule (DPF): restricție cenușă'),
  U0100: N_('Comunicare pierdută cu ECU motor'),
  U0101: N_('Comunicare pierdută cu cutia de viteze'),
}
