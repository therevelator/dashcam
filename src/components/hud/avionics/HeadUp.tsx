import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import Svg, { G, Path, Text as SvgText } from 'react-native-svg'
import { t, windName } from '../../../i18n'
import { attitudeUp, currentTilt, watchAttitude } from '../../../lib/attitude'
import { IS_OLD_ANDROID } from '../../../lib/device'
import type { AppSettings } from '../../../lib/settings'
import { type LiveTele, vehicleFrame } from '../../../lib/telemetry'
import { at, circle, n } from '../dials/shapes'
import { dec } from '../dials/info'
import { type HudProps, NA } from '../types'
import { attitudeOk, bankAngle, carTilt, ease, focalOf, ladderY, noseOf, pathOf, rungs, type Spot, tape } from './core'
import { HEAD_H, type Hud } from './plan'

/**
 * HUD-ul verde: doar linii și cifre peste imagine, fără fundal. Fiecare linie are un contur închis, ca să se vadă
 * și pe cer alb, și noaptea. Ce înseamnă fiecare semn și din ce senzor vine: core.ts.
 *
 * Scara și benzile sunt desenate o dată și doar mutate / rotite; se redesenează abia când se depărtează de ce e pe ele.
 */
const GREEN = '#7dff72'
const RED = '#ff6557'
const SHADE = '#001a05'

/** cât de tare se vede: opacitatea și grosimea liniilor */
const LOOKS = { dim: { o: 0.6, w: 1.2 }, normal: { o: 0.92, w: 1.6 }, bright: { o: 1, w: 2.2 } } as const
type Look = { o: number; w: number; u: number }

interface Stroke {
  d: string
  color?: string
  fill?: boolean
  dash?: string
  /** față de grosimea obișnuită */
  k?: number
}
interface Word {
  x: number
  y: number
  text: string
  size: number
  anchor?: 'start' | 'middle' | 'end'
  color?: string
}

/** Linii și cuvinte cu contur închis; `x`, `y` = unde e originea lor în cutie. */
const Ink = memo(function Ink({ w, h, x = 0, y = 0, lines, words, look }: { w: number; h: number; x?: number; y?: number; lines: readonly Stroke[]; words?: readonly Word[]; look: Look }) {
  const sw = look.w * Math.sqrt(look.u)
  return (
    <Svg width={w} height={h} pointerEvents="none">
      <G x={x} y={y} opacity={look.o}>
        {lines.map((l, k) => (l.d ? <Path key={`s${k}`} d={l.d} fill="none" stroke={SHADE} strokeOpacity={0.78} strokeWidth={sw * (l.k ?? 1) + 2.2} strokeDasharray={l.dash} strokeLinejoin="round" /> : null))}
        {lines.map((l, k) => (l.d ? <Path key={k} d={l.d} fill={l.fill ? (l.color ?? GREEN) : 'none'} stroke={l.color ?? GREEN} strokeWidth={sw * (l.k ?? 1)} strokeDasharray={l.dash} strokeLinejoin="round" /> : null))}
        {words?.map((q, k) => {
          const place = { x: q.x, y: q.y + q.size * 0.36, fontSize: q.size, fontWeight: '700', textAnchor: q.anchor ?? 'middle' } as const
          return (
            <G key={k}>
              <SvgText {...place} fill={SHADE} stroke={SHADE} strokeOpacity={0.78} strokeWidth={2.6}>
                {q.text}
              </SvgText>
              <SvgText {...place} fill={q.color ?? GREEN}>
                {q.text}
              </SvgText>
            </G>
          )
        })}
      </G>
    </Svg>
  )
})

const Box = ({ x, y, w, h, clip, children }: { x: number; y: number; w: number; h: number; clip?: boolean; children: ReactNode }) => (
  <View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: w, height: h, overflow: clip ? 'hidden' : 'visible' }}>
    {children}
  </View>
)

/** minusul adevărat, ca pe scara din avion */
const signed = (v: number) => (v < 0 ? `−${-v}` : String(v))

