/**
 * Fuziune temporală TSR (Traffic Sign Recognition):
 * Separă explicit `sign_detected_raw` (detecția brută din cadru) de `active_speed_limit`
 * (limita activă afișată în HUD și folosită la alerte / scor), aplicând:
 * - votare temporală + histerezis (confirmare din prima doar la scor foarte mare, altfel 2 voturi în 3 s);
 * - expirare pe TTL (timp) și distanță parcursă (1 km în localitate, 5 km în afară) sau schimbare tip drum;
 * - fuziune cu harta offline OSM (`explicit map limit > sign_detected_raw confirmat > estimated map limit > fallback`).
 *
 * Fără dependențe de React Native: testabil direct în Node.
 */

export interface SignDetectionRaw {
  /** Limita citită de clasificator (km/h), sau null dacă e semn de sfârșit de restricție */
  limitKmh: number | null
  isEndOfLimit?: boolean
  detScore: number
  clsScore: number
  atMs: number
}

export interface ActiveSpeedLimit {
  limitKmh: number | null
  source: 'map_explicit' | 'sign_confirmed' | 'map_estimated' | 'fallback' | 'none'
  confirmedAtMs: number | null
  distanceSinceSignM: number
  signDetectedRaw: SignDetectionRaw | null
}

export interface TsrFusionState {
  votes: SignDetectionRaw[]
  confirmedSignLimit: number | null
  confirmedAtMs: number | null
  distanceSinceSignM: number
  lastRaw: SignDetectionRaw | null
}

export const TSR_SURE_CLS = 0.95
export const TSR_SURE_DET = 0.5
export const TSR_VOTE_WINDOW_MS = 3000
export const TSR_MAX_AGE_MS = 30 * 60_000

export function createTsrFusionState(): TsrFusionState {
  return {
    votes: [],
    confirmedSignLimit: null,
    confirmedAtMs: null,
    distanceSinceSignM: 0,
    lastRaw: null,
  }
}

export function fuseTsrDetection(
  state: TsrFusionState,
  opts: {
    raw?: SignDetectionRaw | null
    nowMs: number
    deltaDistanceM?: number
    maxSignDistanceM?: number
    roadTypeChanged?: boolean
    mapExplicitLimitKmh?: number | null
    mapEstimatedLimitKmh?: number | null
    fallbackLimitKmh?: number | null
  },
): { state: TsrFusionState; active: ActiveSpeedLimit } {
  const next: TsrFusionState = {
    ...state,
    votes: state.votes.filter((v) => opts.nowMs - v.atMs <= TSR_VOTE_WINDOW_MS),
    distanceSinceSignM: state.distanceSinceSignM + Math.max(0, opts.deltaDistanceM ?? 0),
  }

  const maxDist = opts.maxSignDistanceM ?? 5000
  if (
    opts.roadTypeChanged ||
    next.distanceSinceSignM > maxDist ||
    (next.confirmedAtMs != null && opts.nowMs - next.confirmedAtMs > TSR_MAX_AGE_MS)
  ) {
    next.confirmedSignLimit = null
    next.confirmedAtMs = null
    next.distanceSinceSignM = 0
  }

  if (opts.raw) {
    next.lastRaw = opts.raw
    const sure = opts.raw.clsScore >= TSR_SURE_CLS && opts.raw.detScore >= TSR_SURE_DET
    if (opts.raw.isEndOfLimit) {
      if (sure || next.votes.some((v) => v.isEndOfLimit)) {
        next.confirmedSignLimit = null
        next.confirmedAtMs = null
        next.distanceSinceSignM = 0
        next.votes = []
      } else {
        next.votes.push(opts.raw)
      }
    } else if (opts.raw.limitKmh != null) {
      const sameVotes = next.votes.filter((v) => v.limitKmh === opts.raw!.limitKmh)
      // Histerezis: dacă avem deja o limită activă, cerem confirmare clară sau 2 voturi
      if (sure || sameVotes.length >= 1) {
        next.confirmedSignLimit = opts.raw.limitKmh
        next.confirmedAtMs = opts.nowMs
        next.distanceSinceSignM = 0
        next.votes = []
      } else {
        next.votes.push(opts.raw)
      }
    }
  }

  let limitKmh: number | null = null
  let source: ActiveSpeedLimit['source'] = 'none'
  if (opts.mapExplicitLimitKmh != null && opts.mapExplicitLimitKmh > 0) {
    limitKmh = opts.mapExplicitLimitKmh
    source = 'map_explicit'
  } else if (next.confirmedSignLimit != null) {
    limitKmh = next.confirmedSignLimit
    source = 'sign_confirmed'
  } else if (opts.mapEstimatedLimitKmh != null && opts.mapEstimatedLimitKmh > 0) {
    limitKmh = opts.mapEstimatedLimitKmh
    source = 'map_estimated'
  } else if (opts.fallbackLimitKmh != null && opts.fallbackLimitKmh > 0) {
    limitKmh = opts.fallbackLimitKmh
    source = 'fallback'
  }

  return {
    state: next,
    active: {
      limitKmh,
      source,
      confirmedAtMs: next.confirmedAtMs,
      distanceSinceSignM: next.distanceSinceSignM,
      signDetectedRaw: next.lastRaw,
    },
  }
}
