import type { Ionicons } from '@expo/vector-icons'
import type { ComponentProps } from 'react'
import { t as tr } from '../../i18n'
import type { PlaceKind } from '../../lib/nav/core'

type Icon = ComponentProps<typeof Ionicons>['name']
const ICONS: Record<PlaceKind, Icon> = {
  city: 'business', town: 'business-outline', village: 'home', hamlet: 'home-outline', peak: 'triangle', hill: 'triangle-outline', pass: 'git-merge-outline', lake: 'water', refuge: 'bonfire', hut: 'bed',
  waterfall: 'rainy', cave: 'ellipse', castle: 'flag', monastery: 'flower-outline', view: 'eye', camp: 'bonfire-outline', spring: 'water-outline', fuel: 'speedometer-outline', hospital: 'medkit', street: 'navigate-outline', house: 'location',
}
export const kindIcon = (k: PlaceKind) => ICONS[k]

export function kindName(k: PlaceKind): string {
  switch (k) {
    case 'city': return tr('Oraș mare')
    case 'town': return tr('Oraș')
    case 'village': return tr('Sat')
    case 'hamlet': return tr('Cătun')
    case 'peak': return tr('Vârf')
    case 'hill': return tr('Deal')
    case 'pass': return tr('Pas')
    case 'lake': return tr('Lac')
    case 'refuge': return tr('Refugiu')
    case 'hut': return tr('Cabană')
    case 'waterfall': return tr('Cascadă')
    case 'cave': return tr('Peșteră')
    case 'castle': return tr('Castel sau cetate')
    case 'monastery': return tr('Mănăstire')
    case 'view': return tr('Punct de belvedere')
    case 'camp': return tr('Loc de campare')
    case 'spring': return tr('Izvor')
    case 'fuel': return tr('Benzinărie')
    case 'hospital': return tr('Spital')
    case 'street': return tr('Stradă')
    case 'house': return tr('Adresă')
  }
}
