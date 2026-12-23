/**
 * Coada de alerte a ecranului camerei: un singur slot (sus, la mijloc), alertele se ordonează după
 * prioritate. Una mai importantă preia slotul imediat; cea întreruptă revine dacă mai are timp.
 * Partea de calcul (push / visible / dismiss) e pură, ca să se poată testa în Node
 * (node --experimental-strip-types tools/hud/check_hud.mts).
 *
 * Toast-urile (notify) intră aici cu prioritatea „info” cât timp ecranul camerei e deschis
 * (slotul e montat); pe celelalte ecrane rămân toast-uri obișnuite (Toasts.tsx).
 * Excepție: flash-ul semnelor detectate (SignBadge) are stratul lui, deasupra a tot.
 */

export type AlertKind = 'thermal_critical' | 'engine_stop' | 'offroad' | 'impact' | 'thermal_warn' | 'engine_warn' | 'signs' | 'parking' | 'gps' | 'info'

export const PRIORITY: Record<AlertKind, number> = {
  thermal_critical: 100,
  engine_stop: 90,
  // înclinare periculoasă, obstacol în față (modul Offroad)
  offroad: 85,
  impact: 80,
  thermal_warn: 60,
  engine_warn: 50,
  // semnele s-au oprit singure (telefonul nu ține pasul)
  signs: 45,
  parking: 40,
  gps: 20,
  info: 10,
}

/** cât stă fiecare tip pe ecran (ms); null = până e închisă din cod (clearAlert) */
export const TTL: Record<AlertKind, number | null> = {
  thermal_critical: null,
  engine_stop: null,
  offroad: 5_000,
  impact: 10_000,
  thermal_warn: 8_000,
  engine_warn: 8_000,
  signs: 8_000,
  parking: 4_000,
  gps: 4_000,
  info: 2_500,
}

/** un „info” care a așteptat mai mult de atât în spatele altor alerte nu mai are rost */
export const INFO_STALE_MS = 5_000
const MAX_QUEUE = 4

export type AlertTone = 'neutral' | 'ok' | 'warn' | 'error'

export interface HudAlert {
  id: string
  kind: AlertKind
  /** textul scurt din slot (max 2 rânduri) */
  short: string
  /** textul lung, la tap */
  detail?: string
  tone: AlertTone
  /** cât stă vizibilă, socotit din momentul în care a apărut prima oară (shownAt) */
  ttlMs: number | null
  /** când a fost adăugată */
  at: number
  /** cât a stat deja vizibilă (ms); timpul cât a fost acoperită de alta nu se pune */
  shownMs: number
  /** de când e vizibilă acum (null = acoperită / încă neafișată) */
  shownSince: number | null
}

const leftMs = (a: HudAlert, now: number) =>
  a.ttlMs == null ? Infinity : a.ttlMs - a.shownMs - (a.shownSince != null ? now - a.shownSince : 0)

const byPriority = (x: HudAlert, y: HudAlert) => PRIORITY[y.kind] - PRIORITY[x.kind] || y.at - x.at

/** Alertele expirate și info-urile vechi ies din coadă. */
export function prune(q: HudAlert[], now: number): HudAlert[] {
  return q.filter((a) => {
    if (leftMs(a, now) <= 0) return false
    if (a.kind === 'info' && a.shownMs === 0 && a.shownSince == null && now - a.at > INFO_STALE_MS) return false
    return true
  })
}

/** Ce e vizibil acum: alerta cu prioritatea cea mai mare care mai are timp. */
export function visible(q: HudAlert[], now: number): HudAlert | null {
  return prune(q, now).sort(byPriority)[0] ?? null
}

/**
 * Socoteala timpului vizibil: alerta din vârf „curge”, celelalte stau pe loc. Se cheamă după orice
 * schimbare a cozii (push / dismiss / tick).
 */
