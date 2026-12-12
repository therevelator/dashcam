import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ClusterHud } from './Cluster'
import { GlassHud } from './Glass'
import { HudTheme } from './Hud'
import type { HudProps } from './types'

export type UiTheme = 'glass' | 'cluster' | 'hud'
export type { HudProps } from './types'

export const UI_THEMES: { value: UiTheme; label: string }[] = [
  { value: 'glass', label: 'Glass' },
  { value: 'cluster', label: 'Cluster' },
  { value: 'hud', label: 'HUD' },
]

/**
 * Poziția camerei din față (PiP) pentru fiecare temă. Preview-ul e desenat de ecranul camerei,
 * nu de temă, ca la schimbarea temei / orientării să se mute doar chenarul, fără remontare.
 */
export function pipFrame(theme: UiTheme, portrait: boolean, i: { top: number; right: number }) {
  if (theme === 'cluster')
    return portrait
      ? { right: 14, top: i.top + 110, width: 100, height: 134, borderRadius: 12, borderColor: 'rgba(255,255,255,0.85)' }
      : { right: i.right + 14, top: i.top + 62, width: 180, height: 101, borderRadius: 12, borderColor: 'rgba(255,255,255,0.85)' }
  if (theme === 'hud')
    return portrait
      ? { right: 16, top: i.top + 86, width: 96, height: 128, borderRadius: 12, borderColor: '#ffb020' }
      : { right: i.right + 100, top: i.top + 22, width: 180, height: 101, borderRadius: 12, borderColor: '#ffb020' }
  return portrait
    ? { right: 16, top: i.top + 190, width: 120, height: 160, borderRadius: 14, borderColor: 'rgba(255,255,255,0.7)' }
    : { right: i.right + 136, top: i.top + 110, width: 190, height: 107, borderRadius: 14, borderColor: 'rgba(255,255,255,0.7)' }
}

export function HudLayer({ theme, ...p }: HudProps & { theme: UiTheme }) {
  const Theme = theme === 'cluster' ? ClusterHud : theme === 'hud' ? HudTheme : GlassHud
  return (
    <>
      <Theme {...p} />
      <SideToggles {...p} />
    </>
  )
}

/** Comenzi comune tuturor temelor, pe marginea din stânga, la mijloc: microfon, parcare, limită. */
function SideToggles(p: HudProps) {
  const { insets: i, portrait } = p
  return (
    <View
      pointerEvents="box-none"
      style={[
        st.wrap,
        portrait ? { left: i.left + 14, top: '42%' } : { left: i.left + 16, top: 0, bottom: 0, justifyContent: 'center' },
      ]}
    >
      <Pressable
        onPress={p.onMic}
        hitSlop={8}
        style={[st.btn, !p.micOn && st.btnOff]}
        accessibilityLabel={p.micOn ? 'Oprește microfonul' : 'Pornește microfonul'}
      >
        <Ionicons name={p.micOn ? 'mic' : 'mic-off'} size={22} color={p.micOn ? '#fff' : '#ff6b6b'} />
      </Pressable>
      {p.parkingState != null && (
        <View style={[st.pill, st.parking]}>
          <Ionicons name="car" size={14} color="#fff" />
          <Text style={st.pillText}>{p.parkingState}</Text>
        </View>
      )}
      {!!p.compass && (
        <View style={[st.pill, st.compass]}>
          <Ionicons name="compass-outline" size={14} color="#fff" />
          <Text style={st.pillText}>{p.compass}</Text>
        </View>
      )}
      {p.telemetry}
      {p.speedLimit > 0 && (
        <View style={[st.pill, p.speedOver ? st.over : st.limit]}>
          <Text style={st.pillText}>{p.speedLimit}</Text>
        </View>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', gap: 10, alignItems: 'flex-start' },
  btn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,14,18,0.6)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.15)' },
  btnOff: { borderColor: 'rgba(255,107,107,0.6)' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 30, borderRadius: 15 },
  parking: { backgroundColor: 'rgba(30,90,200,0.85)' },
  compass: { backgroundColor: 'rgba(12,14,18,0.6)' },
  limit: { backgroundColor: 'rgba(12,14,18,0.6)', borderWidth: 2, borderColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  over: { backgroundColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  pillText: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
})
