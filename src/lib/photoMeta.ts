import { File } from 'expo-file-system'
import * as Location from 'expo-location'
import { getObd, obdOverlayLines, obdValue } from './obd/obd'
import { METRICS, PID_BY_KEY, type ObdKey } from './obd/pids'
import { getSettings, type PhotoOverlaySettings } from './settings'
import { SIGNS, isLimitSign } from './signs'
import { toUri } from './storage-paths'
import { lastSample, signsIn } from './track'
import { locale, t } from '../i18n'

/**
 * Datele de lângă o poză (`NUME.json`): momentul, poziția, viteza, semnul văzut și valorile OBD
 * din clipa în care a fost făcută. Din ele se desenează overlay-ul ales la export
 * (simplu / cu locație / overlay complet / cu OBD); poza originală rămâne curată.
 */
export interface PhotoMeta {
  v: 1
  t: number
  lat?: number
  lon?: number
  /** m/s */
  spd?: number
  alt?: number
  hdg?: number
  /** ultimul semn văzut (ultimele 10 min) și limita în vigoare, km/h */
  sign?: string
  limit?: number
  /** valorile OBD de atunci, cele de pe ecranul principal întâi */
  obd?: [ObdKey, number][]
}

export const photoMetaPath = (p: string) => p.replace(/\.(jpe?g|png|heic)$/i, '.json')
export const isPhotoPath = (p: string) => /\.(jpe?g|png|heic)$/i.test(p)

export function savePhotoMeta(photoPath: string, at = Date.now()) {
  try {
    const s = lastSample()
    const fresh = s && at - s.t < 10_000 ? s : undefined
    const meta: PhotoMeta = { v: 1, t: at }
    if (fresh) {
      meta.lat = +fresh.lat.toFixed(6)
      meta.lon = +fresh.lon.toFixed(6)
      if (fresh.spd >= 0) meta.spd = +fresh.spd.toFixed(2)
      if (Number.isFinite(fresh.alt)) meta.alt = Math.round(fresh.alt)
      if (fresh.hdg >= 0) meta.hdg = Math.round(fresh.hdg)
    }
    const signs = signsIn(at - 10 * 60_000, at)
    for (const [, label] of signs) {
      const info = SIGNS.find((x) => x.label === label)
      if (isLimitSign(info)) meta.limit = info?.limit
      else meta.sign = label
    }
    const st = getObd()
    if (st.status === 'ready' || st.status === 'ecuOff') {
      const hud = getSettings().obd.hudKeys ?? []
      const keys = [...hud, ...METRICS.map((m) => m.key).filter((k) => !hud.includes(k))]
      const vals: [ObdKey, number][] = []
      for (const k of keys) {
        const v = obdValue(k, 15_000)
        if (v != null) vals.push([k, Math.round(v * 100) / 100])
      }
      if (vals.length) meta.obd = vals
    }
    new File(toUri(photoMetaPath(photoPath))).write(JSON.stringify(meta))
  } catch (e) {
    console.warn('Datele pozei nu au putut fi salvate', e)
  }
}

export function readPhotoMeta(photoPathOrUri: string): PhotoMeta | null {
  try {
    const f = new File(toUri(photoMetaPath(photoPathOrUri)))
    if (!f.exists) return null
    const m = JSON.parse(f.textSync()) as PhotoMeta
    return m?.v === 1 ? m : null
  } catch {
    return null
  }
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SV', 'V', 'NV']
const pad2 = (n: number) => String(n).padStart(2, '0')

/** Rândurile overlay-ului pentru o poză, după elementele alese. */
export async function photoOverlayLines(m: PhotoMeta, o: PhotoOverlaySettings): Promise<{ lines: string[]; limit: number }> {
  const mph = getSettings().speedUnit === 'mph'
  const d = new Date(m.t)
  const l1: string[] = ['DashCam', `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}  ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`]
  if (o.speed && m.spd != null) l1.push(`${Math.round(m.spd * (mph ? 2.23694 : 3.6))} ${mph ? 'mph' : 'km/h'}`)
  const lines = [l1.join('   ')]
  if (o.location && m.lat != null && m.lon != null) {
    const l2 = [`${Math.abs(m.lat).toFixed(5)}${m.lat >= 0 ? 'N' : 'S'} ${Math.abs(m.lon).toFixed(5)}${m.lon >= 0 ? 'E' : 'W'}`]
    if (o.details && m.alt != null) l2.push(t('alt {0} m', { 0: m.alt }))
    if (o.details && m.hdg != null && (m.spd ?? 0) > 2) l2.push(DIRS[Math.round(m.hdg / 45) % 8])
    lines.push(l2.join('   '))
  }
  if (o.street && m.lat != null && m.lon != null) {
    try {
      const [r] = await Location.reverseGeocodeAsync({ latitude: m.lat, longitude: m.lon })
      const txt = r ? [r.street ?? r.name, r.city ?? r.subregion].filter(Boolean).join(', ') : ''
      if (txt) lines.push(txt)
    } catch {}
  }
  if (o.signs && m.sign) lines.push(t('Semn: {lastSign}', { lastSign: t(m.sign) }))
  if (o.obd && m.obd?.length) {
    // valorile bifate în ecranul OBD (lista pentru overlay); poze vechi / nimic bifat: primele 6
    const sel = getSettings().obd.hudKeys ?? []
    const picked = m.obd.filter(([k]) => sel.includes(k) && PID_BY_KEY[k])
    lines.push(...obdOverlayLines(picked.length ? picked : m.obd.filter(([k]) => PID_BY_KEY[k]).slice(0, 6)))
  }
  return { lines, limit: o.signs && m.limit ? Math.round(mph ? m.limit / 1.609 : m.limit) : 0 }
}

/** Presetările din meniul de export al pozelor. */
export const PHOTO_PRESETS: Record<'simple' | 'location' | 'full' | 'obd', PhotoOverlaySettings> = {
  simple: { enabled: false, speed: false, location: false, details: false, street: false, signs: false, obd: false },
  location: { enabled: true, speed: false, location: true, details: false, street: true, signs: false, obd: false },
  full: { enabled: true, speed: true, location: true, details: true, street: true, signs: true, obd: true },
  obd: { enabled: true, speed: true, location: false, details: false, street: false, signs: false, obd: true },
}

export const fmtPhotoTime = (ms: number) => new Date(ms).toLocaleString(locale())
