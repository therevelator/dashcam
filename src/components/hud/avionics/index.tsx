import { Ionicons } from '@expo/vector-icons'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { topCutouts } from '../../../../modules/dashcam-storage/src'
import { useTopHole } from '../../../hooks/useTopHole'
import { t, useLang } from '../../../i18n'
import { attitudeUp, currentTilt, watchAttitude } from '../../../lib/attitude'
import { type ObdHudItem, obdFmt, obdValue, useObd } from '../../../lib/obd/obd'
import { useSettings } from '../../../lib/settings'
import { vehicleFrame } from '../../../lib/telemetry'
import { ObdWidgets } from '../../obd/ObdWidgets'
import { AlertSlot } from '../AlertSlot'
import { useDeckObd, useSmallGauges } from '../deck/data'
import { parkOf } from '../deck/FilmRail'
import { Brackets, type Icon, T } from '../deck/parts'
import { Limit } from '../deck/Rail'
import { deckSize, SKINS } from '../deck/skins'
import { TopBar, useTopBar } from '../deck/TopBar'
import { InfoBox } from '../dials'
import { dialBox, LINE, type Look, lookOf, type Scale } from '../dials/art'
import { CAR_ICONS } from '../dials/film'
import { dec, headingOf, type Line, useInfo, useTele, windOf } from '../dials/info'
import { at as polar } from '../dials/shapes'
import { Art } from '../dials/SvgArt'
import { type PillKey, SHORT_PILL, wingsOf } from '../dials/wings'
import { FitBox } from '../layout'
import { type HudProps, miniMapSize, NA } from '../types'
import { ALERT_MAX_W } from '../zones'
import { adiArt, BALL, BALL_DEG, ballArt, faceArt, flagsArt, frameArt, GAUGE_ICONS, needleArt, PAINT, panelArt, planeArt, platesOf, screenBox, screwsOf } from './art'
import { carTilt } from './core'
import { HeadUp } from './HeadUp'
import { Metal, Piece, PIECES } from './parts'
import { cockpit, hudOf, type RailKey } from './plan'
import Svg, { Path } from 'react-native-svg'

/**
 * Tema Avionics: carlinga unui avion vechi. Panoul e desenat (art.ts), așezarea vine din plan.ts, iar tot ce se vede
 * și se apasă e legat la aceleași valori și funcții ca în celelalte teme. HUD-ul verde de peste imagine: HeadUp.tsx.
 */
const SKIN = SKINS.avionics
const LOOK: Look = { ...lookOf('classic'), ink: '#ffb648', soft: '#c08a3e', hot: '#ffd38a', ok: '#9bdc74', warn: '#ff6a4a', big: PAINT.cream, note: PAINT.cream, impact: '#9bdc74', upper: false }

// scalele sunt constante: fața cadranului nu se redesenează la fiecare valoare
const KMH: Scale = { max: 180, step: 20, zones: true }
const MPH: Scale = { max: 140, step: 20, zones: true }
const RPM: Scale = { max: 7, step: 1 }
const G_LOW: Scale = { max: 1.6, step: 0.2, zones: true, text: (v) => (v ? dec(v) : '0') }
const G_HIGH: Scale = { max: 3.2, step: 0.4, zones: true, text: (v) => (v ? dec(v) : '0') }
const HEADING: Scale = { max: 360, step: 30, every: 3 }
const ALTITUDE: Scale = { max: 2500, step: 500 }
const gOf = (v: number | null | undefined) => (v == null ? NA : dec(v, 2))
const NO_ITEMS: readonly ObdHudItem[] = []
const NO_HISTORY: readonly number[] = []

const Place = ({ x, y, w, h, children }: { x: number; y: number; w: number; h: number; children: ReactNode }) => (
  <View pointerEvents="box-none" style={{ position: 'absolute', left: x, top: y, width: w, height: h }}>
    {children}
  </View>
)

