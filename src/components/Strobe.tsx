import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'

/**
 * Stroboscop pe tot ecranul (blițul de la distanță): alb / roșu / negru, ~6 schimbări pe secundă.
 * Merge și pe telefoanele unde lanterna nu pornește cât camera e ocupată. O atingere îl oprește.
 */
const COLORS = ['#ffffff', '#000000', '#ff1a1a', '#000000']

export function Strobe({ onStop }: { onStop: () => void }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((v) => (v + 1) % COLORS.length), 160)
    return () => clearInterval(t)
  }, [])
  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.wrap, { backgroundColor: COLORS[i] }]} onPress={onStop}>
      <Text style={[styles.hint, { color: COLORS[i] === '#000000' ? '#555' : '#0006' }]}>Atinge ca să oprești</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 32, zIndex: 100, elevation: 100 },
  hint: { fontSize: 14 },
})