/** Scara de tangaj și orizontul, rotite după ruliu. */
const Ladder = memo(function Ladder({ g, focal, pitch, roll, look }: { g: Hud; focal: number; pitch: number; roll: number; look: Look }) {
  const { u } = look
  const { clip, R } = g
  // desenată pentru tangajul rotunjit la 2°; restul e o mutare de câteva puncte
  const drawn = Math.round(pitch / 2) * 2
  const reach = Math.hypot(clip.w / 2, Math.max(g.cy - clip.y, clip.y + clip.h - g.cy))
  const far = reach + focal * 0.04
  const half = Math.max(R * 1.3, 60 * u)
  const { lines, words } = useMemo(() => {
    const [a, b] = [R * 0.3, R * 0.62]
    const tick = 6 * u
    let up = ''
    let down = ''
    const words: Word[] = []
    const size = 10.5 * u
    // o treaptă tăiată pe jumătate de marginea geamului nu se mai desenează
    const spare = 9 * u + focal * 0.018
    for (const { elev, y } of rungs(focal, drawn, far)) {
      if (y < clip.y - g.cy + spare || y > clip.y + clip.h - g.cy - spare) continue
      // capetele arată spre orizont; sub orizont treptele sunt întrerupte
      const e = elev > 0 ? tick : -tick
      const d = `M${n(-b)},${n(y + e)} V${n(y)} H${n(-a)} M${n(a)},${n(y)} H${n(b)} V${n(y + e)} `
      if (elev > 0) up += d
      else down += d
      for (const s of [-1, 1] as const) words.push({ x: s * (b + 4 * u), y, size, text: signed(elev), anchor: s < 0 ? 'end' : 'start' })
    }
    const y0 = ladderY(focal, 0, drawn)
    const sky = Math.abs(drawn) < 75 && Math.abs(y0) <= far ? `M${n(-half)},${n(y0)} H${n(-R * 0.26)} M${n(R * 0.26)},${n(y0)} H${n(half)}` : ''
    return { lines: [{ d: up }, { d: down, dash: `${n(5 * u)} ${n(3.4 * u)}` }, { d: sky, k: 1.25 }], words }
  }, [R, u, focal, drawn, far, half, clip.y, clip.h, g.cy])
  const shift = ladderY(focal, 0, pitch) - ladderY(focal, 0, drawn)
  const [w, h] = [2 * half + 8 * u, 2 * far]
  return (
    <Box {...clip} clip>
      <View style={{ position: 'absolute', left: g.cx - clip.x - w / 2, top: g.cy - clip.y - h / 2, width: w, height: h, transform: [{ rotate: `${-roll}deg` }, { translateY: shift }] }}>
        <Ink w={w} h={h} x={w / 2} y={h / 2} lines={lines} words={words} look={look} />
      </View>
    </Box>
  )
})

/** Bandă verticală (viteză, altitudine): gradațiile trec prin dreptul casetei cu valoarea. */
const Tape = memo(function Tape({ g, side, v, per, step, min, limit = 0, look }: { g: Hud; side: -1 | 1; v: number | null; per: number; step: number; min?: number; limit?: number; look: Look }) {
  const { u } = look
  const { half } = g
  const every = step === 5 ? 2 : 5
  const span = step * every
  const mid = v == null ? null : Math.round(v / span) * span
  const extra = span * per
  const W = 52 * u
  const line = side < 0 ? W - 6 * u : 6 * u
  const H = 2 * (half + extra)
  // cifrele se văd întregi sau deloc: nici tăiate la capăt, nici sub casetă
  const room = v == null || mid == null ? '' : tape(v, half - 4 * u, per, step, every, min).filter((k) => k.big && Math.abs(k.at) > 21 * u).map((k) => k.v).join()
  const { ticks, words } = useMemo(() => {
    if (mid == null) return { ticks: [] as Stroke[], words: [] as Word[] }
    const seen = room.split(',')
    let d = ''
    const words: Word[] = []
    const list = tape(mid, half + extra, per, step, every, min)
    for (const k of list) {
      const y = H / 2 - k.at
      d += `M${n(line)},${n(y)} h${n(side * (k.big ? 9 : 5) * u)} `
      if (k.big && seen.includes(String(k.v))) words.push({ x: line + side * 12 * u, y, size: 10.5 * u, text: String(k.v), anchor: side < 0 ? 'end' : 'start' })
    }
    const y = (q: number) => Math.max(0, Math.min(H, H / 2 - (q - mid) * per))
    const foot = min == null ? H : y(min)
    const ticks: Stroke[] = [{ d: `M${n(line)},0 V${n(foot)}` }, { d }]
    // peste limita de viteză scara e roșie, ca la viteza maximă din avion
    if (limit > 0 && y(limit) > 0) ticks.push({ d: `M${n(line + side * 2.4 * u)},0 V${n(y(limit))}`, color: RED, k: 2.4 })
    return { ticks, words }
  }, [mid, half, extra, per, step, every, min, limit, line, side, u, H, room])
  if (v == null || mid == null) return null
  const top = g.cy - half
  const x = g.cx + side * g.side - line
  const y = half - H / 2 + (v - mid) * per
  return (
    <>
      <Box x={x} y={top} w={W} h={2 * half} clip>
        <View style={{ transform: [{ translateY: y }] }}>
          <Ink w={W} h={H} lines={ticks} words={words} look={look} />
        </View>
      </Box>
    </>
  )
})

