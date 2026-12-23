/**
 * Când recunoașterea semnelor încarcă prea tare telefonul. Fără dependențe de React Native: se
 * verifică direct în Node (tools/signs-model/check_signs_load.mts).
 *
 * Treptele: ritm normal -> mai rar (o analiză pe secundă) -> probă -> oprit. Proba oprește analiza
 * câteva secunde: semnele se opresc doar dacă fără ele ecranul merge vizibil mai bine. Dacă sacadează
 * la fel, vina e în altă parte (alt proces, Live, stocare) și semnele rămân pornite.
 */

export type SignsPace = 'normal' | 'slow' | 'hold'

/** ce a măsurat telefonul de la citirea trecută */
export interface LoadSample {
  /** cât de rău sacadează ecranul, 0 (fluid) … 1 (înțepenit); null = nu se poate măsura (iPhone) */
  strain: number | null
  /** durata unei analize, ms; 0 = nicio analiză */
  analysisMs: number
}

/** cât de des se citește */
export const LOAD_SAMPLE_MS = 2_000
/** peste atât se vede cu ochiul: sub ~22 de cadre pe secundă sau un sfert din timp înțepenit */
const BAD_STRAIN = 0.25
/** pornirea modelului și a camerei sacadează oricum */
const WARMUP_MS = 15_000
/** atâta timp de sacadare (adunat, scade când merge bine) până la treapta următoare */
const BAD_MS = 10_000
/** atâta timp fluid pe ritmul rar -> înapoi la normal */
const RECOVER_MS = 60_000
/** proba: prima citire nu contează (o analiză începută se termină), apoi media următoarelor */
const PROBE_SAMPLES = 4
/** fără semne ecranul trebuie să sacadeze cu cel puțin atât mai puțin ca ele să fie de vină */
const PROBE_GAIN = 0.6
/** semnele nu erau de vină: nu mai încercăm atâta timp */
const INNOCENT_MS = 10 * 60_000
/** o analiză mai lungă de atât ratează aproape orice semn din mers */
const USELESS_MS = 3_000
const USELESS_FOR_MS = 30_000

/** Ecranul: cadre și timp înțepenit -> strain. `fixed60`: Android vechi, ecran mereu la 60 Hz. */
export function strainOf(s: { ms: number; frames: number; stuckMs: number }, fixed60: boolean): number | null {
  if (s.ms < 500) return null
  const stuck = Math.min(1, s.stuckMs / s.ms)
  // ecranele noi își schimbă singure rata: acolo puține cadre nu înseamnă sacadare
  const fps = (s.frames * 1000) / s.ms
  return fixed60 ? Math.max(stuck, 1 - Math.min(1, fps / 30)) : stuck
}

export class SignsLoad {
  pace: SignsPace = 'normal'
  private startedAt = 0
  private badMs = 0
  private goodMs = 0
  private uselessMs = 0
  private innocentUntil = 0
  private recent: number[] = []
  private probe: number[] = []
  private before = 0

  /** Semnele nu rulează sau ecranul camerei nu se vede: se ia de la capăt. */
  reset() {
    this.pace = 'normal'
    this.startedAt = 0
    this.badMs = 0
    this.goodMs = 0
    this.uselessMs = 0
    this.recent = []
    this.probe = []
  }

  /** O citire. Întoarce de ce trebuie oprite semnele sau null. `pace` spune ritmul de acum înainte. */
  step(s: LoadSample, now: number): 'strain' | 'useless' | null {
    if (!this.startedAt) this.startedAt = now
    if (now - this.startedAt < WARMUP_MS) return null

    if (this.pace === 'hold') {
      this.probe.push(s.strain ?? 0)
      if (this.probe.length < PROBE_SAMPLES) return null
      const after = mean(this.probe.slice(1))
      if (after < this.before * PROBE_GAIN) return 'strain'
      this.pace = 'normal'
      this.innocentUntil = now + INNOCENT_MS
      this.badMs = 0
      return null
    }

    this.uselessMs = s.analysisMs > USELESS_MS ? this.uselessMs + LOAD_SAMPLE_MS : 0
    if (this.uselessMs >= USELESS_FOR_MS) return 'useless'

    if (s.strain == null || now < this.innocentUntil) return null
    this.recent = [...this.recent, s.strain].slice(-5)
    if (s.strain > BAD_STRAIN) {
      this.badMs += LOAD_SAMPLE_MS
      this.goodMs = 0
    } else {
      this.badMs = Math.max(0, this.badMs - LOAD_SAMPLE_MS)
      this.goodMs += LOAD_SAMPLE_MS
    }
    if (this.badMs >= BAD_MS) {
      this.badMs = 0
      if (this.pace === 'normal') this.pace = 'slow'
      else {
        this.before = mean(this.recent)
        this.probe = []
        this.pace = 'hold'
      }
    } else if (this.pace === 'slow' && this.goodMs >= RECOVER_MS) this.pace = 'normal'
    return null
  }
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0)
