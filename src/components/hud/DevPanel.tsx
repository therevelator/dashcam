import { memo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useDevErrors, useDevMetrics } from '../../lib/devMetrics'
import { locale } from '../../i18n'

/** Cifrele din Developer mode peste cameră (doar build-ul de test). */
export const DevPanel = memo(function DevPanel({ top, left }: { top: number; left: number }) {
  const m = useDevMetrics()
  const errs = useDevErrors()
  return (
    <View pointerEvents="none" style={[st.wrap, { top, left }]}>
      {m.map(([k, v]) => (
        <Text key={k} style={[st.t, Date.now() - v.at > 10_000 && st.old]} numberOfLines={1}>
          <Text style={st.k}>{k}: </Text>
          {v.value}
        </Text>
      ))}
      {errs.slice(0, 2).map((e, i) => (
        <Text key={i} style={st.err} numberOfLines={2}>
          {new Date(e.t).toLocaleTimeString(locale())} {e.text}
        </Text>
      ))}
    </View>
  )
})

const st = StyleSheet.create({
  wrap: { position: 'absolute', maxWidth: 330, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, padding: 6, gap: 1 },
  t: { color: '#9effa8', fontSize: 10, fontFamily: 'monospace' },
  k: { color: '#ddd' },
  old: { opacity: 0.45 },
  err: { color: '#ff8a80', fontSize: 10, fontFamily: 'monospace' },
})