export function AvionicsHud({ alertsOn, ...p }: HudProps & { alertsOn?: boolean }) {
  useLang()
  const win = useWindowDimensions()
  const { width: W, height: H } = win
  const portrait = H > W
  const settings = useSettings()
  const base = deckSize(W, H)
  const { u, pad, gap } = base
  const bar = useTopBar()
  const hole = useTopHole(W, H, portrait ? p.insets.top : 0)
  const wings = wingsOf(hole, W, p.insets.top, u)
  // bara de stare a telefonului e ascunsă: fără decupaj, placa începe chiar din marginea ecranului, altfel imediat sub el
  const clear = useMemo(() => (Platform.OS === 'android' ? topCutouts().length === 0 : p.insets.top < 44), [p.insets.top])
  const i = !portrait || wings ? p.insets : { ...p.insets, top: hole ? Math.min(p.insets.top, hole.y + hole.h) : clear ? 0 : p.insets.top }
  const park = parkOf(p)
  const wingAt = wings ? `${wings.cy}|${wings.bottom}` : ''
  const c = useMemo(
    () => cockpit({ width: W, height: H }, i, u, !!park, wings),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tot ce intră în calcul, ca valori simple
    [W, H, i.top, i.bottom, i.left, i.right, u, !!park, wingAt],
  )
  const [frame, panel, plates, screws] = useMemo(() => [frameArt(c, W, u), panelArt(c, W, H, u), platesOf(c, W, H, u), screwsOf(c, W, u)] as const, [c, W, H, u])
  const { rec } = c.cells
  const [barH, setBarH] = useState(0)
  const [zoomW, setZoomW] = useState(0)

  const tele = useTele()
  const items = useDeckObd(settings.obd.deck === 'auto' && !!p.obdKeys)
  const rpm = items?.length ? obdValue('rpm', 5000) : null
  const coolant = rpm != null ? items?.find((x) => x.key === 'coolant' && x.value != null) : undefined
  // ce arată deja turometrul nu se mai repetă pe afișaj
  const cells = items?.filter((x) => !(rpm != null && x.key === 'rpm') && x !== coolant) ?? NO_ITEMS
  const lines = useInfo(p, LOOK, cells, tele, { chip: false, rpm: rpm != null, brief: portrait })

  // pastilele de pe placa de sus; în portret stau pe lângă decupajul camerei sau, fără el, la fel de împărțite
  const edge = i.left + 8 * u
  const sides: { x: number; w: number; pills: PillKey[] }[] = !portrait
    ? []
    : wings
      ? [wings.left, wings.right].flatMap((w) => (w ? [w] : []))
      : [
          { x: edge, w: (W - i.left - i.right) / 2 - 12 * u, pills: ['rec', 'lens'] },
          { x: i.left + (W - i.left - i.right) / 2 + 4 * u, w: (W - i.left - i.right) / 2 - 12 * u, pills: ['map', 'ev'] },
        ]
  const away = portrait ? sides.flatMap((s) => s.pills) : undefined
  // landscape: un singur rând stă pe placă; ce se desface sub el coboară peste geam
  const barTop = portrait ? c.top + gap : i.top + 6 * u
  const over = portrait ? (barH > 0 ? barH + gap : 0) : Math.max(0, barTop + barH + 4 * u - c.top)

  const mapRoom = { w: portrait ? W - i.left - i.right - 2 * pad : c.cluster.w, h: c.cluster.y - c.top - over }
  let mini = p.map?.on && !p.map.moved ? miniMapSize(mapRoom.w, mapRoom.h, portrait, u) : null
  const mapX = i.left + pad
  const view = settings.avionicsHud
  let hud = view !== 'off' && !p.cameraOff ? hudOf(c, win, u, over) : null
  if (hud && mini && mapX + mini.width > hud.cx - hud.side - 58 * u) {
    // harta stă sub cercul mare sau, fără loc, măcar sub caseta vitezei; scara se oprește deasupra ei
    const under = c.cluster.y - gap - hud.cy
    const most = under - hud.R * 1.16 >= 84 * u ? under - hud.R * 1.16 : under - 30 * u
    if (most < mini.height) mini = most < 50 ? null : { width: Math.round((mini.width * most) / mini.height), height: Math.round(most) }
    if (mini) hud = hudOf(c, win, u, over, c.cluster.y - gap - mini.height)
  }

  const signs = p.speed != null && (p.signs || (p.speedLimit > 0 ? <Limit value={p.speedLimit} over={p.speedOver} u={u * 0.74} face="#efe6cd" /> : null))
  const glassW = c.glass.w - 2 * pad
  const alertW = Math.min(ALERT_MAX_W * (base.tablet ? u : 1), glassW - (portrait ? zoomW + pad : 0))
  const compass = settings.sensors.compass

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {hud && view !== 'off' && <HeadUp p={p} g={hud} u={u} tele={tele} level={view} W={W} H={H} compass={compass} />}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Art w={W} h={H} art={frame} />
        {portrait && rec && <Piece src={PIECES.bracket} x={rec.x + rec.w / 2 - 60 * u} y={c.top - 2 * u} w={120 * u} h={18 * u} />}
        {plates.map((q, k) => (
          <Metal key={k} {...q} turn={k + 1} shade={k ? 0 : 0.12} />
        ))}
        <View style={StyleSheet.absoluteFill}>
          <Art w={W} h={H} art={panel} />
        </View>
        {screws.map((q, k) => (
          <Piece key={k} src={PIECES.screws[q.kind]} x={q.x - q.r * 1.1} y={q.y - q.r * 1.1} w={q.r * 2.2} h={q.r * 2.2} />
        ))}
        <Piece src={portrait ? PIECES.caseP : PIECES.caseL} x={c.cluster.x} y={c.cluster.y} w={c.cluster.w} h={(c.cluster.w * (portrait ? 500 / 1480 : 454 / 1348))} />
      </View>

      {Object.entries(c.cells).map(([k, q]) => q && (
        <Place key={k} {...q}>
          <Key k={k as RailKey} p={p} w={q.w} h={q.h} u={u} portrait={portrait} />
        </Place>
      ))}

      <FirstDial p={p} r={c.r} x={c.dials[0]} y={c.cy} rpm={rpm} coolant={coolant} />
      <SpeedDial p={p} r={c.r} x={c.dials[1]} y={c.cy} compass={compass} />
      <Attitude p={p} r={c.r} x={c.dials[2]} y={c.cy} compass={compass} />
      <Lamps p={p} r={c.r} dials={c.dials} y={c.cy} u={u} />
      <Toggles p={p} at={c.keys} u={u} />
      <Display p={p} at={c.screen} lines={lines} u={u} />

      {sides.map((s, k) => (
        <FitBox key={s.pills.join()} horizontal origin={k ? 'right center' : 'left center'} style={{ position: 'absolute', left: s.x, width: s.w, top: c.pillsY - (SHORT_PILL * u) / 2, height: SHORT_PILL * u, justifyContent: k ? 'flex-end' : 'flex-start' }}>
          <TopBar p={p} skin={SKIN} u={u} brief bar={bar} wing={s.pills} />
        </FitBox>
      ))}

      {/* zoom-ul, cu semnele sub el */}
      <View pointerEvents="box-none" style={{ position: 'absolute', right: portrait ? i.right + 13 * u : c.rail + 12 * u, top: portrait ? c.top + 11 * u : i.top + 7 * u, alignItems: 'flex-end', gap: (portrait ? 9 : 12) * u }} onLayout={(e) => setZoomW(Math.round(e.nativeEvent.layout.width))}>
        {!!p.zoom && (
          <View pointerEvents="box-none">
            {p.zoom}
            <Brackets color="#8f9d76" u={u} />
          </View>
        )}
        {!!signs && <View pointerEvents="none">{signs}</View>}
      </View>

      <View pointerEvents="box-none" style={{ position: 'absolute', left: i.left + (portrait ? 13 : 22) * u, right: portrait ? i.right + 13 * u + (zoomW ? zoomW + 8 * u : 0) : c.rail + 12 * u + (zoomW ? zoomW + 10 * u : 0), top: barTop }} onLayout={(e) => setBarH(Math.round(e.nativeEvent.layout.height))}>
        <TopBar p={p} skin={SKIN} u={u} brief={portrait} bar={bar} away={away} />
      </View>

      {settings.obd.deck === 'info' && !!p.obdKeys?.length && (
        <FitBox style={{ position: 'absolute', left: i.left + pad + 4 * u, top: c.top + over + gap, height: Math.max(0, mapRoom.h - 2 * gap - (mini ? mini.height + gap : 0)) }} contentStyle={{ alignItems: 'flex-start' }} origin="top left">
          <ObdWidgets keys={p.obdKeys} onPress={p.onObd} maxW={Math.max(80, glassW - zoomW - pad)} />
        </FitBox>
      )}
      {mini && (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: mapX, top: c.cluster.y - gap - mini.height }}>
          {p.map?.view(mini.width, mini.height)}
        </View>
      )}
      {alertsOn && (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: c.glass.x + pad, top: c.top + over, width: glassW, bottom: 0 }}>
          <AlertSlot x={portrait ? 0 : (glassW - alertW) / 2} y={gap} w={alertW} k={base.tablet ? u : 1} engine={p.engineAlert} />
        </View>
      )}
    </View>
  )
}

