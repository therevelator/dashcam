import { memo, useId, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { Skin } from './skins'

type Kind = 'card' | 'rail'

/** dreptunghi cu colțurile teșite (Neon) */
const chamfer = (w: number, h: number, c: number, o = 1) =>
  `M${o + c},${o} H${w - o - c} L${w - o},${o + c} V${h - o - c} L${w - o - c},${h - o} H${o + c} L${o},${h - o - c} V${o + c} Z`

/** Fundalul unui panou / al barei de comenzi, desenat după mărimea lui reală (fără imagini). */
export const Frame = memo(function Frame({ skin, kind = 'card', u, index = 0 }: { skin: Skin; kind?: Kind; u: number; index?: number }) {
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
          ) : skin.id === 'cockpit' ? (
            <Cockpit w={w} h={h} u={u} kind={kind} skin={skin} index={index} id={id} />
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

function Cockpit({ w, h, u, kind, skin, index, id }: P & { skin: Skin; index: number; id: string }) {
  const r = Math.min(kind === 'rail' ? 26 * u : 18 * u, w / 2, h / 2)
  const o = 2.5
  const s = Math.min(h * 0.42, w * 0.35)
  // colțurile luminate alternează, ca muchiile cadranelor din schiță
  const tl = `M${o},${o + r + s * 0.5} V${o + r} A${r},${r} 0 0 1 ${o + r},${o} H${o + r + s}`
  const br = `M${w - o},${h - o - r - s * 0.5} V${h - o - r} A${r},${r} 0 0 1 ${w - o - r},${h - o} H${w - o - r - s}`
  const [a, b] = index % 2 ? [skin.accent, skin.accent2] : [skin.accent2, skin.accent]
  return (
    <G>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#1d2b36" stopOpacity="0.96" />
          <Stop offset="0.5" stopColor="#0e1820" stopOpacity="0.96" />
          <Stop offset="1" stopColor="#0a1218" stopOpacity="0.96" />
        </LinearGradient>
      </Defs>
      <Rect x={o} y={o} width={w - 2 * o} height={h - 2 * o} rx={r} fill={`url(#${id})`} stroke="#5f8a96" strokeOpacity={0.55} strokeWidth={1} />
      {[tl, br].map((d, i) => (
        <G key={i}>
          <Path d={d} fill="none" stroke={i ? b : a} strokeOpacity={0.25} strokeWidth={5} strokeLinecap="round" />
          <Path d={d} fill="none" stroke={i ? b : a} strokeWidth={1.8} strokeLinecap="round" />
        </G>
      ))}
    </G>
  )
}

/** Cockpit: planșa de bord din spatele panourilor, arcuită sus, până la marginile ecranului. */
export const Dashboard = memo(function Dashboard({ w, h, u }: { w: number; h: number; u: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (w <= 0 || h <= 0) return null
  const k = 12 * u
  const top = `M0,${k} C${w * 0.05},${k * 0.3} ${w * 0.1},1 ${w * 0.18},1 H${w * 0.82} C${w * 0.9},1 ${w * 0.95},${k * 0.3} ${w},${k}`
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#40515d" stopOpacity="0.96" />
          <Stop offset="0.12" stopColor="#1c2831" stopOpacity="0.95" />
          <Stop offset="1" stopColor="#0b1116" stopOpacity="0.97" />
        </LinearGradient>
      </Defs>
      <Path d={`${top} V${h} H0 Z`} fill={`url(#${id})`} />
      <Path d={top} fill="none" stroke="#9fb6c1" strokeOpacity={0.6} strokeWidth={1.4} />
    </Svg>
  )
})
