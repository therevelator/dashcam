import { Ionicons } from '@expo/vector-icons'
import { Paths } from 'expo-file-system'
import * as Battery from 'expo-battery'
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Path } from 'react-native-svg'
import { getThermal } from '../../modules/dashcam-storage/src'
import { useGForce } from '../hooks/useGForce'
import type { GpsFix } from '../hooks/useLocation'
import { useMapTheme } from '../hooks/useMapTheme'
import { useOffroadState } from '../hooks/useOffroad'
import { locale, N_, t as tr, useLang, windName } from '../i18n'
import { num } from '../i18n/hud'
import { useMapBroken, useSteadySource } from '../lib/map/source'
import { PALETTES } from '../lib/map/style'
import { getObd, useObdHudItems, useObdKeys, useObdLinked } from '../lib/obd/obd'
import { metricLabel, type ObdKey, PID_BY_KEY } from '../lib/obd/pids'
import { currentCarTilt, currentGuide, watchTilt } from '../lib/offroad'
import { type CameraOffSettings, type CameraOffView, type DashTile, offroadTilt, updateSettings, useSettings } from '../lib/settings'
import { formatDuration, liveTrip } from '../lib/trip'
import { ArcGauge, themeOf } from './obd/Gauges'
import { DragGrid, DragSide } from './DragTiles'
import { AlertSlot } from './hud/AlertSlot'
import { isDeckTheme, SKINS } from './hud/deck/skins'
import { OffroadMap, type OffroadMapRef } from './offroad/OffroadMap'

type Icon = ComponentProps<typeof Ionicons>['name']

/** Valorile panoului, în ordinea de pe ecran. `on` = pornită de la început. */
export const DASH_TILES: { id: DashTile; label: string; icon: Icon; on: boolean; offroad?: boolean }[] = [
  { id: 'speed', label: N_('Viteză'), icon: 'speedometer-outline', on: true },
  { id: 'compass', label: N_('Direcție'), icon: 'compass-outline', on: true },
  { id: 'altitude', label: N_('Altitudine'), icon: 'triangle-outline', on: true },
  { id: 'slope', label: N_('Panta drumului'), icon: 'trending-up-outline', on: true },
  { id: 'gforce', label: N_('Forța g'), icon: 'pulse-outline', on: true },
  { id: 'tilt', label: N_('Înclinarea mașinii'), icon: 'car-outline', on: true, offroad: true },
  { id: 'trip', label: N_('Călătoria curentă'), icon: 'navigate-outline', on: true },
  { id: 'average', label: N_('Medie și maximă'), icon: 'stats-chart-outline', on: true },
  { id: 'gps', label: N_('Precizie GPS'), icon: 'locate-outline', on: true },
  { id: 'phone', label: N_('Telefon'), icon: 'phone-portrait-outline', on: true },
  { id: 'storage', label: N_('Spațiu liber'), icon: 'save-outline', on: false },
  { id: 'clock', label: N_('Ora'), icon: 'time-outline', on: false },
]
export const dashTileOn = (tiles: Partial<Record<DashTile, boolean>>, id: DashTile) => tiles[id] ?? DASH_TILES.find((x) => x.id === id)?.on ?? false

/** O casetă a panoului: o valoare a telefonului sau una din OBD. */
export type DashItem = DashTile | `obd:${ObdKey}`

/**
 * Casetele pornite, în ordinea aleasă. Una pornită după ce s-a făcut ordinea își ia locul la sfârșit.
 * Viteza nu e aici: stă mereu mare, prima.
 */
export function dashOrder(c: CameraOffSettings, obd: boolean): DashItem[] {
  const shown: DashItem[] = [
    ...DASH_TILES.filter((x) => x.id !== 'speed' && dashTileOn(c.tiles, x.id)).map((x) => x.id),
    ...(obd ? c.obdKeys.map((k) => `obd:${k}` as const) : []),
  ]
  const placed = c.order.filter((x): x is DashItem => (shown as string[]).includes(x))
  return [...placed, ...shown.filter((x) => !placed.includes(x))]
}
export const dashItemLabel = (x: DashItem) => {
  if (!x.startsWith('obd:')) return tr(DASH_TILES.find((d) => d.id === x)?.label ?? x)
  const def = PID_BY_KEY[x.slice(4) as ObdKey]
  return def ? metricLabel(def) : x.slice(4)
}

