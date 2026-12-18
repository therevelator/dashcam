import { N_, t } from '../../i18n'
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
  /** câți octeți de date are răspunsul (minimul cerut ca să decodăm) */
  bytes: number
  /** NaN = valoare nefolosită (ex. senzorul nu există): nu se afișează */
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
  /** grupul din lista de parametri */
  group: ObdGroup
  /** valori-enumerare (stare sistem combustibil, tip combustibil, treaptă): textul afișat */
  fmt?: (v: number) => string
  /** senzorul (ex. „B1 S2”), pus în etichetă la {0} */
  sensor?: string
}

export type MetricKind = 'tach' | 'speed' | 'percent' | 'temp' | 'volt' | 'signed' | 'line' | 'number'

export type ObdGroup = 'engine' | 'fuel' | 'air' | 'temp' | 'o2' | 'emissions' | 'electric' | 'info'

/** Ordinea și numele grupurilor din lista de parametri. */
export const OBD_GROUPS: [ObdGroup, string][] = [
  ['engine', N_('Motor și mers')],
  ['fuel', N_('Combustibil')],
  ['air', N_('Aer, turbo, presiuni')],
  ['temp', N_('Temperaturi')],
  ['o2', N_('Sonde lambda și corecții')],
  ['emissions', N_('Emisii (EGR, EVAP, DPF)')],
  ['electric', N_('Electric și baterie')],
  ['info', N_('Contoare și diagnoză')],
]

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
  | 'fuelSystem'
  | 'stft2'
  | 'ltft2'
  | 'fuelPressure'
  | `o2v${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | `o2t${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | `lambda${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | 'railPressureRel'
  | 'egrCmd'
  | 'egrError'
  | 'evapPurge'
  | 'warmups'
  | 'distSinceClear'
  | 'evapPressure'
  | 'catTemp2'
  | 'catTemp3'
  | 'catTemp4'
  | 'absLoad'
  | 'cmdLambda'
  | 'throttleB'
  | 'throttleC'
  | 'pedalE'
  | 'pedalF'
  | 'throttleCmd'
  | 'milTime'
  | 'timeSinceClear'
  | 'fuelType'
  | 'ethanol'
  | 'evapAbs'
  | 'evapPressure2'
  | 'sstft1'
  | 'sltft1'
  | 'sstft2'
  | 'sltft2'
  | 'railAbs'
  | 'relPedal'
  | 'injTiming'
  | 'torqueDemand'
  | 'torqueActual'
  | 'torqueRef'
  | 'mafB'
  | 'coolantB'
  | 'intakeB'
  | 'turboInlet'
  | 'boostCmd'
  | 'boost'
  | 'exhaustPressure'
  | 'turboRpm'
  | 'chargeAirTemp'
  | 'egt1'
  | 'egt2'
  | 'dpfDiff'
  | 'dpfTemp'
  | 'engineHours'
  | 'manifoldTemp'
  | 'intakeAbs'
  | 'throttleG'
  | 'frictionTorque'
  | 'exhaustFlow'
  | 'cylFuel'
  | 'gear'
  | 'gearRatio'

const u16 = (d: number[], i = 0) => d[i] * 256 + d[i + 1]
const s16 = (d: number[], i = 0) => {
  const v = u16(d, i)
  return v >= 0x8000 ? v - 0x10000 : v
}
const pct = (a: number) => (a * 100) / 255
const trim = (a: number) => a / 1.28 - 100

/** Starea sistemului de combustibil (PID 03, octetul A). */
const FUEL_SYSTEM: Record<number, string> = {
  1: N_('Buclă deschisă (rece)'),
  2: N_('Buclă închisă'),
  4: N_('Buclă deschisă (sarcină)'),
  8: N_('Buclă deschisă (defect)'),
  16: N_('Buclă închisă (defect senzor)'),
}

/** Tipul combustibilului (PID 51, tabelul J1979). */
const FUEL_TYPE: Record<number, string> = {
  1: N_('Benzină'),
  2: N_('Metanol'),
  3: N_('Etanol'),
  4: N_('Motorină'),
  5: N_('GPL'),
  6: 'CNG',
  7: N_('Propan'),
  8: N_('Electric'),
  9: N_('Bi-fuel benzină'),
  12: N_('Bi-fuel GPL'),
  17: N_('Hibrid benzină'),
  19: N_('Hibrid motorină'),
  20: N_('Hibrid electric'),
  23: N_('Hibrid benzină (plug-in)'),
}

/** O sondă lambda „îngustă” (PID 14–1B): tensiunea și corecția (FF = nefolosită). */
function o2(i: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8): PidDef[] {
  const pid = (0x13 + i).toString(16).toUpperCase()
  const name = i <= 4 ? `B1 S${i}` : `B2 S${i - 4}`
  return [
    { pid, key: `o2v${i}`, label: N_('Sondă lambda {0}'), sensor: name, short: `O2 ${name.replace(' ', '')}`, unit: 'V', bytes: 2, decode: (d) => d[0] / 200, digits: 2, kind: 'line', range: [0, 1.1], group: 'o2' },
    { pid, key: `o2t${i}`, label: N_('Corecție sondă {0}'), sensor: name, short: `O2T ${name.replace(' ', '')}`, unit: '%', bytes: 2, decode: (d) => (d[1] === 0xff ? NaN : trim(d[1])), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  ]
}

/** Sondă lambda „largă” (PID 24–2B tensiune, 34–3B curent): raportul λ (aceeași cheie). */
function wideO2(i: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8): PidDef[] {
  const name = i <= 4 ? `B1 S${i}` : `B2 S${i - 4}`
  return [0x23, 0x33].map((base) => ({
    pid: (base + i).toString(16).toUpperCase(),
    key: `lambda${i}` as ObdKey,
    label: N_('Lambda (λ) {0}'),
    sensor: name,
    short: `λ ${name.replace(' ', '')}`,
    unit: 'λ',
    bytes: 4,
    decode: (d: number[]) => (2 / 65536) * u16(d),
    digits: 2,
    kind: 'line' as MetricKind,
    range: [0.6, 1.4] as [number, number],
    group: 'o2' as ObdGroup,
  }))
}

/**
 * Toate valorile mod 01 cu formulă publică (SAE J1979 / ISO 15031-5). Un PID poate da mai multe
 * valori (ex. sonda lambda: tensiune + corecție): apare de mai multe ori, cu aceeași cerere.
 */
export const PIDS: PidDef[] = [
  // motor și mers
  { pid: '0C', key: 'rpm', label: N_('Turație'), short: 'RPM', unit: 'rpm', bytes: 2, decode: (d) => u16(d) / 4, fast: true, kind: 'tach', range: [0, 7000], group: 'engine' },
  { pid: '0D', key: 'speed', label: N_('Viteză (mașină)'), short: 'KM/H', unit: 'km/h', bytes: 1, decode: (d) => d[0], fast: true, kind: 'speed', range: [0, 200], group: 'engine' },
  { pid: '04', key: 'load', label: N_('Sarcină motor'), short: N_('SARCINĂ'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), fast: true, kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '43', key: 'absLoad', label: N_('Sarcină absolută'), short: N_('SARC.ABS'), unit: '%', bytes: 2, decode: (d) => (u16(d) * 100) / 255, kind: 'line', range: [0, 100], group: 'engine' },
  { pid: '11', key: 'throttle', label: N_('Clapetă'), short: N_('CLAPETĂ'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), fast: true, kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '45', key: 'relThrottle', label: N_('Clapetă relativă'), short: N_('CLAP. REL'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '47', key: 'throttleB', label: N_('Clapetă absolută B'), short: N_('CLAP. B'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '48', key: 'throttleC', label: N_('Clapetă absolută C'), short: N_('CLAP. C'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '8D', key: 'throttleG', label: N_('Clapetă absolută G'), short: N_('CLAP. G'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '4C', key: 'throttleCmd', label: N_('Clapetă comandată'), short: N_('CLAP.CMD'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '49', key: 'pedal', label: N_('Pedală accelerație'), short: N_('PEDALĂ'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), fast: true, kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '4A', key: 'pedalE', label: N_('Pedală accelerație E'), short: N_('PEDALĂ E'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '4B', key: 'pedalF', label: N_('Pedală accelerație F'), short: N_('PEDALĂ F'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '5A', key: 'relPedal', label: N_('Pedală relativă'), short: N_('PED.REL'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'engine' },
  { pid: '0E', key: 'timing', label: N_('Avans aprindere'), short: N_('AVANS'), unit: '°', bytes: 1, decode: (d) => d[0] / 2 - 64, digits: 1, fast: true, kind: 'signed', range: [-20, 40], group: 'engine' },
  { pid: '61', key: 'torqueDemand', label: N_('Cuplu cerut de șofer'), short: N_('CUPLU CER'), unit: '%', bytes: 1, decode: (d) => d[0] - 125, kind: 'signed', range: [-25, 100], group: 'engine' },
  { pid: '62', key: 'torqueActual', label: N_('Cuplu motor real'), short: N_('CUPLU'), unit: '%', bytes: 1, decode: (d) => d[0] - 125, fast: true, kind: 'signed', range: [-25, 100], group: 'engine' },
  { pid: '63', key: 'torqueRef', label: N_('Cuplu de referință'), short: N_('CUPLU REF'), unit: 'Nm', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 1000], group: 'engine' },
  { pid: '8E', key: 'frictionTorque', label: N_('Cuplu de frecare'), short: N_('FRECARE'), unit: '%', bytes: 1, decode: (d) => d[0] - 125, kind: 'signed', range: [-25, 50], group: 'engine' },
  {
    pid: 'A4',
    key: 'gear',
    label: N_('Treapta de viteză'),
    short: N_('TREAPTA'),
    unit: '',
    bytes: 4,
    decode: (d) => (d[0] & 0x02 ? d[1] >> 4 : NaN),
    kind: 'number',
    range: [0, 10],
    group: 'engine',
    fmt: (v) => (v === 0 ? 'N' : String(Math.round(v))),
  },
  { pid: 'A4', key: 'gearRatio', label: N_('Raport de transmisie'), short: N_('RAPORT'), unit: '', bytes: 4, decode: (d) => (d[0] & 0x01 ? u16(d, 2) / 1000 : NaN), digits: 2, kind: 'line', range: [0, 5], group: 'engine' },

  // combustibil
  { pid: '5E', key: 'fuelRate', label: N_('Consum instantaneu'), short: 'L/H', unit: 'L/h', bytes: 2, decode: (d) => u16(d) / 20, digits: 1, fast: true, kind: 'line', range: [0, 20], group: 'fuel' },
  { pid: '2F', key: 'fuelLevel', label: N_('Nivel combustibil'), short: N_('REZERV.'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'fuel' },
  {
    pid: '03',
    key: 'fuelSystem',
    label: N_('Sistem combustibil'),
    short: N_('BUCLĂ'),
    unit: '',
    bytes: 1,
    decode: (d) => d[0],
    kind: 'number',
    range: [0, 16],
    group: 'fuel',
    fmt: (v) => FUEL_SYSTEM[v] ?? String(v),
  },
  {
    pid: '51',
    key: 'fuelType',
    label: N_('Tip combustibil'),
    short: N_('COMBUST.'),
    unit: '',
    bytes: 1,
    decode: (d) => d[0],
    kind: 'number',
    range: [0, 23],
    group: 'fuel',
    fmt: (v) => FUEL_TYPE[v] ?? String(v),
  },
  { pid: '0A', key: 'fuelPressure', label: N_('Presiune combustibil'), short: N_('PRES.COMB'), unit: 'bar', bytes: 1, decode: (d) => (d[0] * 3) / 100, digits: 2, kind: 'line', range: [0, 8], group: 'fuel' },
  { pid: '23', key: 'railPressure', label: N_('Presiune rampă (diesel)'), short: N_('RAMPĂ'), unit: 'bar', bytes: 2, decode: (d) => u16(d) / 10, fast: true, kind: 'line', range: [0, 2000], group: 'fuel' },
  { pid: '22', key: 'railPressureRel', label: N_('Presiune rampă (față de vacuum)'), short: N_('RAMPĂ REL'), unit: 'kPa', bytes: 2, decode: (d) => u16(d) * 0.079, digits: 1, kind: 'line', range: [0, 600], group: 'fuel' },
  { pid: '59', key: 'railAbs', label: N_('Presiune rampă absolută'), short: N_('RAMPĂ ABS'), unit: 'bar', bytes: 2, decode: (d) => u16(d) / 10, kind: 'line', range: [0, 2000], group: 'fuel' },
  { pid: '5D', key: 'injTiming', label: N_('Avans injecție'), short: N_('INJECȚIE'), unit: '°', bytes: 2, decode: (d) => u16(d) / 128 - 210, digits: 1, kind: 'signed', range: [-20, 40], group: 'fuel' },
  { pid: 'A2', key: 'cylFuel', label: N_('Combustibil pe cilindru'), short: N_('MG/CURSĂ'), unit: 'mg', bytes: 2, decode: (d) => u16(d) / 32, digits: 1, kind: 'line', range: [0, 80], group: 'fuel' },
  { pid: '52', key: 'ethanol', label: N_('Procent etanol'), short: N_('ETANOL'), unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'fuel' },
  { pid: '44', key: 'cmdLambda', label: N_('Lambda comandat'), short: N_('λ CMD'), unit: 'λ', bytes: 2, decode: (d) => (2 / 65536) * u16(d), digits: 2, kind: 'line', range: [0.6, 1.4], group: 'fuel' },

  // aer, turbo, presiuni
  { pid: '0B', key: 'map', label: N_('Presiune admisie'), short: 'MAP', unit: 'kPa', bytes: 1, decode: (d) => d[0], fast: true, kind: 'line', range: [0, 250], group: 'air' },
  { pid: '87', key: 'intakeAbs', label: N_('Presiune admisie absolută (A)'), short: 'MAP A', unit: 'kPa', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) / 32 : NaN), kind: 'line', range: [0, 300], group: 'air' },
  { pid: '10', key: 'maf', label: N_('Debit aer (MAF)'), short: 'MAF', unit: 'g/s', bytes: 2, decode: (d) => u16(d) / 100, digits: 1, fast: true, kind: 'line', range: [0, 100], group: 'air' },
  { pid: '66', key: 'mafB', label: N_('Debit aer (senzor A)'), short: 'MAF A', unit: 'g/s', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) / 32 : NaN), digits: 1, kind: 'line', range: [0, 100], group: 'air' },
  { pid: '33', key: 'baro', label: N_('Presiune atmosferică'), short: 'BARO', unit: 'kPa', bytes: 1, decode: (d) => d[0], kind: 'line', range: [80, 105], group: 'air' },
  { pid: '70', key: 'boostCmd', label: N_('Presiune turbo comandată'), short: N_('TURBO CMD'), unit: 'kPa', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) * 0.03125 : NaN), kind: 'line', range: [0, 300], group: 'air' },
  { pid: '70', key: 'boost', label: N_('Presiune turbo'), short: 'TURBO', unit: 'kPa', bytes: 5, decode: (d) => (d[0] & 2 ? u16(d, 3) * 0.03125 : NaN), fast: true, kind: 'line', range: [0, 300], group: 'air' },
  { pid: '6F', key: 'turboInlet', label: N_('Presiune intrare turbo'), short: N_('TURBO IN'), unit: 'kPa', bytes: 2, decode: (d) => (d[0] & 1 ? d[1] : NaN), kind: 'line', range: [0, 255], group: 'air' },
  { pid: '74', key: 'turboRpm', label: N_('Turație turbo'), short: N_('TURBO RPM'), unit: 'rpm', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) * 10 : NaN), kind: 'line', range: [0, 200000], group: 'air' },
  { pid: '73', key: 'exhaustPressure', label: N_('Presiune evacuare'), short: N_('EVAC.'), unit: 'kPa', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) * 0.01 : NaN), digits: 1, kind: 'line', range: [0, 300], group: 'air' },
  { pid: '9E', key: 'exhaustFlow', label: N_('Debit gaze evacuare'), short: N_('GAZE'), unit: 'kg/h', bytes: 2, decode: (d) => u16(d) / 5, kind: 'line', range: [0, 500], group: 'air' },

  // temperaturi
  { pid: '05', key: 'coolant', label: N_('Lichid răcire'), short: N_('MOTOR'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 130], warn: 105, alarm: 112, group: 'temp' },
  { pid: '67', key: 'coolantB', label: N_('Lichid răcire (senzor 1)'), short: N_('MOTOR 1'), unit: '°C', bytes: 2, decode: (d) => (d[0] & 1 ? d[1] - 40 : NaN), kind: 'temp', range: [-20, 130], warn: 105, alarm: 112, group: 'temp' },
  { pid: '5C', key: 'oilTemp', label: N_('Ulei'), short: N_('ULEI'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 150], warn: 125, alarm: 135, group: 'temp' },
  { pid: '0F', key: 'intake', label: N_('Aer admisie'), short: N_('ADMISIE'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 80], warn: 60, alarm: 70, group: 'temp' },
  { pid: '68', key: 'intakeB', label: N_('Aer admisie (senzor 1)'), short: N_('ADMIS. 1'), unit: '°C', bytes: 2, decode: (d) => (d[0] & 1 ? d[1] - 40 : NaN), kind: 'temp', range: [-20, 80], warn: 60, alarm: 70, group: 'temp' },
  { pid: '77', key: 'chargeAirTemp', label: N_('Aer după intercooler'), short: N_('INTERC.'), unit: '°C', bytes: 2, decode: (d) => (d[0] & 1 ? d[1] - 40 : NaN), kind: 'temp', range: [-20, 100], group: 'temp' },
  { pid: '84', key: 'manifoldTemp', label: N_('Suprafață galerie'), short: N_('GALERIE'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 200], group: 'temp' },
  { pid: '46', key: 'ambient', label: N_('Temperatură afară'), short: N_('AFARĂ'), unit: '°C', bytes: 1, decode: (d) => d[0] - 40, kind: 'temp', range: [-20, 45], group: 'temp' },
  { pid: '3C', key: 'catTemp', label: N_('Catalizator'), short: N_('CATALIZ.'), unit: '°C', bytes: 2, decode: (d) => u16(d) / 10 - 40, kind: 'temp', range: [0, 900], warn: 850, alarm: 900, group: 'temp' },
  { pid: '3D', key: 'catTemp2', label: N_('Catalizator B2 S1'), short: N_('CATAL. 2'), unit: '°C', bytes: 2, decode: (d) => u16(d) / 10 - 40, kind: 'temp', range: [0, 900], warn: 850, alarm: 900, group: 'temp' },
  { pid: '3E', key: 'catTemp3', label: N_('Catalizator B1 S2'), short: N_('CATAL. 3'), unit: '°C', bytes: 2, decode: (d) => u16(d) / 10 - 40, kind: 'temp', range: [0, 900], warn: 850, alarm: 900, group: 'temp' },
  { pid: '3F', key: 'catTemp4', label: N_('Catalizator B2 S2'), short: N_('CATAL. 4'), unit: '°C', bytes: 2, decode: (d) => u16(d) / 10 - 40, kind: 'temp', range: [0, 900], warn: 850, alarm: 900, group: 'temp' },
  { pid: '78', key: 'egt1', label: N_('Temperatură gaze evacuare B1'), short: 'EGT 1', unit: '°C', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) / 10 - 40 : NaN), kind: 'temp', range: [0, 900], warn: 800, alarm: 850, group: 'temp' },
  { pid: '79', key: 'egt2', label: N_('Temperatură gaze evacuare B2'), short: 'EGT 2', unit: '°C', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) / 10 - 40 : NaN), kind: 'temp', range: [0, 900], warn: 800, alarm: 850, group: 'temp' },
  { pid: '7C', key: 'dpfTemp', label: N_('Temperatură filtru particule'), short: N_('DPF °C'), unit: '°C', bytes: 3, decode: (d) => (d[0] & 1 ? u16(d, 1) / 10 - 40 : NaN), kind: 'temp', range: [0, 800], group: 'temp' },

  // sonde lambda și corecții
  { pid: '06', key: 'stft', label: N_('Corecție amestec scurtă'), short: 'STFT', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '07', key: 'ltft', label: N_('Corecție amestec lungă'), short: 'LTFT', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '08', key: 'stft2', label: N_('Corecție amestec scurtă B2'), short: 'STFT 2', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '09', key: 'ltft2', label: N_('Corecție amestec lungă B2'), short: 'LTFT 2', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '55', key: 'sstft1', label: N_('Corecție sondă 2 scurtă B1'), short: 'S-STFT 1', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '56', key: 'sltft1', label: N_('Corecție sondă 2 lungă B1'), short: 'S-LTFT 1', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '57', key: 'sstft2', label: N_('Corecție sondă 2 scurtă B2'), short: 'S-STFT 2', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  { pid: '58', key: 'sltft2', label: N_('Corecție sondă 2 lungă B2'), short: 'S-LTFT 2', unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-25, 25], group: 'o2' },
  ...([1, 2, 3, 4, 5, 6, 7, 8] as const).flatMap(o2),
  ...([1, 2, 3, 4, 5, 6, 7, 8] as const).flatMap(wideO2),

  // emisii
  { pid: '2C', key: 'egrCmd', label: N_('EGR comandat'), short: 'EGR', unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'emissions' },
  { pid: '2D', key: 'egrError', label: N_('Eroare EGR'), short: N_('EGR ERR'), unit: '%', bytes: 1, decode: (d) => trim(d[0]), digits: 1, kind: 'signed', range: [-100, 100], group: 'emissions' },
  { pid: '2E', key: 'evapPurge', label: N_('Purjare EVAP comandată'), short: 'EVAP', unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'emissions' },
  { pid: '32', key: 'evapPressure', label: N_('Presiune vapori EVAP'), short: N_('EVAP Pa'), unit: 'Pa', bytes: 2, decode: (d) => s16(d) / 4, kind: 'signed', range: [-2000, 2000], group: 'emissions' },
  { pid: '53', key: 'evapAbs', label: N_('Presiune vapori EVAP absolută'), short: N_('EVAP ABS'), unit: 'kPa', bytes: 2, decode: (d) => u16(d) / 200, digits: 1, kind: 'line', range: [0, 200], group: 'emissions' },
  { pid: '54', key: 'evapPressure2', label: N_('Presiune vapori EVAP (largă)'), short: N_('EVAP 2'), unit: 'Pa', bytes: 2, decode: (d) => s16(d), kind: 'signed', range: [-5000, 5000], group: 'emissions' },
  { pid: '7A', key: 'dpfDiff', label: N_('Presiune diferențială DPF'), short: 'DPF ΔP', unit: 'kPa', bytes: 3, decode: (d) => (d[0] & 1 ? s16(d, 1) * 0.01 : NaN), digits: 2, kind: 'line', range: [0, 50], group: 'emissions' },

  // electric
  { pid: '42', key: 'moduleVoltage', label: N_('Tensiune modul (ECU)'), short: 'ECU V', unit: 'V', bytes: 2, decode: (d) => u16(d) / 1000, digits: 1, kind: 'volt', range: [10, 15.5], group: 'electric' },
  { pid: '5B', key: 'hybridBattery', label: N_('Baterie hibrid/EV (PID 5B)'), short: 'HV %', unit: '%', bytes: 1, decode: (d) => pct(d[0]), kind: 'percent', range: [0, 100], group: 'electric' },

  // contoare și diagnoză
  { pid: 'A6', key: 'odometer', label: N_('Kilometraj'), short: 'ODO', unit: 'km', bytes: 4, decode: (d) => (d[0] * 2 ** 24 + d[1] * 2 ** 16 + d[2] * 256 + d[3]) / 10, kind: 'number', range: [0, 500000], group: 'info' },
  { pid: '1F', key: 'runtime', label: N_('De la pornirea motorului'), short: N_('PORNIT'), unit: 's', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 3600], group: 'info' },
  { pid: '7F', key: 'engineHours', label: N_('Ore de funcționare motor'), short: N_('ORE MOT.'), unit: 'h', bytes: 5, decode: (d) => (d[0] & 1 ? (d[1] * 2 ** 24 + d[2] * 2 ** 16 + d[3] * 256 + d[4]) / 3600 : NaN), digits: 1, kind: 'number', range: [0, 20000], group: 'info' },
  { pid: '21', key: 'milDistance', label: N_('Km cu Check Engine aprins'), short: 'MIL KM', unit: 'km', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 1000], group: 'info' },
  { pid: '4D', key: 'milTime', label: N_('Minute cu Check Engine aprins'), short: 'MIL MIN', unit: 'min', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 1000], group: 'info' },
  { pid: '31', key: 'distSinceClear', label: N_('Km de la ștergerea erorilor'), short: N_('KM ȘTERS'), unit: 'km', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 10000], group: 'info' },
  { pid: '4E', key: 'timeSinceClear', label: N_('Minute de la ștergerea erorilor'), short: N_('MIN ȘTERS'), unit: 'min', bytes: 2, decode: (d) => u16(d), kind: 'number', range: [0, 10000], group: 'info' },
  { pid: '30', key: 'warmups', label: N_('Încălziri de la ștergerea erorilor'), short: N_('ÎNCĂLZIRI'), unit: '', bytes: 1, decode: (d) => d[0], kind: 'number', range: [0, 255], group: 'info' },
]

/** PID-urile pe care le citim (fiecare o dată, chiar dacă dă mai multe valori). */
export const PID_CODES = [...new Set(PIDS.map((p) => p.pid))]

/** Toate valorile pe care le dă un PID. */
export const defsOfPid = (pid: string) => PIDS.filter((p) => p.pid === pid)

/**
 * PID-uri pe care nu le cerem niciodată ca valori: bitmask-urile de suport, starea monitoarelor
 * (citită separat, pentru Check Engine) și cele fără sens ca cifră.
 */
export const SKIP_RAW = new Set(['00', '01', '02', '12', '13', '1C', '1D', '1E', '20', '40', '41', '60', '80', 'A0', 'C0', 'E0'])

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
  group: 'electric',
}

/** Toate valorile care se pot afișa (PID-uri + tensiunea de la adaptor). */
export const METRICS: PidDef[] = [...PIDS.filter((p, i) => PIDS.findIndex((q) => q.key === p.key) === i), ADAPTER_VOLTAGE]

/** Eticheta tradusă a unei valori (cu senzorul, unde e cazul). */
export const metricLabel = (def: PidDef) => t(def.label, { 0: def.sensor ?? '' })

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
