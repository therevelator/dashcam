import { File, Paths } from 'expo-file-system'

/**
 * Clipurile de păstrat, scrise pe disc în clipa evenimentului. Segmentul se mută în Impact / Salvate abia
 * după ce se închide; dacă aplicația moare între timp (telefonul sare din suport chiar la lovitură), la
 * următoarea pornire se știe ce era de păstrat. Cât un clip e aici, ștergerea automată nu-l atinge.
 */
export interface Protected {
  /** vezi clipKey: același și după ce clipul își schimbă prefixul */
  key: string
  impact: boolean
  label?: string
  prefix?: 'IMPACT'
  at: number
}

/** ora și eticheta din nume, fără prefix: LOOP_20261207_101500_FATA.mp4 și IMPACT_… sunt același clip */
export const clipKey = (pathOrName: string) => {
  const name = decodeURIComponent(pathOrName.split('/').pop() ?? '')
  return /\d{8}_\d{6}.*$/.exec(name)?.[0] ?? name
}

const file = new File(Paths.document, 'protected.json')
/** cardul scos poate reveni; după atât nu mai căutăm clipul */
const KEEP_MS = 30 * 24 * 3600_000

let list: Protected[] = (() => {
  try {
    const v = file.exists ? JSON.parse(file.textSync()) : []
    return Array.isArray(v) ? v.filter((p) => typeof p?.key === 'string') : []
  } catch {
    return []
  }
})()

function save() {
  try {
    // prin .tmp: oprirea în timpul scrierii nu pierde lista
    const tmp = new File(Paths.document, 'protected.tmp')
    tmp.writeSync(JSON.stringify(list))
    tmp.moveSync(file, { overwrite: true })
  } catch (e) {
    console.warn('Lista clipurilor de păstrat nu s-a scris', e)
  }
}

export const protectedClips = (): readonly Protected[] => list
export const isProtected = (pathOrName: string) => list.length > 0 && list.some((p) => p.key === clipKey(pathOrName))

export function protectClip(path: string, how: Omit<Protected, 'key' | 'at'>) {
  const key = clipKey(path)
  const old = list.find((p) => p.key === key)
  // o salvare obișnuită după impact nu scoate clipul din Impact
  const next: Protected = { ...how, ...(old?.impact ? { impact: true, prefix: old.prefix } : {}), key, at: old?.at ?? Date.now() }
  if (old && old.impact === next.impact) return
  list = [...list.filter((p) => p.key !== key), next]
  save()
}

export function unprotectClip(path: string) {
  const key = clipKey(path)
  if (!list.some((p) => p.key === key)) return
  list = list.filter((p) => p.key !== key)
  save()
}

export function dropOldProtected(now = Date.now()) {
  const keep = list.filter((p) => now - p.at < KEEP_MS)
  if (keep.length === list.length) return
  list = keep
  save()
}

/** clipurile care se mută chiar acum: două mutări ale aceluiași clip s-ar călca pe picioare */
const moving = new Set<string>()
export function claimClip(path: string): boolean {
  const key = clipKey(path)
  if (moving.has(key)) return false
  moving.add(key)
  return true
}
export const releaseClip = (path: string) => void moving.delete(clipKey(path))
