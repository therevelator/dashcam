import { memo, useId, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Stop, Text as SvgText } from 'react-native-svg'
import { dialBox, dialFace, dialLive, type Drawing, type Force, type Label, type Look, type Scale } from './art'

/** Text din segmente (segments.ts), cu o lumină slabă în jur. */
export const Led = memo(function Led({ seg, h, color, label }: { seg: { d: string; w: number; sw: number }; h: number; color: string; label: string }) {
  return (
    <View accessible accessibilityLabel={label}>
      <Svg width={seg.w} height={h} pointerEvents="none">
        <Path d={seg.d} fill="none" stroke={color} strokeWidth={seg.sw * 2.1} opacity={0.22} />
        <Path d={seg.d} fill="none" stroke={color} strokeWidth={seg.sw} />
      </Svg>
    </View>
  )
})

/** Pune pe ecran un desen din art.ts. */
export const Art = memo(function Art({ w, h, art, labels, ink, font }: { w: number; h: number; art: Drawing; labels?: Label[]; ink?: string; font?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (w <= 0 || h <= 0) return null
  const paint = (c?: string) => (!c ? 'none' : c.startsWith('@') ? `url(#${id}${c.slice(1)})` : c)
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <Defs>
        {art.grads.map((g) => {
          const stops = g.stops.map(([at, color, o], k) => <Stop key={k} offset={at} stopColor={color} stopOpacity={o ?? 1} />)
          return g.kind === 'r' ? (
            <RadialGradient key={g.id} id={id + g.id} cx="50%" cy="42%" rx="60%" ry="60%" fx="50%" fy="42%">
              {stops}
            </RadialGradient>
          ) : (
            <LinearGradient key={g.id} id={id + g.id} x1="0" y1="0" x2={g.kind === 'h' ? '1' : '0'} y2={g.kind === 'h' ? '0' : '1'}>
              {stops}
            </LinearGradient>
          )
        })}
      </Defs>
      <G>
        {art.shapes.map((s, k) =>
          s.d ? <Path key={k} d={s.d} fill={paint(s.fill)} stroke={paint(s.stroke)} strokeWidth={s.sw ?? 1} strokeDasharray={s.dash} opacity={s.o ?? 1} /> : null,
        )}
        {labels?.map((l) => (
          <SvgText key={l.text} x={l.x} y={l.y + l.size * 0.36} fontSize={l.size} fontWeight="600" fontFamily={font} fill={ink} textAnchor="middle">
            {l.text}
          </SvgText>
        ))}
      </G>
    </Svg>
  )
})

/** Ceasul: fața se desenează o singură dată, doar acul și arcul se schimbă cu valoarea. */
export function DialArt({ look, r, scale, value, color, limit, force }: { look: Look; r: number; scale: Scale; value: number | null; color: string; limit?: number; force?: Force }) {
  const s = dialBox(r)
  const cross = !!force
  const face = useMemo(() => dialFace(look, r, scale, cross), [look, r, scale, cross])
  const live = useMemo(() => dialLive(look, r, scale, value, color, limit, force), [look, r, scale, value, color, limit, force?.x, force?.y, force?.limit])
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Art w={s} h={s} art={face} labels={face.labels} ink={(cross && look.tick2) || look.tick} font={look.font} />
      <View style={StyleSheet.absoluteFill}>
        <Art w={s} h={s} art={live} />
      </View>
    </View>
  )
}
