import * as Haptics from 'expo-haptics'
import { type ComponentRef, type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Animated, type GestureResponderEvent, StyleSheet, useWindowDimensions, View, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fromSpot, keepInside, type MiniScreen, overlaps, type Rect, toSpot } from '../../lib/miniPlace'
import { updateSettings, useSettings } from '../../lib/settings'

/** dreptunghiuri din fereastră, măsurate de componenta care le ocupă; `who` = cine l-a pus ultimul */
function rectStore() {
  let now: { rect: Rect; who: object } | null = null
  const subs = new Set<() => void>()
  const tell = () => subs.forEach((f) => f())
  return {
    get: () => now?.rect ?? null,
    subscribe: (f: () => void) => (subs.add(f), () => void subs.delete(f)),
    put: (who: object, r: Rect) => {
      const o = now?.rect
      if (now?.who === who && o && Math.abs(o.x - r.x) + Math.abs(o.y - r.y) + Math.abs(o.w - r.w) + Math.abs(o.h - r.h) < 1) return
      now = { rect: r, who }
      tell()
    },
    drop: (who: object) => {
      if (now?.who !== who) return
      now = null
      tell()
    },
  }
}
type RectStore = ReturnType<typeof rectStore>
const slots: Record<MiniScreen, RectStore> = { road: rectStore(), offroad: rectStore() }
const alertArea = rectStore()

function Measured({ store, onLayout, ...p }: ViewProps & { store: RectStore }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const who = useRef({}).current
  const measure = () => ref.current?.measureInWindow((x, y, w, h) => w > 0 && h > 0 && store.put(who, { x, y, w, h }))
  // și la redesenare: când se mută doar părintele, onLayout nu vine
  useLayoutEffect(measure)
  useEffect(() => () => store.drop(who), [store, who])
  return <View {...p} ref={ref} collapsable={false} onLayout={(e) => (measure(), onLayout?.(e))} />
}

/** Locul gol pe care tema îl lasă hărții mici; harta o desenează MiniFloat, deasupra. */
export const MiniSlot = ({ screen, width, height }: { screen: MiniScreen; width: number; height: number }) => (
  <Measured store={slots[screen]} pointerEvents="none" style={{ width, height }} />
)

/** Alerta de pe ecran: harta mutată peste ea se ascunde cât timp alerta e vizibilă. */
export const AlertArea = (p: ViewProps) => <Measured store={alertArea} {...p} />

/** harta mică a fost mutată de pe locul temei, în orientarea asta */
export const useMiniMoved = (screen: MiniScreen, portrait: boolean) => !!useSettings().miniMapPos?.[screen]?.[portrait ? 'portrait' : 'landscape']

const HOLD_MS = 320
const SLOP = 6
/** peste atât, degetul a tras, nu a apăsat */
const TAP_SLOP = 24
const buzz = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
const EDGE = 4

/** ce pune harta mică pe Pressable-ul ei */
export interface MiniTouch {
  onPress: (e: GestureResponderEvent) => void
  onLongPress: () => void
  delayLongPress: number
}

/**
 * Harta mică peste tot ecranul: pe locul lăsat de temă sau acolo unde a fost dusă. Ții apăsat pe ea, se
 * ridică și merge după deget. E mereu aceeași hartă în arbore, deci mutarea nu o încarcă din nou.
 */
