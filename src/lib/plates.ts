/**
 * Curățarea numerelor citite de OCR (la 1 cadru/s, aceeași mașină iese în zeci de variante:
 * B873SIR, B83SR, 4B873SR, LB873SR…). Pașii:
 *  1. formatul românesc strict: județ (2 litere) + 2 cifre + 3 litere, sau B + 2–3 cifre + 3 litere;
 *     ce iese din tipar se aruncă (fragmente, texte de pe reclame etc.);
 *  2. confuziile tipice se corectează DOAR după poziție: pe cifră O→0, I→1, S→5, B→8…,
 *     pe literă 0→O, 1→I, 5→S, 8→B…; zgomotul din față (banda albastră „RO” citită 4/L) se taie;
 *  3. citirile apropiate în timp și asemănătoare (distanță de editare ≤ 2) = aceeași mașină;
 *     pe fiecare pistă rămâne o singură citire, aleasă prin vot (întâi pe tot textul, apoi pe caractere);
 *     o pistă cu o singură citire care a cerut corecții se aruncă (corecția ar putea inventa un număr).
 * Tot ce e aici e TS, deci merge la fel pe Android și iOS. Citirile brute rămân în `platesRaw`.
 */

export type PlateRead = [number, string]

const COUNTIES = new Set(
  (
    'AB AR AG BC BH BN BT BV BR BZ CS CL CJ CT CV DB DJ GL GR GJ HR HD IL IS IF MM MH MS NT OT PH SM SJ SB SV TR TM TL VS VL VN'
  ).split(' '),
)

/** cum se citește greșit o cifră ca literă și invers */
const TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', T: '7', Z: '2', S: '5', B: '8', G: '6', A: '4' }
const TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '7': 'T', '8': 'B' }

const isL = (c: string) => c >= 'A' && c <= 'Z'
const isD = (c: string) => c >= '0' && c <= '9'

/** Potrivește `s` pe un tipar „L”/„D” cu corecții; întoarce textul corectat și câte corecții a cerut. */
function fit(s: string, pattern: string): { text: string; fixes: number } | null {
  if (s.length !== pattern.length) return null
  let out = ''
  let fixes = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (pattern[i] === 'L') {
      if (isL(c)) out += c
      else if (TO_LETTER[c]) {
        out += TO_LETTER[c]
        fixes++
      } else return null
    } else {
      if (isD(c)) out += c
      else if (TO_DIGIT[c]) {
        out += TO_DIGIT[c]
        fixes++
      } else return null
    }
  }
  return { text: out, fixes }
}

const PATTERNS = ['LLDDLLL', 'LDDDLLL', 'LDDLLL'] as const

function valid(t: string, pattern: string): boolean {
  if (/Q/.test(t)) return false
  if (pattern === 'LLDDLLL') return COUNTIES.has(t.slice(0, 2)) && t.slice(2, 4) !== '00'
  // București: B + 2 sau 3 cifre (100–999 la cele cu 3)
  if (t[0] !== 'B') return false
  if (pattern === 'LDDDLLL') return t[1] !== '0'
  return t.slice(1, 3) !== '00'
}

/**
 * Un număr românesc valid din citirea brută, sau null. Caută în toate ferestrele textului (zgomot
 * în față/spate), alege varianta cu cele mai puține corecții (cel mult 2), apoi pe cea mai lungă.
 */
export function normalizePlate(raw: string): string | null {
  return normalizeDetailed(raw)?.text ?? null
}

function normalizeDetailed(raw: string): { text: string; fixes: number } | null {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  let best: { text: string; fixes: number; len: number } | null = null
  for (const p of PATTERNS) {
    for (let i = 0; i + p.length <= s.length; i++) {
      const r = fit(s.slice(i, i + p.length), p)
      if (!r || r.fixes > 2 || !valid(r.text, p)) continue
      // zgomot tăiat = încă o „corecție”, ca citirea întreagă să câștige
      const cost = r.fixes + (s.length - p.length) * 0.5
      const bestCost = best ? best.fixes + (s.length - best.len) * 0.5 : Infinity
      if (cost < bestCost || (cost === bestCost && p.length > (best?.len ?? 0))) best = { text: r.text, fixes: r.fixes, len: p.length }
    }
  }
  return best ? { text: best.text, fixes: best.fixes } : null
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}

/** pistele se rup dacă mașina n-a mai fost văzută de atâtea ms */
const GAP_MS = 15_000

/** Votul pe o pistă: textul cel mai des; la egalitate, vot pe fiecare poziție între citirile de aceeași lungime. */
function vote(reads: string[]): string {
  const count = new Map<string, number>()
  for (const r of reads) count.set(r, (count.get(r) ?? 0) + 1)
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1])
  if (ranked.length === 1 || ranked[0][1] > ranked[1][1]) return ranked[0][0]
  const len = ranked[0][0].length
  const same = reads.filter((r) => r.length === len)
  let out = ''
  for (let i = 0; i < len; i++) {
    const c = new Map<string, number>()
    for (const r of same) c.set(r[i], (c.get(r[i]) ?? 0) + 1)
    out += [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }
  return normalizePlate(out) ?? ranked[0][0]
}

/** Citirile brute ale unui clip -> o citire validă pe fiecare mașină, la momentul primei apariții. */
export function cleanPlates(raw: PlateRead[] | undefined): PlateRead[] {
  if (!raw?.length) return []
  // exact: pista are cel puțin o citire validă fără nicio corecție
  const tracks: { first: number; last: number; reads: string[]; exact: boolean }[] = []
  for (const [ms, text] of [...raw].sort((a, b) => a[0] - b[0])) {
    const n = normalizeDetailed(text)
    if (!n) continue
    const p = n.text
    let best: (typeof tracks)[number] | null = null
    let bestD = Infinity
    for (const t of tracks) {
      if (ms - t.last > GAP_MS) continue
      const d = Math.min(...t.reads.map((r) => editDistance(r, p)))
      if (d <= 2 && d < bestD) {
        best = t
        bestD = d
      }
    }
    if (best) {
      best.reads.push(p)
      best.last = ms
      if (!n.fixes) best.exact = true
    } else tracks.push({ first: ms, last: ms, reads: [p], exact: !n.fixes })
  }
  // aceeași mașină în două piste (a dispărut și a reapărut): păstrăm prima apariție
  const out: PlateRead[] = []
  const seen = new Set<string>()
  for (const t of tracks.sort((a, b) => a.first - b.first)) {
    // o singură citire, și aia „reparată” (ex. B975PO -> B97SPO): prea puțin ca s-o credem
    if (!t.exact && t.reads.length < 2) continue
    const v = vote(t.reads)
    if (seen.has(v)) continue
    seen.add(v)
    out.push([t.first, v])
  }
  return out
}

/** Numerele curate ale unui clip, din citirile brute (sau din cele vechi, salvate înainte de curățare). */
export function platesOf(t: { plates?: PlateRead[]; platesRaw?: PlateRead[] } | null | undefined): PlateRead[] {
  if (!t) return []
  return cleanPlates(t.platesRaw ?? t.plates)
}
