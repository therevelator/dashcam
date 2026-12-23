import { Ionicons } from '@expo/vector-icons'
import { type ReactNode, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { t, useLang } from '../../../i18n'
import { type ObdHudItem, obdFmt, obdValue, useObd } from '../../../lib/obd/obd'
import { useSettings } from '../../../lib/settings'
import { ObdWidgets } from '../../obd/ObdWidgets'
import { ExposurePill } from '../../ExposureControl'
import { AlertSlot } from '../AlertSlot'
import { Spark } from '../deck/cards'
import { useDeckObd, useSpeedHistory } from '../deck/data'
import { type Icon, T } from '../deck/parts'
import { Limit, Rail, RecordButton } from '../deck/Rail'
import { RecordPark } from '../ParkButton'
import { deckSize, SKINS } from '../deck/skins'
import { TopBar } from '../deck/TopBar'
import { FitBox } from '../layout'
import { gText, type HudProps, NA } from '../types'
import { ALERT_MAX_W } from '../zones'
import { Art, DialArt } from './SvgArt'
import { dashArt, dialBox, type DialTheme, LINE, type Look, lookOf, plan, railArt, type Rect, type Scale } from './art'
import { dec, headingOf, type Line, useInfo, windOf } from './info'

const NONE: readonly ObdHudItem[] = []

// scalele sunt constante: fața ceasului nu se redesenează la fiecare valoare
const KMH: Scale = { max: 200, step: 20, every: 2 }
const MPH: Scale = { max: 140, step: 20 }
const RPM: Scale = { max: 7, step: 1, red: 6 }
const G_LOW: Scale = { max: 1.5, step: 0.5, text: (v) => (v % 1 ? dec(v) : String(v)) }
const G_HIGH: Scale = { max: 3, step: 1 }
const HEADING: Scale = { max: 360, step: 90 }
const ALTITUDE: Scale = { max: 2500, step: 500 }

interface DialData {
  scale: Scale
  value: number | null
  color: string
  limit?: number
  big: string
  bigColor?: string
  unit: string
  /** al treilea rând din mijloc */
  note?: string
  onPress?: () => void
}

/**
 * Temele Crystal, Military, Carbon și Retro: două ceasuri cu ace pe un bord de mașină. Stânga =
 * viteza, dreapta = turația cât vin date OBD, altfel forța g. Între ele martorii și busola, sub ele
 * (portret) sau pe lângă ele (landscape) toate celelalte valori. Locurile vin din plan() (art.ts).
 */
export function DialHud({ theme, alertsOn, ...p }: HudProps & { theme: DialTheme; alertsOn?: boolean }) {
  useLang()
  const win = useWindowDimensions()
  const { insets: i, portrait } = p
  const settings = useSettings()
  const skin = SKINS[theme]
  const look = useMemo(() => lookOf(theme, portrait), [theme, portrait])
  const base = deckSize(win.width, win.height, i)
  const { u, pad, gap } = base
  const [mid, setMid] = useState({ w: 0, h: 0 })
  const [sideW, setSideW] = useState(0)

  const items = useDeckObd(settings.obd.deck === 'auto' && !!p.obdKeys)
  const rpm = items?.length ? obdValue('rpm', 5000) : null
  const coolant = rpm != null ? items?.find((x) => x.key === 'coolant' && x.value != null) : undefined
  // ce arată deja turometrul nu se mai repetă în text
  const cells = items?.filter((x) => !(rpm != null && x.key === 'rpm') && x !== coolant) ?? NONE

  const compassOn = settings.sensors.compass
  const compassInText = theme === 'crystal' && portrait
  const info = useInfo(p, look, cells, compassInText && compassOn)

  const speed = p.speed != null && p.speed !== NA ? Number(p.speed) : null
  const history = useSpeedHistory(speed)

  const counts = info.map((l) => l.length)
  const key = [theme, portrait, win.width, win.height, i.top, i.bottom, i.left, i.right, u, ...counts].join('|')
  const { at, dash, rail } = useMemo(() => {
    const pl = plan(theme, portrait, win, i, u, counts)
    return { at: pl, dash: dashArt(look, pl, u), rail: railArt(look, portrait, portrait ? win.width : pl.rail, portrait ? pl.rail : win.height, u) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tot ce intră în calcul e în `key`
  }, [key, look])

  const mph = p.speedUnit === 'mph'
  const h = headingOf(p)
  const alt = p.deck?.altitude ?? null
  const left: DialData =
    p.speed != null
      ? { scale: mph ? MPH : KMH, value: speed, color: p.speedColor ?? look.arc, limit: p.speedLimit, big: p.speed, bigColor: p.speedColor, unit: p.speedUnit }
      : // viteza ascunsă din meniu: ceasul devine busolă
        { scale: HEADING, value: compassOn ? h : null, color: look.arc, big: compassOn && h != null ? `${h}°` : NA, unit: compassOn && h != null ? windOf(h) : '' }
  const right: DialData =
    rpm != null
      ? { scale: RPM, value: rpm / 1000, color: look.arc2, big: obdFmt('rpm', rpm), unit: 'rpm', note: coolant ? `${coolant.text} ${coolant.unit}` : undefined, onPress: p.onObd } // i18n-ignore: unitate
      : p.gforce !== undefined
        ? {
            scale: p.gThreshold > 1.5 ? G_HIGH : G_LOW,
            value: p.gforce?.g ?? null,
            color: look.arc2,
            big: gText(p.gforce?.g),
            unit: 'g',
            note: `max ${gText(p.gforce?.peak)}`, // i18n-ignore
            onPress: p.onSensitivity,
          }
        : { scale: ALTITUDE, value: alt == null ? null : Math.max(0, alt), color: look.arc2, big: alt == null ? NA : String(Math.round(alt)), unit: 'm', note: 'ALT' } // i18n-ignore

  const signs = p.speed != null && (p.signs || (p.speedLimit > 0 ? <Limit value={p.speedLimit} over={p.speedOver} u={u * 0.95} /> : null))
  // în portret, la Crystal și Carbon butonul de înregistrare stă separat, în dreapta, deasupra ceasurilor
  const freeRec = portrait && (theme === 'crystal' || theme === 'carbon')
  const low = portrait && theme === 'carbon'
  const hasSide = !!p.zoom || freeRec || (!portrait && (!!signs || !!p.exposure))
  const side = hasSide && (
    <FitBox
      style={{ alignItems: 'flex-end', justifyContent: low ? 'flex-end' : 'flex-start' }}
      contentStyle={{ alignItems: 'flex-end', gap: 12 * u }}
      origin={low ? 'bottom right' : 'top right'}
      onWidth={setSideW}
    >
      <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: low ? 'flex-end' : 'flex-start', gap: 8 * u }}>
        {!portrait && signs}
        {!portrait && p.exposure && <ExposurePill {...p.exposure} />}
        {p.zoom}
      </View>
      {freeRec && (
        <RecordPark p={p} row={false} size={42 * u} color="#fff" box={{ backgroundColor: 'rgba(12,14,18,0.6)' }}>
          <RecordButton p={p} skin={skin} u={u} />
        </RecordPark>
      )}
    </FitBox>
  )

  const top = <TopBar p={p} skin={skin} u={u} tells />
  const freeW = mid.w - (portrait && hasSide ? sideW + pad : 0)
  const alertW = Math.min(ALERT_MAX_W * (base.tablet ? u : 1), freeW)
  const middle = (
    <View
      pointerEvents="box-none"
      style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}
      onLayout={(e) => setMid({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <FitBox style={{ flex: 1, minWidth: 0 }} contentStyle={{ alignItems: 'flex-start' }} origin="top left">
        {/* zona de jos rămâne pe informații: widgeturile OBD stau aici, ca în celelalte teme */}
        {settings.obd.deck === 'info' && !!p.obdKeys?.length && mid.w > 0 && <ObdWidgets keys={p.obdKeys} layout="row" onPress={p.onObd} maxW={Math.max(80, freeW)} />}
      </FitBox>
      {portrait && side}
      {alertsOn && mid.w > 0 && <AlertSlot x={(freeW - alertW) / 2} y={2} w={alertW} k={base.tablet ? u : 1} engine={p.engineAlert} />}
    </View>
  )

  const z = { ...base, rail: Math.round((!portrait ? 66 : freeRec ? 56 : 62) * u) }
  const railView = <Rail p={p} skin={skin} z={z} noRecord={freeRec} menuFirst={theme === 'carbon'} />
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: at.top, width: at.w, height: at.h }}>
        <Art w={at.w} h={at.h} art={dash} />
      </View>
      {at.info.map((r, k) => (
        <InfoBox key={k} at={r} lines={info[k] ?? []} look={look} u={u} history={history} />
      ))}
      <Dial look={look} r={at.r} x={at.cx1} y={at.cy} d={left} />
      <Dial look={look} r={at.r} x={at.cx2} y={at.cy} d={right} />
      <Center p={p} look={look} at={at.mid} portrait={portrait} compass={compassOn && !compassInText} heading={h} u={u} />

      {/* consola cu butoane: sus în portret, în dreapta în landscape */}
      <View pointerEvents="none" style={portrait ? { position: 'absolute', left: 0, right: 0, top: 0, height: at.rail } : { position: 'absolute', right: 0, top: 0, bottom: 0, width: at.rail }}>
        <Art w={portrait ? win.width : at.rail} h={portrait ? at.rail : win.height} art={rail} />
      </View>
      {portrait ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: i.left, right: i.right, top: i.top }}>
          {railView}
        </View>
      ) : (
        <View pointerEvents="box-none" style={{ position: 'absolute', right: i.right + 2 * u, top: Math.max(pad, i.top), bottom: Math.max(pad, i.bottom - 10), flexDirection: 'row' }}>
          {railView}
        </View>
      )}

      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: i.left + pad,
          right: portrait ? i.right + pad : at.rail + pad,
          top: portrait ? at.rail + gap + 3 * u : i.top + pad,
          bottom: at.h + gap,
          flexDirection: portrait ? 'column' : 'row',
          gap: portrait ? gap : 10 * u,
        }}
      >
        {portrait ? (
          <>
            <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 * u }}>
              <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0 }}>
                {top}
              </View>
              {signs}
            </View>
            {middle}
          </>
        ) : (
          <>
            <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, gap }}>
              {top}
              {middle}
            </View>
            {side}
          </>
        )}
      </View>
    </View>
  )
}

