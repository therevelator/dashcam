import { useEffect, useState, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t, useLang } from '../i18n'
import { notify } from '../lib/events'
import { cancelStop, onStopAsk, stopAsked, stopNow } from '../lib/stopAsk'
import { Text } from './scaled'

/** „Filmarea se oprește în 5 s”, cu anulare. Stă peste toate ecranele, ca toast-urile. */
export function StopUndo() {
  useLang()
  const insets = useSafeAreaInsets()
  const ask = useSyncExternalStore(onStopAsk, stopAsked)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!ask) return
    const id = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [ask])
  if (!ask) return null
  const left = Math.max(1, Math.ceil((ask.until - Date.now()) / 1000))
  return (
    <View style={[styles.box, { bottom: insets.bottom + 110 }]} accessibilityLiveRegion="assertive">
      <Text style={styles.title}>{t('Filmarea se oprește în {left} s', { left })}</Text>
      <View style={styles.row}>
        <Pressable
          style={[styles.btn, styles.keep]}
          accessibilityRole="button"
          onPress={() => {
            cancelStop()
            notify(t('Filmarea continuă'))
          }}
        >
          <Text style={styles.keepText}>{t('Continuă filmarea')}</Text>
        </Pressable>
        <Pressable style={styles.btn} accessibilityRole="button" onPress={stopNow}>
          <Text style={styles.text}>{t('Oprește acum')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { position: 'absolute', alignSelf: 'center', width: '88%', maxWidth: 420, padding: 14, borderRadius: 16, backgroundColor: 'rgba(20,20,22,0.96)', borderWidth: 1, borderColor: '#ff453a' },
  title: { color: '#fff', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, backgroundColor: '#3a3a3c' },
  keep: { flex: 1.4, backgroundColor: '#30d158' },
  text: { color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  keepText: { color: '#06240f', fontSize: 16, fontWeight: '700', textAlign: 'center' },
})
