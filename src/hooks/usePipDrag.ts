import { useEffect, useMemo, useRef } from 'react'
import { Animated, PanResponder } from 'react-native'

import { getSettings, updateSettings } from '../lib/settings'

interface Frame {
  right: number
  top: number
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

type Pos = NonNullable<ReturnType<typeof getSettings>['pipPos']>
interface PosStore {
  get: () => Pos | undefined
  set: (key: 'portrait' | 'landscape', pos: { x: number; y: number }) => void
}

const FRONT_POS: PosStore = {
  get: () => getSettings().pipPos,
  set: (k, pos) => updateSettings((s) => ({ ...s, pipPos: { ...s.pipPos, [k]: pos } })),
}

/**
 * Chenarul cu camera din față se mută cu degetul. Preview-ul rămâne montat în același loc din
 * arbore (doar un translate pe el), iar tragerea o prinde un mâner transparent peste el, deasupra
 * zonei de „tap = salvează”. Poziția se ține separat pentru portret și landscape, ca fracție din
 * spațiul liber, deci rămâne pe ecran și la rotire sau la altă temă. `store` = unde se ține poziția
 * (implicit camera din față; chenarul GoPro o are pe a lui).
 */
export function usePipDrag(frame: Frame, winW: number, winH: number, portrait: boolean, store: PosStore = FRONT_POS) {
  const key: 'portrait' | 'landscape' = portrait ? 'portrait' : 'landscape'
  const margin = 4
  const baseLeft = winW - frame.right - frame.width
  const baseTop = frame.top
  const maxX = Math.max(margin, winW - frame.width - margin)
  const maxY = Math.max(margin, winH - frame.height - margin)

  // unde stă chenarul acum (stânga/sus, absolut), din poziția salvată sau cea implicită a temei
  const target = () => {
    const saved = store.get()?.[key]
    if (!saved) return { x: baseLeft, y: baseTop }
    return { x: margin + saved.x * (maxX - margin), y: margin + saved.y * (maxY - margin) }
  }

  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current
  const start = useRef({ x: 0, y: 0 })
  const geom = useRef({ baseLeft, baseTop, maxX, maxY, key })
  geom.current = { baseLeft, baseTop, maxX, maxY, key }

  // la rotire / temă / redimensionare, chenarul sare la poziția salvată pentru noua orientare
  useEffect(() => {
    const t = target()
    pan.setValue({ x: t.x - baseLeft, y: t.y - baseTop })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseLeft, baseTop, maxX, maxY, key])

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          pan.stopAnimation((v) => {
            start.current = v
          })
        },
        onPanResponderMove: (_, g) => {
          const { baseLeft: bl, baseTop: bt, maxX: mx, maxY: my } = geom.current
          pan.setValue({
            x: clamp(bl + start.current.x + g.dx, margin, mx) - bl,
            y: clamp(bt + start.current.y + g.dy, margin, my) - bt,
          })
        },
        onPanResponderRelease: (_, g) => {
          const { baseLeft: bl, baseTop: bt, maxX: mx, maxY: my, key: k } = geom.current
          const x = clamp(bl + start.current.x + g.dx, margin, mx)
          const y = clamp(bt + start.current.y + g.dy, margin, my)
          const pos = {
            x: mx > margin ? (x - margin) / (mx - margin) : 0,
            y: my > margin ? (y - margin) / (my - margin) : 0,
          }
          store.set(k, pos)
        },
      }),
    [pan, store],
  )

  return { transform: pan.getTranslateTransform(), panHandlers: responder.panHandlers }
}
