import { t } from '../../i18n'

/** Numele butoanelor fără text (Drive, Glass, Cluster, HUD), pentru cititorul de ecran. */
export function buttonLabel(icon: string): string | undefined {
  switch (icon) {
    case 'menu':
      return t('Setări')
    case 'options-outline':
      return t('Acces rapid')
    case 'camera-outline':
      return t('Fotografie')
    case 'videocam-off':
      return t('Pornește camera')
    case 'videocam-outline':
      return t('Oprește camera')
    case 'map':
    case 'map-outline':
      return t('Harta mică')
    case 'hardware-chip-outline':
      return t('Widgeturi OBD')
    case 'stats-chart-outline':
      return t('Ecranul OBD')
  }
}