/** Banda direcției: crește spre dreapta, cu literele punctelor cardinale. */
const Heading = memo(function Heading({ g, v, look }: { g: Hud; v: number; look: Look }) {
  const { u } = look
  const per = 2.2 * u
  const mid = Math.round(v / 15) * 15
  const extra = 15 * per
  const W = 2 * (g.headHalf + extra)
  const { lines, words } = useMemo(() => {
    let d = ''
    const words: Word[] = []
    for (const k of tape(mid, W / 2 / per, per, 5, 3)) {
      const x = W / 2 + k.at
      d += `M${n(x)},${n(22 * u)} v${n((k.big ? -7 : -4) * u)} `
      const deg = ((k.v % 360) + 360) % 360
      if (k.big) words.push({ x, y: 7.5 * u, size: (deg % 90 ? 9.5 : 12) * u, text: deg % 90 ? String(deg).padStart(3, '0') : windName(deg) })
    }
    return { lines: [{ d }], words }
  }, [mid, W, per, u])
  return (
    <Box x={g.cx - g.headHalf} y={g.head} w={2 * g.headHalf} h={24 * u} clip>
      <View style={{ transform: [{ translateX: g.headHalf - W / 2 - (v - mid) * per }] }}>
        <Ink w={W} h={24 * u} lines={lines} words={words} look={look} />
      </View>
    </Box>
  )
})

interface Live {
  pitch: number | null
  roll: number
  nose: Spot | null
  path: Spot | null
  speed: number | null
  alt: number | null
  head: number | null
}
const OFF: Live = { pitch: null, roll: 0, nose: null, path: null, speed: null, alt: null, head: null }
const TICK_MS = IS_OLD_ANDROID ? 100 : 50

const moved = (a: number | null, b: number | null, by: number) => (a == null || b == null ? a !== b : Math.abs(a - b) >= by)
const jumped = (a: Spot | null, b: Spot | null) => moved(a?.x ?? null, b?.x ?? null, 0.4) || moved(a?.y ?? null, b?.y ?? null, 0.4)

/** Valorile vii, de 20 de ori pe secundă; se redesenează doar dacă s-a mișcat ceva cât să se vadă. */
function useLive(p: HudProps, speed: number | null, focal: number): Live {
  const [live, setLive] = useState<Live>(OFF)
  const now = useRef({ p, speed, focal })
  now.current = { p, speed, focal }
  useEffect(() => {
    const unwatch = watchAttitude()
    const id = setInterval(() => {
      const { p, speed, focal } = now.current
      const d = p.deck
      const tilt = currentTilt()
      const ok = attitudeOk(tilt)
      const up = attitudeUp()
      const { level } = vehicleFrame.s
      const forward = vehicleFrame.forward
      setLive((o) => {
        const next: Live = {
          pitch: ok ? tilt.pitch : null,
          roll: ok ? tilt.roll : 0,
          nose: ok ? noseOf(level, forward, tilt.base, focal) : null,
          path: ok ? pathOf({ speed: d?.speedMs ?? null, forward, up, grade: d?.grade ?? null, climb: carTilt(up, level, forward)?.pitch ?? null, base: tilt.base, focal }) : null,
          speed: ease(o.speed, speed, 0.15),
          alt: ease(o.alt, d?.altitude ?? null, 0.1),
          head: ease(o.head, d?.heading ?? null, 0.12, true),
        }
        return moved(o.pitch, next.pitch, 0.06) || moved(o.roll, next.roll, 0.1) || moved(o.speed, next.speed, 0.05) || moved(o.alt, next.alt, 0.1) || moved(o.head, next.head, 0.1) || jumped(o.nose, next.nose) || jumped(o.path, next.path) ? next : o
      })
    }, TICK_MS)
    return () => {
      clearInterval(id)
      unwatch()
    }
  }, [])
  return live
}