/** Un buton de pe placă: tastă de metal, iar înregistrarea = capul roșu cu dungi galben-negru. */
function Key({ k, p, w, h, u, portrait }: { k: RailKey; p: HudProps; w: number; h: number; u: number; portrait: boolean }) {
  const park = parkOf(p)
  const rec = k === 'rec'
  // cu balama, placa roșie e mai înaltă decât lată și urcă puțin peste rost
  const tall = rec && portrait ? 299 / 260 : 1
  const s = Math.floor(rec ? Math.min(w - 2 * u, (portrait ? h + 6 * u : h - 4 * u) / tall, 78 * u) : Math.min(w - 8 * u, h - 10 * u, (portrait ? 45 : 50) * u))
  const lit = k === 'park' && !!park?.on
  const pale = portrait && k === 'park'
  const src = rec ? PIECES[`rec${portrait ? 'Hinge' : ''}${p.isRecording ? 'On' : ''}`] : lit ? PIECES.keyOn : pale ? PIECES.keyPale : PIECES.key
  const list: Record<RailKey, { label: string; go?: () => void; icon?: Icon }> = {
    set: { label: t('Setări'), go: p.onSettings, icon: 'menu' },
    quick: { label: t('Acces rapid'), go: p.onQuick, icon: 'options-outline' },
    rec: { label: p.isRecording ? t('Oprește') : t('Pornește'), go: p.onRecord },
    park: { label: park?.label ?? '', go: park?.go, icon: park?.on ? 'car-sport' : undefined },
    photo: { label: t('Fotografie'), go: p.onPhoto, icon: portrait ? 'camera-outline' : 'camera' },
    power: { label: p.cameraOff ? t('Pornește camera') : t('Oprește camera'), go: p.onCameraPower, icon: p.cameraOff ? 'videocam-off' : portrait ? 'videocam-outline' : 'videocam' },
  }
  const { label, go, icon } = list[k]
  const f = s * 0.5
  return (
    <Pressable onPress={go} hitSlop={2} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.95 : 1 }], opacity: pressed ? 0.8 : 1 })}>
      <View style={{ width: s, height: s * tall, marginTop: tall > 1 ? -5 * u : 0, paddingTop: tall > 1 ? s * 0.205 : 0, alignItems: 'center', justifyContent: 'center' }}>
        <Piece src={src} x={0} y={0} w={s} h={s * tall} />
        {rec ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s * 0.045 }}>
            <View style={{ width: s * 0.09, height: s * 0.09, borderRadius: p.isRecording ? s * 0.015 : s * 0.05, backgroundColor: p.isRecording ? '#ffffff' : '#ff9c8d' }} />
            <T size={s * (p.isRecording ? 0.155 : 0.175)} color="#ffffff" weight="800">
              {p.isRecording ? 'STOP' : 'REC'}
            </T>
          </View>
        ) : icon ? (
          <Ionicons name={icon} size={f} color={k === 'power' && p.cameraOff ? '#ff6a5c' : lit ? '#ffffff' : SKIN.icon} style={{ marginTop: -s * 0.02 }} />
        ) : (
          <View style={{ width: f * 0.86, height: f * 0.86, borderRadius: f * 0.2, borderWidth: f * 0.09, borderColor: SKIN.icon, alignItems: 'center', justifyContent: 'center' }}>
            <T size={f * 0.56} color={SKIN.icon} weight="800" style={{ lineHeight: f * 0.68 }}>
              P
            </T>
          </View>
        )}
      </View>
    </Pressable>
  )
}

