import { StyleSheet, Text, View } from 'react-native'
import type { EdgeInsets } from 'react-native-safe-area-context'
import type { RecognizedSign } from '../hooks/useSignRecognizer'

interface Props {
  /** ultimul semn recunoscut (dispare după câteva secunde) */
  sign: RecognizedSign | null
  /** limita de viteză curentă (rămâne până apare alta) */
  limit: RecognizedSign | null
  /** viteza e peste limita recunoscută */
  over?: boolean
  portrait: boolean
  insets: EdgeInsets
}

/** Semnele recunoscute, sus la mijloc: limita curentă ca semn rotund + ultimul semn văzut. */
export function SignBadge({ sign, limit, over, portrait, insets }: Props) {
  const other = sign && !sign.limit ? sign : null
  if (!limit && !other) return null
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + (portrait ? 70 : 12) }]}>
      {limit?.limit ? (
        <View style={[styles.limit, over && styles.limitOver]}>
          <Text style={styles.limitText}>{limit.limit}</Text>
        </View>
      ) : null}
      {other ? (
        <View style={styles.chip}>
          <Text style={styles.chipText}>{other.label}</Text>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8 },
  limit: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#fff',
    borderWidth: 6,
    borderColor: '#d0021b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  limitOver: { backgroundColor: '#ffd4d4', transform: [{ scale: 1.15 }] },
  limitText: { color: '#000', fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.65)' },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '700' },
})
