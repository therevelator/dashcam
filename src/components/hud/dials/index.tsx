import { Ionicons } from '@expo/vector-icons'
import Svg, { Path } from 'react-native-svg'
import { useBatteryLevel } from 'expo-battery'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { locale, t, useLang } from '../../../i18n'
import { type ObdHudItem, obdFmt, obdValue, useObd } from '../../../lib/obd/obd'
import { useSettings } from '../../../lib/settings'
import { ObdWidgets } from '../../obd/ObdWidgets'
import { AlertSlot } from '../AlertSlot'
import { Spark } from '../deck/Spark'
import { useDeckObd, useLiveTrip, useSmallGauges, useSpeedHistory } from '../deck/data'
import { Brackets, Dot, HudFont, type Icon, LedText, NARROW, T, Tape } from '../deck/parts'
import { Limit, Rail, Rocker } from '../deck/Rail'
import { deckSize, type Skin, SKINS } from '../deck/skins'
import { TopBar, useTopBar } from '../deck/TopBar'
import { useTopHole } from '../../../hooks/useTopHole'
import { FitBox } from '../layout'
import { gText, type HudProps, miniMapSize, NA } from '../types'
import { ALERT_MAX_W } from '../zones'
import { SHORT_PILL, wingsOf } from './wings'
import { Art, DialArt } from './SvgArt'
import { CAR_ICONS, dashParts, QUAD_ICONS, quadArt, tabArt } from './film'
import { edgeAt } from './shapes'
import { angle, BAR, bandArt, barTop, dashArt, dialBox, type DialTheme, type Force, LINE, type Look, lookOf, plan, type Plan, railArt, type Rect, roseArt, type Scale } from './art'
import { dec, headingOf, type Line, useInfo, useTele, windOf } from './info'

const NO_LINES: Line[][] = [[], []]
/** Pe telefon Yoga ține conținutul în lățimea casetei și textul se taie cu „…”; așa se măsoară întreg și se micșorează. */
const FREE = Platform.OS === 'web' ? null : ({ overflow: 'scroll' } as const)
const NO_HISTORY: readonly number[] = []
const NONE: readonly ObdHudItem[] = []

// scalele sunt constante: fața ceasului nu se redesenează la fiecare valoare
const KMH: Scale = { max: 200, step: 20, every: 2, zones: true }
const MPH: Scale = { max: 140, step: 20, zones: true }
// Carbon are loc de toate cifrele
const KMH_ALL: Scale = { max: 200, step: 20, zones: true }
const RPM: Scale = { max: 7, step: 1, red: 6 }
/** Classic: turometrul în sute de rotații, ca pe bord */
/** Classic: ca la Dacia, până la 180 */
const KMH_180: Scale = { max: 180, step: 20, zones: true }
const RPM_100: Scale = { max: 8, step: 1, red: 6, text: (v) => String(v * 10) }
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
  /** cadranul forței g: cruce, cercuri și punctul pe axele mașinii */
  force?: Force
  /** Classic: kilometrii călătoriei, în fereastra de deasupra acului */
  odo?: string
  onPress?: () => void
}

/**
 * Toate temele: două cadrane și busola, cu informațiile pe lângă ele (landscape) sau dedesubt (portret).
 * Stânga = viteza, dreapta = turația cât vin date OBD, altfel forța g. Locurile vin din plan(), desenul din
 * dashArt() / railArt() / bandArt() (art.ts).
 */
