/**
 * Formele bordului Cockpit, ca șiruri SVG. Pur (fără React), toate în punctele ecranului.
 *
 * Bordul are trei straturi: planșa (toată lățimea, cu umerii mai jos), casca instrumentelor
 * (ridicată deasupra lor, cu laturile înclinate) și locașul întunecat în care stau cadranele.
 */

/** marginea unui cadran: înclinată ca laturile căștii, bombată (ceas rotund), scobită (lângă un ceas) sau dreaptă */
export type Side = 'slant' | 'bulge' | 'dent' | 'flat'

/** cât intră o margine în interior la colțuri (sus) și la mijloc; din ea ies și spațiile textului */
/** cât loc lasă textul pe latura aceea (la stânga înclinată stau și gradațiile) */
export const sidePad = (s: Side, u: number, left: boolean) => (s === 'slant' ? (left ? 21 : 14) : s === 'bulge' ? 13 : s === 'dent' ? 13 : 9) * u

export const sideInset = (s: Side, u: number) => (s === 'slant' ? 13 : s === 'bulge' ? 10 : s === 'dent' ? 9 : 0) * u

const n = (v: number) => Math.round(v * 10) / 10

/** Conturul unui cadran și muchiile lui (pentru lumini), într-o cutie w × h. */
export function gauge(w: number, h: number, u: number, left: Side, right: Side) {
  const o = 1.5
  const r = 11 * u
  const L = sideInset(left, u)
  const R = sideInset(right, u)
  // [x la colțul de sus, x la colțul de jos] pe fiecare latură
  const lt = o + (left === 'slant' || left === 'bulge' ? L : 0)
  const lb = o + (left === 'bulge' ? L : 0)
  const rt = w - o - (right === 'slant' || right === 'bulge' ? R : 0)
  const rb = w - o - (right === 'bulge' ? R : 0)
  const t = o
  const b = h - o
  // punctul de control al laturii: în afară (bombat), înăuntru (scobit) sau pe linie
  const lc = left === 'bulge' ? o - L : left === 'dent' ? o + 2 * L : (lt + lb) / 2
  const rc = right === 'bulge' ? w - o + R : right === 'dent' ? w - o - 2 * R : (rt + rb) / 2
  const p = (x: number, y: number) => `${n(x)},${n(y)}`
  // înclinarea laturii la colțuri, ca racordul să fie neted
  const dl = ((lt - lb) * r) / Math.max(1, h)
  const dr = ((rt - rb) * r) / Math.max(1, h)
  const LT = { a: p(lt - dl, t + r), c: p(lt, t), z: p(lt + r, t) }
  const RT = { a: p(rt - r, t), c: p(rt, t), z: p(rt - dr, t + r) }
  const RB = { a: p(rb + dr, b - r), c: p(rb, b), z: p(rb - r, b) }
  const LB = { a: p(lb + r, b), c: p(lb, b), z: p(lb + dl, b - r) }
  const rightSide = `Q${p(rc, h / 2)} ${RB.a}`
  const leftSide = `Q${p(lc, h / 2)} ${LT.a}`
  return {
    outline: `M${LT.z} L${RT.a} Q${RT.c} ${RT.z} ${rightSide} Q${RB.c} ${RB.z} L${LB.a} Q${LB.c} ${LB.z} ${leftSide} Q${LT.c} ${LT.z} Z`,
    left: `M${LB.z} ${leftSide}`,
    right: `M${RT.z} ${rightSide}`,
    /** colțurile luminate, cu o bucată din muchia de sus / jos */
    topLeft: `M${LT.a} Q${LT.c} ${LT.z} h${n(w * 0.2)}`,
    topRight: `M${RT.z} Q${RT.c} ${RT.a} h${n(-w * 0.16)}`,
    bottomLeft: `M${LB.z} Q${LB.c} ${LB.a} h${n(w * 0.24)}`,
    bottomRight: `M${RB.a} Q${RB.c} ${RB.z} h${n(-w * 0.24)}`,
    /** gradațiile de pe o latură: segmente scurte spre interior */
    ticks: (side: 'left' | 'right', count: number, len: number) => {
      const [a, c, z] = side === 'left' ? [lt, lc, lb] : [rt, rc, rb]
      const dir = side === 'left' ? 1 : -1
      return Array.from({ length: count }, (_, i) => {
        const k = 0.2 + (0.6 * i) / Math.max(1, count - 1)
        const x = (1 - k) * (1 - k) * a + 2 * k * (1 - k) * c + k * k * z
        const y = h * k
        return `M${p(x + dir * 3 * u, y)} h${n(dir * len)}`
      }).join(' ')
    },
  }
}

