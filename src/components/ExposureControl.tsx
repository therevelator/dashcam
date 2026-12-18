import { useRef, useState } from 'react'
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { EV_STEPS, evLabel } from '../lib/exposure'
import { t, useLang } from '../i18n'

const CENTER = EV_STEPS.indexOf(0)

/** null (Auto) e mijlocul riglei; restul treptelor sunt compensare de mână */
const indexOf = (v: number | null) => {
  if (v == null) return CENTER
  let best = 0
  for (let i = 1; i < EV_STEPS.length; i++) if (Math.abs(EV_STEPS[i] - v) < Math.abs(EV_STEPS[best] - v)) best = i
  return best
}
const valueAt = (i: number): number | null => (i === CENTER ? null : EV_STEPS[i])

/**
 * Rigla de compensare −2…+2 EV, din 1/3 în 1/3; mijlocul = Auto. Tragi sau atingi direct pe riglă.
 * `onLive` primește valoarea cât tragi (pentru previzualizare), `onChange` la ridicarea degetului.
 */
export function EvSlider({
  value,
  onChange,
  onLive,
  dark,
  auto,
}: {
  value: number | null
  onChange: (v: number | null) => void
  onLive?: (v: number | null) => void
  /** cât pune Auto acum (afișat lângă „Auto”, cu un semn pe riglă) */
  auto?: number
  /** peste imaginea camerei (text alb pe fundal închis) */
  dark?: boolean
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const width = useRef(1)
  const props = useRef({ onChange, onLive })
  props.current = { onChange, onLive }
  const last = useRef(CENTER)

  const at = (x: number) => Math.max(0, Math.min(EV_STEPS.length - 1, Math.round((x / width.current) * (EV_STEPS.length - 1))))
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const i = at(e.nativeEvent.locationX)
        last.current = i
        setDrag(i)
        props.current.onLive?.(valueAt(i))
      },
      onPanResponderMove: (e) => {
        const i = at(e.nativeEvent.locationX)
        if (i === last.current) return
        last.current = i
        setDrag(i)
        props.current.onLive?.(valueAt(i))
      },
      onPanResponderRelease: () => {
        props.current.onChange(valueAt(last.current))
        setDrag(null)
      },
      onPanResponderTerminate: () => {
        props.current.onChange(valueAt(last.current))
        setDrag(null)
      },
    }),
  ).current

  const idx = drag ?? indexOf(value)
  const pct = (idx / (EV_STEPS.length - 1)) * 100
  const fg = dark ? '#fff' : '#e8eaed'
  return (
    <View style={s.wrap}>
      <View style={s.labels} pointerEvents="none">
        <Text style={[s.end, { color: fg }]}>−2</Text>
        <Text style={[s.cur, { color: idx === CENTER ? '#7cd992' : '#ffd60a' }]}>
          {idx === CENTER ? (auto != null && Math.abs(auto) > 1e-6 ? `${t('Auto')} ${evLabel(auto)} EV` : t('Auto')) : `${evLabel(EV_STEPS[idx])} EV`}
        </Text>
        <Text style={[s.end, { color: fg }]}>+2</Text>
      </View>
      <View
        style={s.track}
        onLayout={(e: LayoutChangeEvent) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={s.line} />
        {EV_STEPS.map((v, i) => (
          <View
            key={i}
            pointerEvents="none"
            style={[
              s.tick,
              { left: `${(i / (EV_STEPS.length - 1)) * 100}%` },
              Math.abs(v - Math.round(v)) < 1e-6 && s.tickBig,
              i === CENTER && s.tickCenter,
            ]}
          />
        ))}
        {idx === CENTER && auto != null && Math.abs(auto) > 1e-6 && (
          <View pointerEvents="none" style={[s.autoMark, { left: `${(indexOf(auto) / (EV_STEPS.length - 1)) * 100}%` }]} />
        )}
        <View pointerEvents="none" style={[s.knob, { left: `${pct}%` }, idx !== CENTER && s.knobManual]} />
      </View>
    </View>
  )
}

/**
 * Pastila de expunere de pe ecranul camerei: arată „☀ Auto” (cu valoarea pusă de Auto, ex.
 * „☀ Auto +1,7” noaptea) sau compensarea aleasă. Atingere =
 * deschide rigla; apăsare lungă = înapoi pe Auto.
 */
export function ExposurePill({
  value,
  style,
  onChange,
  onTouch,
  auto,
}: {
  value: number | null
  auto?: number
  style: object
  onChange: (v: number | null) => void
  onTouch?: () => void
}) {
  useLang()
  const [open, setOpen] = useState(false)
  return (
    <View pointerEvents="box-none" style={[s.pillWrap, style]}>
      <Pressable
        hitSlop={6}
        onPress={() => {
          onTouch?.()
          setOpen((o) => !o)
        }}
        onLongPress={() => {
          onTouch?.()
          onChange(null)
          setOpen(false)
        }}
        style={[s.pill, value != null && s.pillManual]}
      >
        <Text style={[s.pillTxt, value != null && { color: '#ffd60a' }]}>{value == null
            ? auto != null && Math.abs(auto) > 1e-6
              ? `${t('☀ Auto')} ${evLabel(auto)}`
              : t('☀ Auto')
            : `☀ ${evLabel(value)}`}</Text>
      </Pressable>
      {open && (
        <View style={s.panel}>
          <EvSlider
            dark
            value={value}
            auto={auto}
            onChange={(v) => {
              onTouch?.()
              onChange(v)
            }}
          />
        </View>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { paddingVertical: 6 },
  labels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  end: { fontSize: 12, opacity: 0.7, fontWeight: '600' },
  cur: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  track: { height: 36, justifyContent: 'center', marginHorizontal: 8 },
  line: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  tick: { position: 'absolute', width: 2, height: 8, marginLeft: -1, backgroundColor: 'rgba(255,255,255,0.45)' },
  tickBig: { height: 14 },
  tickCenter: { height: 18, backgroundColor: '#7cd992' },
  knob: {
    position: 'absolute',
    width: 22,
    height: 22,
    marginLeft: -11,
    borderRadius: 11,
    backgroundColor: '#7cd992',
    borderWidth: 2,
    borderColor: '#fff',
  },
  knobManual: { backgroundColor: '#ffd60a' },
  autoMark: {
    position: 'absolute',
    width: 12,
    height: 12,
    marginLeft: -6,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#7cd992',
    backgroundColor: 'rgba(124,217,146,0.35)',
  },
  pillWrap: { position: 'absolute', alignItems: 'flex-end' },
  pill: { paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  pillManual: { backgroundColor: 'rgba(0,0,0,0.7)' },
  pillTxt: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  panel: { marginTop: 8, width: 280, padding: 10, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.7)' },
})