export function HeadUp({ p, g, u, tele, level, W, H, compass }: { p: HudProps; g: Hud; u: number; tele: LiveTele | null; level: Exclude<AppSettings['avionicsHud'], 'off'>; W: number; H: number; /** busola e pornită din meniu */ compass: boolean }) {
  const look = useMemo((): Look => ({ ...LOOKS[level], u }), [level, u])
  const lens = p.optics
  const focal = focalOf(W, H, lens?.aspect ?? 16 / 9, lens?.zoom ?? 1, lens?.lens)
  const speed = p.speed != null && p.speed !== NA ? Number(p.speed) : null
  const v = useLive(p, speed, focal)
  const { cx, cy, R, side } = g
  const box = { w: 46 * u, h: 26 * u }

  /** ce nu se mișcă: vizorul, colțarele, casetele, scara de înclinare */
  const fixed = useMemo(() => {
    const cross = [0, 90, 180, 270]
    const ray = (a: number, from: number, to: number) => `M${at(0, R * from, a)} L${at(0, R * to, a)} `
    const bar = (a: number, f: number, s: number) => {
      const [x, y] = at(0, R * f, a)
      const [q, z] = a % 180 ? [s, 0] : [0, s]
      return `M${n(x - q)},${n(y - z)} L${n(x + q)},${n(y + z)} `
    }
    const [X, Y, l] = [R * 1.3, R * 1.13, R * 0.22]
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${n(a * X)},${n(b * (Y - l))} V${n(b * Y)} H${n(a * (X - l))} `).join('')
    const bank = [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].map((a) => ray(a - 90, 1.02, a % 30 ? 1.07 : 1.12)).join('')
    const dots = [45, 135, 225, 315].map((a) => [0.34, 0.68].map((f) => circle(...at(0, R * f, a), 1 * u)).join(' ')).join(' ')
    const lines: Stroke[] = [
      { d: `${circle(0, 0, R)} ${circle(0, 0, R * 0.5)} ${circle(0, 0, R * 0.115)}` },
      { d: cross.map((a) => ray(a, 0.115, 0.32) + ray(a, 0.42, 0.58) + (a === 270 ? ray(a, 0.86, 1.0) : ray(a, 0.76, 1.2)) + bar(a, 0.22, 3.4 * u) + (a === 270 ? '' : bar(a, 0.76, 4.4 * u))).join('') },
      { d: bank },
      { d: corners },
      { d: `${dots} ${circle(0, 0, 0.9 * u)}`, fill: true, k: 0.5 },
    ]
    return lines
  }, [R, u])

  const speedText = speed == null ? '– – –' : p.speed ?? ''
  const alt = p.deck?.altitude ?? null
  const words: Word[] = []
  const frames: Stroke[] = []
  const tag = (s: -1 | 1, value: string, unit: string, color?: string) => {
    // casetele stau în afara scării, cu vârful spre valoarea curentă
    const x0 = s * (side + 9 * u)
    const x1 = x0 + s * box.w
    const e = x0 + s * 5 * u
    const h = box.h / 2
    frames.push({ d: `M${n(x0)},0 L${n(e)},${n(-5 * u)} V${n(-h)} H${n(x1)} V${n(h)} H${n(e)} V${n(5 * u)} Z`, color })
    frames.push({ d: `M${n(s * (side - 3 * u))},0 l${n(-s * 7 * u)},${n(-4.4 * u)} v${n(8.8 * u)} Z`, fill: true })
    const c = (e + x1) / 2
    words.push({ x: c, y: -4 * u, size: (value.length > 3 ? 13 : 14.5) * u, text: value, color }, { x: c, y: 7.5 * u, size: 8 * u, text: unit, color })
  }
  const showSpeed = p.speed != null
  if (showSpeed) tag(-1, speedText, p.speedUnit, p.speedColor && speed != null ? RED : undefined)
  tag(1, alt == null ? '– – –' : String(Math.round(alt)), 'm')
  // numele scărilor, deasupra lor: viteză față de sol, altitudine
  const cap = -g.half - 7 * u
  if (showSpeed) words.push({ x: -side, y: cap, size: 9 * u, text: 'GS' }) // i18n-ignore
  words.push({ x: side, y: cap, size: 9 * u, text: 'ALT' }) // i18n-ignore
  const noGps = !p.gps && !!p.gpsStale
  if (showSpeed && speed == null && noGps) words.push({ x: -side - 30 * u, y: 21 * u, size: 8.5 * u, text: t('FĂRĂ GPS') })
  // factorul de sarcină: 1 în repaus, ca în avion (cadranul de jos arată abaterea, ca în celelalte teme)
  if (p.gforce !== undefined) words.push({ x: R * 1.3 + 8 * u, y: R * 1.13 + 9 * u, size: 11 * u, text: `${tele ? dec(1 + tele.vert) : NA} G` }) // i18n-ignore
  // camera din habitaclu nu privește drumul: orizontul ei n-ar însemna nimic
  const road = lens?.road !== false
  if (v.pitch == null && road) words.push({ x: 0, y: -R * 0.68, size: 10 * u, text: t('FĂRĂ ORIZONT') })
  if (compass) {
    const y = g.head - cy
    frames.push({ d: `M0,${n(y + 23 * u)} l${n(-4.6 * u)},${n(7 * u)} h${n(9.2 * u)} Z`, fill: true })
    const heading = p.deck?.heading
    words.push({ x: 0, y: y + 36 * u, size: 10.5 * u, text: heading == null ? `HDG ${NA}` : `${p.deck?.headingSrc === 'mag' ? 'HDG' : 'TRK'} ${String(((Math.round(heading) % 360) + 360) % 360).padStart(3, '0')}°` }) // i18n-ignore
  }
  // semnele care se mută: spre cer, botul mașinii, vectorul de drum
  const marks: Stroke[] = []
  if (v.pitch != null && road) {
    const a = bankAngle(v.roll) - 90
    marks.push({ d: `M${at(0, R * 0.985, a)} L${at(0, R * 0.87, a - 4.5)} L${at(0, R * 0.87, a + 4.5)} Z`, fill: Math.abs(v.roll) <= 60 })
    const { x: X, y: Y, w, h } = g.clip
    const seen = (q: Spot | null): q is Spot => !!q && cx + q.x > X + 12 * u && cx + q.x < X + w - 12 * u && cy + q.y > Y + 8 * u && cy + q.y < Y + h - 8 * u
    if (seen(v.nose)) {
      const { x, y } = v.nose
      const s = R * 0.085
      marks.push({ d: `M${n(x - 4 * s)},${n(y)} H${n(x - 1.8 * s)} L${n(x - 0.9 * s)},${n(y + 1.6 * s)} L${n(x)},${n(y)} L${n(x + 0.9 * s)},${n(y + 1.6 * s)} L${n(x + 1.8 * s)},${n(y)} H${n(x + 4 * s)}` })
    }
    if (seen(v.path)) {
      const { x, y } = v.path
      const s = Math.max(4.5 * u, R * 0.075)
      marks.push({ d: `${circle(x, y, s)} M${n(x - s)},${n(y)} h${n(-1.7 * s)} M${n(x + s)},${n(y)} h${n(1.7 * s)} M${n(x)},${n(y - s)} v${n(-1.2 * s)}`, k: 1.3 })
    }
  }
  const area = { x: cx - side - 62 * u, y: g.head, w: 2 * side + 124 * u, h: Math.max(cy - g.head + R * 1.13 + 18 * u, HEAD_H * u) }
  const frame = (lines: readonly Stroke[], w?: readonly Word[]) => (
    <Box {...area}>
      <Ink w={area.w} h={area.h} x={cx - area.x} y={cy - area.y} lines={lines} words={w} look={look} />
    </Box>
  )
  return (
    <View pointerEvents="none" accessible accessibilityLabel={t('Overlay HUD')} style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }}>
      {v.pitch != null && road && <Ladder g={g} focal={focal} pitch={v.pitch} roll={v.roll} look={look} />}
      {frame(fixed)}
      {frame(frames, words)}
      {marks.length > 0 && frame(marks)}
      {showSpeed && <Tape g={g} side={-1} v={v.speed} per={R / 25} step={5} min={0} limit={p.deck?.limit ?? p.speedLimit} look={look} />}
      <Tape g={g} side={1} v={v.alt} per={R / 100} step={10} look={look} />
      {compass && v.head != null && <Heading g={g} v={v.head} look={look} />}
    </View>
  )
}

