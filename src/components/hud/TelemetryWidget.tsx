import { memo, useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { getLive, type LiveTele, onLive } from '../../lib/telemetry'
import { t, useLang } from '../../i18n'

const SIZE = 64
const MAX_G = 0.6

/**
 * Forța g live: punctul pe cerc (sus accelerare, jos frânare, stânga / dreapta) și cifrele.
 * Se abonează singur la telemetrie, așa că doar el se redesenează de 5 ori pe secundă, nu tot ecranul.
 */
export const TelemetryWidget = memo(function TelemetryWidget() {
  useLang()
  const [v, setV] = useState<LiveTele | null>(getLive)
  useEffect(() => onLive(setV), [])
  if (!v) return null
  const r = SIZE / 2
  const clamp = (g: number) => (Math.max(-MAX_G, Math.min(MAX_G, g)) / MAX_G) * (r - 4)
  const g = v.learned ? Math.hypot(v.lon, v.lat) : v.horiz
  const color = g > 0.4 ? '#ff3b30' : g > 0.25 ? '#ffcc00' : '#34c759'
  return (
    <View style={st.wrap} pointerEvents="none">
      <View style={st.circle}>
        <View style={[st.ring, { width: r, height: r, borderRadius: r / 2, left: r / 2, top: r / 2 }]} />
        <View style={[st.axis, { left: r, top: 0, width: 1, height: SIZE }]} />
        <View style={[st.axis, { top: r, left: 0, height: 1, width: SIZE }]} />
        {v.learned && <View style={[st.dot, { backgroundColor: color, left: r + clamp(v.lat) - 4, top: r - clamp(v.lon) - 4 }]} />}
      </View>
      <View>
        {v.learned ? (
          <>
            <Text style={st.t}>
              {v.lon >= 0 ? '▲' : '▼'} {Math.abs(v.lon).toFixed(2)}
            </Text>
            <Text style={st.t}>
              {v.lat >= 0 ? '▶' : '◀'} {Math.abs(v.lat).toFixed(2)}
            </Text>
          </>
        ) : (
          <>
            <Text style={[st.t, { color }]}>{v.horiz.toFixed(2)} g</Text>
            <Text style={st.hint}>{t('învăț axa…')}</Text>
          </>
        )}
      </View>
    </View>
  )
})

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(12,14,18,0.6)', borderRadius: 14, padding: 5 },
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  axis: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.18)' },
  dot: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  t: { color: '#fff', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 10 },
})
