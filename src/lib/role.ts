import type { AppSettings, Mode } from './settings'

/**
 * Rolul telefonului: `main` = cel de zi cu zi, `spare` = unul vechi, lăsat în mașină la încărcător.
 * Rolul doar pune niște valori de pornire; toate rămân în Setări și se pot schimba. Fără React Native:
 * rulează și în Node (tools/storage/check_role.mts).
 */
export type Role = 'main' | 'spare'

/** exact ce schimbă rolul, nimic în plus */
export interface RoleValues {
  /** pe modurile de condus */
  videoResolution: string
  segmentSec: number
  loopGb: number
  minBatteryPct: number
  copyToGallery: boolean
  keepScreenOn: boolean
  /** Android: se deschide singură la încărcător */
  autoOpen: boolean
}

const GB = 1024 ** 3
/** opțiunile din Setări → Filmare → Limita de stocare */
const LOOPS = [8, 16, 32, 64, 128]

export function roleValues(role: Role, env: { freeBytes: number; android: boolean }): RoleValues {
  const spare = role === 'spare'
  // telefonul de zi cu zi mai are și alte lucruri de ținut
  const room = env.freeBytes / GB / (spare ? 2 : 4)
  const loopGb = LOOPS.filter((g) => g <= room && (spare || g <= 32)).pop() ?? LOOPS[0]
  return {
    videoResolution: '1080p',
    segmentSec: 180,
    loopGb,
    minBatteryPct: spare ? 10 : 20,
    copyToGallery: env.android && !spare,
    keepScreenOn: true,
    autoOpen: env.android && spare,
  }
}

const driving = (s: AppSettings): Mode | undefined => s.modes.find((m) => !m.isParking)

export function currentValues(s: AppSettings): RoleValues {
  const m = driving(s)
  return {
    videoResolution: m?.videoResolution ?? 'max',
    segmentSec: m?.segmentSec ?? 180,
    loopGb: s.loopGb4k,
    minBatteryPct: s.minBatteryPct,
    copyToGallery: s.copyToGallery,
    keepScreenOn: s.keepScreenOn,
    autoOpen: !!s.autoOpen,
  }
}

function withValues(s: AppSettings, v: RoleValues): AppSettings {
  return {
    ...s,
    modes: s.modes.map((m) => (m.isParking ? m : { ...m, videoResolution: v.videoResolution, segmentSec: v.segmentSec })),
    loopGb4k: v.loopGb,
    loopGb1080: v.loopGb,
    minBatteryPct: v.minBatteryPct,
    copyToGallery: v.copyToGallery,
    keepScreenOn: v.keepScreenOn,
    autoOpen: v.autoOpen,
  }
}

/** ce s-ar schimba dacă se aplică `v` */
export const roleDiff = (s: AppSettings, v: RoleValues) => {
  const now = currentValues(s)
  return (Object.keys(v) as (keyof RoleValues)[]).filter((k) => now[k] !== v[k])
}

/** pune rolul și ține minte valorile de dinainte */
export function applyRole(s: AppSettings, role: Role, v: RoleValues): AppSettings {
  const before = roleDiff(s, v).length ? { role: s.role, values: currentValues(s) } : s.roleBefore
  return { ...withValues(s, v), role, roleBefore: before }
}

export function undoRole(s: AppSettings): AppSettings {
  if (!s.roleBefore) return s
  return { ...withValues(s, s.roleBefore.values), role: s.roleBefore.role, roleBefore: undefined }
}
