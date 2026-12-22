import type { ObdKey } from './obd/pids'
import type { OffroadSettings } from './settings'
import { N_ } from '../i18n'

/** Ce se vede în dreapta busolei: fiecare valoare e ascunsă, doar cifră sau cifră cu grafic. */
export type TileMode = 'off' | 'value' | 'chart'
export type TileId = 'alt' | 'climb' | 'maxRoll' | 'maxPitch' | 'speed' | 'maxSpeed' | 'dist' | 'time' | 'tiltChart'

type OldShow = 'altitude' | 'speed' | 'distance' | 'climb'
export interface TileDef {
  id: TileId
  label: string
  /** din ce senzor vine */
  from: 'sensors' | 'gps'
  /** are istoric, deci poate avea grafic */
  chart: boolean
  /** comutatorul vechi, din versiunile fără alegere pe fiecare valoare */
  old?: OldShow
}
export const TILES: TileDef[] = [
  { id: 'tiltChart', label: N_('Înclinare, ultimul minut'), from: 'sensors', chart: true },
  { id: 'maxRoll', label: N_('Ruliu maxim'), from: 'sensors', chart: false },
  { id: 'maxPitch', label: N_('Tangaj maxim'), from: 'sensors', chart: false },
  { id: 'alt', label: N_('Altitudine'), from: 'gps', chart: true, old: 'altitude' },
  { id: 'climb', label: N_('Urcat'), from: 'gps', chart: false, old: 'climb' },
  { id: 'speed', label: N_('Viteză'), from: 'gps', chart: true, old: 'speed' },
  { id: 'maxSpeed', label: N_('Viteză maximă'), from: 'gps', chart: false, old: 'speed' },
  { id: 'dist', label: N_('Distanță'), from: 'gps', chart: false, old: 'distance' },
  { id: 'time', label: N_('Durată'), from: 'gps', chart: false, old: 'distance' },
]

export function tileMode(o: OffroadSettings, id: TileId): TileMode {
  const def = TILES.find((x) => x.id === id)!
  return o.tiles[id] ?? (def.old && !o.show[def.old] ? 'off' : def.chart ? 'chart' : 'value')
}

/** valorile mașinii arătate până alegi tu; pe tabletă încap mai multe */
const CAR_PHONE: ObdKey[] = ['coolant', 'rpm', 'load']
const CAR_TABLET: ObdKey[] = [...CAR_PHONE, 'oilTemp', 'fuelLevel', 'adapterVoltage']

/** `hud` = cele alese pe ecranul OBD */
export function carMode(o: OffroadSettings, key: ObdKey, tablet: boolean, hud: readonly ObdKey[]): TileMode {
  return o.car[key] ?? ((tablet ? CAR_TABLET : CAR_PHONE).includes(key) || hud.includes(key) ? 'chart' : 'off')
}
export function carKeys(o: OffroadSettings, tablet: boolean, hud: readonly ObdKey[]): ObdKey[] {
  const all = [...new Set([...CAR_TABLET, ...hud, ...(Object.keys(o.car) as ObdKey[])])]
  return all.filter((k) => carMode(o, k, tablet, hud) !== 'off')
}
