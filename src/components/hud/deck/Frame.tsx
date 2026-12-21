import { memo, useId, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { binnacle, column, consoleSide, dashBody, gauge, overhead, type Side } from './cockpitShapes'
import type { Skin } from './skins'

type Kind = 'card' | 'rail'

/** dreptunghi cu colțurile teșite (Neon) */
const chamfer = (w: number, h: number, c: number, o = 1) =>
  `M${o + c},${o} H${w - o - c} L${w - o},${o + c} V${h - o - c} L${w - o - c},${h - o} H${o + c} L${o},${h - o - c} V${o + c} Z`

/** Fundalul unui panou / al barei de comenzi, desenat după mărimea lui reală (fără imagini). */
export const Frame = memo(function Frame({ skin, kind = 'card', u, left = 'flat', right = 'flat' }: { skin: Skin; kind?: Kind; u: number; left?: Side; right?: Side }) {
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
            <Cockpit w={w} h={h} u={u} skin={skin} sides={[left, right]} id={id} />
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

/** Cadran de bord: forma vine din locul lui în cască (vezi cockpitShapes). */
function Cockpit({ w, h, u, skin, sides, id }: Omit<P, 'kind'> & { skin: Skin; sides: [Side, Side]; id: string }) {
  const { accent: amber, accent2: teal } = skin
  const defs = (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#1b2a35" />
        <Stop offset="0.5" stopColor="#0d171f" />
        <Stop offset="1" stopColor="#091016" />
      </LinearGradient>
    </Defs>
  )
  const [l, r] = sides
  const g = gauge(w, h, u, l, r)
  return (
    <G>
      {defs}
      <Path d={g.outline} fill={`url(#${id})`} stroke="#557b87" strokeOpacity={0.6} strokeWidth={1} />
      {l === 'slant' && (
        <>
          <Glow d={g.topLeft} color={teal} />
          <Glow d={g.bottomLeft} color={amber} />
          <Path d={g.ticks('left', 9, 5 * u)} fill="none" stroke={amber} strokeOpacity={0.55} strokeWidth={1.5 * u} />
        </>
      )}
      {r === 'slant' && (
        <>
          <Glow d={g.right} color={teal} />
          <Glow d={g.bottomRight} color={teal} />
        </>
      )}
      {l === 'bulge' && (
        <>
          <Glow d={g.left} color={teal} width={1.4} />
          <Path d={g.ticks('left', 7, 3 * u)} fill="none" stroke={teal} strokeOpacity={0.5} strokeWidth={1} />
        </>
      )}
      {r === 'bulge' && <Glow d={g.right} color={teal} width={1.4} />}
      {l === 'bulge' && r === 'bulge' && (
        <>
          <Glow d={g.topRight} color={amber} />
          <Glow d={g.bottomRight} color={amber} />
        </>
      )}
      {(l === 'dent' || r === 'dent') && (
        <>
          <Glow d={`M${w * 0.25},1.5 H${w * 0.75}`} color={teal} width={1.2} />
          <Glow d={`M${w * 0.25},${h - 1.5} H${w * 0.75}`} color={teal} width={1.2} />
        </>
      )}
    </G>
  )
}

/** linie luminoasă: un halou lat și transparent sub linia propriu-zisă */
function Glow({ d, color, width = 1.8 }: { d: string; color: string; width?: number }) {
  return (
    <>
      <Path d={d} fill="none" stroke={color} strokeOpacity={0.22} strokeWidth={width * 3.2} strokeLinecap="round" />
      <Path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </>
  )
}

/**
 * Cockpit: bordul mașinii, de la umerii planșei până la marginea de jos a ecranului. `x`, `cw`, `ch`
 * = locul căștii cu cadrane (sus, în desen); `low` = cât rămâne sub ea.
 */
export const Dashboard = memo(function Dashboard({ w, x, cw, ch, low, u }: { w: number; x: number; cw: number; ch: number; low: number; u: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (w <= 0 || cw <= 0 || ch <= 0) return null
  const h = ch + low
  const body = dashBody(w, h, u)
  const hood = binnacle(cw, ch, u, 0)
  const well = binnacle(cw, ch, u, 6 * u)
  const colH = low + 4 * u
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        <LinearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#465864" />
          <Stop offset="0.3" stopColor="#222f39" />
          <Stop offset="1" stopColor="#0c1217" />
        </LinearGradient>
        <LinearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#5d717e" />
          <Stop offset="0.12" stopColor="#33434e" />
          <Stop offset="1" stopColor="#1a242c" />
        </LinearGradient>
      </Defs>
      <Path d={body.outline} fill={`url(#${id}b)`} />
      <Path d={body.edge} fill="none" stroke="#a9bfca" strokeOpacity={0.5} strokeWidth={1.3} />
      <G transform={`translate(${x}, 0)`}>
        <Path d={hood.outline} fill={`url(#${id}h)`} />
        <Path d={hood.topEdge} fill="none" stroke="#c4d6df" strokeOpacity={0.75} strokeWidth={1.6} />
        <Path d={well.outline} fill="#070d12" stroke="#3d525e" strokeWidth={1} />
      </G>
      <G transform={`translate(0, ${h - colH})`}>
        <Path d={column(x + cw * 0.3, cw * 0.36, colH, u)} fill={`url(#${id}h)`} stroke="#a9bfca" strokeOpacity={0.5} strokeWidth={1} />
      </G>
    </Svg>
  )
})

/** Cockpit, landscape: consola cu butoane, lipită de marginea din dreapta a ecranului. */
export const Console = memo(function Console({ w, h, u, skin }: { w: number; h: number; u: number; skin: Skin }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const c = consoleSide(w, h, u)
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#1d2c36" stopOpacity="0.97" />
          <Stop offset="1" stopColor="#0b1217" stopOpacity="0.98" />
        </LinearGradient>
      </Defs>
      <Path d={c.outline} fill={`url(#${id})`} />
      <Path d={c.edge} fill="none" stroke="#6d95a3" strokeWidth={1.6} />
      <G transform="translate(-2, 0)">
        <Path d={c.strip} stroke={skin.accent} strokeWidth={3.4} />
      </G>
      <G transform="translate(2.5, 0)">
        <Path d={c.strip} stroke={skin.accent2} strokeWidth={1.8} />
      </G>
    </Svg>
  )
})

/** Cockpit, portret: consola de plafon cu butoanele, de la marginea de sus a ecranului. */
export const Overhead = memo(function Overhead({ w, h, u, skin }: { w: number; h: number; u: number; skin: Skin }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const c = overhead(w, h, u)
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#0b1217" stopOpacity="0.98" />
          <Stop offset="1" stopColor="#22313c" stopOpacity="0.97" />
        </LinearGradient>
      </Defs>
      <Path d={c.outline} fill={`url(#${id})`} />
      <Path d={c.edge} fill="none" stroke="#6d95a3" strokeWidth={1.6} />
      <Glow d={c.strip} color={skin.accent} />
    </Svg>
  )
})
