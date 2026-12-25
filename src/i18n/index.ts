import { useSyncExternalStore } from 'react'
import { getSettings, subscribeSettings } from '../lib/settings'
import { MOTO } from '../lib/variant'
import { en } from './en'
import { motoText } from './moto'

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
  if (l === 'ro') return fill(MOTO ? motoText(ro, ro) : ro, p)
  const e = en[ro]
  if (e == null && /[ăâîșțĂÂÎȘȚ]/.test(ro) && !missing.has(ro)) {
    // text românesc fără traducere (de obicei o cheie dinamică): îl ținem minte ca să-l vedem în dezvoltare
    missing.add(ro)
    if (__DEV__) console.warn('[i18n] fără traducere:', ro)
  }
  return fill(MOTO ? motoText(ro, e ?? ro) : e ?? ro, p)
}

const missing = new Set<string>()
/** Textele românești cerute în engleză fără traducere, de la pornire (pentru diagnostic). */
export const missingTranslations = (): string[] => [...missing]

/** Marchează un text de tabel (evaluat o singură dată, la încărcare) pentru traducere; se traduce cu t() la afișare. */
export const N_ = <S extends string>(ro: S): S => ro

/** Re-randează componenta când se schimbă limba. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeSettings, lang)
}

const WINDS = [N_('N'), N_('NE'), N_('E'), N_('SE'), N_('S'), N_('SV'), N_('V'), N_('NV')]
/** punctul cardinal al direcției (grade), în limba aleasă: NV în română, NW în engleză */
export const windName = (deg: number) => t(WINDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8])

/** separatorul zecimal al limbii alese: 2,5 în română, 2.5 în engleză */
export const decSep = () => (lang() === 'ro' ? ',' : '.')
