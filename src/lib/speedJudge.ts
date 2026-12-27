/**
 * Cât s-a mers peste limită, pentru scor (pur, testabil cu Node). Ce se vede pe ecran, bipul și „Peste
 * limită” din rezumat rămân pe limita afișată; aici intră doar depășirile adevărate:
 * - se judecă după cea mai mare dintre limita citită și cea din hartă, ca o citire greșită să nu coste;
 * - limitele de 30 sau mai mici nu contează (cerut de proprietar: cele mai multe sunt citiri false);
 * - până la 10 km/h peste limită nu e depășire, iar una mai scurtă de 5 s nu se numără;
 * - după ce limita scade, 10 s se judecă tot după cea veche: nimeni nu frânează brusc la panou.
 */
const MIN_JUDGED_KMH = 40
const OVER_KMH = 10
const FAR_OVER_KMH = 20
const MIN_OVER_MS = 5000
const GRACE_MS = 10_000
/** probele mai rare de atât nu se leagă între ele */
const MAX_GAP_MS = 3000
const MAX_MOMENTS = 50

/** Limita după care se judecă, km/h; 0 = niciuna sigură. `mapKmh` = cea din hartă, `explicit` = pusă în hartă, nu estimată. */
export function judgedLimit(signKmh: number, mapKmh: number, explicit: boolean): number {
  return signKmh > 0 || explicit ? Math.max(signKmh, mapKmh) : 0
}

/** Un șir de secunde peste un prag: intră în total abia după MIN_OVER_MS. */
interface Run {
  since: number
  ms: number
}

/** Doar date simple: drumul în curs se salvează ca JSON (tripRecovery.ts). */
export interface SpeedJudge {
  /** ms de mers judecate */
  judgedMs: number
  /** ms peste limită cu mai mult de 10, respectiv 20 km/h (primele le cuprind și pe ultimele) */
  overMs: number
  farOverMs: number
  /** când au început depășirile numărate (timp absolut) */
  at: number[]
  over: Run
  far: Run
  lim: number
  /** limita de dinainte, valabilă până la `graceUntil` */
  old: number
  graceUntil: number
  last: number
}

export const newSpeedJudge = (): SpeedJudge => ({
  judgedMs: 0,
  overMs: 0,
  farOverMs: 0,
  at: [],
  over: { since: 0, ms: 0 },
  far: { since: 0, ms: 0 },
  lim: 0,
  old: 0,
  graceUntil: 0,
  last: 0,
})

/** Cât intră în total la proba asta: nimic până la MIN_OVER_MS, apoi tot șirul de până atunci. */
function extend(r: Run, on: boolean, t: number, dt: number): number {
  if (!on) {
    r.since = r.ms = 0
    return 0
  }
  if (!r.ms) r.since = t - dt
  const before = r.ms
  r.ms += dt
  if (r.ms < MIN_OVER_MS) return 0
  return before < MIN_OVER_MS ? r.ms : dt
}

/** O probă GPS cu mașina în mers: `dt` = ms de la cea dinainte. */
export function judgeSpeed(s: SpeedJudge, t: number, dt: number, kmh: number, limit: number) {
  if (t - s.last > MAX_GAP_MS) {
    extend(s.over, false, t, dt)
    extend(s.far, false, t, dt)
  }
  s.last = t
  const lim = limit >= MIN_JUDGED_KMH ? limit : 0
  if (lim !== s.lim) {
    // o a doua scădere în cele 10 s nu mută reperul: 130, 100, 70 la ieșirea de pe autostradă
    if (lim && (!s.lim || lim < s.lim)) {
      if (t >= s.graceUntil) s.old = s.lim || Infinity
      s.graceUntil = t + GRACE_MS
    }
    s.lim = lim
  }
  if (lim) s.judgedMs += dt
  const ref = t < s.graceUntil ? Math.max(s.old, lim) : lim
  const over = lim ? kmh - ref : 0
  const before = s.over.ms
  s.overMs += extend(s.over, over > OVER_KMH, t, dt)
  if (before < MIN_OVER_MS && s.over.ms >= MIN_OVER_MS && s.at.length < MAX_MOMENTS) s.at.push(s.over.since)
  s.farOverMs += extend(s.far, over > FAR_OVER_KMH, t, dt)
}