/** Noua ordine a celor de pe ecran; cele ascunse acum (înclinarea, în afara Offroad) își țin locul. */
export function placeShown(all: readonly DashItem[], shown: readonly DashItem[]): DashItem[] {
  let i = 0
  return all.map((x) => (shown.includes(x) ? shown[i++] : x))
}

const setOff = (patch: Partial<CameraOffSettings>) => updateSettings((x) => ({ ...x, cameraOff: { ...x.cameraOff, ...patch } }))
export const setOffView = (view: CameraOffView) => setOff({ view })
export const OFF_VIEWS: { value: CameraOffView; label: string }[] = [
  { value: 'map', label: N_('Hartă') },
  { value: 'dash', label: N_('Panou cu senzori') },
  { value: 'obd', label: N_('Bord OBD') },
]

/** o legătură ruptă scurt nu schimbă ecranul */
const OBD_GRACE_MS = 15_000
/** Ce se arată acum cu camera oprită: bordul OBD doar cât mașina e conectată, altfel harta. */
export function useOffView(): CameraOffView {
  const s = useSettings()
  const linked = useObdLinked() && s.obd.enabled
  const [held, setHeld] = useState(linked)
  useEffect(() => {
    if (linked) return setHeld(true)
    const t = setTimeout(() => setHeld(false), OBD_GRACE_MS)
    return () => clearTimeout(t)
  }, [linked])
  if (s.cameraOff.view !== 'obd') return s.cameraOff.view
  return s.obd.enabled && (linked || held) ? 'obd' : 'map'
}

const BG = 'rgba(24,26,30,0.92)'
const NONE: readonly ObdKey[] = []
/** cadranele mari ale bordului OBD */
const CAR_HERO: readonly ObdKey[] = ['rpm', 'speed']

/**
 * Harta offroad în locul imaginii, sub interfața camerei: urmează mașina, se mută și se apropie cu degetele.
 * Când nu are de unde veni, anunță prin onMissing, iar ecranul camerei trece pe panoul cu senzori.
 */
export function CameraOffMap({ gps, heading, hidden, onMissing, onPower }: { gps: GpsFix | null; heading: number | null; /** panoul stă deasupra: harta doar mai încearcă */ hidden: boolean; onMissing: (missing: boolean) => void; onPower: () => void }) {
  useLang()
  // drumul înapoi pornește și se oprește din altă parte
  useOffroadState()
  const win = useWindowDimensions()
  const s = useSettings()
  const lat = gps?.latitude
  const lon = gps?.longitude
  const pos = useMemo(() => (lat != null && lon != null ? { lat, lon } : null), [lat, lon])
  const gpsRef = useRef(gps)
  gpsRef.current = gps
  const theme = useMapTheme(gpsRef)
  const source = useSteadySource(pos)
  const [broken, setBroken] = useMapBroken(source, true)
  const missing = !source || broken
  useEffect(() => onMissing(missing), [missing, onMissing])
  const map = useRef<OffroadMapRef>(null)
  const [follow, setFollow] = useState(true)
  if (hidden || missing) return <View style={[StyleSheet.absoluteFill, { backgroundColor: PALETTES[theme].land }]} />
  const portrait = win.height > win.width
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: PALETTES[theme].land }]}>
      <OffroadMap
        ref={map}
        source={source}
        theme={theme}
        pos={pos}
        heading={heading}
        follow={follow}
        headingUp={follow}
        feet={s.speedUnit === 'mph'}
        tilted={s.offroad.map3d}
        route={currentGuide()?.guide.pts ?? null}
        // panourile de jos ale temelor: mașina rămâne deasupra lor
        below={Math.round(win.height * (portrait ? 0.26 : 0.2))}
        onPan={() => setFollow(false)}
        onError={() => setBroken(true)}
      />
      {/* în mijloc, sus: singurul loc liber în toate temele */}
      <View pointerEvents="box-none" style={[st.mapBar, { top: Math.round(win.height * (portrait ? 0.3 : 0.27)) }]}>
        <Round icon="videocam" label={tr('Pornește camera')} color="#ff6b6b" onPress={onPower} />
        <Round icon="speedometer-outline" label={tr('Panou cu senzori')} onPress={() => setOffView('dash')} />
        <Round
          text={s.offroad.map3d ? '2D' : '3D'}
          label={s.offroad.map3d ? tr('Harta plată') : tr('Harta 3D')}
          onPress={() => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, map3d: !x.offroad.map3d } }))}
        />
        {!follow && <Round icon="locate" label={tr('Înapoi la mașină')} color="#4aa8ff" onPress={() => setFollow(true)} />}
      </View>
      {/* sub bordul temei; se citește pe harta mare */}
      <Text pointerEvents="none" numberOfLines={1} style={[st.credit, { color: PALETTES[theme].roadText }]}>
        {source.credit}
      </Text>
    </View>
  )
}

