import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, memo, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { cameraActions, useCameraLive } from '../../lib/lens'
import { clampZoom, hasZoom, zoomLabel, zoomPresets } from '../ZoomControl'
import { t as tr, useLang } from '../../i18n'
import { colors } from '../ui'

type Icon = ComponentProps<typeof Ionicons>['name']

const two = (n: number) => String(n).padStart(2, '0')

/**
 * Comenzile camerei pe ecranul Offroad. Cheamă funcțiile camerei, deci înregistrarea e aceeași:
 * aceleași clipuri, în același loc, cu aceleași setări.
 */
export const LensControls = memo(function LensControls({ column }: { column?: boolean }) {
  useLang()
  const c = useCameraLive()
  const [now, setNow] = useState(Date.now)
  const ticking = !!c && (c.recording || c.savingUntil > now)
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [ticking])
  if (!c) return null
  const act = (k: 'record' | 'switchCamera' | 'photo' | 'save' | 'mic' | 'power') => () => cameraActions.current?.[k]()
  const secs = Math.max(0, Math.floor((now - c.startedAt) / 1000))
  const saving = c.savingUntil > now
  return (
    <View style={[st.bar, column && { flexDirection: 'column', gap: 6 }]}>
      <Round bare={column} icon="camera-reverse-outline" label={tr('Schimbă camera')} text={c.camera} onPress={act('switchCamera')} />
      <Round bare={column} icon="camera-outline" label={tr('Fă o poză')} text={tr('Poză')} onPress={act('photo')} />
      <Pressable
        onPress={act('record')}
        accessibilityRole="button"
        accessibilityLabel={c.recording ? tr('Oprește înregistrarea') : tr('Pornește înregistrarea')}
        style={({ pressed }) => [st.item, !column && st.shrink, pressed && { opacity: 0.6 }]}
      >
        <View style={st.rec}>
          <View style={c.recording ? st.recOn : st.recOff} />
        </View>
        <Text style={[st.text, c.recording && { color: colors.red }]}>{c.recording ? `${two(Math.floor(secs / 60))}:${two(secs % 60)}` : 'REC'}</Text>
      </Pressable>
      <Round bare={column} icon={saving ? 'checkmark' : 'bookmark-outline'} label={tr('Salvează clipul')} text={saving ? tr('Se salvează') : tr('Salvează')} color={saving ? colors.green : undefined} onPress={act('save')} />
      <Round bare={column} icon={c.micOn ? 'mic-outline' : 'mic-off-outline'} label={tr('Microfon')} text={c.micOn ? tr('Cu sunet') : tr('Fără sunet')} color={c.micOn ? undefined : colors.muted} onPress={act('mic')} /* i18n-ignore: nume de comandă */ />
      <Round bare={column} icon={c.off ? 'videocam-off' : 'videocam-outline'} label={c.off ? tr('Pornește camera') : tr('Oprește camera')} text={c.off ? tr('Oprită') : tr('Cameră')} color={c.off ? colors.red : undefined} onPress={act('power')} /* i18n-ignore: nume de comandă */ />
    </View>
  )
})

function Round({ bare, icon, label, text, color = colors.text, onPress }: { /** fără text dedesubt */ bare?: boolean; icon: Icon; label: string; text: string; color?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.item, !bare && st.shrink, pressed && { opacity: 0.6 }]}>
      <View style={st.round}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      {!bare && (
        <Text style={st.text} numberOfLines={1}>
          {text}
        </Text>
      )}
    </Pressable>
  )
}

/** treapta de zoom de acum; o apăsare trece la următoarea */
export const LensZoom = memo(function LensZoom() {
  useLang()
  const c = useCameraLive()
  const r = c?.zoomRange
  if (!c || !hasZoom(r)) return null
  const steps = zoomPresets(r)
  if (steps.length < 2) return null
  const shown = c.zoom * r.scale
  const next = steps.find((x) => x > shown + 0.05) ?? steps[0]
  return (
    <Pressable
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={tr('Schimbă zoomul')}
      onPress={() => cameraActions.current?.zoom(clampZoom(next / r.scale, r))}
      style={({ pressed }) => [st.zoom, pressed && { opacity: 0.6 }]}
    >
      <Text style={st.zoomText}>{zoomLabel(shown)}</Text>
    </Pressable>
  )
})

const st = StyleSheet.create({
  bar: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  item: { width: 66, alignItems: 'center', gap: 3 },
  /** șase butoane pe un telefon îngust: se strâng, nu ies din ecran */
  shrink: { flexShrink: 1, minWidth: 44 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  rec: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  recOff: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#ff3b30' },
  recOn: { width: 22, height: 22, borderRadius: 5, backgroundColor: '#ff3b30' },
  text: { color: colors.muted, fontSize: 10.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  zoom: { minWidth: 44, height: 36, borderRadius: 18, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  zoomText: { color: colors.text, fontSize: 14, fontWeight: '700' },
})