/** Un cadran cu ac: scala, titlul de deasupra butucului și ce are dedesubt. */
function Gauge({ r, x, y, scale, value, color, limit, red, jet, onPress, label, children }: { r: number; x: number; y: number; scale: Scale; value: number | null; color: string; limit?: number; red?: number; jet?: boolean; onPress?: () => void; label?: string; children: ReactNode }) {
  const s = dialBox(r)
  const face = useMemo(() => faceArt(r, scale, red), [r, scale, red])
  const hand = useMemo(() => needleArt(r, scale, value, color, limit), [r, scale, value, color, limit])
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityLabel={label} accessibilityRole={onPress ? 'button' : undefined} style={{ position: 'absolute', left: x - s / 2, top: y - s / 2, width: s, height: s }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Art w={s} h={s} art={face} labels={face.labels} ink={PAINT.cream} />
        {jet && <Piece src={PIECES.jet} x={s / 2 - r * 0.29} y={s / 2 + r * 0.42} w={r * 0.58} h={r * 0.28} />}
      </View>
      {children}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Art w={s} h={s} art={hand} />
        <Piece src={PIECES.hub} x={s / 2 - r * 0.132} y={s / 2 - r * 0.142} w={r * 0.421} h={r * 0.289} />
      </View>
    </Pressable>
  )
}

