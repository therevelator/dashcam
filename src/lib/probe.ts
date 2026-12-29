import { t } from '../i18n'
import { batteryLow } from './battery'
import { debugLog } from './debugLog'
import { getSettings } from './settings'
import { listLoopClips, noSpace } from './storage'

/** Proba de filmare din configurare: zece secunde filmate cu adevărat, apoi clipul se vede pe loc. */
export const PROBE_SEC = 10

interface Camera {
  ready: () => boolean
  recording: () => boolean
  start: () => void
  stop: () => void
}
let camera: Camera | null = null
/** ecranul camerei se înscrie cât e montat */
export const setProbeCamera = (c: Camera | null) => void (camera = c)

let on = false
/** cât ține proba nu se face călătorie și nu pleacă alerte */
export const probing = () => on

const wait = async (ok: () => boolean, ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (ok()) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return ok()
}

/** întoarce clipul filmat; altfel aruncă motivul, pe înțeles. `tick` = secundele rămase */
export async function runProbe(tick: (left: number) => void): Promise<string> {
  if (on) throw new Error(t('Proba merge deja'))
  on = true
  let ours = false
  try {
    if (batteryLow()) throw new Error(t('Bateria e sub {0}%. Pune telefonul la încărcat și încearcă din nou.', { 0: getSettings().minBatteryPct }))
    if (!(await wait(() => !!camera?.ready(), 20_000))) throw new Error(noSpace() ? t('Telefonul nu mai are spațiu liber.') : t('Camera nu a pornit. Închide alte aplicații care o folosesc și încearcă din nou.'))
    if (camera!.recording()) throw new Error(t('Se filmează deja, deci camera merge. Oprește filmarea dacă vrei să faci proba.'))
    const before = new Set(listLoopClips().map((c) => c.uri))
    ours = true
    camera!.start()
    if (!(await wait(() => !!camera?.recording(), 20_000))) throw new Error(noSpace() ? t('Telefonul nu mai are spațiu liber.') : t('Filmarea nu a pornit.'))
    for (let left = PROBE_SEC; left > 0; left--) {
      tick(left)
      await new Promise((r) => setTimeout(r, 1000))
    }
    tick(0)
    camera?.stop()
    await wait(() => !camera?.recording(), 10_000)
    const fresh = () => listLoopClips().find((c) => !before.has(c.uri) && c.size > 0)
    await wait(() => !!fresh(), 5_000)
    const clip = fresh()
    if (!clip) throw new Error(t('Clipul nu s-a scris.'))
    debugLog('I', 'probă', `clip de ${Math.round(clip.size / 1e6)} MB`)
    return clip.uri
  } catch (e) {
    debugLog('W', 'probă', (e as Error).message)
    throw e
  } finally {
    if (ours) camera?.stop()
    // ecranul camerei mai află o clipă mai târziu că s-a oprit
    setTimeout(() => (on = false), 3_000)
  }
}
