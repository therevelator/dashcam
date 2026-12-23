import { memo, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import type { ObdTripLog } from '../../lib/obd/history'
import { metricLabel, PID_BY_KEY } from '../../lib/obd/pids'
import { useSettings } from '../../lib/settings'
import { colors } from '../ui'
import { LineChart, themeOf } from './Gauges'
import { t, useLang } from '../../i18n'
import { Text } from '../scaled'

const COLS = 90

/**
 * Datele OBD-II ale unei călătorii (detaliile din Călătorii): câte un grafic pe valoare, cu
 * min / medie / max. Fără date: „OBD indisponibil”.
 */
export const TripObdSection = memo(function TripObdSection({ log, span }: { log?: ObdTripLog; span: number }) {
  useLang()
  const [width, setWidth] = useState(0)
  const th = themeOf(useSettings().obd.gaugeTheme)
  const cols = width >= 668 ? 2 : 1
  const w = Math.floor(Math.min(560, (width - (cols - 1) * 12) / cols))
  const data = useMemo(() => {
    if (!log?.rows.length) return []
    return log.keys
      .map((k, i) => {
        const sum = new Array<number>(COLS).fill(0)
        const cnt = new Array<number>(COLS).fill(0)
        let min = Infinity
        let max = -Infinity
        let tot = 0
        let n = 0
        for (const r of log.rows) {
          const v = r[i + 1]
          if (v == null) continue
          const c = Math.min(COLS - 1, Math.floor(((r[0] as number) / Math.max(1, span)) * COLS))
          sum[c] += v
          cnt[c]++
          if (v < min) min = v
          if (v > max) max = v
          tot += v
          n++
        }
        return { k, n, min, max, mean: n ? tot / n : 0, avg: sum.map((x, c) => (cnt[c] ? x / cnt[c] : null)) }
      })
      .filter((x) => x.n > 0)
  }, [log, span])

  if (!data.length)
    return (
      <>
        <Text style={s.section}>OBD-II</Text>
        <Text style={s.muted}>{t('OBD indisponibil: adaptorul nu a fost conectat în această călătorie.')}</Text>
      </>
    )
  return (
    <>
      <Text style={s.section}>OBD-II</Text>
      <View style={s.grid} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && data.map((d) => {
          const def = PID_BY_KEY[d.k]
          const f = (v: number) => v.toFixed(def?.digits ?? 0)
          const pad = (d.max - d.min) * 0.1 || 1
          return (
            <View key={d.k} style={[s.card, { width: w, backgroundColor: th.card, borderColor: th.border }]}>
              <Text style={[s.label, { color: th.sub }]} numberOfLines={1}>
                {(def ? metricLabel(def) : d.k).toUpperCase()}
              </Text>
              <Text style={[s.mm, { color: th.text }]}>
                {`min ${f(d.min)} · ${t('medie')} ${f(d.mean)} · max ${f(d.max)} ${def?.unit ?? ''}`}
              </Text>
              {def?.kind !== 'number' && d.n >= 3 && (
                <LineChart values={d.avg} min={d.min - pad} max={d.max + pad} width={w - 24} height={56} theme={th} />
              )}
            </View>
          )
        })}
      </View>
    </>
  )
})

const s = StyleSheet.create({
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  muted: { color: colors.muted, fontSize: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  label: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  mm: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
})