/** un rând de text centrat pe cadran, la înălțimea `f` (raze față de centru); prea lung = se micșorează */
function Row({ r, f, w = 1, box, children }: { r: number; f: number; w?: number; box?: boolean; children: ReactNode }) {
  const c = dialBox(r) / 2
  const h = r * 0.25
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: c - (r * w) / 2, width: r * w, top: c + r * f - h / 2, height: h, justifyContent: 'center', ...(box && { borderRadius: r * 0.05, borderWidth: Math.max(0.7, r * 0.012), borderColor: '#6b6d64', backgroundColor: '#0d0e0c' }) }}>
      <FitBox horizontal origin="center" style={{ alignItems: 'center' }} contentStyle={{ paddingHorizontal: box ? r * 0.04 : 0 }}>
        {children}
      </FitBox>
    </View>
  )
}
const Txt = ({ r, size, color = PAINT.cream, children }: { r: number; size: number; color?: string; children: string }) => (
  <T size={r * size} color={color} weight="700" style={{ lineHeight: r * size * 1.2 }}>
    {children}
  </T>
)

/** Stânga: forța g cu maximul ei; cât vin date OBD, turația; cu forța g ascunsă din meniu, altitudinea. */
function FirstDial({ p, r, x, y, rpm, coolant }: { p: HudProps; r: number; x: number; y: number; rpm: number | null; coolant?: ObdHudItem }) {
  if (rpm != null)
    return (
      <Gauge r={r} x={x} y={y} scale={RPM} value={rpm / 1000} color={PAINT.orange} red={6} onPress={p.onObd} label={t('Turație')}>
        <Row r={r} f={-0.35} w={0.6}>
          <Txt r={r} size={0.2}>{obdFmt('rpm', rpm)}</Txt>
        </Row>
        <Row r={r} f={-0.19} w={0.56}>
          <Txt r={r} size={0.11}>RPM ×1000</Txt>
        </Row>
        {coolant && (
          <Row r={r} f={0.32} w={0.66} box>
            <Txt r={r} size={0.15}>{`${coolant.text} ${coolant.unit}`}</Txt>
          </Row>
        )}
      </Gauge>
    )
  if (p.gforce === undefined) {
    const alt = p.deck?.altitude ?? null
    return (
      <Gauge r={r} x={x} y={y} scale={ALTITUDE} value={alt == null ? null : Math.max(0, alt)} color={PAINT.orange} jet label={t('Altitudine')}>
        <Row r={r} f={-0.36} w={0.84}>
          <Txt r={r} size={0.22}>{alt == null ? NA : String(Math.round(alt))}</Txt>
        </Row>
        <Row r={r} f={-0.18} w={0.8}>
          <Txt r={r} size={0.12}>ALT m</Txt>
        </Row>
      </Gauge>
    )
  }
  const scale = p.gThreshold > 1.5 ? G_HIGH : G_LOW
  return (
    <Gauge r={r} x={x} y={y} scale={scale} value={p.gforce?.g ?? null} color={PAINT.orange} red={p.gThreshold > 0 ? p.gThreshold : undefined} jet onPress={p.onSensitivity} label={t('Forța g')}>
      <Row r={r} f={-0.38} w={0.6}>
        <Txt r={r} size={0.18}>{`${gOf(p.gforce?.g)} g`}</Txt>
      </Row>
      <Row r={r} f={-0.19} w={0.62}>
        <Txt r={r} size={0.11}>G-FORCE</Txt>
      </Row>
      <Row r={r} f={0.29} w={0.66} box>
        <Txt r={r} size={0.13}>{`MAX ${gOf(p.gforce?.peak)}`}</Txt>
      </Row>
    </Gauge>
  )
}