export function MiniFloat({ screen, portrait, onPress, children }: { screen: MiniScreen; portrait: boolean; onPress: () => void; children: (width: number, height: number, touch: MiniTouch) => ReactNode }) {
  const win = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const key = portrait ? 'portrait' : 'landscape'
  const spot = useSettings().miniMapPos?.[screen]?.[key]
  const slot = useSyncExternalStore(slots[screen].subscribe, slots[screen].get)
  const alert = useSyncExternalStore(alertArea.subscribe, alertArea.get)

  const root = useRef<ComponentRef<typeof View>>(null)
  const [box, setBox] = useState({ x: 0, y: 0, w: win.width, h: win.height })
  const area = {
    x: insets.left + EDGE,
    y: insets.top + EDGE,
    w: Math.max(1, box.w - insets.left - insets.right - 2 * EDGE),
    h: Math.max(1, box.h - insets.top - insets.bottom - 2 * EDGE),
  }
  const rect = spot ? fromSpot(spot, area) : slot && { ...slot, x: slot.x - box.x, y: slot.y - box.y }

  // în repaus locul stă în left/top, nu în animație: altfel Pressable-ul își măsoară zona în locul vechi
  const shift = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current
  const [up, setUp] = useState(false)
  const finger = useRef({ x: 0, y: 0 })
  const drag = useRef<{ from: { x: number; y: number }; start: Rect; at: Rect } | null>(null)
  const dragged = useRef(false)
  const touchedAt = useRef(0)
  const touchedXY = useRef({ x: 0, y: 0 })

  const x = rect?.x
  const y = rect?.y
  useLayoutEffect(() => {
    if (!drag.current) shift.setValue({ x: 0, y: 0 })
  }, [x, y, shift])
  // ecran rotit cu harta în mână: rămâne unde era salvată
  useEffect(() => {
    drag.current = null
    shift.setValue({ x: 0, y: 0 })
    setUp(false)
  }, [key, shift])

  if (!rect) return <View ref={root} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={onRoot} />

  function onRoot() {
    root.current?.measureInWindow((bx, by, w, h) => w > 0 && h > 0 && setBox((o) => (o.x === bx && o.y === by && o.w === w && o.h === h ? o : { x: bx, y: by, w, h })))
  }
  const at = (e: GestureResponderEvent) => {
    const f = e.nativeEvent.touches[0] ?? e.nativeEvent
    return { x: f.pageX, y: f.pageY }
  }
  // cu aplicația ocupată mișcările pot lipsi cu totul: contează unde s-a ridicat degetul, nu doar că s-a ridicat
  const pulled = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent
    return Math.hypot(pageX - touchedXY.current.x, pageY - touchedXY.current.y) > TAP_SLOP
  }
  const track = (e: GestureResponderEvent) => {
    finger.current = at(e)
  }
  const hold = () => {
    drag.current = { from: finger.current, start: rect, at: rect }
    dragged.current = true
    setUp(true)
    buzz()
  }
  const move = (e: GestureResponderEvent) => {
    const d = drag.current
    if (!d) return track(e)
    // al doilea deget nu trage harta după el
    if (e.nativeEvent.touches.length > 1) return
    const f = at(e)
    d.at = keepInside({ ...d.start, x: d.start.x + f.x - d.from.x, y: d.start.y + f.y - d.from.y }, area)
    shift.setValue({ x: d.at.x - d.start.x, y: d.at.y - d.start.y })
  }
  const end = (e: GestureResponderEvent, tap = false) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    setUp(false)
    // un deget ținut pe loc tot tremură puțin: asta nu e mutare
    if (Math.hypot(d.at.x - d.start.x, d.at.y - d.start.y) < SLOP) {
      shift.setValue({ x: 0, y: 0 })
      // cu aplicația ocupată, ridicarea degetului ajunge după termen: după ceasul atingerii a fost tot o apăsare
      if (tap && e.nativeEvent.timestamp - touchedAt.current < HOLD_MS && !pulled(e)) onPress()
      return
    }
    const next = toSpot(d.at, area)
    updateSettings((s) => ({ ...s, miniMapPos: { ...s.miniMapPos, [screen]: { ...s.miniMapPos?.[screen], [key]: next } } }))
  }
  const hidden = !up && !!spot && !!alert && overlaps(rect, { ...alert, x: alert.x - box.x, y: alert.y - box.y })
  return (
    <View ref={root} pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={onRoot}>
      <Animated.View
        pointerEvents={hidden ? 'none' : 'auto'}
        onTouchStart={(e) => {
          if (e.nativeEvent.touches.length > 1) return
          dragged.current = false
          touchedAt.current = e.nativeEvent.timestamp
          track(e)
          touchedXY.current = finger.current
        }}
        onTouchMove={move}
        onTouchEnd={(e) => end(e, true)}
        onTouchCancel={end}
        style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h, opacity: hidden ? 0 : 1, transform: [...shift.getTranslateTransform(), { scale: up ? 1.06 : 1 }] }}
      >
        {children(rect.w, rect.h, { onLongPress: hold, delayLongPress: HOLD_MS, onPress: (e) => (dragged.current || pulled(e) ? undefined : onPress()) })}
        {up && <View pointerEvents="none" style={st.held} />}
      </Animated.View>
    </View>
  )
}

const st = StyleSheet.create({
  held: { ...StyleSheet.absoluteFill, borderRadius: 16, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)' },
})
