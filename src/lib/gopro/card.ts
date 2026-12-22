/**
 * Cardul din GoPro: lista fișierelor, care sunt filmările noastre, ce se poate șterge. Fără partea
 * nativă, ca să poată fi verificat cu Node (tools/gopro/check_gopro.mts).
 *
 * Regula de bază: bucla șterge singură doar filmări pornite și oprite de aplicație. La orice
 * nepotrivire (cardul formatat, filmări făcute de mână între timp) mai bine nu ștergem nimic.
 */

export interface CardClip {
  /** folderul + numărul filmării, ex. „100GOPRO/0123” */
  key: string
  dir: string
  /** o filmare lungă e tăiată de cameră în mai multe fișiere */
  files: { name: string; size: number }[]
  size: number
  /** ora de pe ceasul camerei, în secunde */
  at: number
}

/** O filmare pornită de aplicație, încă negăsită pe card. */
export interface Segment {
  start: number
  end: number
  /** are un impact sau o salvare: nu se șterge înainte să fie copiată */
  keep: boolean
  /** pornită și oprită de noi; altfel se poate copia, dar nu se șterge singură */
  own: boolean
}

export interface OwnClip extends Segment {
  key: string
  at: number
  copied: boolean
}

export const MEDIA_LIST = ':8080/gp/gpMediaList'
export const filePath = (dir: string, name: string) => `:8080/videos/DCIM/${dir}/${name}`
export const deletePath = (dir: string, name: string) => `/gp/gpControl/command/storage/delete?p=/${dir}/${name}`

/** Lista de pe card, pe filmări, de la cea mai veche; null dacă răspunsul nu e bun. Pozele se sar. */
export function parseMediaList(text: string): CardClip[] | null {
  try {
    const media = (JSON.parse(text) as { media?: { d: string; fs?: { n: string; mod?: string | number; s?: string | number }[] }[] }).media
    if (!Array.isArray(media)) return null
    const by = new Map<string, CardClip>()
    for (const { d, fs } of media)
      for (const f of fs ?? []) {
        // GOPR0123 / GP010123 (Hero 5), GH010123 / GX010123 (Hero 6): ultimele 4 cifre sunt filmarea
        const m = /^(?:GOPR|G[PHX]\d{2})(\d{4})\.MP4$/i.exec(f.n)
        if (!m && !/\.MP4$/i.test(f.n)) continue
        const key = `${d}/${m ? m[1] : f.n}`
        const size = Number(f.s) || 0
        const at = Number(f.mod) || 0
        const c = by.get(key)
        if (c) {
          c.files.push({ name: f.n, size })
          c.size += size
          c.at = Math.min(c.at, at)
        } else by.set(key, { key, dir: d, files: [{ name: f.n, size }], size, at })
      }
    const rank = (n: string) => (/^GOPR/i.test(n) ? '' : n)
    for (const c of by.values()) c.files.sort((a, b) => (rank(a.name) < rank(b.name) ? -1 : 1))
    return [...by.values()].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1))
  } catch {
    return null
  }
}

const same = (c: CardClip, o: OwnClip) => c.key === o.key && c.at === o.at

/**
 * Ultimele filmări de pe card sunt cele abia oprite. Le luăm ca ale noastre doar dacă nu sunt deja
 * știute și dacă distanțele dintre ele se potrivesc cu ale noastre (la început sau la sfârșit).
 */
export function claim(clips: readonly CardClip[], pending: readonly Segment[], own: readonly OwnClip[]): OwnClip[] {
  if (!pending.length || clips.length < pending.length) return []
  const last = clips.slice(-pending.length)
  if (last.some((c) => own.some((o) => same(c, o)))) return []
  const fits = (at: (s: Segment) => number) =>
    pending.every((s, i) => !i || Math.abs(last[i].at - last[i - 1].at - (at(s) - at(pending[i - 1])) / 1000) < 20)
  if (!fits((s) => s.start) && !fits((s) => s.end)) return []
  return pending.map((s, i) => ({ ...s, key: last[i].key, at: last[i].at, copied: false }))
}

/**
 * Bucla camerei își taie singură fișierele, deci nu știm sigur în care e impactul: după oprirea de la
 * 20 s, ultimele două îl cuprind. Se copiază, dar aplicația nu le șterge singură.
 */
export function claimLooping(clips: readonly CardClip[], s: Segment, own: readonly OwnClip[]): OwnClip[] {
  return clips
    .slice(-2)
    .filter((c) => !own.some((o) => same(c, o)))
    .map((c) => ({ ...s, own: false, key: c.key, at: c.at, copied: false }))
}

/** Ce știm încă valabil: filmarea mai e pe card, cu aceeași oră (altfel cardul a fost formatat). */
export const stillThere = (clips: readonly CardClip[], own: readonly OwnClip[]) => own.filter((o) => clips.some((c) => same(c, o)))

/** Cele mai vechi filmări ale noastre, cât să fie loc de `need` octeți; impactul necopiat rămâne. */
export function toDelete(clips: readonly CardClip[], own: readonly OwnClip[], free: number, need: number): CardClip[] {
  const out: CardClip[] = []
  for (const c of clips) {
    if (free >= need) break
    const o = own.find((x) => same(c, x))
    if (!o || !o.own || (o.keep && !o.copied)) continue
    out.push(c)
    free += c.size
  }
  return out
}