/** Casca: laturi înclinate, muchia de sus ușor boltită. `inset` = 0 casca, > 0 locașul din ea. */
export function binnacle(w: number, h: number, u: number, inset: number) {
  const s = 17 * u
  const r = 17 * u - inset * 0.4
  const x0 = inset
  const x1 = w - inset
  const top = 5 * u + inset
  const y1 = h - inset * 0.7
  const p = (x: number, y: number) => `${n(x)},${n(y)}`
  const crown = `C${p(w * 0.3, inset * 0.95)} ${p(w * 0.6, inset * 0.95)} ${p(x1 - s - r, top)}`
  const topEdge = `M${p(x0 + s * 0.8, top + r)} Q${p(x0 + s, top)} ${p(x0 + s + r, top)} ${crown} Q${p(x1 - s, top)} ${p(x1 - s * 0.8, top + r)}`
  return {
    topEdge,
    outline: `${topEdge} L${p(x1, y1 - r)} Q${p(x1 + s * 0.1, y1)} ${p(x1 - r, y1)} L${p(x0 + r, y1)} Q${p(x0 - s * 0.1, y1)} ${p(x0, y1 - r)} Z`,
  }
}

/** Planșa pe toată lățimea: umerii stau mai jos decât casca și coboară spre margini. */
export function dashBody(w: number, h: number, u: number) {
  const k = 30 * u
  const edge = `M0,${n(k + 7 * u)} C${n(w * 0.06)},${n(k)} ${n(w * 0.12)},${n(k - 6 * u)} ${n(w * 0.2)},${n(k - 8 * u)} H${n(w * 0.8)} C${n(w * 0.88)},${n(k - 6 * u)} ${n(w * 0.94)},${n(k)} ${w},${n(k + 7 * u)}`
  return { edge, outline: `${edge} V${h} H0 Z` }
}

/** Coloana volanului, sub cadrane: o cupolă joasă, tăiată de marginea de jos a ecranului. */
export function column(cx: number, w: number, h: number, u: number) {
  const top = Math.min(h - 2, 9 * u)
  return `M${n(cx - w / 2)},${h} C${n(cx - w * 0.4)},${n(h - top)} ${n(cx - w * 0.34)},${n(h - top)} ${n(cx - w * 0.26)},${n(h - top)} H${n(cx + w * 0.26)} C${n(cx + w * 0.34)},${n(h - top)} ${n(cx + w * 0.4)},${n(h - top)} ${n(cx + w / 2)},${h} Z`
}

/** Consola din dreapta (landscape): lipită de marginea ecranului, cu latura spre drum scobită. */
export function consoleSide(w: number, h: number, u: number) {
  const d = 9 * u
  const c = 20 * u
  const a = h * 0.24
  const b = h * 0.68
  const edge = `M${n(c + d)},0 L${n(d * 0.9)},${n(c * 0.75)} Q${n(d * 0.45)},${n(c)} ${n(d * 0.4)},${n(c * 1.5)} L0.8,${n(a - 6 * u)} Q0.8,${n(a)} ${n(d * 0.35)},${n(a + 7 * u)} L${n(d * 0.8)},${n(a + 18 * u)} V${n(b - 18 * u)} L${n(d * 0.35)},${n(b - 7 * u)} Q0.8,${n(b)} 0.8,${n(b + 6 * u)} L${n(d * 0.4)},${n(h - c * 1.5)} Q${n(d * 0.5)},${n(h - c)} ${n(d)},${n(h - c * 0.7)} L${n(c + d)},${h}`
  return { edge, outline: `${edge} H${w} V0 Z`, strip: `M${n(d * 0.8)},${n(a + 18 * u)} V${n(b - 18 * u)}` }
}

/** Consola de plafon (portret): lipită de marginea de sus, cu muchia de jos boltită. */
export function overhead(w: number, h: number, u: number) {
  const k = 13 * u
  const b = h - 1.5
  const edge = `M0,${n(b - k)} C${n(w * 0.05)},${n(b - k * 0.35)} ${n(w * 0.1)},${n(b)} ${n(w * 0.18)},${n(b)} H${n(w * 0.82)} C${n(w * 0.9)},${n(b)} ${n(w * 0.95)},${n(b - k * 0.35)} ${n(w)},${n(b - k)}`
  return { edge, outline: `${edge} V0 H0 Z`, strip: `M${n(w * 0.34)},${n(b)} H${n(w * 0.66)}` }
}