export function DialHud({ theme, alertsOn, ...p }: HudProps & { theme: DialTheme; alertsOn?: boolean }) {
  useLang()
  const win = useWindowDimensions()
  const { portrait } = p
  const bar = useTopBar()
  const hole = useTopHole(win.width, win.height, portrait ? p.insets.top : 0)
  const wings = wingsOf(hole, win.width, p.insets.top, deckSize(win.width, win.height).u)
  const i = portrait ? { ...p.insets, top: wings?.bottom ?? barTop(p.insets.top) } : p.insets
  const settings = useSettings()
  const skin = SKINS[theme]
  const look = useMemo(() => ({ ...lookOf(theme), font: skin.narrow ? NARROW : undefined }), [theme, skin])
  const trip = useLiveTrip()
  const base = deckSize(win.width, win.height)
  const { u, pad, gap } = base
  // în portret: o singură bandă de pastile și casete scurte, ca imaginea camerei să aibă loc
  const brief = portrait
  const [mid, setMid] = useState({ w: 0, h: 0 })
  const [sideW, setSideW] = useState(0)
  const [topH, setTopH] = useState(0)
  const tele = useTele()

  const items = useDeckObd(settings.obd.deck === 'auto' && !!p.obdKeys)
  const rpm = items?.length ? obdValue('rpm', 5000) : null
  const coolant = rpm != null ? items?.find((x) => x.key === 'coolant' && x.value != null) : undefined
  // ce arată deja turometrul nu se mai repetă în text
  const cells = items?.filter((x) => !(rpm != null && x.key === 'rpm') && x !== coolant) ?? NONE

  const compassOn = settings.sensors.compass
  const lines = useInfo(p, look, cells, tele, { chip: theme === 'glass' || theme === 'carbon', rpm: rpm != null, brief })
  // Classic nu are coloane de text lângă cadrane, ci o fereastră pe planșă (DashText)
  const info = theme === 'classic' ? NO_LINES : lines

  const speed = p.speed != null && p.speed !== NA ? Number(p.speed) : null
  const history = useSpeedHistory(speed)

  const counts = info.map((c) => c.reduce((sum, l) => sum + (l.lead || l.title ? 1.3 : 1), 0))
  const key = [theme, portrait, win.width, win.height, i.top, i.bottom, i.left, i.right, u, ...counts].join('|')
  const { at, dash, rail } = useMemo(() => {
    const pl = plan(theme, portrait, win, i, u, counts)
    return { at: pl, dash: dashArt(look, pl, u), rail: railArt(look, portrait, portrait ? win.width : pl.rail, portrait ? pl.rail : win.height - pl.railTop, u, i) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tot ce intră în calcul e în `key`
  }, [key, look])

  const mph = p.speedUnit === 'mph'
  const h = headingOf(p)
  const alt = p.deck?.altitude ?? null
  const left: DialData =
    p.speed != null
      ? { scale: mph ? MPH : theme === 'classic' ? KMH_180 : theme === 'carbon' || theme === 'timemachine' ? KMH_ALL : KMH, value: speed, color: p.speedColor ?? look.arc, limit: p.speedLimit, big: p.speed, bigColor: p.speedColor, unit: p.speedUnit, odo: trip ? dec(trip.distance / (mph ? 1609.34 : 1000)).padStart(6, '0') : undefined }
      : // viteza ascunsă din meniu: ceasul devine busolă
        { scale: HEADING, value: compassOn ? h : null, color: look.arc, big: compassOn && h != null ? `${h}°` : NA, unit: compassOn && h != null ? windOf(h) : '' }
  const right: DialData =
    rpm != null
      ? { scale: theme === 'classic' ? RPM_100 : RPM, value: rpm / 1000, color: look.arc2, big: obdFmt('rpm', rpm), unit: 'rpm', note: coolant ? `${coolant.text} ${coolant.unit}` : undefined, onPress: p.onObd } // i18n-ignore: unitate
      : p.gforce !== undefined
        ? {
            scale: p.gThreshold > 1.5 ? G_HIGH : G_LOW,
            value: p.gforce?.g ?? null,
            color: look.arc2,
            big: gText(p.gforce?.g),
            unit: 'g',
            note: `max ${gText(p.gforce?.peak)}`, // i18n-ignore
            onPress: p.onSensitivity,
            force: { x: tele?.learned ? tele.lat : null, y: tele?.learned ? tele.lon : null, limit: p.gThreshold },
          }
        : { scale: ALTITUDE, value: alt == null ? null : Math.max(0, alt), color: look.arc2, big: alt == null ? NA : String(Math.round(alt)), unit: 'm', note: 'ALT' } // i18n-ignore

  const signs = p.speed != null && (p.signs || (p.speedLimit > 0 ? <Limit value={p.speedLimit} over={p.speedOver} u={u * 0.74} dark={theme === 'neon' || theme === 'classic'} /> : null))
  // casetele cu GPS și ora intră în banda Military doar dacă rămâne loc de pastile pe un rând
  const tactical = (theme === 'military' || theme === 'starship') && !portrait && win.width - at.rail - i.left > 700 * u
  const hasSide = !!p.zoom || !!signs || tactical
  const status = <Status look={look} skin={skin} p={p} u={u} />

  // Neon, Military: bandă în spatele pastilelor; Glass: o singură capsulă
  const star = theme === 'starship'
  const banded = theme === 'neon' || theme === 'military' || theme === 'timemachine' || star
  const strip = theme === 'neon' ? (brief ? 0 : 20 * u) : star ? 13 * u : 0
  // locul cotului portocaliu din stânga
  const stub = star ? 37 * u : 0
  const topAt = portrait ? at.rail + gap + 3 * u : i.top + pad
  // în portret intră sub marginea crestată a consolei
  const bandTop = portrait ? at.rail - (theme === 'neon' ? 8 * u : 0) : 0
  const bandH = topAt - bandTop + topH + 6 * u
  const bandW = portrait ? win.width : win.width - at.rail + (theme === 'neon' ? 6 * u : 0)
  const stripW = Math.min(bandW * 0.62, 218 * u)
  const band = useMemo(() => (banded && topH > 0 ? bandArt(look, bandW, bandH, u, strip ? stripW + 14 * u : 0, i.left + (star ? pad * 0.6 : 0)) : null), [banded, topH, look, bandW, bandH, u, strip, stripW, i.left, star, pad])
  const away = wings ? [...(wings.left?.pills ?? []), ...(wings.right?.pills ?? [])] : undefined
  const top = (
    <View pointerEvents="box-none" style={{ marginLeft: stub }} onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))}>
      <TopBar p={p} skin={skin} u={u} brief={brief} bar={bar} away={away} />
    </View>
  )
  // semnele stau sub zoom, unul sub altul: oricâte ar fi, pastilele își păstrează lățimea și rândul;
  // în landscape coboară sub banda temei
  const drop = banded && !portrait ? Math.max(0, topH - 34 * u) + 6 * u + strip : 0
  const side = hasSide && (
    <FitBox style={{ alignItems: 'flex-end' }} contentStyle={{ alignItems: 'flex-end', gap: 8 * u }} origin="top right" onWidth={setSideW}>
      {(!!p.zoom || tactical) && (
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 * u }}>
          {p.zoom}
          {tactical && status}
        </View>
      )}
      {!!signs && <View pointerEvents="none" style={{ marginTop: drop }}>{signs}</View>}
    </FitBox>
  )
  const freeW = mid.w - (portrait && hasSide ? sideW + pad : 0)
  const alertW = Math.min(ALERT_MAX_W * (base.tablet ? u : 1), freeW)
  const mini = p.map?.on && !p.map.moved && mid.w > 0 ? miniMapSize(mid.w, mid.h, portrait, u) : null
  const middle = (
    <View
      pointerEvents="box-none"
      style={{ flex: 1, minHeight: 0, flexDirection: 'row', marginTop: banded && topH > 0 ? 4 * u + strip : 0 }}
      onLayout={(e) => setMid({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <FitBox style={{ flex: 1, minWidth: 0, marginBottom: mini ? mini.height + gap : 0 }} contentStyle={{ alignItems: 'flex-start' }} origin="top left">
        {/* zona de jos rămâne pe informații: widgeturile OBD stau aici */}
        {settings.obd.deck === 'info' && !!p.obdKeys?.length && mid.w > 0 && <ObdWidgets keys={p.obdKeys} onPress={p.onObd} maxW={Math.max(80, freeW)} />}
      </FitBox>
      {portrait && side}
      {mini && (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, bottom: 0 }}>
          {p.map?.view(mini.width, mini.height)}
        </View>
      )}
      {alertsOn && mid.w > 0 && <AlertSlot x={(freeW - alertW) / 2} y={2} w={alertW} k={base.tablet ? u : 1} engine={p.engineAlert} />}
    </View>
  )

  const railView = <Rail p={p} skin={skin} z={{ ...base, u: portrait ? u * BAR : u, rail: Math.round((portrait ? 62 * BAR : 66) * u) }} />
  const hud = (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: at.top, width: at.w, height: at.h }}>
        <Art w={at.w} h={at.h} art={dash} />
      </View>
      {at.info.map((r, k) => (
        <InfoBox key={k} at={r} lines={info[k] ?? []} ink={k ? look.ink2 : undefined} look={look} u={u} history={history} />
      ))}
      {/* Classic: turometrul e în stânga, vitezometrul în mijloc */}
      <Dial look={look} r={at.r} x={theme === 'classic' ? at.cx2 : at.cx1} y={at.cy} d={left} />
      <Dial look={look} r={at.r} x={theme === 'classic' ? at.cx1 : at.cx2} y={at.cy} d={right} />
      {theme === 'classic' && <Lamps p={p} at={at} u={u} />}
      {theme === 'classic' && <DashKeys p={p} at={at.info[0]} u={u} />}
      {theme === 'classic' && <DashText lines={lines} look={look} at={at.info[0]} u={u} />}
      {theme === 'classic' ? (
        <Quad p={p} look={look} at={at.mid} text={compassOn && h != null ? `${h}° ${windOf(h)}` : null} lat={tele?.learned ? tele.lat : 0} />
      ) : (
        <Center p={p} look={look} at={at.mid} compass={compassOn} heading={h} lat={tele?.learned ? tele.lat : 0} u={u} />
      )}
      <Labels p={p} look={look} info={info} at={at} mph={mph} u={u} />

      {band && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: bandTop, width: bandW, height: bandH + 24 * u }}>
          <Art w={bandW} h={bandH + 24 * u} art={band} />
        </View>
      )}
      {theme === 'neon' && strip > 0 && topH > 0 && (
        <View pointerEvents="none" style={{ position: 'absolute', right: win.width - bandW + (portrait ? pad : 8 * u), top: bandTop + bandH, height: 17 * u, maxWidth: stripW, justifyContent: 'center' }}>
          {status}
        </View>
      )}
      {star && topH > 0 && (
        <View pointerEvents="none" style={{ position: 'absolute', left: i.left + pad * 0.6, top: bandTop + 5 * u, width: 34 * u, height: 16 * u, alignItems: 'center', justifyContent: 'center' }}>
          <Clock size={11 * u} color="#10151f" />
        </View>
      )}
      {theme === 'glass' && topH > 0 && (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: i.left + pad, right: portrait ? i.right + pad : at.rail + pad, top: topAt - 3 * u, height: topH + 6 * u, borderRadius: 20 * u, borderWidth: 1, borderColor: skin.pillBorder, backgroundColor: skin.pillBg }}
        />
      )}

      {/* consola cu butoane: sus în portret, în dreapta în landscape */}
      <View pointerEvents="none" style={portrait ? { position: 'absolute', left: 0, right: 0, top: 0, height: at.rail } : { position: 'absolute', right: 0, top: at.railTop, bottom: 0, width: at.rail }}>
        <Art w={portrait ? win.width : at.rail} h={portrait ? at.rail : win.height - at.railTop} art={rail} />
      </View>
      {portrait ? (
        <>
          <View pointerEvents="box-none" style={{ position: 'absolute', left: i.left, right: i.right, top: i.top }}>
            {railView}
          </View>
          {/* pastilele stau pe lângă decupajul camerei */}
          {wings && [wings.left, wings.right].map((w, k) =>
            w && (
              <FitBox key={k} horizontal origin={k ? 'right center' : 'left center'} style={{ position: 'absolute', left: w.x, width: w.w, top: wings.cy - (SHORT_PILL * u) / 2, height: SHORT_PILL * u, justifyContent: k ? 'flex-end' : 'flex-start' }}>
                <View pointerEvents="box-none" style={theme === 'glass' && { borderRadius: 20 * u, backgroundColor: skin.pillBg }}>
                  <TopBar p={p} skin={skin} u={u} brief bar={bar} wing={w.pills} />
                </View>
              </FitBox>
            ),
          )}
        </>
      ) : (
        <>
          {at.railHead > 0 && (
            <View pointerEvents="none" style={{ position: 'absolute', right: i.right + 2 * u, top: Math.max(pad, i.top), width: 66 * u, alignItems: 'center' }}>
              {status}
            </View>
          )}
          <View pointerEvents="box-none" style={{ position: 'absolute', right: i.right + 2 * u, top: Math.max(pad, i.top, at.railHead), bottom: Math.max(pad, i.bottom - 10), flexDirection: 'row' }}>
            {railView}
          </View>
        </>
      )}

      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: i.left + pad + (theme === 'glass' ? 6 * u : 0),
          right: (portrait ? i.right + pad : at.rail + pad) + (theme === 'glass' ? 6 * u : 0),
          top: topAt,
          bottom: at.h + gap,
          flexDirection: portrait ? 'column' : 'row',
          gap: portrait ? gap : 10 * u,
        }}
      >
        {portrait ? (
          <>
            {top}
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
  return <HudFont.Provider value={look.font}>{hud}</HudFont.Provider>
}

function Dial({ look, r, x, y, d }: { look: Look; r: number; x: number; y: number; d: DialData }) {
  const s = dialBox(r)
  const { theme } = look
  // unde mijlocul e ocupat (radarul Carbon, acul Retro) scrisul stă jos, în deschiderea scalei
  const low = theme === 'carbon' ? !!d.force : theme === 'retro' && !d.force
  const k = theme === 'starship' ? 0.92 : low ? 0.6 : theme === 'military' ? 0.86 : 1
  const over = d.bigColor && theme === 'retro' ? '#b3161b' : d.bigColor
  const line = (text: string, size: number, color: string, apart = false) => (
    <T size={r * size} color={color} weight={size > 0.2 ? '800' : '700'} style={{ lineHeight: r * size * 1.14, marginTop: apart ? r * 0.04 : 0 }}>
      {text}
    </T>
  )
  const frame = { position: 'absolute', left: x - s / 2, top: y - s / 2, width: s, height: s, alignItems: 'center', justifyContent: 'center' } as const
  const art = <DialArt look={look} r={r} scale={d.scale} value={d.value} color={d.color} limit={d.limit} force={d.force} />
  // Classic: acul e în centru, deci cifrele stau în ferestre (viteza) sau deasupra și dedesubt
  const speedo = !!d.scale.zones || d.scale === HEADING
  if (theme === 'classic')
    return (
      <Pressable onPress={d.onPress} disabled={!d.onPress} style={frame}>
        {art}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: s / 2 - r * 0.47, height: r * 0.21, alignItems: 'center', justifyContent: 'center' }}>
          {speedo ? line(d.odo ?? '', 0.16, look.ink) : line(d.force ? `${d.big} ${d.unit}` : d.big, 0.21, look.big)}
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: s / 2 + r * 0.17, height: r * 0.27, alignItems: 'center', justifyContent: 'center' }}>
          {speedo ? line(d.big, d.big.length > 3 ? 0.205 : 0.26, over ?? look.big) : d.scale === RPM_100 ? line('x100', 0.14, look.ink) : line(d.note ?? '', 0.14, look.note)}
        </View>
        {(speedo || !d.force) && (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: s / 2 + r * (speedo ? 0.44 : 0.38), alignItems: 'center' }}>
            {line(d.scale === RPM_100 ? t('rot/min') : d.unit, 0.14, look.unit)}
          </View>
        )}
      </Pressable>
    )
  const ink = (d.force && look.big2) || look.big
  return (
    <Pressable onPress={d.onPress} disabled={!d.onPress} style={{ position: 'absolute', left: x - s / 2, top: y - s / 2, width: s, height: s, alignItems: 'center', justifyContent: 'center' }}>
      {art}
      {/* textul lung („1.24”, „2500”) se micșorează, nu iese din mijlocul cadranului */}
      <FitBox horizontal origin="center" style={{ width: r * (low ? 0.8 : 0.9), marginTop: low ? r * (d.force ? 1.32 : 1.12) : 0 }} contentStyle={{ alignItems: 'center' }}>
        <View style={{ alignItems: 'center' }}>
          {low && d.force ? (
            line(`${d.big} ${d.unit}`, 0.18, look.ink)
          ) : (
            <>
              {look.led ? (
                <View style={{ marginBottom: r * 0.04 }}>
                  <LedText text={d.big} size={r * (d.big.length <= 3 ? 0.46 : /\D/.test(d.big) ? 0.31 : 0.27)} color={over ?? ink} />
                </View>
              ) : (
                line(d.big, (d.big.length > 3 ? 0.36 : 0.5) * k, over ?? ink)
              )}
              {/* forța g: unitatea stă lângă maxim, altfel rândurile se calcă pe cadranele mici */}
              {!!d.unit && !d.force && !(low && d.note) && line(d.unit, 0.16, look.unit)}
            </>
          )}
          {!!d.note && line(d.force && !low ? `${d.note} ${d.unit}` : low && !d.force ? `${d.unit} · ${d.note}` : d.note, 0.15, look.note, !low)}
        </View>
      </FitBox>
    </Pressable>
  )
}

