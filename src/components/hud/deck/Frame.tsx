import { memo, useId, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { Skin } from './skins'

type Kind = 'card' | 'rail'

/** dreptunghi cu colțurile teșite (Neon) */
const chamfer = (w: number, h: number, c: number, o = 1) =>
  `M${o + c},${o} H${w - o - c} L${w - o},${o + c} V${h - o - c} L${w - o - c},${h - o} H${o + c} L${o},${h - o - c} V${o + c} Z`

/** Fundalul unui panou / al barei de comenzi, desenat după mărimea lui reală (fără imagini). */
export const Frame = memo(function Frame({ skin, kind = 'card', u }: { skin: Skin; kind?: Kind; u: number }) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const { w, h } = box
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 && h > 0 && (
        <Svg width={w} height={h}>
          {skin.id === 'neon' ? (
            <Neon w={w} h={h} u={u} kind={kind} color={skin.accent} />
          ) : (
            <Frost w={w} h={h} u={u} kind={kind} id={id} />
          )}
        </Svg>
      )}
    </View>
  )
})

type P = { w: number; h: number; u: number; kind: Kind }

function Frost({ w, h, u, kind, id }: P & { id: string }) {
  const r = Math.min(w, h) / 2 < 28 * u ? Math.min(w, h) / 2 : kind === 'rail' ? 28 * u : 16 * u
  return (
    <G>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor="#7b90a8" stopOpacity="0.72" />
          <Stop offset="0.45" stopColor="#3f4d60" stopOpacity="0.8" />
          <Stop offset="1" stopColor="#27313f" stopOpacity="0.88" />
        </LinearGradient>
      </Defs>
      <Rect x={0.75} y={0.75} width={w - 1.5} height={h - 1.5} rx={r} fill={`url(#${id})`} stroke="#ffffff" strokeOpacity={0.34} strokeWidth={1.2} />
    </G>
  )
}

function Neon({ w, h, u, kind, color }: P & { color: string }) {
  const c = 11 * u
  const d = chamfer(w, h, c, 3)
  const vertical = h > w
  // bare luminoase pe laturile scurte + hașura de pe marginea lungă, ca în schiță
  const bar = (vertical ? h : w) * (kind === 'rail' ? 0.2 : 0)
  const n = 9
  return (
    <G>
      <Path d={d} fill="#0a1822" fillOpacity={0.84} />
      <Path d={d} fill="none" stroke={color} strokeOpacity={0.14} strokeWidth={6} />
      <Path d={d} fill="none" stroke={color} strokeOpacity={0.3} strokeWidth={3.2} />
      <Path d={d} fill="none" stroke={color} strokeWidth={1.3} />
      {kind === 'card' ? (
        <>
          <Line x1={3} x2={3} y1={h * 0.36} y2={h * 0.64} stroke={color} strokeWidth={3.4} />
          <Line x1={w - 3} x2={w - 3} y1={h * 0.36} y2={h * 0.64} stroke={color} strokeWidth={3.4} />
          {Array.from({ length: n }, (_, i) => (
            <Line key={i} x1={w / 2 + (i - n / 2) * 4.5 * u} x2={w / 2 + (i - n / 2) * 4.5 * u + 3} y1={h - 3} y2={h - 7} stroke={color} strokeOpacity={0.55} strokeWidth={1.2} />
          ))}
        </>
      ) : (
        [0.17, 0.52].map((at) =>
          [3, (vertical ? w : h) - 3].map((e) =>
            vertical ? (
              <Line key={`${at}${e}`} x1={e} x2={e} y1={h * at} y2={h * at + bar} stroke={color} strokeWidth={4} />
            ) : (
              <Line key={`${at}${e}`} y1={e} y2={e} x1={w * at} x2={w * at + bar} stroke={color} strokeWidth={4} />
            ),
          ),
        )
      )}
    </G>
  )
}
