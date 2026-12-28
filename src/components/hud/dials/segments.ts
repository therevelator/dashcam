import { n } from './shapes'

/**
 * Scris din 14 segmente, ca pe afișajele cu leduri: cifre, litere și câteva semne, desenate ca linii.
 * Diacriticele cad (Ș → S), ce nu se poate scrie așa întoarce null și textul rămâne cu litere obișnuite.
 *
 *  a      sus            h i j   diagonalele și verticala de sus
 *  f b    laterale sus   p q     jumătățile liniei din mijloc
 *  e c    laterale jos   k l m   diagonalele și verticala de jos
 *  d      jos            u v r   sus, jos și dreapta mai scurte, x y colțurile tăiate (B, D)
 */
const GLYPH: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abpqed', '3': 'abqpcd', '4': 'fpqbc', '5': 'afpqcd', '6': 'afpqedc', '7': 'abc', '8': 'abcdefpq', '9': 'abcdfpq',
  A: 'efabcpq', B: 'feuvrxypq', C: 'adef', D: 'feuvrxy', E: 'adefpq', F: 'aefpq', G: 'acdefq', H: 'bcefpq', I: 'adil', J: 'bcde', K: 'efpjm', L: 'def', M: 'efbchj',
  N: 'efbchm', O: 'abcdef', P: 'abefpq', Q: 'abcdefm', R: 'abefpqm', S: 'afpqcd', T: 'ail', U: 'bcdef', V: 'efkj', W: 'efbckm', X: 'hjkm', Y: 'hjl', Z: 'ajkd',
  '-': 'pq', '+': 'pqil', '/': 'jk', ' ': '',
}
/** semne înguste, din puncte: înălțimile lor (0 = sus, 1 = jos) */
const DOTS: Record<string, readonly number[]> = { '.': [1], ',': [1], ':': [0.28, 0.72], '·': [0.5], '°': [0.06] }

const W = 0.56
const GAP = 0.2
const DOT = 0.12

const clean = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').toUpperCase()

/** Textul de înălțime `h`: calea (de trasat cu o linie groasă de `sw`) și lățimea lui. */
export function segments(text: string, h: number): { d: string; w: number; sw: number } | null {
  const sw = h * 0.125
  const o = sw / 2
  const e = sw * 0.14
  // colțurile tăiate din B și D
  const t = sw * 1.5
  const cw = W * h
  let x = o
  let d = ''
  for (const ch of clean(text)) {
    const dots = DOTS[ch]
    if (dots) {
      for (const f of dots) {
        const y = o + (h - sw) * f
        if (ch === '°') d += `M${n(x)},${n(o)} h${n(h * 0.17)} v${n(h * 0.17)} h${n(-h * 0.17)} Z `
        else d += `M${n(x)},${n(y)} h${n(sw)} `
      }
      x += (ch === '°' ? 0.17 : DOT) * h + GAP * h
      continue
    }
    const on = GLYPH[ch]
    if (on === undefined) return null
    const X = x + cw - sw
    const c = (x + X) / 2
    const y0 = o
    const y1 = h / 2
    const y2 = h - o
    const line: Record<string, readonly [number, number, number, number]> = {
      a: [x - o, y0, X + o, y0], d: [x - o, y2, X + o, y2],
      b: [X, y0 + o + e, X, y1 - e], c: [X, y1 + e, X, y2 - o - e], f: [x, y0 + o + e, x, y1 - e], e: [x, y1 + e, x, y2 - o - e],
      p: [x + o + e, y1, c, y1], q: [c, y1, X - o - e, y1],
      i: [c, y0 + o + e, c, y1 - e], l: [c, y1 + e, c, y2 - o - e],
      h: [x + o, y0 + o, c, y1], j: [X - o, y0 + o, c, y1], k: [c, y1, x + o, y2 - o], m: [c, y1, X - o, y2 - o],
      u: [x + e, y0, X - t, y0], v: [x + e, y2, X - t, y2], r: [X, y0 + t, X, y2 - t], x: [X - t, y0, X, y0 + t], y: [X, y2 - t, X - t, y2],
    }
    for (const s of on) {
      const [a, b, p, q] = line[s]
      d += `M${n(a)},${n(b)} L${n(p)},${n(q)} `
    }
    x += ch === ' ' ? cw * 0.6 : cw + GAP * h * 0.75
  }
  return { d, w: x, sw }
}
