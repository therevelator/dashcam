import { Ionicons as Icons } from '@expo/vector-icons'
import type { ComponentProps, ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useScreenLayout } from '../hooks/useScreenLayout'
import { t as tr, useLang } from '../i18n'
import { SIDE_NAV } from '../lib/screenLayout'
import { useSettings } from '../lib/settings'
import { Ionicons, Text } from './scaled'
import { MOTO } from '../lib/variant'
import { colors } from './ui'

export type NavTarget = 'camera' | 'drive' | 'obd' | 'offroad' | 'trips' | 'clips' | 'settings'
type Icon = ComponentProps<typeof Icons>['name']

function useNavItems(at: NavTarget): [NavTarget, Icon, string][] {
  useLang()
  const s = useSettings()
  return [
    // Offroad e altă zonă: cât e pornit, ține locul camerei și al panoului de bord
    ...((s.offroad.enabled
      ? [['offroad', 'compass-outline', tr('Offroad')]]
      : [
          ['camera', 'videocam-outline', tr('Cameră')],
          ['drive', 'speedometer-outline', tr('Condus')],
        ]) as [NavTarget, Icon, string][]),
    ...(s.obd.enabled || at === 'obd' ? ([['obd', 'pulse-outline', 'OBD']] as [NavTarget, Icon, string][]) : []),
    // în IronGate Moto traseele și clipurile stau într-un singur loc
    ...((MOTO ? [['clips', 'film-outline', tr('Trasee și clipuri')]] : [['trips', 'map-outline', tr('Călătorii')], ['clips', 'film-outline', tr('Clipuri')]]) as [NavTarget, Icon, string][]),
    ['settings', 'settings-outline', tr('Setări')],
  ]
}

function NavBar({ at, onNav, bottom, side }: { at: NavTarget; onNav: (t: NavTarget) => void; bottom: number; side?: boolean }) {
  const items = useNavItems(at)
  const kids = items.map(([t, icon, label]) => (
    <Pressable
      key={t}
      style={[st.item, side && st.sideItem, side && t === at && st.sideOn]}
      onPressIn={() => t !== at && onNav(t)}
      hitSlop={side ? 0 : 6}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={20} color={t === at ? colors.text : colors.muted} />
      <Text style={[st.text, t === at && { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  ))
  return side ? kids : <View style={[st.nav, { paddingBottom: bottom + 10 }]}>{kids}</View>
}

/** Bara de jos a ecranelor Condus și OBD, pe telefon. Pe tabletă bara e pusă de NavFrame, pe toate ecranele. */
export function BottomNav(p: { at: NavTarget; onNav: (t: NavTarget) => void; bottom: number }) {
  return useScreenLayout().tablet ? null : <NavBar {...p} />
}

/**
 * Pe tabletă, navigarea rămâne mereu pe ecran: în stânga în landscape, jos în portret.
 * Pe telefon ecranul rămâne cum e.
 */
export function NavFrame({ at, onNav, children }: { at: NavTarget; onNav: (t: NavTarget) => void; children: ReactNode }) {
  const { tablet, landscape } = useScreenLayout()
  const insets = useSafeAreaInsets()
  const side = tablet && landscape
  // aceeași structură în toate cazurile: la rotire sau pliere ecranul de dedesubt nu se remontează
  return (
    <View style={{ flex: 1, flexDirection: side ? 'row' : 'column', backgroundColor: colors.header }}>
      {side && (
        <View key="side" style={[st.side, { width: SIDE_NAV + insets.left, paddingLeft: insets.left }]}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 6, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }}>
            <NavBar at={at} onNav={onNav} bottom={0} side />
          </ScrollView>
        </View>
      )}
      <View key="body" style={{ flex: 1, minWidth: 0 }}>
        {children}
      </View>
      {tablet && !side && <NavBar key="bottom" at={at} onNav={onNav} bottom={insets.bottom} />}
    </View>
  )
}

const st = StyleSheet.create({
  nav: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.header, paddingTop: 10 },
  item: { alignItems: 'center', minWidth: 56 },
  text: { color: colors.muted, fontSize: 11, marginTop: 3 },
  side: { backgroundColor: colors.header, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  sideItem: { marginHorizontal: 6, paddingVertical: 10, borderRadius: 10 },
  sideOn: { backgroundColor: colors.chip },
})
