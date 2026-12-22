import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { onNotify } from '../lib/events'
import { alertSlotActive } from '../lib/hudAlerts'
import { Text } from './scaled'

/**
 * Toast-urile stau deasupra tuturor ecranelor (cameră, setări, clipuri). Înainte erau
 * doar pe ecranul camerei, așa că acțiunile din Clipuri păreau să nu facă nimic.
 */
export function Toasts() {
  const insets = useSafeAreaInsets()
  const [toast, setToast] = useState<{ msg: string; kind: string; id: number } | null>(null)
  // pe ecranul camerei mesajele merg în slotul de alertă al HUD-ului (hud/AlertSlot.tsx)
  useEffect(() => onNotify((msg, kind) => !alertSlotActive() && setToast({ msg, kind, id: Date.now() })), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), Math.max(toast.kind === 'error' ? 4000 : 2500, toast.msg.length * 60))
    return () => clearTimeout(t)
  }, [toast])
  if (!toast) return null
  return (
    <View
      pointerEvents="none"
      style={[
        styles.toast,
        { bottom: insets.bottom + 20 },
        toast.kind === 'error' ? styles.error : toast.kind === 'save' ? styles.save : null,
      ]}
    >
      <Text style={styles.text} numberOfLines={3}>
        {toast.msg}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', alignSelf: 'center', maxWidth: '80%', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.8)' },
  error: { backgroundColor: 'rgba(180,30,30,0.92)' },
  save: { backgroundColor: 'rgba(20,120,60,0.92)' },
  text: { color: '#fff', fontSize: 14, fontWeight: '600' },
})
