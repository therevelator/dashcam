import { Alert } from 'react-native'
import { live } from '../../modules/dashcam-storage/src'
import { t as tr } from '../i18n'
import { debugLog } from './debugLog'
import { getSettings, updateSettings } from './settings'

/**
 * Prima dată când se pornește ceva ce arată camera de la distanță (Live, linkul din Parcare,
 * Supraveghere), omul alege cine poate vedea. `on` pornește funcția; renunțarea nu schimbă nimic.
 */
export function askWhoSees(on: () => void) {
  const l = getSettings().live
  if (!live.available() || l.tunnel || l.asked) return on()
  const pick = (tunnel: boolean) => () => {
    updateSettings((x) => ({ ...x, live: { ...x.live, tunnel, asked: true } }))
    debugLog('I', 'live', tunnel ? 'pornit, cu link public' : 'pornit, doar în rețeaua locală')
    on()
  }
  Alert.alert(
    tr('Cine poate vedea?'),
    tr('Doar pe același Wi-Fi: imaginea nu iese din rețeaua ta.\n\nDe oriunde: primești un link care merge pe orice telefon. Imaginea trece prin Serveo, un serviciu gratuit, iar oricine are linkul vede camera și poziția mașinii.\n\nPoți schimba oricând din Setări → Live și Supraveghere.'),
    [
      { text: tr('Anulează'), style: 'cancel' },
      { text: tr('Același Wi-Fi'), onPress: pick(false) },
      { text: tr('De oriunde'), onPress: pick(true) },
    ],
  )
}