/** Mijloc: viteza GPS, cu semnul limitei pe scală; ascunsă din meniu, devine busolă. */
function SpeedDial({ p, r, x, y, compass }: { p: HudProps; r: number; x: number; y: number; compass: boolean }) {
  if (p.speed == null) {
    const h = compass ? headingOf(p) : null
    return (
      <Gauge r={r} x={x} y={y} scale={HEADING} value={h} color={PAINT.cream} label={t('Busolă')}>
        <Row r={r} f={0.34} w={0.76} box>
          <Txt r={r} size={0.18}>{h == null ? NA : `${h}° ${windOf(h)}`}</Txt>
        </Row>
      </Gauge>
    )
  }
  const v = p.speed === NA ? null : Number(p.speed)
  const limit = p.deck?.limit ?? p.speedLimit
  return (
    <Gauge r={r} x={x} y={y} scale={p.speedUnit === 'mph' ? MPH : KMH} value={v} color={PAINT.cream} limit={limit}>
      <Row r={r} f={-0.29} w={0.76}>
        <Txt r={r} size={0.12}>{t('VITEZĂ SOL')}</Txt>
      </Row>
      <Row r={r} f={0.33} w={0.56} box>
        <Txt r={r} size={0.23} color={p.speedColor ?? '#ffffff'}>{p.speed}</Txt>
      </Row>
      <Row r={r} f={0.55} w={0.6}>
        <Txt r={r} size={0.14}>{p.speedUnit}</Txt>
      </Row>
    </Gauge>
  )
}

/** înclinarea mașinii, dacă nivelul și axa sunt știute; altfel a telefonului */
function useLean() {
  const [v, setV] = useState<{ pitch: number; roll: number } | null>(null)
  useEffect(() => {
    const unwatch = watchAttitude()
    const id = setInterval(() => {
      const tilt = currentTilt()
      const own = carTilt(attitudeUp(), vehicleFrame.s.level, vehicleFrame.forward)
      const next = own ?? (tilt && tilt.roll != null ? { pitch: tilt.pitch, roll: tilt.roll } : null)
      setV((o) => (o && next && Math.abs(o.pitch - next.pitch) < 0.25 && Math.abs(o.roll - next.roll) < 0.4 ? o : next))
    }, 100)
    return () => {
      clearInterval(id)
      unwatch()
    }
  }, [])
  return v
}

