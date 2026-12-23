import { memo, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { angleChart, angleStats, deg, PITCH, ROLL } from '../lib/attitudeStats'
import type { TeleTuple } from '../lib/telemetry'
import { decSep, locale, t, useLang } from '../i18n'
import { colors } from './ui'
import { Text } from './scaled'

const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const f1 = (v: number) => deg(v).replace('.', decSep())
const H = 80

/** Istoricul de tangaj și ruliu: media, extremele cu ora lor și câte un grafic pe tot drumul. */
export const AttitudeSection = memo(function AttitudeSection({ tele, start, end, carFrom }: { tele: TeleTuple[] | undefined; start: number; end: number; /** offroad: de la ce ms unghiurile sunt ale mașinii; lipsește = ale telefonului */ carFrom?: number }) {
  useLang()
  const car = carFrom != null
  const xs = useMemo(() => (tele ?? []).filter((p) => p[0] >= (carFrom ?? 0)), [tele, carFrom])
  const pitch = useMemo(() => angleStats(xs, PITCH), [xs])
  const roll = useMemo(() => angleStats(xs, ROLL), [xs])
  return (
    <>
      <Text style={styles.section}>{t('Tangaj și ruliu')}</Text>
      {!pitch && !roll ? (
        <Text style={styles.muted}>{t('Fără istoric de tangaj și ruliu: drum înregistrat înainte de această funcție sau cu telemetria oprită.')}</Text>
      ) : (
        <>
          {([
            [car ? t('Tangaj (sus: urcare, jos: coborâre)') : t('Tangaj (sus: camera spre cer, jos: spre drum)'), pitch, PITCH, '#5c8ddb'],
            [t('Ruliu (sus: spre dreapta, jos: spre stânga)'), roll, ROLL, '#ff9500'],
          ] as const).map(
            ([title, s, axis, color]) =>
              s && (
                <View key={axis}>
                  <Text style={styles.sub}>{title}</Text>
                  <View style={styles.grid}>
                    <Stat label={t('Media')} value={f1(s.avg)} />
                    <Stat label={`${t('Minim')} · ${clock(start + s.minAt)}`} value={f1(s.min)} />
                    <Stat label={`${t('Maxim')} · ${clock(start + s.maxAt)}`} value={f1(s.max)} />
                  </View>
                  <Chart tele={xs} axis={axis} span={end - start} color={color} />
                </View>
              ),
          )}
          <View style={styles.axis}>
            <Text style={styles.muted}>{clock(start).slice(0, 5)}</Text>
            <Text style={styles.muted}>{clock(end).slice(0, 5)}</Text>
          </View>
          <Text style={styles.muted}>{car ? t('Înclinarea mașinii față de poziția de zero aleasă pe loc drept.') : t('Unghiurile telefonului față de orizontală: includ și cum stă în suport, și panta drumului.')}</Text>
        </>
      )}
    </>
  )
})

function Chart({ tele, axis, span, color }: { tele: TeleTuple[]; axis: typeof PITCH | typeof ROLL; span: number; color: string }) {
  const [w, setW] = useState(0)
  const c = useMemo(() => (w ? angleChart(tele, axis, span, w, H) : null), [tele, axis, span, w])
  return (
    <View style={styles.chart} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
      {c && (
        <>
          <Svg width={w} height={H}>
            <Path d={c.band} fill={color} fillOpacity={0.25} />
            {c.zero != null && <Line x1={0} x2={w} y1={c.zero} y2={c.zero} stroke={colors.muted} strokeOpacity={0.6} strokeDasharray="4 4" />}
            <Path d={c.line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
          </Svg>
          <Text style={[styles.scale, { top: 3 }]}>{c.hi}°</Text>
          <Text style={[styles.scale, { bottom: 3 }]}>{c.lo}°</Text>
        </>
      )}
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 10, marginBottom: 4 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  grid: { flexDirection: 'row', gap: 12, marginBottom: 6 },
  stat: { flex: 1 },
  statValue: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chart: { height: H, backgroundColor: colors.card, borderRadius: 12, overflow: 'hidden' },
  scale: { position: 'absolute', right: 8, color: colors.muted, fontSize: 10 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
})
