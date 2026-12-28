import { Ionicons } from '@expo/vector-icons'
import { useRef, useState } from 'react'
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { EV_STEPS, evLabel } from '../lib/exposure'
import { useAutoEv } from '../lib/autoExposureState'
import { t, useLang } from '../i18n'
import { LedText, Pill, T } from './hud/deck/parts'
import type { Skin } from './hud/deck/skins'

const CENTER = EV_STEPS.indexOf(0)

/** treapta cea mai apropiată; null = mijlocul riglei */
const indexOf = (v: number | null) => {
  if (v == null) return CENTER
  let best = 0
  for (let i = 1; i < EV_STEPS.length; i++) if (Math.abs(EV_STEPS[i] - v) < Math.abs(EV_STEPS[best] - v)) best = i
  return best
}
/** „Auto −0,7 EV”: cât pune Auto acum */
const autoText = (auto?: number) => (auto != null && Math.abs(auto) > 1e-6 ? `${t('Auto')} ${evLabel(auto)} EV` : t('Auto'))
const valueAt = (i: number) => EV_STEPS[i]

/**
 * Rigla −2…+2 EV, din 1/3 în 1/3. O valoare aleasă rămâne pe loc și oprește Auto, până apeși „Înapoi la Auto”
 * (`value` null = Auto). Tragi sau atingi direct pe riglă.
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

  const manual = drag != null || value != null
  const idx = drag ?? indexOf(value ?? auto ?? null)
  const pct = (idx / (EV_STEPS.length - 1)) * 100
  const fg = dark ? '#fff' : '#e8eaed'
  return (
    <View style={s.wrap}>
      <View style={s.labels} pointerEvents="none">
        <Text style={[s.end, { color: fg }]}>−2</Text>
        <Text style={[s.cur, { color: manual ? '#ffd60a' : '#7cd992' }]}>
          {manual ? `${evLabel(EV_STEPS[idx])} EV` : autoText(auto)}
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
        <View pointerEvents="none" style={[s.knob, { left: `${pct}%` }, manual && s.knobManual]} />
      </View>
      {value != null && (
        <Pressable hitSlop={8} onPress={() => onChange(null)} style={s.toAuto} accessibilityRole="button">
          <Text style={s.toAutoTxt}>{t('Înapoi la Auto')}</Text>
        </Pressable>
      )}
    </View>
  )
}

/** Rigla de sub pastilă. */
export function ExposurePanel({ value, onChange, onTouch, auto }: ExposureProps) {
  const now = useAutoEv()
  return (
    <View style={s.panel}>
      <EvSlider
        dark
        value={value}
        auto={auto ? now : undefined}
        onChange={(v) => {
          onTouch?.()
          onChange(v)
        }}
      />
    </View>
  )
}

/**
 * Pastila de expunere de pe ecranul camerei: „☀ Auto” (cu valoarea pusă de Auto, ex. „☀ Auto +1”) sau, galbenă,
 * valoarea aleasă de tine („☀ +1 EV”), care nu se mai mișcă. Atingere = deschide rigla; apăsare lungă = Auto.
 */
export interface ExposureProps {
  value: number | null
  /** arată și cât pune Auto acum */
  auto?: boolean
  onChange: (v: number | null) => void
  onTouch?: () => void
}
export function ExposurePill({ value, onChange, onTouch, auto: showAuto, row }: ExposureProps & { /** în banda de stare, cu înfățișarea pastilelor ei; rigla se deschide pe rândul următor */ row?: { skin: Skin; u: number; /** fără cuvântul Auto: „A −0,7” */ short?: boolean; /** rigla se deschide în altă parte (`ExposurePanel`) */ open?: boolean; onOpen?: (open: boolean) => void } }) {
  useLang()
  const [own, setOwn] = useState(false)
  const away = row?.onOpen
  const open = away ? !!row.open : own
  const setOpen = away ?? setOwn
  const now = useAutoEv()
  const auto = showAuto ? now : undefined
  const press = () => {
    onTouch?.()
    setOpen(!open)
  }
  const reset = () => {
    onTouch?.()
    onChange(null)
    setOpen(false)
  }
  const text = value != null ? `☀ ${evLabel(value)} EV` : auto != null && Math.abs(auto) > 1e-6 ? `${t('☀ Auto')} ${evLabel(auto)}` : t('☀ Auto')
  const label = !row?.short ? text.replace('☀ ', '') : value != null ? evLabel(value) : auto != null && Math.abs(auto) > 1e-6 ? `A ${evLabel(auto)}` : 'Auto' // i18n-ignore
  const tone = row?.skin.tones?.ev
  const panel = open && !away && <ExposurePanel value={value} auto={showAuto} onChange={onChange} onTouch={onTouch} />
  if (row)
    return (
      <>
        <Pill skin={row.skin} u={row.u} tone={tone} tag={t('Expunere')} onPress={press} onLongPress={reset}>
          <Ionicons name="sunny" size={15 * row.u} color={tone?.fg ?? '#ffb340'} />
          {row.skin.led ? (
            <LedText text={label} size={(row.short ? 12 : 13) * row.u} color={value != null ? '#ffd60a' : (tone?.fg ?? row.skin.text)} />
          ) : (
            <T size={(row.short ? 12 : 13) * row.u} color={value != null && !row.skin.narrow ? '#ffd60a' : (tone?.fg ?? row.skin.text)} weight="700" style={row.skin.upper && { textTransform: 'uppercase' }}>
              {label}
            </T>
          )}
        </Pill>
        {panel && (
          <View pointerEvents="box-none" style={{ width: '100%' }}>
            {panel}
          </View>
        )}
      </>
    )
  return (
    <View pointerEvents="box-none" style={{ alignItems: 'flex-end' }}>
      <Pressable hitSlop={6} onPress={press} onLongPress={reset} style={[s.pill, value != null && s.pillManual]}>
        <Text style={[s.pillTxt, value != null && { color: '#ffd60a' }]}>{text}</Text>
      </Pressable>
      {panel}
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
  toAuto: { alignSelf: 'center', marginTop: 6, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16, backgroundColor: 'rgba(124,217,146,0.2)' },
  toAutoTxt: { color: '#7cd992', fontSize: 14, fontWeight: '700' },
  pill: { paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  pillManual: { backgroundColor: 'rgba(0,0,0,0.7)' },
  pillTxt: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  panel: { marginTop: 8, width: 280, padding: 10, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.7)' },
})
