import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'

/** Graficul mic cu istoricul vitezei. */
export function Spark({ data, w, h, color }: { data: readonly number[]; w: number; h: number; color: string }) {
  if (data.length < 2) return <View style={{ width: w, height: h }} />
  const max = Math.max(30, ...data)
  const pt = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 1.5 - (v / max) * (h - 3)).toFixed(1)}`)
  return (
    <Svg width={w} height={h}>
      <Path d={`M0,${h} L${pt.join(' L')} L${w},${h} Z`} fill={color} fillOpacity={0.28} />
      <Path d={`M${pt.join(' L')}`} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  )
}
