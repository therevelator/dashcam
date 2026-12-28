import { useEffect, useRef, useState } from 'react'
import { PanResponder, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'

export interface ZoomRange {
  /** valori brute ale camerei (ce primește setZoom) */
  min: number
  max: number
  /** brut -> afișat (pe iPhone camera virtuală: 1 brut = 0,5x) */
  scale: number
}

/** camera are zoom de folosit (nu doar 1x fix) */
export const hasZoom = (r: ZoomRange | null | undefined): r is ZoomRange => !!r && r.max / r.min >= 1.05

export const clampZoom = (z: number, r: ZoomRange) => Math.max(r.min, Math.min(r.max, z))

export const zoomLabel = (shown: number) =>
  `${shown < 10 ? shown.toFixed(1).replace(/\.0$/, '') : Math.round(shown)}x`

/** zoom-ul maxim afișat: peste 3x e doar imagine mărită digital */
export const MAX_ZOOM = 3

/** treptele de pe butoane, în valori afișate: ultra wide (dacă există), 1x, 2x, 3x, cât are camera */
export function zoomPresets(r: ZoomRange): number[] {
  const minShown = r.min * r.scale
  const maxShown = r.max * r.scale
  const out: number[] = []
  if (minShown < 0.95) out.push(Math.round(minShown * 10) / 10)
  for (const v of [1, 2, MAX_ZOOM]) if (v <= maxShown + 0.01) out.push(v)
  return out
}

const dist = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches
  if (t.length < 2) return 0
  return Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY)
}

/**
 * Zona de sub HUD, peste imagine: o atingere = onTap (CameraScreen numără atingerile: dublu tap =
 * captură de ecran, triplu = salvare clip), două degete =
 * zoom. O ciupire nu salvează niciodată clipul. Zoom-ul merge direct pe cameră (onLive), fără
 * reconfigurarea sesiunii, deci înregistrarea continuă; valoarea finală se salvează la ridicarea
 * degetelor (onCommit).
 */
export function ZoomTapLayer({
  range,
  value,
  onTap,
  onStart,
  onLive,
  onCommit,
}: {
  range: ZoomRange | null
  /** zoom-ul curent, brut */
  value: number
  onTap: () => void
  onStart: () => void
  onLive: (z: number) => void
  onCommit: (z: number) => void
}) {
  const [shown, setShown] = useState<number | null>(null)
  const st = useRef({ pinch: false, d0: 0, z0: 1, z: 1, x0: 0, y0: 0, moved: 0 })
  const props = useRef({ range, value, onTap, onStart, onLive, onCommit })
  props.current = { range, value, onTap, onStart, onLive, onCommit }

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => !st.current.pinch,
      onPanResponderGrant: (e) => {
        const s = st.current
        s.pinch = false
        s.moved = 0
        s.x0 = e.nativeEvent.pageX
        s.y0 = e.nativeEvent.pageY
        s.z = props.current.value
      },
      onPanResponderMove: (e) => {
        const s = st.current
        const p = props.current
        s.moved = Math.max(s.moved, Math.hypot(e.nativeEvent.pageX - s.x0, e.nativeEvent.pageY - s.y0))
        const d = dist(e)
        if (!d || !hasZoom(p.range)) return
        if (!s.pinch) {
          s.pinch = true
          s.d0 = d
          s.z0 = p.value
          s.z = p.value
          p.onStart()
          return
        }
        const z = clampZoom(s.z0 * (d / s.d0), p.range)
        if (Math.abs(z - s.z) < 0.005) return
        s.z = z
        p.onLive(z)
        setShown(z * p.range.scale)
      },
      onPanResponderRelease: () => {
        const s = st.current
        const p = props.current
        if (s.pinch) {
          p.onCommit(s.z)
          setShown(null)
        } else if (s.moved < 15) p.onTap()
        s.pinch = false
      },
      onPanResponderTerminate: () => {
        const s = st.current
        if (s.pinch) props.current.onCommit(s.z)
        s.pinch = false
        setShown(null)
      },
    }),
  ).current

  return (
    <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
      {shown != null && (
        <View pointerEvents="none" style={s.bubbleWrap}>
          <View style={s.bubble}>
            <Text style={s.bubbleText}>{zoomLabel(shown)}</Text>
          </View>
        </View>
      )}
    </View>
  )
}

/** Pastila de zoom din dreapta: valoarea curentă; atinsă, se deschide în treptele camerei (0,6x / 1x / 2x…), 4 s. */
export function ZoomButtons({
  range,
  value,
  style,
  onPick,
  accent = '#ffd60a',
  k = 1,
  skin,
}: {
  range: ZoomRange
  value: number
  style: object
  onPick: (z: number) => void
  /** culoarea treptei alese (a temei) */
  accent?: string
  /** mărirea pe tabletă */
  k?: number
  /** pastila închisă, ca restul pastilelor temei */
  skin?: { radius?: number; pillBg: string; pillBorder: string; pillBorderW: number; joined?: boolean; tones?: { zoom: { bg: string; fg: string } } }
}) {
  const shown = value * range.scale
  const presets = zoomPresets(range)
  const [open, setOpen] = useState(false)
  const [touchedAt, setTouchedAt] = useState(0)
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(false), 4000)
    return () => clearTimeout(t)
  }, [open, touchedAt])
  if (presets.length < 2) return null
  if (!open)
    return (
      <Pressable hitSlop={8} onPress={() => (setOpen(true), setTouchedAt(Date.now()))} style={[s.pill, k !== 1 && { minWidth: 48 * k, height: 34 * k, borderRadius: 17 * k }, skin && !skin.joined && { borderRadius: (skin.radius ?? 17) * k, backgroundColor: skin.tones?.zoom.bg ?? skin.pillBg, borderColor: skin.pillBorder, borderWidth: skin.pillBorderW }, style]}>
        <Text style={[s.txt, s.txtOn, { color: skin?.tones?.zoom.fg ?? accent }, k !== 1 && { fontSize: 13 * k }]}>{zoomLabel(shown)}</Text>
      </Pressable>
    )
  // treapta „activă” = cea mai apropiată; dacă zoom-ul e între trepte, ea arată valoarea exactă
  const near = presets.reduce((a, b) => (Math.abs(b - shown) < Math.abs(a - shown) ? b : a))
  const exact = Math.abs(near - shown) < 0.05
  return (
    <View pointerEvents="box-none" style={[s.col, k !== 1 && { borderRadius: 24 * k }, style]}>
      {[...presets].reverse().map((p) => {
        const on = p === near
        return (
          <Pressable
            key={p}
            hitSlop={6}
            onPress={() => {
              setTouchedAt(Date.now())
              onPick(clampZoom(p / range.scale, range))
            }}
            style={[s.btn, k !== 1 && { width: 40 * k, height: 40 * k, borderRadius: 20 * k }, on && [s.btnOn, { borderColor: accent }]]}
          >
            <Text style={[s.txt, on && [s.txtOn, { color: accent }], k !== 1 && { fontSize: 13 * k }]}>{on && !exact ? zoomLabel(shown) : zoomLabel(p)}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const s = StyleSheet.create({
  bubbleWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  bubble: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.6)' },
  bubbleText: { color: '#ffd60a', fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  col: { position: 'absolute', gap: 8, alignItems: 'center', padding: 4, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.35)' },
  pill: { minWidth: 48, height: 34, paddingHorizontal: 10, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  btnOn: { backgroundColor: 'rgba(0,0,0,0.7)', borderWidth: 2 },
  txt: { color: '#fff', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  txtOn: { color: '#ffd60a', fontSize: 13 },
})
