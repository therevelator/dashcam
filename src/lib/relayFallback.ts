/**
 * Rezerva pentru relay-ul Cloudflare: când nu răspunde (adresă nouă încă nepropagată în DNS, limită
 * atinsă, rețea care îl blochează), linkul public trece pe tunelurile SSH (serveo întâi). Fără importuri
 * native, ca să poată fi testată cu Node (tools/live-page/check_relay_fallback.mts).
 */

/** cât așteptăm relay-ul înainte să pornim tunelul */
export const DOWN_MS = 20_000
/** cât trebuie să țină relay-ul, revenit, ca să oprim tunelul */
export const STABLE_MS = 60_000

export interface FallbackState {
  /** tunelul de rezervă e cerut */
  on: boolean
  /** de când e relay-ul în starea de acum (conectat sau nu) */
  since: number
  connected: boolean
}

export const fallbackStart = (now: number): FallbackState => ({ on: false, since: now, connected: false })

/** la fiecare secundă; cu cineva care se uită nu oprim tunelul (s-ar uita pe linkul lui) */
export function fallbackStep(s: FallbackState, connected: boolean, viewers: number, now: number): FallbackState {
  const since = connected === s.connected ? s.since : now
  let on = s.on
  if (!connected && now - since >= DOWN_MS) on = true
  if (connected && now - since >= STABLE_MS && viewers === 0) on = false
  return on === s.on && since === s.since ? s : { on, since, connected }
}

/** linkul public de dat mai departe: relay-ul când e conectat (link fix), altfel tunelul dacă e sus */
export function pickPublic(
  relay: { connected: boolean; link: string | null; error: string | null },
  tunnel: { link: string | null; error: string | null } | null,
): { url: string | null; error: string | null } {
  if (relay.connected && relay.link) return { url: relay.link, error: null }
  if (tunnel?.link) return { url: tunnel.link, error: null }
  const errors = [relay.error, tunnel?.error].filter(Boolean)
  return { url: null, error: errors.length ? errors.join(' · ') : null }
}