/** Dreapta: orizontul artificial, direcția și cele patru indicatoare mici (OBD sau telefon). */
function Attitude({ p, r, x, y, compass }: { p: HudProps; r: number; x: number; y: number; compass: boolean }) {
  const s = dialBox(r)
  const c = s / 2
  const b = r * BALL
  const lean = useLean()
  const gauges = useSmallGauges(p.gps?.accuracy ?? null)
  const key = gauges.map((g) => `${g.v == null ? '' : g.v.toFixed(2)}${g.car ?? ''}`).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- desenul depinde doar de valorile din `key`
  const ring = useMemo(() => adiArt(r, gauges), [r, key])
  const ball = useMemo(() => ballArt(r), [r])
  const roll = lean ? Math.round(lean.roll * 2) / 2 : null
  const plane = useMemo(() => planeArt(r, roll), [r, roll])
  const h = compass ? headingOf(p) : null
  const size = r * 0.15
  const shift = ((lean ? Math.max(-60, Math.min(60, lean.pitch)) : 0) * b) / BALL_DEG
  return (
    <Pressable onPress={p.onObd} disabled={!p.onObd} accessibilityLabel={t('Înclinare')} style={{ position: 'absolute', left: x - c, top: y - c, width: s, height: s }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={{ position: 'absolute', left: c - b, top: c - b, width: 2 * b, height: 2 * b, borderRadius: b, overflow: 'hidden', backgroundColor: '#22241f' }}>
          {lean && (
            <View style={{ width: 2 * b, height: 2 * b, transform: [{ rotate: `${-lean.roll}deg` }] }}>
              <View style={{ position: 'absolute', left: 0, top: b - ball.h / 2, transform: [{ translateY: shift }] }}>
                <Art w={2 * b} h={ball.h} art={ball} labels={ball.labels} ink="#ffffff" />
              </View>
            </View>
          )}
        </View>
        <View style={StyleSheet.absoluteFill}>
          <Art w={s} h={s} art={ring} />
        </View>
        <View style={StyleSheet.absoluteFill}>
          <Art w={s} h={s} art={plane} />
        </View>
      </View>
      {gauges.map((g, k) => {
        const [a, f] = GAUGE_ICONS[k]
        const [ix, iy] = polar(c, r * f, a)
        return (
          <View key={k} accessible accessibilityLabel={g.label} style={{ position: 'absolute', left: ix - size / 2, top: iy - size / 2, width: size, height: size }}>
            {g.car ? (
              <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={CAR_ICONS[g.car]} fill="none" stroke={PAINT.cream} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
              </Svg>
            ) : (
              <Ionicons name={g.phone} size={size} color={PAINT.cream} />
            )}
          </View>
        )
      })}
      <Row r={r} f={0.5} w={0.6}>
        <Txt r={r} size={0.11}>{t('ÎNCLINARE')}</Txt>
      </Row>
      <Row r={r} f={0.28} w={0.8} box>
        <Txt r={r} size={0.17} color={lean ? '#ffffff' : LOOK.warn}>{lean ? (compass ? (h == null ? NA : `${h}° ${windOf(h)}`) : t('ÎNCLINARE')) : t('FĂRĂ ORIZONT')}</Txt>
      </Row>
    </Pressable>
  )
}

/** Martorii de pe marginea primelor două cadrane și becurile dintre ele: aceleași stări ca în Classic. */
function Lamps({ p, r, dials, y, u }: { p: HudProps; r: number; dials: readonly number[]; y: number; u: number }) {
  const obd = useObd()
  const d = p.deck
  const linked = p.obdOn != null && obd.status === 'ready'
  const faults = linked && obd.dtcs.length > 0
  const lamp = (name: Icon, on: string | null, label: string, onPress?: () => void) => ({ name, on, label, onPress })
  const row = (cx: number, list: ReturnType<typeof lamp>[]) => {
    const tabs = list.map((l, k) => ({ ...l, a: 90 + ((list.length - 1) / 2 - k) * 23, color: l.on ?? '#2a2b28' }))
    const hit = r * 0.38
    return (
      <View key={cx} pointerEvents="box-none" style={{ position: 'absolute', left: cx - r, top: y - r, width: 2 * r, height: 2 * r }}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Art w={2 * r} h={2 * r} art={flagsArt(r, tabs)} />
        </View>
        {tabs.map((l) => {
          const [lx, ly] = polar(r, r * 0.83, l.a)
          return (
            <Pressable key={l.label} onPress={l.onPress} disabled={!l.onPress} hitSlop={{ top: 6 * u, bottom: 12 * u }} accessibilityLabel={l.label} accessibilityRole={l.onPress ? 'button' : undefined} style={{ position: 'absolute', left: lx - hit / 2, top: ly - hit / 2, width: hit, height: hit, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={l.name} size={r * 0.17} color={l.on ? '#ffffff' : '#a4a694'} />
            </Pressable>
          )
        })}
      </View>
    )
  }
  const { width: W, height: H } = useWindowDimensions()
  const D = r * 0.27
  // stinse, becurile sunt cele din poză; aprinse, se luminează
  const bulb = (x: number, on: string | null, name: Icon, label: string) => (
    <View key={label} accessible accessibilityLabel={label} style={{ position: 'absolute', left: x - D / 2, top: y - r * (H > W ? 0.884 : 0.865) - D / 2, width: D, height: D, borderRadius: D / 2, borderWidth: D * 0.08, borderColor: on ? '#ffb7a8' : 'transparent', backgroundColor: on ?? 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {!!on && <Ionicons name={name} size={D * 0.58} color="#ffffff" />}
    </View>
  )
  const [a, b, c] = dials
  return (
    <>
      {row(a, [
        lamp('navigate', p.gps ? '#1f9a86' : p.gpsStale ? '#d9462b' : null, 'GPS'), // i18n-ignore
        lamp(d?.micOn ? 'mic' : 'mic-off', d?.micOn ? '#2f66b8' : null, t('Microfon'), d?.onMic),
        lamp(d?.muted ? 'notifications-off' : 'notifications', d?.muted ? '#cf3a2b' : '#c97a22', t('Alerte'), d?.onToggleAlerts),
        lamp('car', d?.parking ? '#1f9a55' : null, t('Parcare')),
      ])}
      {row(b, [
        lamp('paper-plane', p.telegramOn ? '#2f66b8' : null, t('Telegram')),
        lamp('shield-checkmark', d?.impactOn ? '#1f9a55' : null, t('Impact')),
        lamp('hardware-chip', faults ? '#cf3a2b' : linked ? '#1f9a55' : null, 'OBD', p.onObd), // i18n-ignore
      ])}
      {bulb((a + b) / 2, p.isRecording ? '#ea3524' : null, 'videocam', t('Înregistrare'))}
      {bulb((b + c) / 2, faults ? '#ea3524' : null, 'alert', t('Probleme motor'))}
    </>
  )
}

/** Comutatoarele: harta mică, alertele și microfonul. */
function Toggles({ p, at, u }: { p: HudProps; at: { x: number; y: number; w: number; h: number }; u: number }) {
  const { width: W, height: H } = useWindowDimensions()
  const d = p.deck
  const flat = H > W
  const w = at.w / 3
  // în portret, plăcuțe cu led; în landscape, comutatoare cu manetă, ca în poze
  const ratio = flat ? 112 / 161 : 96 / 206
  const h = Math.min(at.h - 6 * u, (w - 3 * u) / ratio)
  const list: { icon: Icon; on: boolean; label: string; go?: () => void }[] = [
    { icon: 'map', on: !!p.map?.on, label: t('Harta mică'), go: p.map?.onToggle },
    { icon: d?.muted ? 'notifications-off' : 'notifications', on: !!d && !d.muted, label: t('Alerte'), go: d?.onToggleAlerts },
    { icon: d?.micOn ? 'mic' : 'mic-off', on: !!d?.micOn, label: t('Microfon'), go: d?.onMic }, // i18n-ignore
  ]
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h, flexDirection: 'row' }}>
      {list.map((k) => (
        <Pressable key={k.label} onPress={k.go} disabled={!k.go} hitSlop={{ top: 6 * u, bottom: 8 * u }} accessibilityRole="switch" accessibilityState={{ checked: k.on, disabled: !k.go }} accessibilityLabel={k.label} style={({ pressed }) => ({ width: w, height: at.h, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width: h * ratio, height: h, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: h * (flat ? 0.15 : 0.11) }}>
            <Piece src={flat ? (k.on ? PIECES.on : PIECES.off) : k.on ? PIECES.up : PIECES.down} x={0} y={0} w={h * ratio} h={h} />
            <Ionicons name={k.icon} size={h * (flat ? 0.38 : 0.25)} color={k.on ? '#efe7cf' : '#b9b4a0'} />
          </View>
        </Pressable>
      ))}
    </View>
  )
}

/** Afișajul chihlimbariu: aceleași rânduri ca în celelalte teme, câte încap lizibil, și starea reală pe ramă. */
function Display({ p, at, lines, u }: { p: HudProps; at: { x: number; y: number; w: number; h: number }; lines: Line[][]; u: number }) {
  const q = screenBox(at, u)
  const rows = Math.max(1, Math.floor((q.h - 3 * u) / (LINE * 0.8 * u)))
  const [a, b] = lines
  const two = q.w >= 190 * u
  const cols = two ? [a.slice(0, rows), b.slice(0, rows)] : [a.flatMap((l, k) => [l, ...(b[k] ? [b[k]] : [])]).slice(0, rows)]
  const first = two ? q.w * 0.57 : q.w
  const bad = p.cameraOff ? t('CAMERĂ OPRITĂ') : !p.gps && p.gpsStale ? t('FĂRĂ GPS') : null
  return (
    <>
      {cols.map((c, k) => (
        <InfoBox key={k} at={{ x: q.x + (k ? first - 6 * u : 0) - 4 * u, y: q.y - 3.5 * u, w: (k ? q.w - first + 6 * u : first) + 8 * u, h: q.h + 7 * u }} lines={c} look={LOOK} u={u} history={NO_HISTORY} />
      ))}
      <View pointerEvents="none" style={{ position: 'absolute', left: at.x + 10 * u, width: at.w - 20 * u, top: q.y + q.h, height: at.y + at.h - q.y - q.h, alignItems: 'center', justifyContent: 'center' }}>
        <T size={7 * u} color={bad ? '#ff7a5c' : PAINT.cream} weight="700" numberOfLines={1} style={{ lineHeight: 9 * u, letterSpacing: 0.4 * u }}>
          {t('AVIONICĂ: {s}', { s: bad ?? t('OPERAȚIONALĂ') })}
        </T>
      </View>
    </>
  )
}

