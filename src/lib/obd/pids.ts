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
  /** cât de des: rapid = la fiecare ciclu, lent = pe rând, câte unul pe ciclu */
  fast?: boolean
  digits?: number
}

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

const u16 = (d: number[]) => d[0] * 256 + d[1]

export const PIDS: PidDef[] = [
  { pid: '0C', key: 'rpm', label: N_('Turație'), unit: 'rpm', bytes: 2, decode: (d) => u16(d) / 4, fast: true },
  { pid: '0D', key: 'speed', label: N_('Viteză (mașină)'), unit: 'km/h', bytes: 1, decode: (d) => d[0], fast: true },
  { pid: '04', key: 'load', label: N_('Sarcină motor'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255 },
  { pid: '11', key: 'throttle', label: N_('Clapetă'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255 },
  { pid: '05', key: 'coolant', label: N_('Lichid răcire'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40 },
  { pid: '0F', key: 'intake', label: N_('Aer admisie'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40 },
  { pid: '0B', key: 'map', label: N_('Presiune admisie'), unit: 'kPa', bytes: 1, decode: (d) => d[0] },
  { pid: '10', key: 'maf', label: N_('Debit aer (MAF)'), unit: 'g/s', bytes: 2, decode: (d) => u16(d) / 100, digits: 1 },
  { pid: '5E', key: 'fuelRate', label: N_('Consum instantaneu'), unit: 'L/h', bytes: 2, decode: (d) => u16(d) / 20, digits: 1 },
  { pid: '2F', key: 'fuelLevel', label: N_('Nivel combustibil'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255 },
  { pid: '42', key: 'moduleVoltage', label: N_('Tensiune modul (ECU)'), unit: 'V', bytes: 2, decode: (d) => u16(d) / 1000, digits: 1 },
  { pid: '46', key: 'ambient', label: N_('Temperatură afară'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40 },
  { pid: '5C', key: 'oilTemp', label: N_('Ulei'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40 },
  { pid: '5B', key: 'hybridBattery', label: N_('Baterie hibrid/EV (PID 5B)'), unit: '%', bytes: 1, decode: (d) => (d[0] * 100) / 255 },
  { pid: '33', key: 'baro', label: N_('Presiune atmosferică'), unit: 'kPa', bytes: 1, decode: (d) => d[0] },
  { pid: '1F', key: 'runtime', label: N_('De la pornirea motorului'), unit: 's', bytes: 2, decode: u16 },
  { pid: '21', key: 'milDistance', label: N_('Km cu Check Engine aprins'), unit: 'km', bytes: 2, decode: u16 },
  {
    pid: 'A6',
    key: 'odometer',
    label: N_('Kilometraj'),
    unit: 'km',
    bytes: 4,
    decode: (d) => (d[0] * 2 ** 24 + d[1] * 2 ** 16 + d[2] * 256 + d[3]) / 10,
  },
]

export const PID_BY_KEY = Object.fromEntries(PIDS.map((p) => [p.key, p])) as Record<ObdKey, PidDef | undefined>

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