/**
 * Panoul cu senzori, pe tot ecranul, cât camera e oprită (Zi, Noapte, Parcare, Offroad). Arată doar ce s-a ales în
 * setări; o valoare pe care telefonul nu o are rămâne „—”. OBD-ul apare doar dacă e pornit.
 */
export function CameraOffDash({
  car = false,
  gps,
  heading,
  altitude,
  grade,
  speedColor,
  limit = 0,
  status,
  note,
  alert,
  engine,
  alerts,
  extra,
  onPower,
  onRecord,
  since,
  onMap,
  onQuick,
  onMenu,
  onObd,
  onClose,
}: {
  /** bordul OBD: turația și viteza mașinii mari, apoi valorile alese; fără senzorii telefonului */
  car?: boolean
  gps: GpsFix | null
  heading: number | null
  altitude: number | null
  grade: number | null
  speedColor?: string
  /** limita drumului, în unitatea afișată; 0 = necunoscută */
  limit?: number
  /** modul de acum */
  status?: string
  /** de ce se vede panoul, deși s-a cerut harta */
  note?: string | null
  /** pericolul din Offroad, care nu are voie să rămână ascuns sub panou */
  alert?: { text: string; color: string; strong: boolean } | null
  engine?: ReactNode
  /** alertele de drum ale camerei (limită, gropi, motor) */
  alerts?: boolean
  /** butoane în plus lângă cele ale panoului */
  extra?: { icon: Icon; label: string; onPress: () => void }[]
  onPower: () => void
  /** înregistrarea drumului fără video; lipsește în Offroad, unde traseul merge oricum */
  onRecord?: () => void
  /** de când se înregistrează drumul; null = nu se înregistrează */
  since?: number | null
  onMap: () => void
  onQuick?: () => void
  onMenu: () => void
  onObd?: () => void
  onClose?: () => void
}) {
  useLang()
  const s = useSettings()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const conf = s.cameraOff
  const linked = useObdLinked()
  const accent = isDeckTheme(s.uiTheme) ? (SKINS[s.uiTheme].zoom ?? SKINS[s.uiTheme].accent) : '#5ce6e0'
  const tiltOn = s.offroad.enabled && offroadTilt(s.offroad)
  const on = (id: DashTile) => dashTileOn(conf.tiles, id)

  const w = win.width - insets.left - insets.right - 2 * PAD
  const h = win.height - insets.top - insets.bottom - 2 * PAD
  const portrait = win.height > win.width
  const tablet = Math.min(win.width, win.height) >= 600
  const obdKeys = useMemo(() => (car ? [...new Set([...CAR_HERO, ...conf.obdKeys])] : s.obd.enabled ? conf.obdKeys : NONE), [car, s.obd.enabled, conf.obdKeys])

  useObdKeys(obdKeys)
  const pids = car ? getObd().supported : []
  const items = dashOrder(conf, s.obd.enabled).filter((x) => {
    if (!car) return x !== 'tilt' || tiltOn
    if (!x.startsWith('obd:')) return false
    const key = x.slice(4) as ObdKey
    // doar ce are mașina asta; turația și viteza sunt deja pe cadrane
    return !CAR_HERO.includes(key) && (key === 'adapterVoltage' || !pids.length || pids.includes(PID_BY_KEY[key]?.pid ?? ''))
  })
  const n = items.length
  const hero = car || on('speed')
  // până la prima mutare spunem că se poate
  const hint = !conf.order.length && !conf.speedEnd && n > 1
  const [bodyH, setBodyH] = useState(h - HEAD - GAP - (note || alert ? NOTE : 0) - (hint ? NOTE : 0))
  const heroW = portrait || !n ? w : Math.round(w * 0.34)
  const heroH = !hero ? 0 : !portrait || !n ? bodyH : Math.round(Math.min(h * 0.26, 300))
  const gridW = portrait || !hero ? w : w - heroW - GAP
  const gridH = bodyH - (portrait && hero ? heroH + GAP : 0)
  const cols = Math.max(2, Math.min(portrait ? (tablet ? 3 : 2) : 5, Math.floor(gridW / (tablet ? 190 : 138)), Math.ceil(Math.sqrt(n * (gridW / gridH)))))
  const rows = Math.max(1, Math.ceil(n / cols))
  const tileW = Math.floor((gridW - 1 - GAP * (cols - 1)) / cols)
  // încap toate: fiecare crește cât e loc; prea multe: rămân lizibile și lista se derulează
  const tileH = Math.max(MIN_TILE, Math.min(tablet ? 240 : 190, Math.floor((gridH - GAP * (rows - 1)) / rows)))
  const box = { w: tileW, h: tileH, accent }
  // ultima pastilă ocupă tot ce rămâne din rândul ei; cu un punct mai puțin, altfel o fracțiune de pixel o trimitea singură pe rândul următor
  const left = (n - 1) % cols
  const lastW = left === cols - 1 ? tileW : Math.floor(gridW - left * (tileW + GAP)) - 1

  const k = s.speedUnit === 'mph' ? 2.23694 : 3.6
  const speed = gps?.speed != null ? String(Math.round(gps.speed * k)) : '—'
  const unit = s.speedUnit === 'mph' ? 'mph' : 'km/h'
  const big = Math.min(heroH * (portrait ? 0.62 : 0.42), heroW * 0.42, 210)

  const render = (id: DashTile, tw: number) => {
    const def = DASH_TILES.find((x) => x.id === id)!
    const base = { ...box, w: tw, icon: def.icon, label: tr(def.label) }
    switch (id) {
      case 'compass':
        return <Tile {...base} value={heading != null ? `${Math.round(heading) % 360}°` : '—'} sub={heading != null ? windName(heading) : undefined} art={<Needle deg={heading} size={artSize(tileH)} color={accent} />} />
      case 'altitude':
        return <Tile {...base} value={altitude != null ? String(Math.round(s.speedUnit === 'mph' ? altitude * 3.28084 : altitude)) : '—'} unit={s.speedUnit === 'mph' ? 'ft' : 'm'} />
      case 'slope':
        return <Tile {...base} value={grade != null ? `${grade > 0 ? '+' : ''}${Math.round(grade)}` : '—'} unit="%" sub={grade == null ? tr('apare din mers') : Math.abs(grade) < 1 ? tr('drept') : grade > 0 ? tr('urcare') : tr('coborâre')} />
      case 'gforce':
        return <GTile {...base} />
      case 'tilt':
        return <TiltTile {...base} />
      case 'gps':
        return <Tile {...base} value={gps?.accuracy != null ? `±${Math.round(gps.accuracy)}` : '—'} unit="m" sub={gps ? `${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)}` : tr('Fără GPS')} />
      default:
        return <SlowTile {...base} id={id} mph={s.speedUnit === 'mph'} />
    }
  }

  const heroView = car ? (
    <CarHero w={heroW} h={heroH} row={portrait || !n} limit={limit} />
  ) : hero && (
    <View style={[st.tile, { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1} style={{ color: speedColor ?? '#fff', fontSize: big, lineHeight: big * 1.08, fontWeight: '800', letterSpacing: -big * 0.03, fontVariant: ['tabular-nums'] }}>
        {speed}
      </Text>
      <Text style={[st.label, { fontSize: 16, color: accent }]}>{unit}</Text>
      {limit > 0 && (
        <View accessibilityLabel={tr('Limită {n}', { n: limit })} style={st.limit}>
          <Text maxFontSizeMultiplier={1} style={st.limitText}>{limit}</Text>
        </View>
      )}
    </View>
  )

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#07090c', paddingTop: insets.top + PAD, paddingBottom: insets.bottom + PAD, paddingLeft: insets.left + PAD, paddingRight: insets.right + PAD, gap: GAP }]}>
      <View style={st.head}>
        {onClose && <Round icon="chevron-back" label={tr('Înapoi')} onPress={onClose} />}
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Pornește camera')} onPress={onPower} style={({ pressed }) => [st.power, pressed && { opacity: 0.6 }]}>
          <Ionicons name="videocam-off" size={20} color="#ff6b6b" />
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={st.powerText}>{tr('Pornește camera')}</Text>
            {!!status && <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={st.sub}>{status}</Text>}
          </View>
        </Pressable>
        <View style={{ flexGrow: 1 }} />
        {onRecord && !portrait && <RouteButton since={since ?? null} onPress={onRecord} />}
        <View style={{ flexGrow: 1 }} />
        {extra?.map((x) => <Round key={x.label} {...x} />)}
        {(car || linked) && (
          <Round icon={car ? 'speedometer-outline' : 'hardware-chip-outline'} label={car ? tr('Panou cu senzori') : tr('Bord OBD')} onPress={() => setOffView(car ? 'dash' : 'obd')} />
        )}
        <Round icon="map-outline" label={tr('Arată harta')} onPress={onMap} />
        {onQuick && <Round icon="options-outline" label={tr('Acces rapid')} onPress={onQuick} />}
        <Round icon="menu" label={tr('Setări')} onPress={onMenu} />
      </View>
      {alert && (
        <View accessibilityRole="alert" style={[st.alert, { borderColor: alert.color }, alert.strong && { backgroundColor: alert.color }]}>
          <Text style={{ color: alert.strong ? '#fff' : alert.color, fontSize: 16, fontWeight: '800', textAlign: 'center' }}>{alert.text}</Text>
        </View>
      )}
      {!!note && !alert && <Text style={[st.sub, { textAlign: 'center' }]}>{note}</Text>}
      <View style={{ flex: 1 }} onLayout={(e) => setBodyH(e.nativeEvent.layout.height)}>
        {n > 0 ? (
          <View style={{ position: 'absolute', width: gridW, height: gridH, left: !portrait && hero && !conf.speedEnd ? heroW + GAP : 0, top: portrait && hero && !conf.speedEnd ? heroH + GAP : 0 }}>
            <DragGrid
              items={items}
              cols={cols}
              tileW={tileW}
              tileH={tileH}
              lastW={lastW}
              gap={GAP}
              label={dashItemLabel}
              onPress={(x) => (x.startsWith('obd:') ? onObd : undefined)}
              onOrder={(next) => setOff({ order: placeShown(dashOrder(conf, s.obd.enabled), next) })}
              render={(x, tw) =>
                x.startsWith('obd:') ? <ObdTile {...box} w={tw} metric={x.slice(4) as ObdKey} label={dashItemLabel(x)} /> : render(x as DashTile, tw)
              }
            />
          </View>
        ) : (
          !hero && <Text style={[st.sub, { textAlign: 'center', marginTop: 40 }]}>{tr('Alege ce vrei să vezi din Setări → Ecran și temă → Când camera e oprită.')}</Text>
        )}
        {hero && (
          <DragSide atEnd={n > 0 && conf.speedEnd} row={!portrait} w={heroW} h={heroH} spanW={w} spanH={bodyH} onSide={(speedEnd) => setOff({ speedEnd })}>
            {heroView}
          </DragSide>
        )}
      </View>
      {onRecord && portrait && <RouteButton since={since ?? null} onPress={onRecord} />}
      {hint && <Text numberOfLines={1} style={[st.sub, { textAlign: 'center', height: NOTE - GAP }]}>{tr('Ține apăsat pe o casetă ca să o muți')}</Text>}
      {alerts && <AlertSlot x={insets.left + PAD + (portrait ? 0 : w * 0.2)} y={insets.top + PAD + HEAD + 8} w={portrait ? w : w * 0.6} engine={engine} />}
    </View>
  )
}

/** Turația și viteza citite din mașină, în tema indicatoarelor OBD. */
function CarHero({ w, h, row, limit }: { w: number; h: number; row: boolean; limit: number }) {
  const items = useObdHudItems(CAR_HERO)
  const s = useSettings()
  const theme = themeOf(s.obd.gaugeTheme)
  const mph = s.speedUnit === 'mph'
  const [rpm, speed] = CAR_HERO.map((k) => items?.find((x) => x.key === k) ?? null)
  const size = Math.floor(row ? Math.min((w - 24) / 2, h - 12) : Math.min(w - 16, (h - 16) / 2))
  const diesel = getObd().car?.fuel === 'diesel'
  const rpmMax = Math.max(diesel ? 5000 : 7000, Math.ceil((rpm?.value ?? 0) / 1000) * 1000)
  // mașina o trimite în km/h
  const v = speed?.value == null ? null : speed.value / (mph ? 1.609 : 1)
  const speedText = v == null ? '—' : String(Math.round(v))
  const speedMax = Math.max(mph ? 100 : 160, Math.ceil(((v ?? 0) + 10) / 20) * 20)
  return (
    <View style={[st.tile, { width: '100%', height: '100%', flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly' }]}>
      <View accessible accessibilityLabel={`${tr('Turație')}: ${rpm?.text ?? '—'}`} style={{ opacity: rpm?.stale ? 0.5 : 1 }}>
        <ArcGauge value={rpm?.value ?? null} min={0} max={rpmMax} size={size} theme={theme} text={rpm?.text ?? '—'} unit="RPM" redFrom={diesel ? 4500 : 6500} ticks={rpmMax / 1000} tickLabel={(x) => String(Math.round(x / 1000))} />
      </View>
      <View accessible accessibilityLabel={`${tr('Viteză')}: ${speedText}`} style={{ opacity: speed?.stale ? 0.5 : 1 }}>
        <ArcGauge value={v} min={0} max={speedMax} size={size} theme={theme} text={speedText} unit={mph ? 'mph' : 'km/h'} ticks={speedMax / 20} tickLabel={(x) => String(Math.round(x))} />
      </View>
      {limit > 0 && (
        <View accessibilityLabel={tr('Limită {n}', { n: limit })} style={st.limit}>
          <Text maxFontSizeMultiplier={1} style={st.limitText}>{limit}</Text>
        </View>
      )}
    </View>
  )
}

/** Record cu camera oprită: doar drumul și parametrii */
function RouteButton({ since, onPress }: { since: number | null; onPress: () => void }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (since == null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  const s = since == null ? 0 : Math.max(0, Math.floor((now - since) / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const time = `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={since == null ? tr('Pornește') : tr('Oprește')}
      onPress={onPress}
      style={({ pressed }) => [st.route, since != null && { borderColor: '#ff3b30', backgroundColor: 'rgba(255,59,48,0.18)' }, pressed && { opacity: 0.6 }]}
    >
      <View style={{ width: 16, height: 16, borderRadius: since == null ? 8 : 3, backgroundColor: '#ff3b30' }} />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={[st.powerText, { fontVariant: ['tabular-nums'] }]}>
        {since == null ? tr('Înregistrează drumul') : `${tr('DRUM')} ${time}`}
      </Text>
    </Pressable>
  )
}

const PAD = 10
const GAP = 8
const HEAD = 48
const NOTE = 26
const MIN_TILE = 98
/** desenul dintr-o pastilă: cât rămâne între etichetă și rândul de jos */
const artSize = (h: number) => Math.min(h * 0.5, h - 66, 74)

interface TileBox {
  w: number
  h: number
  accent: string
  icon: Icon
  label: string
}

function Tile({ w, h, accent, icon, label, value, unit, sub, art, color = '#fff', faded, bar }: TileBox & { value: string; unit?: string; sub?: string; art?: ReactNode; color?: string; faded?: boolean; /** 0..1 */ bar?: { at: number; color: string } }) {
  const room = w - 24 - (art ? artSize(h) + 6 : 0)
  const size = Math.min(h * 0.34, 54, room / Math.max(2.4, value.length * 0.62 + (unit ? unit.length * 0.3 : 0)))
  return (
    <View accessible accessibilityLabel={`${label}: ${value} ${unit ?? ''} ${sub ?? ''}`} style={[st.tile, { width: w, height: h, padding: 12, justifyContent: 'space-between', opacity: faded ? 0.5 : 1 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name={icon} size={15} color={accent} />
        <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={[st.label, { flex: 1 }]}>{label}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1} style={{ flexShrink: 1, color, fontSize: size, lineHeight: size * 1.15, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
          {value}
          {!!unit && value !== '—' && <Text style={{ fontSize: Math.max(12, size * 0.42), color: MUTED, fontWeight: '600' }}> {unit}</Text>}
        </Text>
        {art}
      </View>
      {bar ? (
        <View style={st.bar}>
          <View style={{ height: 4, borderRadius: 2, width: `${Math.max(0, Math.min(1, bar.at)) * 100}%`, backgroundColor: bar.color }} />
        </View>
      ) : null}
      {(sub || !bar) && <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={st.sub}>{sub ?? ' '}</Text>}
    </View>
  )
}

/** doar pastila asta se redesenează de 5 ori pe secundă */
function GTile(p: TileBox) {
  const g = useGForce(true)
  return <Tile {...p} value={g ? num(g.g, 2) : '—'} unit="g" sub={g ? tr('max {g} g în 5 s', { g: num(g.peak, 2) }) : undefined} bar={g ? { at: g.g, color: g.g > 0.6 ? '#ff5a4f' : g.g > 0.35 ? '#ffb020' : p.accent } : undefined} />
}

function TiltTile(p: TileBox) {
  const [t, setT] = useState<ReturnType<typeof currentCarTilt>>(null)
  useEffect(() => {
    const unwatch = watchTilt()
    const id = setInterval(() => {
      const x = currentCarTilt()
      setT((old) => (old && x && Math.round(old.roll) === Math.round(x.roll) && Math.round(old.pitch) === Math.round(x.pitch) && old.level === x.level && old.moved === x.moved ? old : x))
    }, 200)
    return () => {
      clearInterval(id)
      unwatch()
    }
  }, [])
  const ok = t && !t.moved
  return <Tile {...p} value={ok ? `${Math.abs(Math.round(t.roll))}°` : '—'} sub={ok ? tr('lateral · {n}° față', { n: Math.round(t.pitch) }) : tr('cere punerea la zero')} color={ok && t.level === 2 ? '#ff5a4f' : ok && t.level === 1 ? '#ffb020' : undefined} />
}

/** călătoria, telefonul, spațiul și ora: o dată la 2 secunde */
function SlowTile({ id, mph, ...p }: TileBox & { id: DashTile; mph: boolean }) {
  const [, tick] = useState(0)
  const [battery, setBattery] = useState<number | null>(null)
  useEffect(() => {
    const read = () => {
      tick((x) => x + 1)
      if (id === 'phone')
        Battery.getBatteryLevelAsync().then(
          (b) => setBattery(b >= 0 ? b : null),
          () => {},
        )
    }
    read()
    const t = setInterval(read, id === 'phone' || id === 'storage' ? 10_000 : 2000)
    return () => clearInterval(t)
  }, [id])
  const k = mph ? 2.23694 : 3.6
  if (id === 'trip' || id === 'average') {
    const trip = liveTrip()
    if (id === 'trip') return <Tile {...p} value={trip ? num(trip.distance / (mph ? 1609.34 : 1000), 1) : '—'} unit={mph ? 'mi' : 'km'} sub={trip ? formatDuration(Date.now() - trip.start) : tr('nicio călătorie')} />
    return <Tile {...p} value={trip ? String(Math.round(trip.avgSpeed * k)) : '—'} unit={mph ? 'mph' : 'km/h'} sub={trip ? tr('maximă {n}', { n: Math.round(trip.maxSpeed * k) }) : tr('nicio călătorie')} />
  }
  if (id === 'phone') {
    const c = getThermal().batteryTempC
    return <Tile {...p} value={battery != null ? String(Math.round(battery * 100)) : '—'} unit="%" sub={c != null ? `${num(c, 1)} °C` : undefined} bar={battery != null ? { at: battery, color: battery < 0.2 ? '#ff5a4f' : p.accent } : undefined} />
  }
  if (id === 'storage') return <Tile {...p} value={num(Paths.availableDiskSpace / 1e9, 1)} unit="GB" />
  const now = new Date()
  return <Tile {...p} value={now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} sub={now.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })} />
}

function ObdTile({ metric, ...box }: Omit<TileBox, 'icon'> & { metric: ObdKey }) {
  const keys = useMemo(() => [metric], [metric])
  const items = useObdHudItems(keys)
  const def = PID_BY_KEY[metric]
  const it = items?.find((x) => x.key === metric)
  const [lo, hi] = def?.range ?? [0, 100]
  const color = it?.level === 2 ? '#ff5a4f' : it?.level === 1 ? '#ffb020' : undefined
  const has = it?.value != null
  return (
      <Tile
        {...box}
        icon="hardware-chip-outline"
        value={has ? it.text : '—'}
        unit={it?.unit}
        color={color}
        faded={it?.stale}
        sub={has ? undefined : items ? tr('mașina nu o trimite') : tr('OBD neconectat')}
        bar={has && !def?.fmt ? { at: (it.value! - lo) / (hi - lo || 1), color: color ?? box.accent } : undefined}
      />
  )
}

function Needle({ deg, size, color }: { deg: number | null; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 60 60">
      <Circle cx={30} cy={30} r={27} stroke="rgba(255,255,255,0.18)" strokeWidth={2.5} fill="none" />
      <Path d="M30,3V9M57,30H51M30,57V51M3,30H9" stroke="rgba(255,255,255,0.45)" strokeWidth={2.5} />
      {deg != null && <Path d="M30,11L40,42L30,36L20,42Z" fill={color} rotation={deg} originX={30} originY={30} />}
    </Svg>
  )
}

function Round({ icon, text, label, color = '#fff', onPress }: { icon?: Icon; /** în locul pictogramei */ text?: string; label: string; color?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress} style={({ pressed }) => [st.round, pressed && { opacity: 0.6 }]}>
      {icon ? <Ionicons name={icon} size={22} color={color} /> : <Text maxFontSizeMultiplier={1} style={{ color, fontSize: 15, fontWeight: '800' }}>{text}</Text>}
    </Pressable>
  )
}

const MUTED = 'rgba(255,255,255,0.62)'
const st = StyleSheet.create({
  route: { height: 44, paddingHorizontal: 18, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: BG },
  mapBar: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 10 },
  credit: { position: 'absolute', bottom: 0, alignSelf: 'center', fontSize: 7, opacity: 0.35 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: BG, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  head: { height: HEAD, flexDirection: 'row', alignItems: 'center', gap: 6 },
  power: { flexShrink: 1, height: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, backgroundColor: '#1c1214', borderWidth: 1, borderColor: 'rgba(255,107,107,0.5)' },
  powerText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  alert: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: BG },
  tile: { backgroundColor: '#12161c', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  label: { color: MUTED, fontSize: 12, fontWeight: '600' },
  sub: { color: MUTED, fontSize: 12, fontWeight: '500', fontVariant: ['tabular-nums'] },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' },
  limit: { position: 'absolute', right: 14, top: 14, width: 56, height: 56, borderRadius: 28, borderWidth: 6, borderColor: '#e02020', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  limitText: { color: '#111', fontSize: 20, fontWeight: '800' },
})
