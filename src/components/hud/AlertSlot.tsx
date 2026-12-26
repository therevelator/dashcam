import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { onNotify } from '../../lib/events'
import {
  alertSlotActive,
  clearAlert,
  getAlerts,
  hudAlert,
  mountAlertSlot,
  nextExpiry,
  subscribeAlerts,
  tickAlerts,
  TTL,
  visible,
} from '../../lib/hudAlerts'
import { AlertArea } from '../offroad/MiniFloat'
import { Z } from './zones'

/**
 * Singurul loc pentru alerte pe ecranul camerei (sus, la mijloc, sub banda de stare a temei).
 * O singură alertă vizibilă, după prioritate (lib/hudAlerts.ts); maximum 2 rânduri, tap = textul
 * lung. Toast-urile (notify) intră aici ca „info” cât slotul e pe ecran.
 */
export function AlertSlot({ x, y, w, engine, k = 1 }: { x: number; y: number; w: number; engine?: ReactNode; /** mărirea textului pe tabletă */ k?: number }) {
  const q = useSyncExternalStore(subscribeAlerts, getAlerts)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const unmount = mountAlertSlot()
    const off = onNotify((msg, kind) => {
      if (!alertSlotActive()) return
      hudAlert('info', msg, {
        detail: msg.length > 70 ? msg : undefined,
        tone: kind === 'error' ? 'error' : kind === 'save' ? 'ok' : 'neutral',
        // erorile și textele lungi stau puțin mai mult (ca la toast-urile vechi)
        ttlMs: Math.max(kind === 'error' ? 4000 : TTL.info ?? 2500, msg.length * 60),
      })
    })
    return () => {
      off()
      unmount()
    }
  }, [])

  // expirările: un singur timer până la următoarea
  useEffect(() => {
    const ms = nextExpiry(q, Date.now())
    if (ms == null) return
    const t = setTimeout(() => tickAlerts(), ms + 20)
    return () => clearTimeout(t)
  }, [q])

  const a = visible(q, Date.now())
  if (!a || w <= 0) return null
  // problema de motor: cardul ei (cod, ce ai de făcut, Detalii) în locul textului
  if ((a.kind === 'engine_stop' || a.kind === 'engine_warn') && engine)
    return (
      <AlertArea pointerEvents="box-none" style={[st.wrap, { left: x, top: y, width: w }]}>
        {engine}
      </AlertArea>
    )
  const sticky = a.ttlMs == null
  const expanded = open === a.id && !!a.detail
  return (
    <AlertArea pointerEvents="box-none" style={[st.wrap, { left: x, top: y, width: w }]}>
      <Pressable
        onPress={() => {
          if (a.detail) setOpen(expanded ? null : a.id)
          else if (!sticky) clearAlert(a.kind)
        }}
        style={[st.box, st[a.tone]]}
        accessibilityRole="alert"
      >
        <Text style={[st.text, k !== 1 && { fontSize: 14 * k }]} numberOfLines={expanded ? 8 : 2}>
          {expanded ? a.detail : a.short}
        </Text>
      </Pressable>
    </AlertArea>
  )
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: Z.alert, alignItems: 'center' },
  box: {
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  neutral: { backgroundColor: 'rgba(20,22,26,0.9)' },
  ok: { backgroundColor: 'rgba(20,120,60,0.94)' },
  warn: { backgroundColor: 'rgba(170,110,0,0.94)' },
  error: { backgroundColor: 'rgba(180,30,30,0.94)' },
  text: { color: '#fff', fontSize: 14, fontWeight: '700', textAlign: 'center' },
})
