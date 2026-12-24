import * as Haptics from 'expo-haptics'
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react'
import { Animated, type GestureResponderEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { t as tr } from '../i18n'

const HOLD_MS = 320
const SLOP = 10
const SPRING = { useNativeDriver: true, speed: 22, bounciness: 5 }
/** cu degetul mai aproape de atât de margine, lista se derulează singură */
const EDGE = 56

const buzz = (kind: 'lift' | 'swap') =>
  void Haptics.impactAsync(kind === 'lift' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {})

/**
 * Apăsare lungă pe atingerile brute, fără Pressable: zona unui Pressable se măsoară după așezarea din
 * React, care nu știe unde au ajuns casetele mutate pe firul nativ.
 */
function useHold() {
  const w = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const cancel = () => {
    if (w.current) clearTimeout(w.current.timer)
    w.current = null
  }
  useEffect(() => cancel, [])
  return {
    begin: (e: GestureResponderEvent, fire: (x: number, y: number) => void) => {
      cancel()
      const { pageX: x, pageY: y, touches } = e.nativeEvent
      if (touches.length > 1) return
      w.current = { x, y, timer: setTimeout(() => ((w.current = null), fire(x, y)), HOLD_MS) }
    },
    /** degetul a plecat înainte de termen: e derulare, nu mutare */
    slip: (e: GestureResponderEvent) => {
      if (w.current && Math.hypot(e.nativeEvent.pageX - w.current.x, e.nativeEvent.pageY - w.current.y) > SLOP) cancel()
    },
    cancel,
  }
}

const moved = <T,>(list: readonly T[], from: number, to: number) => {
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

interface GridProps<T extends string> {
  items: readonly T[]
  cols: number
  tileW: number
  tileH: number
  gap: number
  /** ultima casetă ocupă restul rândului ei */
  lastW: number
  render: (item: T, w: number) => ReactNode
  label: (item: T) => string
  onPress?: (item: T) => (() => void) | undefined
  onOrder: (items: T[]) => void
}

/**
 * Grilă cu casete care se mută cu degetul: ții apăsat, caseta se ridică, o tragi, iar celelalte îi fac
 * loc pe parcurs. O mișcare fără apăsare lungă derulează lista ca de obicei. Poziția se schimbă pe firul
 * nativ, deci nu redesenează conținutul casetelor.
 */
export function DragGrid<T extends string>({ items, cols, tileW, tileH, gap, lastW, render, label, onPress, onOrder }: GridProps<T>) {
  // ordinea din timpul mutării; null = cea primită
  const [draft, setDraft] = useState<T[] | null>(null)
  const [held, setHeld] = useState<T | null>(null)
  const list = draft && draft.length === items.length && draft.every((x) => items.includes(x)) ? draft : items

  const box = useRef<ComponentRef<typeof View>>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const pos = useRef(new Map<T, Animated.ValueXY>()).current
  const lift = useRef(new Animated.Value(0)).current
  const view = useRef({ x: 0, y: 0, h: 0, scroll: 0 }).current
  const drag = useRef<{ item: T; list: T[]; dx: number; dy: number; px: number; py: number; timer: ReturnType<typeof setInterval> } | null>(null)

  const rows = Math.ceil(list.length / cols)
  const height = rows * tileH + (rows - 1) * gap
  const slot = (i: number) => ({ x: (i % cols) * (tileW + gap), y: Math.floor(i / cols) * (tileH + gap) })
  const at = (item: T, i: number) => {
    let v = pos.get(item)
    if (!v) pos.set(item, (v = new Animated.ValueXY(slot(i))))
    return v
  }

  // ecran rotit sau altă mărime: casetele trec direct la loc; altă ordine: alunecă
  const size = `${cols}|${tileW}|${tileH}`
  const lastSize = useRef(size)
  const order = list.join()
  useEffect(() => {
    const jump = lastSize.current !== size
    lastSize.current = size
    list.forEach((item, i) => {
      if (drag.current?.item === item) return
      if (jump) at(item, i).setValue(slot(i))
      else Animated.spring(at(item, i), { toValue: slot(i), ...SPRING }).start()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, size])

  // geometria de acum, pentru gestul în curs
  const geo = useRef({ cols, tileW, tileH, gap, height })
  geo.current = { cols, tileW, tileH, gap, height }

  const follow = () => {
    const d = drag.current
    if (!d) return
    const g = geo.current
    const x = d.px - view.x
    const y = d.py - view.y + view.scroll
    pos.get(d.item)?.setValue({ x: x - d.dx, y: y - d.dy })
    const col = Math.max(0, Math.min(g.cols - 1, Math.floor(x / (g.tileW + g.gap))))
    const row = Math.max(0, Math.floor(y / (g.tileH + g.gap)))
    const to = Math.min(d.list.length - 1, row * g.cols + col)
    const from = d.list.indexOf(d.item)
    if (to === from) return
    d.list = moved(d.list, from, to)
    setDraft(d.list)
    buzz('swap')
  }

  const hold = useHold()
  /** atingerea a mutat ceva: la ridicare nu mai e și apăsare */
  const dragged = useRef(false)
  const start = (item: T, px: number, py: number) => {
    if (drag.current || items.length < 2) return
    box.current?.measureInWindow((x, y, _w, h) => {
      if (drag.current) return
      Object.assign(view, { x, y, h })
      const i = list.indexOf(item)
      const p = slot(i)
      drag.current = {
        item,
        list: [...list],
        // caseta lată de la capăt se îngustează când pleacă de acolo: degetul rămâne pe ea
        dx: Math.min(px - x - p.x, tileW * 0.85),
        dy: py - y + view.scroll - p.y,
        px,
        py,
        timer: setInterval(() => {
          const d = drag.current
          if (!d) return
          const max = geo.current.height - view.h
          const top = d.py - view.y
          const step = top < EDGE ? -10 : top > view.h - EDGE ? 10 : 0
          const next = Math.max(0, Math.min(max, view.scroll + step))
          if (!step || max <= 0 || next === view.scroll) return
          view.scroll = next
          scroll.current?.scrollTo({ y: next, animated: false })
          follow()
        }, 16),
      }
      dragged.current = true
      setHeld(item)
      buzz('lift')
      Animated.spring(lift, { toValue: 1, ...SPRING }).start()
    })
  }

  const end = () => {
    hold.cancel()
    const d = drag.current
    if (!d) return
    clearInterval(d.timer)
    drag.current = null
    const i = d.list.indexOf(d.item)
    Animated.spring(at(d.item, i), { toValue: slot(i), ...SPRING }).start()
    Animated.spring(lift, { toValue: 0, ...SPRING }).start(() => {
      if (!drag.current) setHeld(null)
    })
    if (d.list.join() !== items.join()) onOrder(d.list)
  }
  useEffect(
    () => () => {
      if (drag.current) clearInterval(drag.current.timer)
      drag.current = null
    },
    [],
  )
  // ordinea salvată a ajuns înapoi: ciorna nu mai trebuie
  const given = items.join()
  useEffect(() => {
    if (!drag.current) setDraft(null)
  }, [given])

  return (
    <View
      ref={box}
      collapsable={false}
      style={{ flex: 1 }}
      onTouchMove={(e) => {
        const d = drag.current
        if (!d) return hold.slip(e)
        d.px = e.nativeEvent.pageX
        d.py = e.nativeEvent.pageY
        follow()
      }}
      onTouchEnd={end}
      onTouchCancel={end}
    >
      <ScrollView
        ref={scroll}
        scrollEnabled={!held}
        scrollEventThrottle={16}
        onScroll={(e) => {
          if (!drag.current) view.scroll = e.nativeEvent.contentOffset.y
        }}
        contentContainerStyle={{ height }}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
      >
        {/* ordinea din arbore rămâne fixă, altfel mutarea ar întrerupe atingerea */}
        {[...list].sort().map((item) => {
          const i = list.indexOf(item)
          const w = i === list.length - 1 ? lastW : tileW
          const up = held === item
          const press = onPress?.(item)
          return (
            <Animated.View
              key={item}
              onTouchStart={(e) => {
                dragged.current = false
                hold.begin(e, (x, y) => start(item, x, y))
              }}
              style={[
                StyleSheet.absoluteFill,
                { width: w, height: tileH, right: undefined, bottom: undefined, zIndex: up ? 2 : 0, elevation: up ? 12 : 0 },
                { transform: [...at(item, i).getTranslateTransform(), { scale: up ? lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) : 1 }] },
              ]}
            >
              <Pressable
                onPress={press && (() => (dragged.current ? undefined : press()))}
                accessibilityRole={press ? 'button' : undefined}
                accessibilityActions={[
                  ...(i > 0 ? [{ name: 'earlier', label: tr('Mută mai în față: {0}', { 0: label(item) }) }] : []),
                  ...(i < list.length - 1 ? [{ name: 'later', label: tr('Mută mai în spate: {0}', { 0: label(item) }) }] : []),
                ]}
                onAccessibilityAction={(e) => onOrder(moved(list, i, i + (e.nativeEvent.actionName === 'earlier' ? -1 : 1)))}
              >
                {render(item, w)}
                {up && <View pointerEvents="none" style={st.held} />}
              </Pressable>
            </Animated.View>
          )
        })}
      </ScrollView>
    </View>
  )
}

/**
 * O casetă mare care stă la un capăt sau la celălalt (sus / jos ori stânga / dreapta): ții apăsat și o
 * tragi dincolo de mijloc.
 */
export function DragSide({ atEnd, row, w, h, spanW, spanH, onSide, children }: { atEnd: boolean; /** se mută pe orizontală */ row: boolean; w: number; h: number; spanW: number; spanH: number; onSide: (atEnd: boolean) => void; children: ReactNode }) {
  const span = row ? spanW - w : spanH - h
  const base = (end: boolean) => (end ? Math.max(0, span) : 0)
  const v = useRef(new Animated.Value(base(atEnd))).current
  const [up, setUp] = useState(false)
  const drag = useRef<{ from: number; base: number; end: boolean } | null>(null)
  const last = useRef({ atEnd, row })
  useEffect(() => {
    const slide = last.current.atEnd !== atEnd && last.current.row === row
    last.current = { atEnd, row }
    if (drag.current) return
    if (slide) Animated.spring(v, { toValue: base(atEnd), ...SPRING }).start()
    else v.setValue(base(atEnd))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atEnd, span, row])
  const p = (e: GestureResponderEvent) => (row ? e.nativeEvent.pageX : e.nativeEvent.pageY)
  const hold = useHold()
  const end = () => {
    hold.cancel()
    const d = drag.current
    if (!d) return
    drag.current = null
    setUp(false)
    Animated.spring(v, { toValue: base(d.end), ...SPRING }).start()
  }
  return (
    <Animated.View
      onTouchStart={(e) =>
        hold.begin(e, (px, py) => {
          if (span <= 0) return
          drag.current = { from: row ? px : py, base: base(atEnd), end: atEnd }
          setUp(true)
          buzz('lift')
        })
      }
      onTouchMove={(e) => {
        const d = drag.current
        if (!d) return hold.slip(e)
        const x = Math.max(0, Math.min(span, d.base + p(e) - d.from))
        v.setValue(x)
        const far = x > span / 2
        if (far === d.end) return
        d.end = far
        buzz('swap')
        onSide(far)
      }}
      onTouchEnd={end}
      onTouchCancel={end}
      style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, zIndex: up ? 3 : 0, elevation: up ? 12 : 0, transform: row ? [{ translateX: v }] : [{ translateY: v }] }}
    >
      {children}
      {up && <View pointerEvents="none" style={st.held} />}
    </Animated.View>
  )
}

const st = StyleSheet.create({
  held: { ...StyleSheet.absoluteFill, borderRadius: 18, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
})
