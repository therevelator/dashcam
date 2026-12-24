import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { type LayoutChangeEvent, type StyleProp, View, type ViewStyle } from 'react-native'

/**
 * Așezarea interfeței peste cameră fără suprapuneri.
 *
 * Fiecare temă își desenează blocurile fixe (starea sus, viteza / bara de jos, comenzile) și își
 * raportează marginile cu useSlot('top' | 'bottom'). Coloanele laterale (Parcare / Alerte, OBD,
 * forța g, zoom) stau în „banda” rămasă liberă între ele și se micșorează (FitBox) dacă nu încap,
 * în loc să intre peste alte elemente sau să iasă din ecran. Merge la fel pe orice ecran și în
 * orice orientare, fără poziții în procente.
 */

type Edge = 'top' | 'bottom'
type Block = { edge: Edge; x0: number; x1: number; y: number }
type Slots = { report: (id: string, b: Block | null) => void }
const SlotsCtx = createContext<Slots | null>(null)

/**
 * Blocurile raportate de temă. bandFor(x0, x1) = banda liberă pentru o coloană care ocupă
 * orizontal [x0, x1]: contează doar blocurile care se suprapun pe orizontală cu ea (viteza din
 * stânga-jos nu strică coloana de zoom din dreapta).
 */
export function useHudSlots() {
  const vals = useRef(new Map<string, Block>())
  const [, setRev] = useState(0)
  const slots = useMemo<Slots>(
    () => ({
      report: (id, b) => {
        const old = vals.current.get(id)
        if (!b) {
          if (!old) return
          vals.current.delete(id)
        } else {
          const r = { edge: b.edge, x0: Math.round(b.x0), x1: Math.round(b.x1), y: Math.round(b.y) }
          if (old && old.edge === r.edge && old.x0 === r.x0 && old.x1 === r.x1 && old.y === r.y) return
          vals.current.set(id, r)
        }
        setRev((n) => n + 1)
      },
    }),
    [],
  )
  const bandFor = (x0: number, x1: number) => {
    let top: number | null = null
    let bottom: number | null = null
    for (const b of vals.current.values()) {
      if (b.x1 <= x0 || b.x0 >= x1) continue
      if (b.edge === 'top') top = top == null ? b.y : Math.max(top, b.y)
      else bottom = bottom == null ? b.y : Math.min(bottom, b.y)
    }
    return { top, bottom }
  }
  return { slots, bandFor }
}

export function SlotsProvider({ slots, children }: { slots: Slots; children: ReactNode }) {
  return <SlotsCtx.Provider value={slots}>{children}</SlotsCtx.Provider>
}

/**
 * onLayout pentru un bloc fix al temei. 'top' = blocul ocupă ecranul de sus până la marginea lui
 * de jos; 'bottom' = blocul ocupă ecranul de la marginea lui de sus în jos. Blocul trebuie să fie
 * copil direct al ecranului (poziție absolută față de el), ca toate temele. active=false când
 * blocul nu e afișat.
 */
export function useSlot(edge: Edge, active = true) {
  const ctx = useContext(SlotsCtx)
  const id = useId()
  // blocul ascuns (sau demontat) nu mai ocupă loc
  useEffect(() => {
    if (!active) ctx?.report(id, null)
    return () => ctx?.report(id, null)
  }, [ctx, id, active])
  return useCallback(
    (e: LayoutChangeEvent) => {
      const { x, y, width, height } = e.nativeEvent.layout
      ctx?.report(id, { edge, x0: x, x1: x + width, y: edge === 'top' ? y + height : y })
    },
    [ctx, id, edge],
  )
}

/**
 * Cutie care își micșorează conținutul cât să încapă în ea (scale), în loc să-l taie sau să-l
 * lase să iasă din ecran. Conținutul se măsoară la mărimea lui firească (Yoga nu o limitează la
 * părinte); dacă încape, rămâne 1:1.
 * - implicit pe înălțime; horizontal = pe lățime; both = pe ambele (colțul din stânga sus fix)
 * - fill: conținutul ocupă toată cutia (pentru barele de comenzi cu spațiere egală)
 */
export function FitBox({
  style,
  contentStyle,
  horizontal,
  both,
  fill,
  origin,
  onWidth,
  onLayout,
  onScale,
  children,
}: {
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
  horizontal?: boolean
  both?: boolean
  fill?: boolean
  /** de unde se micșorează, ex. 'top left', 'top right', 'center' (centrat în cutie) */
  origin?: string
  /** lățimea cutiei (pentru cine vrea să știe cât loc ocupă) */
  onWidth?: (w: number) => void
  onLayout?: (e: LayoutChangeEvent) => void
  /** scara la care a ajuns conținutul (1 = încape); cine o primește poate ascunde ceva sub MIN_SCALE */
  onScale?: (k: number) => void
  children: ReactNode
}) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [nat, setNat] = useState({ w: 0, h: 0 })
  const fit = (b: number, n: number) => (b > 0 && n > b + 0.5 ? b / n : 1)
  const k = both ? Math.min(fit(box.w, nat.w), fit(box.h, nat.h)) : horizontal ? fit(box.w, nat.w) : fit(box.h, nat.h)
  const main = horizontal ? box.w : box.h
  const ready = box.w > 0 && nat.w > 0
  useEffect(() => {
    if (!ready || !onScale) return
    // la rotire cutia și conținutul se măsoară pe rând: o clipă scara e greșită și ar ascunde ce de fapt încape
    const id = setTimeout(() => onScale(k), 150)
    return () => clearTimeout(id)
  }, [k, ready, onScale])
  return (
    <View
      pointerEvents="box-none"
      style={[style, { flexDirection: horizontal || both ? 'row' : 'column' }, origin === 'center' && { justifyContent: 'center' }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        setBox({ w: Math.floor(width), h: Math.floor(height) })
        onWidth?.(Math.round(width))
        onLayout?.(e)
      }}
    >
      <View
        pointerEvents="box-none"
        onLayout={(e) => setNat({ w: Math.ceil(e.nativeEvent.layout.width), h: Math.ceil(e.nativeEvent.layout.height) })}
        style={[
          { flexShrink: 0 },
          // both: lățimea pe axa principală (nelimitată și în browser), înălțimea liberă
          both && { alignSelf: 'flex-start' },
          contentStyle,
          fill && main > 0 ? (horizontal ? { minWidth: main } : { minHeight: main }) : null,
          k < 1 ? { transform: [{ scale: k }], transformOrigin: origin ?? (horizontal ? 'left' : 'top') } : null,
        ]}
      >
        {children}
      </View>
    </View>
  )
}

/**
 * Ascunderea pe priorități: cât timp conținutul unei coloane ar trebui micșorat sub MIN_SCALE,
 * se mai ascunde câte un element (hide = câte; ordinea o decide coloana). La orice schimbare a
 * spațiului sau a elementelor (resetKey) se pornește iar de la zero.
 */
export function useHideOnOverflow(steps: number, resetKey: string, minScale: number) {
  const [state, setState] = useState({ key: resetKey, hide: 0 })
  const hide = state.key === resetKey ? state.hide : 0
  const onScale = useCallback(
    (k: number) => {
      setState((s) => {
        const cur = s.key === resetKey ? s.hide : 0
        if (k < minScale - 0.005 && cur < steps) return { key: resetKey, hide: cur + 1 }
        return s.key === resetKey ? s : { key: resetKey, hide: 0 }
      })
    },
    [steps, resetKey, minScale],
  )
  return { hide, onScale }
}
