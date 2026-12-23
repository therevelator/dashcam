import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { accelProfile, type RoutePoint } from '../lib/routeStats'
import { Signed } from './GForce'
import { colors } from './ui'
import { locale, t, useLang, decSep } from '../i18n'
import { Text } from './scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const f2 = (v: number) => v.toFixed(2).replace('.', decSep())

/**
 * Graficul de accelerare / frânare pe parcurs, din viteza GPS. Apare la orice călătorie sau clip
 * cu traseu, chiar și fără telemetria din accelerometru (care e mai fină, în „Forța g”).
 */
export const AccelChart = memo(function AccelChart({
  route,
  start,
  title = t('Accelerare și frânare'),
  cols = 80,
}: {
  route: readonly RoutePoint[]
  /** timpul absolut al punctului 0 al traseului */
  start: number
  title?: string
  cols?: number
}) {
  useLang()
  const p = useMemo(() => accelProfile(route, cols), [route, cols])
  if (!p.maxAccel && !p.maxBrake) return null
  const end = route.length ? start + (route[route.length - 1][0] as number) : start
  return (
    <>
      <Text style={styles.section}>{title}</Text>
      <View style={styles.grid}>
        <Stat label={t('Accelerare maximă')} value={`${f2(p.maxAccel?.g ?? 0)} g`} hint={p.maxAccel ? clock(start + p.maxAccel.t) : undefined} />
        <Stat label={t('Frânare maximă')} value={`${f2(p.maxBrake?.g ?? 0)} g`} hint={p.maxBrake ? clock(start + p.maxBrake.t) : undefined} />
        <Stat label={t('Secunde peste 0,25 g')} value={t('{hardAccelS} acc · {hardBrakeS} frână', { hardAccelS: p.hardAccelS, hardBrakeS: p.hardBrakeS })} />
      </View>
      <Text style={styles.sub}>{t('Sus accelerare (verde), jos frânare (roșu), din viteza GPS')}</Text>
      <Signed values={p.cols.map(([a, b]) => (a >= -b ? a : b))} pos="#34c759" neg="#ff3b30" />
      <View style={styles.axis}>
        <Text style={styles.muted}>{clock(start).slice(0, 5)}</Text>
        <Text style={styles.muted}>{clock(end).slice(0, 5)}</Text>
      </View>
    </>
  )
})

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const { k } = useScreenLayout()
  return (
    <View style={[styles.stat, { width: 150 * k }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>
        {label}
        {hint ? ` · ${hint}` : ''}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 12, marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { width: 150 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 12 },
  muted: { color: colors.muted, fontSize: 12 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
})
