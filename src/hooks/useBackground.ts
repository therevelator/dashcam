import { useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import { keepAlive } from '../../modules/dashcam-storage/src'
import { type Doing, dropBackground, inBackground, keepInBackground, releaseBackground } from '../lib/background'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { t, useLang } from '../i18n'

/** sub viteza asta (m/s) mașina stă */
const STILL_MS = 1.5
/** iPhone: atât pe loc în fundal și urmărirea poziției se oprește, altfel telefonul uitat pornit se descarcă */
const IOS_STILL_MIN = 30
/** iPhone: o ieșire mai scurtă de atât nu merită un mesaj */
const IOS_TELL_MS = 10_000

/**
 * Ține aplicația vie cât are ceva de făcut (`doing`; null = nimic).
 * `busy`: călătoria încă deschisă, după ce filmarea s-a oprit singură.
 */
export function useBackground(doing: Doing | null, speed: number | null, filming: boolean, busy: () => boolean) {
  useLang()
  const ref = useRef({ doing, filming, busy })
  ref.current = { doing, filming, busy }
  // iPhone: Parcarea și reluarea filmării au nevoie de cameră, care în fundal nu merge
  const want = Platform.OS === 'ios' && (doing === 'parking' || doing === 'wait') ? null : doing
  useEffect(() => {
    if (want) keepInBackground(want)
    else releaseBackground(() => ref.current.busy())
  }, [want])
  useEffect(() => dropBackground, [])

  const movedAt = useRef(Date.now())
  if (speed != null && speed >= STILL_MS) movedAt.current = Date.now()

  // pe ecran serviciul are voie să pornească, dacă n-a putut mai devreme (ex. filmarea a pornit din fundal)
  useEffect(() => {
    if (Platform.OS === 'ios') return
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && ref.current.doing) keepInBackground(ref.current.doing)
    })
    return () => sub.remove()
  }, [])

  // iPhone: ce s-a întâmplat cu filmarea cât ai fost în altă aplicație
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    let leftAt = 0
    const sub = AppState.addEventListener('change', (s) => {
      const now = ref.current
      const go = now.doing === 'parking' || now.doing === 'wait' ? null : now.doing
      if (s === 'active') {
        const away = leftAt ? Date.now() - leftAt : 0
        leftAt = 0
        if (go) keepInBackground(go)
        if (away < IOS_TELL_MS || !now.filming) return
        const min = Math.max(1, Math.round(away / 60_000))
        journalEvent('mode', t('Filmarea a reluat după {min} min cu altă aplicație deschisă', { min }))
        notify(t('iPhone-ul oprește camera cât folosești altă aplicație. Filmarea a reluat; GPS-ul și traseul au continuat.'))
        return
      }
      // încă pe ecran: ultima ocazie să pornească, dacă GPS-ul a fost permis între timp
      if (s === 'inactive' && go) keepInBackground(go)
      if (s !== 'background') return
      leftAt = Date.now()
      movedAt.current = Date.now()
      if (now.filming) journalEvent('mode', t('Filmarea e în pauză: iPhone-ul nu dă camera unei aplicații din fundal'), 1)
    })
    const id = setInterval(() => {
      if (!inBackground() || Date.now() - movedAt.current < IOS_STILL_MIN * 60_000) return
      // pe un traseu Offroad urmărirea doar se rărește: la plecare revine singură
      if (ref.current.doing === 'offroad' && keepAlive.rest()) return
      journalEvent('mode', t('Mașina stă de {0} min cu aplicația în fundal: urmărirea s-a oprit', { 0: IOS_STILL_MIN }), 1)
      dropBackground()
    }, 60_000)
    return () => {
      sub.remove()
      clearInterval(id)
    }
  }, [])
}