/** Între cadrane: martorii (Telegram, alerte, GPS, microfon, OBD cât e conectat) și busola. */
function Center({ p, look, at, compass, heading, lat, u }: { p: HudProps; look: Look; at: Rect; compass: boolean; heading: number | null; /** forța în viraj, g */ lat: number; u: number }) {
  const obd = useObd()
  const d = p.deck
  const { theme } = look
  // Carbon: busola rotundă ocupă tot ce rămâne sub martori; Neon: roza e în spatele cifrelor
  const roseR = theme === 'carbon' ? Math.min(at.w / 2, (at.h - 27 * u) / 2) + 2 * u : at.w * 0.36
  const rose = useMemo(() => (theme === 'carbon' || theme === 'neon' ? roseArt(look, roseR, heading, windOf) : null), [theme, look, roseR, heading])
  const size = (theme === 'neon' || theme === 'timemachine' ? 14 : 16) * u
  const tell = (key: string, name: Icon, color: string, label: string, onPress?: () => void) => (
    <Pressable key={key} onPress={onPress} disabled={!onPress} hitSlop={4} accessibilityLabel={label} accessibilityRole={onPress ? 'button' : undefined}>
      <Ionicons name={name} size={size} color={color} />
    </Pressable>
  )
  const first = [
    tell('tg', 'paper-plane', p.telegramOn ? look.tellInfo : look.tellOff, t('Telegram')),
    tell('alerts', d?.muted ? 'notifications-off' : 'notifications', d?.muted ? look.warn : look.theme === 'timemachine' || look.theme === 'starship' ? '#f5a13a' : look.tellInfo, t('Alerte'), d?.onToggleAlerts),
  ]
  const second = [
    tell('gps', 'navigate', p.gps ? look.tellOk : p.gpsStale ? look.warn : look.tellOff, 'GPS'), // i18n-ignore
    tell('mic', d?.micOn ? 'mic' : 'mic-off', d?.micOn ? look.tellMic : look.tellOff, t('Microfon'), d?.onMic),
    p.obdOn != null && obd.status === 'ready' && tell('obd', 'hardware-chip', obd.dtcs.length ? look.warn : look.tellOk, 'OBD', p.onObd), // i18n-ignore
  ]
  const place = { position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h } as const
  const text = heading == null ? NA : `${heading}°${theme === 'carbon' ? '' : ` ${windOf(heading)}`}`
  // săgețile se aprind în viraj, după forța laterală
  const turn = (side: 1 | -1, on: string, off: string) => <Ionicons name={side > 0 ? 'arrow-forward' : 'arrow-back'} size={15 * u} color={lat * side > 0.12 ? on : off} />
  if (theme === 'timemachine')
    return (
      <View pointerEvents="box-none" style={[place, { alignItems: 'center', justifyContent: 'space-between', paddingTop: 9 * u, paddingBottom: 3 * u }]}>
        <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', gap: 9 * u }}>
          {turn(-1, '#ff9d1e', '#33383a')}
          <Ionicons name="caret-up" size={14 * u} color="#33383a" />
          {turn(1, '#ff9d1e', '#33383a')}
        </View>
        {compass && (
          <View pointerEvents="none" style={{ width: at.w, height: 32 * u, borderRadius: 4 * u, borderWidth: 2.4 * u, borderColor: '#262928', backgroundColor: '#221503' }}>
            <FitBox both origin="center" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} contentStyle={{ alignSelf: 'center', paddingHorizontal: 5 * u }}>
              <LedText text={text} size={18 * u} color="#ffb02e" />
            </FitBox>
          </View>
        )}
        <View pointerEvents="box-none" style={{ alignSelf: 'stretch', height: 21 * u, borderRadius: 4 * u, backgroundColor: '#1c1f1f', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
          {first}
          {second}
        </View>
      </View>
    )
  if (rose && theme === 'carbon')
    return (
      <View pointerEvents="box-none" style={[place, { alignItems: 'center' }]}>
        <View pointerEvents="box-none" style={{ height: 23 * u, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
          {first}
          {second}
        </View>
        {compass && (
          <View pointerEvents="none" style={{ position: 'absolute', bottom: -4 * u, width: roseR * 2, height: roseR * 2, alignItems: 'center', justifyContent: 'center' }}>
            <View style={StyleSheet.absoluteFill}>
              <Art w={roseR * 2} h={roseR * 2} art={rose} labels={rose.labels} ink={look.ink} />
            </View>
            <T size={roseR * 0.36} color={look.ink} weight="800" style={{ lineHeight: roseR * 0.4 }}>
              {text}
            </T>
            {heading != null && (
              <T size={roseR * 0.32} color={look.unit} weight="700" style={{ lineHeight: roseR * 0.36 }}>
                {windOf(heading)}
              </T>
            )}
          </View>
        )}
      </View>
    )
  if (rose)
    return (
      <View pointerEvents="box-none" style={[place, { alignItems: 'center', justifyContent: 'space-between' }]}>
        {compass && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 9 * u, opacity: 0.85 }}>
            <Art w={roseR * 2} h={roseR * 2} art={rose} labels={rose.labels} ink={look.soft} />
          </View>
        )}
        <View style={{ height: at.h * 0.36 }} />
        {compass && (
          <View pointerEvents="none" style={{ paddingHorizontal: 8 * u, height: 25 * u, justifyContent: 'center', borderRadius: 4 * u, borderWidth: 1, borderColor: '#4f9fb5', backgroundColor: 'rgba(11,32,44,0.94)' }}>
            <Brackets color="#6fd3e6" u={u} out={1} />
            <T size={16 * u} color={look.big} weight="800">
              {text}
            </T>
          </View>
        )}
        <View pointerEvents="box-none" style={{ height: at.h * 0.28, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>
          {first}
          {second}
        </View>
      </View>
    )
  const cells = theme === 'military'
  const row = (kids: ReactNode, k: string) => (
    <View key={k} pointerEvents="box-none" style={{ height: '33.3%', width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: cells ? 'space-evenly' : 'center', gap: cells ? 0 : 14 * u }}>
      {kids}
    </View>
  )
  const boxed = theme === 'retro' && { paddingHorizontal: 8 * u, height: 27 * u, borderRadius: 14 * u, borderWidth: 1.4 * u, borderColor: '#c9ae74', backgroundColor: '#1a3a2e' }
  return (
    <View pointerEvents="box-none" style={[place, { alignItems: 'center' }]}>
      {row(first, 'a')}
      <View pointerEvents="none" style={{ height: '33.3%', width: '100%', alignItems: 'center', justifyContent: 'center' }}>
        {(theme === 'glass' || (theme === 'slate' && p.portrait)) && <View style={{ position: 'absolute', left: 10 * u, right: 10 * u, top: 0, bottom: 0, borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.28)' }} />}
        {compass && (
          <FitBox horizontal origin="center" style={{ width: at.w - 2 * u }} contentStyle={{ alignItems: 'center' }}>
            <View style={[{ alignItems: 'center', justifyContent: 'center' }, boxed]}>
              {/* pe cadranele mici rândul nu are loc de etichetă */}
              {theme === 'starship' && at.h / 3 >= 31 * u && (
                <T size={9 * u} color={look.soft} style={{ lineHeight: 10 * u }}>
                  {t('AZIMUT')}
                </T>
              )}
              <T style={theme === 'starship' && { lineHeight: 21 * u }} size={(boxed ? 15.5 : cells ? 14.5 : theme === 'starship' ? 19 : 17) * u} color={cells ? look.big : look.ink} weight="800">
                {text}
              </T>
            </View>
          </FitBox>
        )}
      </View>
      {row(second, 'b')}
    </View>
  )
}

/** Classic, al treilea cadran: patru indicatoare mici, iar în mijloc săgețile virajului și busola. */
function Quad({ p, look, at, text, lat }: { p: HudProps; look: Look; at: Rect; text: string | null; /** forța în viraj, g */ lat: number }) {
  const r = at.w / 2
  const gauges = useSmallGauges(p.gps?.accuracy ?? null)
  const key = gauges.map((g) => `${g.v == null ? '' : g.v.toFixed(2)}${g.car ?? ''}`).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- desenul depinde doar de valorile din `key`
  const art = useMemo(() => quadArt(r, gauges), [r, key])
  const size = r * 0.17
  // săgeți goale, ca la semnalizare; în viraj se umplu cu verde
  const arrow = (side: 1 | -1) => {
    const on = lat * side > 0.12
    return (
      <Svg width={r * 0.27} height={r * 0.27} viewBox="0 0 24 24">
        <Path d={side > 0 ? 'M22 12 L13 4 V9 H2 V15 H13 V20 Z' : 'M2 12 L11 4 V9 H22 V15 H11 V20 Z'} fill={on ? '#35e36b' : 'none'} stroke={on ? '#35e36b' : '#b9bab6'} strokeWidth={1.8} strokeLinejoin="round" />
      </Svg>
    )
  }
  return (
    <Pressable onPress={p.onObd} disabled={!p.onObd} style={{ position: 'absolute', left: at.x, top: at.y, width: at.w, height: at.h }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Art w={at.w} h={at.h} art={art} />
      </View>
      {gauges.map((g, k) => {
        const [ix, iy] = QUAD_ICONS[k]
        return (
          <View key={k} accessible accessibilityLabel={g.label} style={{ position: 'absolute', left: r + r * ix - size / 2, top: r + r * iy - size / 2, width: size, height: size }}>
            {g.car ? (
              <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={CAR_ICONS[g.car]} fill="none" stroke={look.ink} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
              </Svg>
            ) : (
              <Ionicons name={g.phone} size={size} color={look.ink} />
            )}
          </View>
        )
      })}
      <View pointerEvents="none" style={{ position: 'absolute', left: r * 0.5, right: r * 0.5, top: r * 0.7, height: r * 0.6, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', gap: r * 0.1 }}>
          {arrow(-1)}
          {arrow(1)}
        </View>
        {text && (
          <T size={r * 0.18} color={look.ink} weight="800" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ width: r * 0.86, textAlign: 'center', lineHeight: r * 0.26 }}>
            {text}
          </T>
        )}
      </View>
    </Pressable>
  )
}

/** Classic: martorii de sub turometru și vitezometru și cele două becuri dintre cadrane. Aprinși = stare reală. */
function Lamps({ p, at, u }: { p: HudProps; at: Plan; u: number }) {
  const obd = useObd()
  const d = p.deck
  const { r } = at
  const linked = p.obdOn != null && obd.status === 'ready'
  const faults = linked && obd.dtcs.length > 0
  const lamp = (name: Icon, on: string | null, label: string, onPress?: () => void) => ({ name, on, label, onPress })
  // martorii stau pe marginea de jos a cadranului, ca niște clapete colorate
  const row = (cx: number, step: number, list: ReturnType<typeof lamp>[]) => {
    const tabs = list.map((l, k) => ({ ...l, a: 90 + ((list.length - 1) / 2 - k) * step, color: l.on ?? '#30343b' }))
    const hit = r * 0.36
    return (
      <View key={cx} pointerEvents="box-none" style={{ position: 'absolute', left: cx - r, top: at.cy - r, width: 2 * r, height: 2 * r }}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Art w={2 * r} h={2 * r} art={tabArt(r, tabs)} />
        </View>
        {tabs.map((l) => {
          const [x, y] = edgeAt(r, r, 0.86, l.a)
          return (
            <Pressable
              key={l.label}
              onPress={l.onPress}
              disabled={!l.onPress}
              hitSlop={{ top: 10 * u, bottom: 12 * u }}
              accessibilityLabel={l.label}
              accessibilityRole={l.onPress ? 'button' : undefined}
              style={{ position: 'absolute', left: x - hit / 2, top: y - hit / 2, width: hit, height: hit, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={l.name} size={r * 0.17} color={l.on ? '#ffffff' : '#a4a7ab'} />
            </Pressable>
          )
        })}
      </View>
    )
  }
  const D = 15 * u
  const bulb = (x: number, on: string | null, name: Icon, label: string) => (
    <View key={label} pointerEvents="none" accessibilityLabel={label} style={{ position: 'absolute', left: x - D / 2, top: at.cy - r * 0.84 - D / 2, width: D, height: D, borderRadius: D / 2, borderWidth: 1, borderColor: on ? '#ffd0c4' : '#0d0e10', backgroundColor: on ?? '#3a231c', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={9 * u} color={on ? '#ffffff' : '#8a8d90'} />
    </View>
  )
  return (
    <>
      {row(at.cx1, 23, [
        lamp('navigate', p.gps ? '#2a9d98' : p.gpsStale ? '#d9462b' : null, 'GPS'), // i18n-ignore
        lamp(d?.micOn ? 'mic' : 'mic-off', d?.micOn ? '#3b6db3' : null, t('Microfon'), d?.onMic),
        lamp(d?.muted ? 'notifications-off' : 'notifications', d?.muted ? '#d9462b' : '#d9832b', t('Alerte'), d?.onToggleAlerts),
        lamp('car', d?.parking ? '#d9462b' : null, t('Parcare')),
      ])}
      {row(at.cx2, 27, [
        lamp('paper-plane', p.telegramOn ? '#3b6db3' : null, t('Telegram')),
        lamp('shield-checkmark', d?.impactOn ? '#1f9d4c' : null, t('Impact')),
        lamp('hardware-chip', faults ? '#d9462b' : linked ? '#1f9d4c' : null, 'OBD', p.onObd), // i18n-ignore
      ])}
      {bulb((at.cx1 + at.cx2) / 2, p.isRecording ? '#e8301f' : null, 'videocam', t('Înregistrare'))}
      {bulb((at.cx2 + at.mid.x + at.r) / 2, faults ? '#e8301f' : null, 'alert', t('Probleme motor'))}
    </>
  )
}

/** Classic: textele din celelalte teme, în fereastra de pe planșă: o coloană sau două, câte rânduri încap lizibil. */
function DashText({ lines, look, at, u }: { lines: Line[][]; look: Look; at?: Rect; u: number }) {
  const q = at && at.h > 0 ? dashParts(at, u)?.text : undefined
  if (!q) return null
  const rows = Math.max(1, Math.floor((q.h - 4 * u) / (LINE * 0.8 * u)))
  const [a, b] = lines
  const two = q.w >= 200 * u
  const cols = two ? [a.slice(0, rows), b.slice(0, rows)] : [a.flatMap((l, k) => [l, ...(b[k] ? [b[k]] : [])]).slice(0, rows)]
  // coloana cu poziția are rânduri mai lungi
  const first = two ? q.w * 0.56 : q.w
  return (
    <>
      {cols.map((c, k) => (
        <InfoBox key={k} at={{ x: q.x + (k ? first - 5 * u : 0) - 3 * u, y: q.y - 3 * u, w: (k ? q.w - first + 5 * u : first) + 6 * u, h: q.h + 6 * u }} lines={c} look={look} u={u} history={NO_HISTORY} />
      ))}
    </>
  )
}

/** Classic: clapetele de pe planșă, unde e loc: harta mică, alertele și microfonul. */
function DashKeys({ p, at, u }: { p: HudProps; at?: Rect; u: number }) {
  const parts = at && at.h > 0 ? dashParts(at, u) : null
  if (!parts) return null
  const { keys } = parts
  const d = p.deck
  const list: { icon: Icon; on: boolean; label: string; go?: () => void }[] = [
    { icon: 'map', on: !!p.map?.on, label: t('Harta mică'), go: p.map?.onToggle },
    { icon: d?.muted ? 'notifications-off' : 'notifications', on: !!d && !d.muted, label: t('Alerte'), go: d?.onToggleAlerts },
    { icon: d?.micOn ? 'mic' : 'mic-off', on: !!d?.micOn, label: t('Microfon'), go: d?.onMic }, // i18n-ignore
  ]
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: keys.x, top: keys.y, width: keys.w, height: keys.h, flexDirection: 'row', gap: 4 * u }}>
      {list.map((k) => (
        <Pressable key={k.label} onPress={k.go} disabled={!k.go} hitSlop={{ top: 6 * u, bottom: 8 * u }} accessibilityRole="button" accessibilityLabel={k.label} style={({ pressed }) => ({ flex: 1, borderRadius: 4 * u, borderWidth: 1.4 * u, borderColor: '#050506', backgroundColor: '#1d1f22', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 5 * u, opacity: pressed ? 0.65 : 1 })}>
          <Rocker u={u} />
          <View style={{ position: 'absolute', top: 6 * u, width: 9 * u, height: 3 * u, borderRadius: u, backgroundColor: k.on ? '#ffab3d' : '#0c0d0e' }} />
          <Ionicons name={k.icon} size={15 * u} color={k.on ? '#f2f0ea' : '#8a8d90'} />
        </Pressable>
      ))}
    </View>
  )
}

function Clock({ size, color }: { size: number; color: string }) {
  return (
    <T size={size} color={color} weight="700">
      {useClock()}
    </T>
  )
}

/** Etichetele scrise pe bord (Time Machine) și pe benzile colorate (Starship). */
function Labels({ p, look, info, at, mph, u }: { p: HudProps; look: Look; info: Line[][]; at: Plan; mph: boolean; u: number }) {
  const { theme } = look
  if (theme !== 'timemachine' && theme !== 'starship') return null
  const acc = p.gps?.accuracy
  const names = [p.gps === undefined ? t('Mișcare') : acc != null ? t('GPS ±{m} m', { m: Math.round(acc) }) : 'GPS', t('Călătorie')]
  if (theme === 'starship')
    return at.info[0].h > 0 && !!info[0]?.length ? (
      <View pointerEvents="none" style={{ position: 'absolute', left: at.info[0].x + 5 * u, top: at.info[0].y - 11 * u, height: 9 * u, justifyContent: 'center' }}>
        <T size={7.4 * u} color="#10151f" weight="700" style={{ lineHeight: 9 * u, includeFontPadding: false }}>
          {names[0]}
        </T>
      </View>
    ) : null
  // 88 mph, ca în film
  const a = (angle(mph ? MPH : KMH_ALL, mph ? 88 : 141.6) * Math.PI) / 180
  return (
    <>
      {at.info.map((q, k) =>
        q.h > 0 && info[k]?.length ? (
          <View key={k} pointerEvents="none" style={{ position: 'absolute', left: q.x, width: q.w, top: q.y - 13 * u, alignItems: 'center' }}>
            <Tape text={names[k]} u={u} size={8} />
          </View>
        ) : null,
      )}
      {p.speed != null && (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', left: at.cx1 + at.r * 0.98 * Math.cos(a) - 2 * u, top: at.cy + at.r * 0.98 * Math.sin(a) - 2 * u, width: 9 * u, height: 4 * u, borderRadius: u, backgroundColor: '#f4f5f4', transform: [{ rotate: '-36deg' }] }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: at.cx1 + at.r * 0.88, top: at.cy - at.r * 0.88 - 4 * u }}>
            <Tape text="88 MPH" u={u} size={6.6} />
          </View>
        </>
      )}
    </>
  )
}

/** Ora telefonului, HH:MM. */
function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(id)
  }, [])
  return now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false })
}

/**
 * Starea telefonului, în forma fiecărei teme: bateria și semnalul GPS (Glass, Carbon), ora (Retro),
 * GPS · REC · ora pe un rând (Neon) sau în casete (Military). Semnalul vine din precizia GPS.
 */
function Status({ look, skin, p, u }: { look: Look; skin: Skin; p: HudProps; u: number }) {
  const level = useBatteryLevel()
  const clock = useClock()
  const { theme } = look
  const acc = p.gps?.accuracy ?? null
  const fix = !!p.gps
  const gpsColor = fix ? look.ok : p.gpsStale ? look.warn : look.soft
  const gpsText = fix ? t('GPS OK') : t('FĂRĂ GPS')
  if (theme === 'slate' || theme === 'timemachine' || theme === 'classic') return null
  if (theme === 'starship')
    return (
      <View pointerEvents="none" style={{ height: 34 * u, justifyContent: 'center', alignItems: 'flex-end' }}>
        <T size={11 * u} color="#9cc6f2" weight="700">{`IRONGATE // ${t('TELEMETRIE')}`}</T>
        <T size={9 * u} color={gpsColor} weight="700">{gpsText}</T>
      </View>
    )
  if (theme === 'neon')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 * u }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * u }}>
          <Ionicons name="navigate" size={9 * u} color={gpsColor} />
          <T size={9 * u} color={gpsColor}>{gpsText}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * u }}>
          <Dot size={7 * u} color="#ff4b56" />
          <T size={9 * u} color="#ff6b74">{p.isRecording ? t('FILMEAZĂ') : t('REC PREGĂTIT')}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * u }}>
          <Ionicons name="time-outline" size={10 * u} color={look.soft} />
          <T size={9 * u} color={look.soft}>{clock}</T>
        </View>
      </View>
    )
  if (theme === 'military') {
    const cell = { height: 34 * u, minWidth: 46 * u, paddingHorizontal: 6 * u, alignItems: 'center', justifyContent: 'center', borderRadius: 5 * u, borderWidth: 1.2 * u, borderColor: skin.pillBorder, backgroundColor: skin.pillBg } as const
    return (
      <View pointerEvents="none" style={{ flexDirection: 'row', gap: 5 * u }}>
        <View style={cell}>
          <Ionicons name="navigate" size={12 * u} color={gpsColor} />
          <T size={8 * u} color={gpsColor}>{gpsText}</T>
        </View>
        <View style={cell}>
          <T size={8 * u} color={look.soft}>{t('ORA')}</T>
          <T size={11.5 * u} color={look.ink} weight="700">{clock}</T>
        </View>
      </View>
    )
  }
  const shape = { flexDirection: 'row', alignItems: 'center', height: 34 * u, paddingHorizontal: 9 * u, gap: 7 * u } as const
  if (theme === 'retro')
    return (
      <View pointerEvents="none" style={[shape, { gap: 4 * u, paddingHorizontal: 0 }]}>
        <Ionicons name="stopwatch-outline" size={14 * u} color={skin.icon} />
        <T size={13 * u} color={skin.icon} weight="700">{clock}</T>
      </View>
    )
  // liniuțele semnalului: precizia GPS sub 5, 10, 25, 50 m
  const bars = acc == null ? 0 : acc <= 5 ? 4 : acc <= 10 ? 3 : acc <= 25 ? 2 : 1
  const low = level >= 0 && level < 0.15
  return (
    <View pointerEvents="none" style={[shape, { borderRadius: (skin.radius ?? 12) * u, borderWidth: 1, borderColor: skin.pillBorder, backgroundColor: skin.pillBg }]}>
      <View accessibilityLabel={t('Baterie telefon')} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 19 * u, height: 10 * u, borderRadius: 3 * u, borderWidth: 1.2 * u, borderColor: skin.text, padding: 1.2 * u }}>
          {level >= 0 && <View style={{ height: '100%', width: `${Math.max(6, level * 100)}%`, borderRadius: 1.2 * u, backgroundColor: low ? '#ff5a4e' : skin.text }} />}
        </View>
        <View style={{ width: 1.8 * u, height: 4 * u, borderRadius: u, backgroundColor: skin.text }} />
      </View>
      {theme === 'glass' ? (
        <Ionicons name={fix ? 'navigate' : 'navigate-outline'} size={13 * u} color={p.gpsStale && !fix ? look.warn : skin.text} />
      ) : (
        <View accessibilityLabel={t('SEMNAL GPS')} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 1.6 * u }}>
          {[1, 2, 3, 4].map((k) => (
            <View key={k} style={{ width: 2.8 * u, height: (3 + k * 2.2) * u, borderRadius: 0.8 * u, backgroundColor: k <= bars ? skin.text : skin.off }} />
          ))}
        </View>
      )}
    </View>
  )
}