export function settle(q: HudAlert[], now: number): HudAlert[] {
  const live = prune(q, now)
  const top = live.slice().sort(byPriority)[0]
  return live
    .map((a) => {
      if (a === top) return a.shownSince == null ? { ...a, shownSince: now } : a
      if (a.shownSince == null) return a
      return { ...a, shownMs: a.shownMs + (now - a.shownSince), shownSince: null }
    })
    .sort(byPriority)
}

/** Adaugă o alertă; una de același tip e înlocuită (ultimul câștigă). */
export function push(q: HudAlert[], a: HudAlert, now = a.at): HudAlert[] {
  const rest = q.filter((x) => x.kind !== a.kind)
  return settle([...rest, a].sort(byPriority).slice(0, MAX_QUEUE), now)
}

/** Scoate tipul dat (alertele „sticky”, ex. termic critic după răcire, motor după confirmare). */
export function dismiss(q: HudAlert[], kind: AlertKind, now: number): HudAlert[] {
  return settle(
    q.filter((x) => x.kind !== kind),
    now,
  )
}

export const nextExpiry = (q: HudAlert[], now: number): number | null => {
  let best: number | null = null
  for (const a of q) {
    const l = leftMs(a, now)
    if (Number.isFinite(l)) best = best == null ? l : Math.min(best, l)
    if (a.kind === 'info' && a.shownSince == null && a.shownMs === 0) {
      const s = INFO_STALE_MS - (now - a.at)
      best = best == null ? s : Math.min(best, s)
    }
  }
  return best == null ? null : Math.max(0, best)
}

// ---------------------------------------------------------------- store global (pentru React)

let queue: HudAlert[] = []
let seq = 0
let slotMounted = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function getAlerts() {
  return queue
}

export function subscribeAlerts(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** AlertSlot e pe ecran (ecranul camerei); altfel alertele merg ca toast-uri. */
export const alertSlotActive = () => slotMounted > 0

export function mountAlertSlot() {
  slotMounted++
  return () => {
    slotMounted--
  }
}

/** Reface socoteala (apelat de slot la expirări). */
export function tickAlerts(now = Date.now()) {
  const next = settle(queue, now)
  if (next.length !== queue.length || next.some((a, i) => a !== queue[i])) {
    queue = next
    emit()
  }
}

/**
 * Alertă pe ecranul camerei. Fără slot pe ecran (alt ecran deschis) se cheamă fallback-ul
 * (de obicei notify cu textul scurt), ca mesajul să nu se piardă.
 */
export function hudAlert(
  kind: AlertKind,
  short: string,
  opts: { detail?: string; tone?: AlertTone; ttlMs?: number | null; fallback?: (msg: string) => void } = {},
) {
  if (!alertSlotActive()) {
    opts.fallback?.(short)
    return
  }
  const now = Date.now()
  const tone: AlertTone =
    opts.tone ?? (kind === 'thermal_critical' || kind === 'engine_stop' || kind === 'impact' ? 'error' : kind === 'info' || kind === 'parking' ? 'neutral' : 'warn')
  queue = push(
    queue,
    { id: `${kind}-${++seq}`, kind, short, detail: opts.detail, tone, ttlMs: opts.ttlMs !== undefined ? opts.ttlMs : TTL[kind], at: now, shownMs: 0, shownSince: null },
    now,
  )
  emit()
}

/** Mesaj de Parcare / Alerte / Telegram (prioritatea 40, 4 s; textul lung la tap). Fără slot: toast. */
export function parkingNote(msg: string, kind: 'info' | 'error' = 'info', notify?: (m: string, k: 'info' | 'error') => void) {
  hudAlert('parking', msg, {
    tone: kind === 'error' ? 'error' : 'neutral',
    detail: msg.length > 70 ? msg : undefined,
    ttlMs: Math.max(TTL.parking ?? 4000, Math.min(8000, msg.length * 60)),
    fallback: (m) => notify?.(m, kind),
  })
}

export function clearAlert(kind: AlertKind) {
  if (!queue.some((a) => a.kind === kind)) return
  queue = dismiss(queue, kind, Date.now())
  emit()
}
