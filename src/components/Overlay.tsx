import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { GForce } from '../hooks/useGForce'
import type { GpsFix } from '../hooks/useLocation'
import { N_, t, useLang } from '../i18n'
import { autoSaveLabel } from '../i18n/hud'

/**
 * Sensibilitatea salvării automate (pragul pe forța orizontală), NU gravitatea unui impact:
 * Mică = prag mare (2,2 g, greu de declanșat), Mare = prag mic (1,0 g). „Normală” în loc de „Medie”,
 * ca să nu se mai citească drept nivel de gravitate.
 */
export const SENSITIVITY_LABELS = [N_('Oprită'), N_('Mică'), N_('Normală'), N_('Mare')] as const

/** Forța g + pragul de impact. Tap = schimbă sensibilitatea modului activ. */
export function GForceBox({
  value,
  threshold,
  sensitivity,
  onPress,
}: {
  value: GForce | null
  threshold: number
  sensitivity: number
  onPress: () => void
}) {
  useLang()
  const g = value?.g ?? 0
  // Fix: Show "—" below 0.04g threshold per senior requirement
  const displayG = g < 0.04 ? '—' : g.toFixed(2)
  const ratio = threshold > 0 ? Math.min(1, g / threshold) : Math.min(1, g / 3)
  const color = ratio > 0.8 ? '#ff3b30' : ratio > 0.5 ? '#ffcc00' : '#34c759'
  return (
    <Pressable onPress={onPress} style={styles.box} hitSlop={6}>
      <View style={styles.rowBetween}>
        <Text style={styles.big}>{displayG}</Text>
        <Text style={styles.unit}>{displayG === '—' ? '' : 'g'}</Text>
      </View>
      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${ratio * 100}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.small}>{t('max 5s')}{' '}{(value?.peak ?? 0).toFixed(2)}g</Text>
      <Text style={styles.small}>
        {autoSaveLabel(threshold)}
      </Text>
    </Pressable>
  )
}

export function GpsBox({ fix }: { fix: GpsFix | null }) {
  useLang()
  return (
    <View style={styles.box} pointerEvents="none">
      {fix ? (
        <>
          <Text style={styles.mono}>{fix.latitude.toFixed(5)}°</Text>
          <Text style={styles.mono}>{fix.longitude.toFixed(5)}°</Text>
          {fix.accuracy != null && <Text style={styles.small}>±{Math.round(fix.accuracy)} m</Text>}
        </>
      ) : (
        <Text style={styles.small}>{t('GPS: se caută semnal…')}</Text>
      )}
    </View>
  )
}

/** Rând de opțiuni afișat sub bara de sus (mod / rezoluție). */
export function QuickPicker<T extends string>({
  options,
  value,
  onPick,
}: {
  options: { value: T; label: string; disabled?: boolean }[]
  value: T
  onPick: (v: T) => void
}) {
  return (
    <View style={styles.picker}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          disabled={o.disabled}
          onPress={() => onPick(o.value)}
          style={[styles.pick, o.value === value && styles.pickOn, o.disabled && styles.pickOff]}
        >
          <Text style={[styles.pickText, o.disabled && { color: '#666' }]}>{t(o.label)}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const shadow = { textShadowColor: '#000', textShadowRadius: 4 }
const styles = StyleSheet.create({
  box: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, minWidth: 120 },
  rowBetween: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  big: { color: '#fff', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'], ...shadow },
  unit: { color: '#ddd', fontSize: 13, fontWeight: '600' },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginVertical: 4, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  small: { color: '#ddd', fontSize: 11, fontVariant: ['tabular-nums'] },
  mono: { color: '#fff', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], ...shadow },
  picker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 10, padding: 6 },
  pick: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
  pickOn: { backgroundColor: '#ff3b30' },
  pickOff: { opacity: 0.5 },
  pickText: { color: '#fff', fontSize: 13, fontWeight: '600' },
})
