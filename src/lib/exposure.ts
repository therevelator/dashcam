import type { CameraOrientation } from 'react-native-vision-camera'
import { t, decSep } from '../i18n'

/**
 * Expunerea la condus: camera măsoară lumina pe zona de jos a cadrului (drum, mașini), nu pe tot
 * cadrul, unde cerul luminos trăgea totul în jos și drumul ieșea întunecat. Ca să nu ardă cerul,
 * „protecția cerului” (useSkyGuard) se uită la imaginea din preview și, dacă o parte din cer e
 * albă, coboară expunerea până la −2 EV, dar nu sub un minim de luminozitate a drumului.
 *
 * Toate pragurile de aici sunt de primă încercare și se reglează după testul pe drum.
 */

/** zona de măsurare, în imaginea dreaptă (cum o vezi pe ecran): centru și latura, 0..1 */
export interface MeterZone {
  x: number
  y: number
  /** latura zonei, fracție din cadru (Android: lățimea și înălțimea zonei; iOS: ignorată) */
  size: number
}

/**
 * Drumul și mașinile din fața ta: centrul la 2/3 din înălțime, zona de 50% acoperă aprox. 40–90%
 * din înălțime (de la orizont până deasupra capotei) și 25–75% din lățime.
 */
export const ROAD_ZONE: MeterZone = { x: 0.5, y: 0.65, size: 0.5 }

/** trepte de compensare manuală (−2…+2 EV, din 1/3 în 1/3) */
export const EV_STEPS = [-2, -5 / 3, -4 / 3, -1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3, 2]

/** 0.6666 -> „+0,7” (cum scrie pe aparatele foto) */
export function evLabel(ev: number | null): string {
  if (ev == null) return t('Auto')
  const r = Math.round(ev * 10) / 10
  if (r === 0) return '0'
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1).replace('.0', '').replace('.', decSep())}`
}

/**
 * Cu cât e rotită imaginea afișată (în sensul acelor de ceas) față de senzor, pentru camera din spate.
 * Android: senzorul camerei din spate e montat la 90° pe aproape toate telefoanele; VisionCamera
 * dă orientarea interfeței ca Surface.ROTATION_* (up=0, right=90, down=180, left=270).
 * iOS: punctul de expunere e în coordonatele senzorului = landscape cu butonul Home în dreapta
 * (UIInterfaceOrientation.landscapeRight, pe care VisionCamera îl numește 'left').
 */
export function sensorRotation(os: string, o: CameraOrientation): number {
  if (os === 'ios') return o === 'left' ? 0 : o === 'up' ? 90 : o === 'right' ? 180 : 270
  return o === 'right' ? 0 : o === 'up' ? 90 : o === 'left' ? 180 : 270
}

/** punctul din imaginea dreaptă -> coordonate normalizate ale senzorului */
export function toSensorPoint(x: number, y: number, rotation: number): { x: number; y: number } {
  switch (rotation) {
    case 90:
      return { x: y, y: 1 - x }
    case 180:
      return { x: 1 - x, y: 1 - y }
    case 270:
      return { x: 1 - y, y: x }
    default:
      return { x, y }
  }
}