function Dial({ look, r, x, y, d }: { look: Look; r: number; x: number; y: number; d: DialData }) {
  const s = dialBox(r)
  const hub = r * 0.88
  return (
    <Pressable onPress={d.onPress} disabled={!d.onPress} style={{ position: 'absolute', left: x - s / 2, top: y - s / 2, width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      <DialArt look={look} r={r} scale={d.scale} value={d.value} color={d.color} limit={d.limit} />
      {/* textul lung („1.24”, „2500”) se micșorează, nu iese din butuc */}
      <FitBox horizontal origin="center" style={{ width: hub }} contentStyle={{ alignItems: 'center' }}>
        <View style={{ alignItems: 'center' }}>
          <T size={r * (d.big.length > 3 ? 0.31 : 0.42)} color={d.bigColor ?? look.ink} weight="800" style={{ lineHeight: r * 0.44 }}>
            {d.big}
          </T>
          {!!d.unit && (
            <T size={r * 0.13} color={look.unit} weight="700" style={{ lineHeight: r * 0.16 }}>
              {d.unit}
            </T>
          )}
          {!!d.note && (
            <T size={r * 0.12} color={look.hot} weight="700" style={{ lineHeight: r * 0.15 }}>
              {d.note}
            </T>
          )}
        </View>
      </FitBox>
    </Pressable>
  )
}

/** Între ceasuri: martorii (stocare, Telegram, alerte, GPS, microfon, OBD) și busola. */
function Center({ p, look, at, portrait, compass, heading, u }: { p: HudProps; look: Look; at: Rect; portrait: boolean; compass: boolean; heading: number | null; u: number }) {
  const obd = useObd()
  const d = p.deck
  const carbon = look.theme === 'carbon' && portrait
  const size = (look.theme === 'crystal' && portrait ? 14.5 : 16) * u
  const tell = (key: string, name: Icon, color: string, label: string, onPress?: () => void) => (
    <Pressable key={key} onPress={onPress} disabled={!onPress} hitSlop={4} accessibilityLabel={label} accessibilityRole={onPress ? 'button' : undefined}>
      <Ionicons name={name} size={size} color={color} />
    </Pressable>
  )
  const obdColor = obd.status === 'ready' ? (obd.dtcs.length ? look.warn : look.tellOk) : p.obdOn ? look.warn : look.tellOff
  const first = [
    tell('save', 'save', look.tellOk, p.storageLabel),
    tell('tg', 'paper-plane', p.telegramOn ? look.tellInfo : look.tellOff, t('Telegram')),
    tell('alerts', d?.muted ? 'notifications-off' : 'notifications', d?.muted ? look.warn : look.tellInfo, t('Alerte'), d?.onToggleAlerts),
  ]
  const second = [
    tell('gps', 'navigate', p.gps ? look.tellOk : p.gpsStale ? look.warn : look.tellOff, 'GPS'), // i18n-ignore
    tell('mic', d?.micOn ? 'mic' : 'mic-off', d?.micOn ? look.tellMic : look.tellOff, t('Microfon'), d?.onMic),
    tell('obd', 'hardware-chip', p.obdOn == null ? look.tellOff : obdColor, 'OBD', p.obdOn != null ? p.onObd : undefined), // i18n-ignore
  ]
  const row = (kids: ReactNode, k: string) => (
    <View key={k} pointerEvents="box-none" style={{ height: '30%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 * u }}>
      {kids}
    </View>
  )
  const boxed = portrait && (look.theme === 'carbon' || look.theme === 'retro')
  const north = compass && (
    <View
      key="compass"
      pointerEvents="none"
      style={[
        { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 4 * u },
        boxed && { paddingHorizontal: 9 * u, paddingVertical: 3 * u, borderRadius: 7 * u, borderWidth: 1.2 * u, borderColor: look.theme === 'retro' ? '#8d8378' : '#5d707b', backgroundColor: look.theme === 'retro' ? '#15110e' : '#0b1318' },
      ]}
    >
      <T size={17 * u} color={look.ink} weight="800">
        {heading == null ? NA : `${heading}°`}
      </T>
      {heading != null && (
        <T size={17 * u} color={look.hot} weight="800">
          {windOf(heading)}
        </T>
      )}
    </View>
  )
  const place = { position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h } as const
  if (carbon)
    return (
      <View pointerEvents="box-none" style={place}>
        {/* martorii în adâncitura de sus a căștii, busola sub ei */}
        <View pointerEvents="box-none" style={{ height: '43%', paddingTop: 5 * u, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
          {first}
          {second}
        </View>
        <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {north}
        </View>
      </View>
    )
  return (
    <View pointerEvents="box-none" style={[place, { justifyContent: 'space-between', alignItems: 'center' }]}>
      {row(first, 'a')}
      {north}
      {row(second, 'b')}
    </View>
  )
}

/** Rândurile cu valori. Toate au aceeași mărime; dacă unul nu încape, se micșorează împreună, fără tăieturi. */
function InfoBox({ at, lines, look, u, history }: { at: Rect; lines: Line[]; look: Look; u: number; history: readonly number[] }) {
  if (!lines.length || at.w <= 0) return null
  const padH = 10 * u
  const w = at.w - 2 * padH
  const f = 11 * u
  return (
    <FitBox
      both
      origin="left center"
      style={{ position: 'absolute', left: at.x + padH, top: at.y + 5 * u, width: w, height: at.h - 10 * u, alignItems: 'center' }}
      contentStyle={{ alignSelf: 'center', minWidth: w }}
    >
      {lines.map((l, k) => (
        <Pressable key={k} onPress={l.onPress} disabled={!l.onPress} style={{ height: LINE * u, flexDirection: 'row', alignItems: 'center', gap: 10 * u }}>
          {l.segs.length > 0 && (
            <T size={f} color={look.ink} weight="600" numberOfLines={1}>
              {l.segs.map((s, n) => (
                <Text key={n}>
                  {n > 0 && <Text style={{ color: look.soft }}> · </Text>}
                  {!!s.k && <Text style={{ color: look.soft }}>{s.v ? `${s.k} ` : s.k}</Text>}
                  <Text style={{ color: s.c ?? look.ink, fontWeight: '700' }}>{s.v}</Text>
                </Text>
              ))}
            </T>
          )}
          {l.spark && <Graph history={history} h={LINE * u - 3} min={46 * u} color={look.hot} />}
        </Pressable>
      ))}
    </FitBox>
  )
}

/** Istoricul vitezei, cât loc rămâne pe rând. */
function Graph({ history, h, min, color }: { history: readonly number[]; h: number; min: number; color: string }) {
  const [w, setW] = useState(0)
  return (
    <View style={{ flex: 1, minWidth: min, height: h }} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
      {w > 0 && (
        <View style={{ position: 'absolute', left: 0, top: 0 }}>
          <Spark data={history} w={w} h={h} color={color} />
        </View>
      )}
    </View>
  )
}
