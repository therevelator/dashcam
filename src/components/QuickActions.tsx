import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { t, useLang } from '../i18n'

type Icon = ComponentProps<typeof Ionicons>['name']

/**
 * Butoanele rapide de pe ecranul principal, la fel în toate temele:
 * „Parcare” / „Reia condusul” și „Alerte” (pornite / oprite). Dedesubt, discret,
 * semnul de condus mai agitat (fără sunet, doar ca informație).
 */
export function QuickActions({
  parking,
  resumeLeftMin,
  muted,
  agitated,
  surveillance,
  onPark,
  onResume,
  onToggleAlerts,
  collapsed,
  style,
}: {
  parking: boolean
  /** minute rămase în care reluarea continuă aceeași călătorie; null = fără călătorie în pauză */
  resumeLeftMin: number | null
  muted: boolean
  agitated: boolean
  /** Mod Supraveghere pornit: semn discret (cine conduce trebuie să știe) */
  surveillance?: boolean
  /** lipsește în Offroad: de acolo nu se intră în Parcare */
  onPark?: () => void
  onResume: () => void
  onToggleAlerts: () => void
  /** presetul Drive: Parcare / Alerte strânse într-un singur buton cu meniu (în Parcare „Reia condusul” rămâne la vedere) */
  collapsed?: boolean
  style: ViewStyle
}) {
  useLang()
  const [open, setOpen] = useState(false)
  // meniul se închide singur după câteva secunde fără atingere
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(false), 5000)
    return () => clearTimeout(t)
  }, [open])
  if (collapsed && !parking && !open)
    return (
      <View style={[s.wrap, style]} pointerEvents="box-none">
        <Pressable
          onPress={() => setOpen(true)}
          hitSlop={6}
          accessibilityLabel={t('Parcare')}
          style={({ pressed }) => [s.round, muted && s.warn, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name={muted ? 'notifications-off' : 'ellipsis-horizontal'} size={20} color={muted ? '#202328' : '#fff'} />
        </Pressable>
        {surveillance && (
          <View style={s.agit} pointerEvents="none">
            <Ionicons name="eye" size={12} color="#9fd0ff" />
          </View>
        )}
      </View>
    )
  const act = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  return (
    <View style={[s.wrap, style]} pointerEvents="box-none">
      {parking ? (
        <Btn icon="car-sport" label={t('Reia condusul')} sub={resumeLeftMin != null ? t('drumul continuă {resumeLeftMin} min', { resumeLeftMin }) : undefined} tone="go" onPress={onResume} />
      ) : (
        onPark && <Btn icon="pause-circle" label={t('Parcare')} onPress={act(onPark)} />
      )}
      <Btn
        icon={muted ? 'notifications-off' : 'notifications'}
        label={muted ? t('Alerte oprite') : t('Alerte')}
        tone={muted ? 'warn' : undefined}
        onPress={act(onToggleAlerts)}
      />
      {surveillance && (
        <View style={s.agit} pointerEvents="none">
          <Ionicons name="eye" size={12} color="#9fd0ff" />
          <Text style={[s.agitText, { color: '#cfe6ff' }]}>{t('Supraveghere')}</Text>
        </View>
      )}
      {agitated && !parking && (
        <View style={s.agit} pointerEvents="none">
          <View style={s.agitDot} />
          <Text style={s.agitText}>{t('condus mai agitat')}</Text>
        </View>
      )}
    </View>
  )
}

function Btn({ icon, label, sub, tone, onPress }: { icon: Icon; label: string; sub?: string; tone?: 'go' | 'warn'; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [s.btn, tone === 'go' && s.go, tone === 'warn' && s.warn, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={18} color={tone === 'warn' ? '#202328' : '#fff'} />
      <View>
        <Text style={[s.label, tone === 'warn' && { color: '#202328' }]}>{label}</Text>
        {sub && <Text style={s.sub}>{sub}</Text>}
      </View>
    </Pressable>
  )
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', gap: 8, alignItems: 'flex-start' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(32,35,40,0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  round: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(32,35,40,0.82)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  go: { backgroundColor: 'rgba(30,140,80,0.92)' },
  warn: { backgroundColor: 'rgba(255,204,0,0.92)' },
  label: { color: '#fff', fontSize: 13, fontWeight: '700' },
  sub: { color: 'rgba(255,255,255,0.8)', fontSize: 11, marginTop: 1 },
  agit: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' },
  agitDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#ff9f0a' },
  agitText: { color: '#ffd9a0', fontSize: 11, fontWeight: '600' },
})
