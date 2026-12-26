import { type ReactNode, useState } from 'react'
import { type LayoutChangeEvent, type StyleProp, View, type ViewStyle } from 'react-native'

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
  children: ReactNode
}) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [nat, setNat] = useState({ w: 0, h: 0 })
  const fit = (b: number, n: number) => (b > 0 && n > b + 0.5 ? b / n : 1)
  const k = both ? Math.min(fit(box.w, nat.w), fit(box.h, nat.h)) : horizontal ? fit(box.w, nat.w) : fit(box.h, nat.h)
  const main = horizontal ? box.w : box.h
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