/** Rândurile cu valori. Toate au aceeași mărime; dacă unul nu încape, se micșorează împreună, fără tăieturi. */
function InfoBox({ at, lines, look, ink = look.ink, u, history }: { at: Rect; lines: Line[]; look: Look; ink?: string; u: number; history: readonly number[] }) {
  if (!lines.length || at.w <= 0) return null
  const padH = 10 * u
  const w = at.w - 2 * padH
  const f = 11 * u
  return (
    <FitBox
      both
      origin="left center"
      style={{ position: 'absolute', left: at.x + padH, top: at.y + 5 * u, width: w, height: at.h - 10 * u, alignItems: 'center', ...FREE }}
      contentStyle={{ alignSelf: 'center', minWidth: w }}
    >
      {lines.map((l, k) => (
        <Pressable key={k} onPress={l.onPress} disabled={!l.onPress} style={{ height: LINE * u * (l.lead || l.title ? 1.3 : 1), flexDirection: 'row', alignItems: 'center', gap: 10 * u }}>
          {l.led && look.led ? (
            <LedText text={l.segs.map((s) => s.v).join(' · ')} size={f * 0.98} color="#ff5a4c" />
          ) : l.segs.length > 0 && (
            <T size={f * (l.lead ? 1.32 : 1)} color={ink} weight={l.title ? '700' : '600'} numberOfLines={1}>
              {l.segs.map((s, n) => (
                <Text key={n}>
                  {n > 0 && <Text style={{ color: look.soft }}> · </Text>}
                  {!!s.k && <Text style={{ color: (l.title && look.title) || look.soft }}>{s.v ? `${s.k} ` : s.k}</Text>}
                  <Text style={{ color: s.c ?? ink, fontWeight: '700' }}>{s.v}</Text>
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
