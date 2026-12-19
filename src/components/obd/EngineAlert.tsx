import { MaterialCommunityIcons } from '@expo/vector-icons'
import { memo, useEffect, useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { type EngineIssue, type Severity, useEngineIssues, verdict } from '../../lib/obd/engineHealth'
import { t as tr, useLang } from '../../i18n'
import { clearAlert, hudAlert } from '../../lib/hudAlerts'

export const SEV_COLOR: Record<Severity, string> = { stop: '#ff3b30', service: '#f5a524', minor: '#e8d44d' }

/** „P0217 · 118 °C” / codul / valoarea: ce identifică problema pe scurt */
export const issueTag = (i: EngineIssue) => [i.code, i.value].filter(Boolean).join(' · ')

/**
 * Pictograma de motor pe ecranul camerei când OBD-ul vede o problemă: pastilă mică (codul +
 * „Oprește acum” / „Poți continua…”), care nu acoperă imaginea. La o problemă gravă nouă se
 * deschide singură 15 s cu descrierea și ce ai de făcut; apăsarea o deschide / închide.
 * Nu se abonează la valorile OBD, doar la lista de probleme (se re-randează rar).
 */
/**
 * Problemele motorului intră în coada de alerte a ecranului camerei: „Oprește acum” = sticky
 * (prioritate 90) până dispare problema sau o confirmi (Ascunde); restul = 8 s la o problemă nouă.
 * Cât e vizibilă, slotul de alertă desenează EngineAlert (inline) în locul textului.
 */
export function useEngineAlertQueue(enabled: boolean) {
  const issues = useEngineIssues()
  const seen = useRef(new Set<string>())
  useEffect(() => {
    if (!enabled) {
      // la revenirea pe cameră problemele încă active se anunță din nou
      seen.current = new Set()
      clearAlert('engine_stop')
      clearAlert('engine_warn')
      return
    }
    const ids = new Set(issues.map((i) => i.id))
    const fresh = issues.filter((i) => !seen.current.has(i.id))
    seen.current = ids
    const stop = issues.find((i) => i.severity === 'stop')
    if (!stop) clearAlert('engine_stop')
    else if (fresh.some((i) => i.severity === 'stop')) hudAlert('engine_stop', `${issueTag(stop)} · ${verdict('stop')}`)
    const warn = fresh.find((i) => i.severity !== 'stop')
    if (warn) hudAlert('engine_warn', `${issueTag(warn)} · ${verdict(warn.severity)}`)
    if (!issues.length) clearAlert('engine_warn')
  }, [issues, enabled])
}

export const EngineAlert = memo(function EngineAlert({
  top,
  portrait,
  onOpen,
  onTouch,
  inline,
}: {
  top?: number
  /** în slotul de alertă al HUD-ului (poziția o dă slotul) */
  inline?: boolean
  portrait: boolean
  onOpen?: () => void
  onTouch?: () => void
}) {
  useLang()
  const issues = useEngineIssues()
  const [open, setOpen] = useState(false)
  const seenStop = useRef(new Set<string>())
  const blink = useRef(new Animated.Value(1)).current
  const worst = issues[0]
  const sev = worst?.severity

  // problemă gravă nouă: cardul se deschide singur, apoi revine la pastilă
  useEffect(() => {
    const stops = issues.filter((i) => i.severity === 'stop').map((i) => i.id)
    const fresh = stops.some((id) => !seenStop.current.has(id))
    seenStop.current = new Set(stops)
    if (!fresh) return
    setOpen(true)
    const tm = setTimeout(() => setOpen(false), 15_000)
    return () => clearTimeout(tm)
  }, [issues])

  useEffect(() => {
    if (sev !== 'stop') {
      blink.setValue(1)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.35, duration: 600, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [sev, blink])

  if (!worst || !sev) return null
  const color = SEV_COLOR[sev]
  const tag = issueTag(worst)
  const more = issues.length - 1

  return (
    <View pointerEvents="box-none" style={inline ? s.inline : [s.wrap, { top }]}>
      <Pressable
        onPress={() => {
          onTouch?.()
          setOpen((o) => !o)
        }}
        hitSlop={6}
        style={[s.pill, { borderColor: color }]}
        accessibilityLabel={`${tr(worst.title)}. ${verdict(sev)}`}
      >
        <Animated.View style={{ opacity: blink }}>
          <MaterialCommunityIcons name="engine" size={portrait ? 20 : 18} color={color} />
        </Animated.View>
        {!!tag && <Text style={s.code}>{tag}</Text>}
        <Text style={[s.verdict, { color }]} numberOfLines={1}>
          {verdict(sev)}
        </Text>
        {more > 0 && <Text style={s.more}>+{more}</Text>}
      </Pressable>
      {open && (
        <View style={[s.card, { borderColor: color, maxWidth: portrait ? 360 : 440 }]}>
          {issues.slice(0, 3).map((i) => (
            <View key={i.id} style={s.item}>
              <View style={s.itemHead}>
                <View style={[s.dot, { backgroundColor: SEV_COLOR[i.severity] }]} />
                <Text style={s.title} numberOfLines={2}>
                  {[i.code, tr(i.title)].filter(Boolean).join(' · ')}
                  {i.value ? ` (${i.value})` : ''}
                  {i.pending ? ` · ${tr('în așteptare')}` : ''}
                </Text>
              </View>
              <Text style={[s.itemVerdict, { color: SEV_COLOR[i.severity] }]}>{verdict(i.severity)}</Text>
              <Text style={s.advice}>{tr(i.advice)}</Text>
            </View>
          ))}
          {issues.length > 3 && <Text style={s.advice}>{tr('și încă {n}', { n: issues.length - 3 })}</Text>}
          <View style={s.actions}>
            {onOpen && (
              <Pressable onPress={onOpen} hitSlop={8}>
                <Text style={s.btn}>{tr('Detalii')}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => {
                onTouch?.()
                setOpen(false)
                // confirmat: alerta din slot se închide (problema rămâne în ecranul OBD și în stare)
                if (inline) {
                  clearAlert('engine_stop')
                  clearAlert('engine_warn')
                }
              }}
              hitSlop={8}
            >
              <Text style={s.btn}>{tr('Ascunde')}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  )
})

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 6 },
  inline: { alignItems: 'center', gap: 6, maxWidth: '100%' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1.5,
    backgroundColor: 'rgba(0,0,0,0.7)',
    maxWidth: '92%',
  },
  code: { color: '#fff', fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  verdict: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  more: { color: '#bbb', fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: 'rgba(12,14,18,0.94)', borderRadius: 14, borderWidth: 1, padding: 12, gap: 10, marginHorizontal: 12 },
  item: { gap: 3 },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  title: { color: '#fff', fontSize: 14, fontWeight: '700', flexShrink: 1 },
  itemVerdict: { fontSize: 13, fontWeight: '800', marginLeft: 16 },
  advice: { color: '#c9ccd2', fontSize: 12, lineHeight: 17, marginLeft: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 22, marginTop: 2 },
  btn: { color: '#6ab0ff', fontSize: 14, fontWeight: '700' },
})
