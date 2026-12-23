import { N_, t } from '../i18n'
/**
 * Ce din Parcare merită o alertă pe Telegram și ce rămâne doar înregistrat local.
 *
 * Fiecare semnal are un nivel:
 * - 3 (lovitură): impact sau șoc în accelerometru. Alertă mereu, chiar și în pauza dintre alerte.
 * - 2 (cineva umblă la mașină): înclinare sau persoană aproape de cameră câteva secunde. Alertă,
 *   apoi pauză (`cooldownMin`); ce vine în pauză se strânge într-un rezumat.
 * - 1 (slab): zdruncinare scurtă (vânt, ușa mașinii de alături) sau mișcare la distanță (trecători).
 *   Doar înregistrare locală. Două semnale slabe DIFERITE în 60 s (ex. mișcare în cadru + mașina
 *   zdruncinată) înseamnă probabil cineva la mașină și urcă la nivelul 2.
 * Ore liniștite: alertele sub nivelul 3 pleacă fără sunet.
 * Fără React și fără Expo: se poate testa în Node.
 */

export type ParkSignal = 'impact' | 'shock' | 'tilt' | 'near' | 'shake' | 'far'

export const SIGNAL_LEVEL: Record<ParkSignal, 1 | 2 | 3> = { impact: 3, shock: 3, tilt: 2, near: 2, shake: 1, far: 1 }

const SIGNAL_NAME: Record<ParkSignal, string> = {
  impact: N_('impact'),
  shock: N_('șoc'),
  tilt: N_('înclinare'),
  near: N_('persoană aproape'),
  shake: N_('zdruncinare'),
  far: N_('mișcare la distanță'),
}

export interface ParkAlertConfig {
  /** pauza dintre două alerte de nivel 2, în minute */
  cooldownMin: number
  /** și mișcarea la distanță trimite alertă (comportamentul vechi) */
  alertFar: boolean
  quietHours: { enabled: boolean; from: number; to: number }
}

export interface ParkDecision {
  alert: boolean
  silent: boolean
  level: 1 | 2 | 3
  /** semnalul a urcat la nivelul 2 din două semnale slabe */
  escalated: boolean
  /** de ce nu pleacă alerta (pentru Jurnal) */
  why?: string
  /** ce s-a strâns de la alerta precedentă (se adaugă în textul alertei) */
  note?: string
}

/** 30 s între două lovituri: un singur impact dă mai multe vârfuri în accelerometru */
const STRONG_GAP_MS = 30_000
const WEAK_WINDOW_MS = 60_000

export function inQuietHours(q: ParkAlertConfig['quietHours'], d: Date) {
  if (!q.enabled || q.from === q.to) return false
  const h = d.getHours()
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to
}

function countText(list: ParkSignal[]) {
  const n = new Map<ParkSignal, number>()
  for (const k of list) n.set(k, (n.get(k) ?? 0) + 1)
  return [...n.entries()].map(([k, c]) => (c > 1 ? `${t(SIGNAL_NAME[k])} ×${c}` : t(SIGNAL_NAME[k]))).join(', ')
}

export class ParkingAlertPolicy {
  private lastAlertAt = 0
  private lastStrongAt = 0
  /** semnale de nivel ≥ 2 venite în pauză (fără alertă) */
  private held: ParkSignal[] = []
  /** semnale slabe, doar înregistrate, de la ultima alertă */
  private quiet: ParkSignal[] = []
  private weak: { kind: ParkSignal; at: number }[] = []

  reset() {
    this.lastAlertAt = 0
    this.lastStrongAt = 0
    this.held = []
    this.quiet = []
    this.weak = []
  }

  decide(kind: ParkSignal, now: number, cfg: ParkAlertConfig): ParkDecision {
    let level = SIGNAL_LEVEL[kind]
    let escalated = false
    if (kind === 'far' && cfg.alertFar) level = 2
    if (level === 1) {
      this.weak = this.weak.filter((w) => now - w.at < WEAK_WINDOW_MS)
      this.weak.push({ kind, at: now })
      if (new Set(this.weak.map((w) => w.kind)).size >= 2) {
        level = 2
        escalated = true
        this.weak = []
      }
    }
    const silent = level < 3 && inQuietHours(cfg.quietHours, new Date(now))
    if (level === 1) {
      this.quiet.push(kind)
      return { alert: false, silent, level, escalated, why: t('semnal slab, doar înregistrare locală') }
    }
    if (level === 3) {
      if (now - this.lastStrongAt < STRONG_GAP_MS) {
        return { alert: false, silent, level, escalated, why: t('aceeași lovitură') }
      }
      this.lastStrongAt = now
    } else if (now - this.lastAlertAt < cfg.cooldownMin * 60_000) {
      this.held.push(kind)
      const left = Math.ceil((cfg.cooldownMin * 60_000 - (now - this.lastAlertAt)) / 60_000)
      return { alert: false, silent, level, escalated, why: t('pauză între alerte ({left} min)', { left }) }
    }
    const note = this.noteSinceLast()
    this.lastAlertAt = now
    this.held = []
    this.quiet = []
    return { alert: true, silent, level, escalated, note: note ?? undefined }
  }

  /**
   * Rezumatul celor reținute în pauză (doar semnale de nivel 2), după ce trece pauza. Se cheamă
   * periodic; întoarce textul o singură dată.
   */
  summary(now: number, cfg: ParkAlertConfig): string | null {
    if (!this.held.length || now - this.lastAlertAt < cfg.cooldownMin * 60_000) return null
    const text = t('În ultimele {cooldownMin} min: {0}{1}.', { cooldownMin: cfg.cooldownMin, 0: countText(this.held), 1: this.quiet.length ? t('; plus {0}', { 0: countText(this.quiet) }) : '' })
    this.held = []
    this.quiet = []
    // rezumatul ține loc de alertă: următoarea alertă de nivel 2 așteaptă din nou pauza
    this.lastAlertAt = now
    return text
  }

  private noteSinceLast() {
    const all = [...this.held, ...this.quiet]
    if (!all.length) return null
    return t('Înainte, fără alertă: {0} (clipurile sunt pe telefon, în Clipuri → Parcare).', { 0: countText(all) })
  }
}
