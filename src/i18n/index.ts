import { useSyncExternalStore } from 'react'
import { getSettings, subscribeSettings } from '../lib/settings'
import { en } from './en'

/**
 * Traduceri în stil gettext: cheia e textul românesc din cod, iar `en.ts` are traducerea engleză.
 * Așa textele rămân lizibile în cod, iar un text fără traducere apare în română în loc de o cheie goală.
 * Limba implicită e engleza (până când utilizatorul alege altfel la prima pornire sau în Setări).
 */
export type Lang = 'en' | 'ro'

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ro', label: 'Română' },
]

export type TParams = Record<string, unknown>

export const lang = (): Lang => getSettings().language ?? 'en'

/** localizarea pentru date / ore / numere */
export const locale = (): string => (lang() === 'ro' ? 'ro-RO' : 'en-GB')

const fill = (s: string, p?: TParams) => (p ? s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k] ?? '') : m)) : s)

/** Traduce textul românesc `ro` în limba curentă; `{nume}` din text se înlocuiește din `p`. */
export function t(ro: string, p?: TParams): string {
  return tIn(lang(), ro, p)
}

/** Ca `t`, în limba dată. */
export function tIn(l: Lang, ro: string, p?: TParams): string {
  return fill(l === 'ro' ? ro : (en[ro] ?? ro), p)
}

/** Marchează un text de tabel (evaluat o singură dată, la încărcare) pentru traducere; se traduce cu t() la afișare. */
export const N_ = <S extends string>(ro: S): S => ro

/** Re-randează componenta când se schimbă limba. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeSettings, lang)
}
