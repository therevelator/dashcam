import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, type ComponentRef, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CameraOffDash, useOffView } from '../components/CameraOff'
import { HorizonLevel } from '../components/hud/HorizonLevel'
import { EngineAlert } from '../components/obd/EngineAlert'
import { OffroadOptions } from '../components/offroad/OffroadSettings'
import { Compass, HOLE } from '../components/offroad/Compass'
import { NavSheet } from '../components/nav/NavSheet'
import { PeakIcon } from '../components/nav/Sights'
import { CarChoice } from '../components/offroad/CarChoice'
import { Inclinometer } from '../components/offroad/Inclinometer'
import { LensControls, LensZoom } from '../components/offroad/LensControls'
import { type Metric, MetricDetail, Telemetry, TiltChart } from '../components/offroad/Telemetry'
import { MapScreen } from '../components/offroad/MapScreen'
import { OffroadMap } from '../components/offroad/OffroadMap'
import { WayArrows } from '../components/offroad/WayArrows'
import { WayCamera } from '../components/offroad/WayCamera'
import { TrailHistory } from '../components/offroad/History'
import { MapDownloads, NavDownload } from '../components/offroad/MapDownloads'
import { Sheet } from '../components/offroad/Sheet'
import { colors, TextButton, ToggleRow } from '../components/ui'
import { useMapTheme } from '../hooks/useMapTheme'
import { useOffroadState } from '../hooks/useOffroad'
import { useOrientationSensors } from '../hooks/useOrientationSensors'
import type { GpsFix } from '../hooks/useLocation'
import {
  askFinish,
  currentCarTilt,
  currentFour,
  currentGuide,
  currentTrail,
  deleteObstacle,
  deletePlace,
  fmtDist,
  fourText,
  goToPlace,
  listObstacles,
  listPlaces,
  loadOffroad,
  markObstacle,
  markPlace,
  type MyPlace,
  obstacleInfo,
  OBSTACLES,
  offroadFix,
  pauseTrail,
  placeInfo,
  PLACES,
  pointToPlace,
  readTrail,
  restingSince,
  resumeTrail,
  savedTrails,
  saveZero,
  shareTrail,
  startBacktrack,
  startFollow,
  startTrail,
  stopBacktrack,
  type TiltState,
  trailPaused,
  type TrailInfo,
  trailsNear,
  watchTilt,
  wayBackwards,
  wayGoal,
  wayLeft,
  wayText,
} from '../lib/offroad'
import { distM, type LatLon, type TrailPoint } from '../lib/offroadCore'
import { notify } from '../lib/events'
import { cameraActions, type LensRect, setLens, useCameraLive } from '../lib/lens'
import { tileMode } from '../lib/offroadTiles'
import { offroadTilt, offroadTiltAlert, updateSettings, useSettings } from '../lib/settings'
import { carName } from '../lib/offroadCar'
import { useOfflineNav } from '../lib/map/offline'
import { navSupported } from '../lib/nav/engine'
import { useMapBroken, useSteadySource } from '../lib/map/source'
import { locale, t as tr, useLang, windName } from '../i18n'

/** elementul nativ al unui View */
type ViewRef = ComponentRef<typeof View>
type Icon = ComponentProps<typeof Ionicons>['name']
/** raza hărții din mijlocul busolei, m */
const SCALES = [100, 250, 500, 1000, 2500]
const FIX_STALE_MS = 6000
/** sub viteza asta mașina e oprită; peste a doua, sigur merge (m/s) */
const STILL_MS = 1.5
const DRIVING_MS = 3
/** traseul de acum e abia început: poate vrei să te întorci pe altul */
const FRESH_TRAIL_M = 500
/** după atâta stat propunem pauza de tabără */
const CAMP_MS = 30 * 60_000

/** ce se vede din înclinare: 10 citiri pe secundă, re-randare doar la schimbare de o jumătate de grad */
function useCarTilt(on: boolean): TiltState | null {
  const [t, setT] = useState<TiltState | null>(null)
  useEffect(() => {
    if (!on) return setT(null)
    const unwatch = watchTilt()
    const half = (v: number) => Math.round(v * 2)
    const id = setInterval(() => {
      const n = currentCarTilt()
      setT((p) => (p && n && half(p.roll) === half(n.roll) && half(p.pitch) === half(n.pitch) && p.level === n.level && p.moved === n.moved ? p : n))
    }, 100)
    return () => {
      clearInterval(id)
      unwatch()
    }
  }, [on])
  return t
}

/**
 * Ecranul Offroad: busola mare cu traseul în mijloc, înclinarea mașinii cu avertizare, întoarcerea
 * pe același drum și marcarea obstacolelor. Camera rămâne montată dedesubt și înregistrează.
 */
export function OffroadScreen({ backRef, onOpenSettings, onOpenObd }: { /** „înapoi” de pe telefon */ backRef?: { current: (() => boolean) | null }; onOpenSettings: () => void; onOpenObd: () => void }) {
  useLang()
  useOffroadState()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const s = useSettings()
  const o = s.offroad
  const free = o.phoneIn === 'free'
  const tiltOn = offroadTilt(o)
  // datele mașinii vin prin Bluetooth, deci sunt bune oriunde ar sta telefonul
  const obdOn = s.obd.enabled && o.show.obd

  useEffect(() => {
    loadOffroad()
    if (o.enabled && o.autoTrack && !currentTrail()) startTrail()
    // un traseu în pauză abia citit de pe disc apare imediat
    setNow(Date.now())
    // doar la deschiderea ecranului: dacă oprești traseul, nu pornește la loc singur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // fără GPS nu vine nicio probă care să re-randeze: verificăm noi cât de veche e ultima
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(id)
  }, [])

  const fix = offroadFix()
  const fresh = !!fix && Math.max(now, fix.t) - fix.t < FIX_STALE_MS
  const gpsRef = useRef<GpsFix | null>(null)
  gpsRef.current = fresh ? fix : null
  const orient = useOrientationSensors({ compass: !free, barometer: s.sensors.barometer, fast: true }, gpsRef)
  const tilt = useCarTilt(tiltOn)

  const [scale, setScale] = useState(1)
  const [sheet, setSheet] = useState<'back' | 'places' | 'mark' | 'obstacles' | 'trails' | 'config' | 'maps' | 'car' | 'nav' | 'sights' | null>(null)
  const [metric, setMetric] = useState<Metric | null>(null)
  const [map, setMap] = useState<{ saved: readonly TrailPoint[] | null } | null>(null)

  const lat = fix?.latitude
  const lon = fix?.longitude
  const pos = useMemo<LatLon | null>(() => (lat != null && lon != null ? { lat, lon } : null), [lat, lon])
  const trail = currentTrail()
  const paused = trailPaused()
  const places = listPlaces()
  /** locul spre care nu știm un drum: alegerea merge la navigație sau în linie dreaptă */
  const [navTo, setNavTo] = useState<(LatLon & { name: string }) | null>(null)
  const g = currentGuide()
  const route = useMemo(
    () => (g ? g.guide.ahead() : null),
    // restul drumului se scurtează odată cu poziția
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g?.guide, pos],
  )
  const obstacles = listObstacles()
  const mapTheme = useMapTheme(gpsRef)
  const marks = useMemo(() => [...obstacles.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, color: obstacleInfo(x.kind).color })), ...places.map((x) => ({ id: `loc${x.id}`, lat: x.lat, lon: x.lon, color: placeInfo(x.kind).color }))], [obstacles, places])
  // drumul de întoarcere întreg: harta nu are nevoie de el retăiat la fiecare metru
  const back = g?.guide.pts ?? null

  const portrait = win.height > win.width
  const w = win.width - insets.left - insets.right
  const h = win.height - insets.top - insets.bottom
  // tableta are loc pentru mai multe valori și pentru cadrane lângă busolă; se alege singur, după ecran
  const tablet = Math.min(win.width, win.height) >= 600
  /** telefon culcat: comenzile camerei stau pe verticală lângă busolă, sub ea n-au loc */
  const low = !portrait && !tablet
  const dial = Math.floor(
    portrait ? (tablet ? Math.min(w * 0.54, h * 0.44) : Math.min(w - 16, h * 0.4)) : low ? Math.min(h - 56, w * 0.42) : Math.min(h - 176, w * 0.47),
  )
  /** lățimea coloanei cu valori și a celei cu înclinarea */
  const side = portrait ? w - 20 : w - dial - (low ? 100 : 36)
  const tiltW = portrait && tablet ? w - dial - 36 : side
  const gauge = Math.min(low ? 200 : tablet && !portrait ? 250 : 330, Math.floor((tiltW - 10) / 2))

  // imaginea camerei: ecranul e tăiat rotund în mijlocul busolei, iar camera de dedesubt vine sub tăietură
  const cam = useCameraLive()
  // camera oprită nu lasă busola goală: harta îi ia locul, iar panoul cu senzori se deschide peste ecran
  const camOff = !!cam?.off
  const lensOn = o.center === 'camera' && !!cam && !camOff
  const [dash, setDash] = useState(false)
  const offView = useOffView()
  useEffect(() => setDash(camOff && offView !== 'map'), [camOff, offView])
  const root = useRef<ViewRef>(null)
  const dialRef = useRef<ViewRef>(null)
  const [hole, setHole] = useState<LensRect | null>(null)
  const place = useCallback(() => {
    if (!root.current) return
    dialRef.current?.measureLayout(root.current, (x, y, size) => {
      const d = size * HOLE
      setHole((p) => {
        const n = { x: x + (size - d) / 2, y: y + (size - d) / 2, size: d }
        return p && Math.abs(p.x - n.x) + Math.abs(p.y - n.y) + Math.abs(p.size - n.size) < 0.5 ? p : n
      })
    })
  }, [])
  useEffect(place, [place, dial, win.width, win.height, insets.top, insets.left])
  /** imaginea camerei pe tot ecranul, cu săgețile drumului înapoi peste ea */
  const [full, setFull] = useState(false)
  const camFull = full && !!cam && !camOff
  const lens = useMemo<LensRect | null>(
    () => (camFull ? { x: 0, y: 0, size: win.width, h: win.height } : lensOn ? hole : null),
    [camFull, win.width, win.height, lensOn, hole],
  )
  useEffect(() => setLens(lens), [lens])
  useEffect(() => () => setLens(null), [])

  const navFile = useOfflineNav().file
  /** vârfurile peste imaginea mare a camerei; fără fișierul lor, întâi descărcarea */
  const showSights = () => {
    updateSettings((x) => ({ ...x, nav: { ...x.nav, sights: true } }))
    if (navFile) setFull(true)
    else setSheet('sights')
  }
  /** harta pe tot ecranul: pe mașină, sau pe un traseu salvat */
  const showMap = (saved: readonly TrailPoint[] | null = null) => {
    if (saved && saved.length < 2) return notify(tr('Traseul e încă gol'), 'error')
    setSheet(null)
    setMap({ saved })
  }
  const goBack = (pts?: readonly TrailPoint[]) => {
    // traseul abia a început (de dimineață, la cort): drumul înapoi e probabil unul dintre cele salvate
    if (!pts && (trail?.meter.meters ?? 0) < FRESH_TRAIL_M && savedTrails().length) return setSheet('back')
    const from = pts ?? trail?.pts ?? NONE
    if (startBacktrack(from)) {
      // din pauză, drumul înapoi se înregistrează și el
      if (paused) resumeTrail()
      setSheet(null)
    } else notify(from.length > 1 ? tr('Traseul se termină de unde a început: nu ai pe ce să te întorci. Îl poți urma în sensul lui.') : tr('Traseul e prea scurt ca să te întorci pe el'), 'error')
  }
  const follow = (pts: readonly TrailPoint[]) => {
    if (!startFollow(pts)) return notify(tr('Traseul e încă gol'), 'error')
    setSheet(null)
  }
  const goPlace = (p: MyPlace) => {
    if (goToPlace(p)) return setSheet(null)
    if (!fresh) return notify(tr('Fără semnal GPS: nu știu unde ești acum'), 'error')
    const line = () => pointToPlace(p) && setSheet(null)
    Alert.alert(tr(placeInfo(p.kind).label), tr('Niciun traseu de-al tău nu duce de aici până acolo.'), [
      { text: tr('Nu'), style: 'cancel' },
      ...(navSupported() && navFile
        ? [
            {
              text: tr('Caută un drum pe hartă'),
              onPress: () => {
                setNavTo({ lat: p.lat, lon: p.lon, name: tr(placeInfo(p.kind).label) })
                setSheet('nav')
              },
            },
          ]
        : []),
      { text: tr('Doar direcția'), onPress: line },
    ])
  }
  // nivela apare la intrarea în Offroad cât mașina stă pe loc și se închide singură când pleacă
  const [level, setLevel] = useState(() => tiltOn && !((offroadFix()?.speed ?? 0) > STILL_MS))
  const zero = () => setLevel(true)
  const saveLevel = () => {
    const ok = saveZero()
    if (ok) notify(tr('Înclinometru pus la zero'))
    else notify(tr('Lipsesc datele de la accelerometru'), 'error')
    return ok
  }

  // telefonul nu e fix (sau nu are magnetometru): direcția vine doar din mersul GPS și rămâne ultima când stai
  const gpsHeading = free || orient.hasMag === false
  const lastHdg = useRef<number | null>(null)
  const moving = fresh && fix?.heading != null && (fix.speed ?? 0) > 1
  if (moving) lastHdg.current = fix.heading
  const hdg = gpsHeading ? lastHdg.current : orient.heading
  const alt = orient.altitude ?? (fresh ? fix?.altitude ?? null : null)
  const speed = fresh ? fix?.speed ?? null : null
  const driving = (speed ?? 0) > DRIVING_MS
  useEffect(() => {
    if (driving) setLevel(false)
  }, [driving])

  if (backRef)
    backRef.current = () => {
      if (metric) setMetric(null)
      else if (sheet) setSheet(null)
      else if (level && tiltOn) setLevel(false)
      else if (map) setMap(null)
      else if (camFull) setFull(false)
      else if (dash) setDash(false)
      else askFinish()
      return true
    }

  const tiltAlert = offroadTiltAlert(o)
  /** de pe mesaj: întâi sunetul, apoi ecranul roșu */
  const calm = () => {
    if (o.tiltSound) return quiet()
    updateSettings((x) => ({ ...x, offroad: { ...x.offroad, tiltAlerts: false } }))
    notify(tr('Ecranul roșu e oprit. Îl pornești din Setări, Offroad.'))
  }
  const quiet = () => {
    updateSettings((x) => ({ ...x, offroad: { ...x.offroad, tiltSound: !x.offroad.tiltSound } }))
    notify(o.tiltSound ? tr('Alarma cu sunet e oprită') : s.alertsMuted ? tr('Alarma e pornită, dar alertele aplicației sunt pe mut: nu se aude până nu le pornești') : tr('Alarma cu sunet e pornită: bip de la {0}° în lateral și {1}° la urcare sau coborâre', { 0: o.rollLimit, 1: o.pitchLimit }))
  }

  const four = currentFour()
  // un singur mesaj sub busolă: cel mai important
  const still = trail && !paused && !g ? restingSince() : null
  const banner: { text: string; color: string; onPress?: () => void; quiet?: boolean; pause?: boolean } | null =
    tiltAlert && tilt?.level === 2
      ? { text: tr('PERICOL DE RĂSTURNARE'), color: colors.red, onPress: calm, quiet: true }
      : tilt?.moved
        ? { text: tr('Telefonul stă altfel decât când ai pus înclinometrul la zero. Pune-l la zero și așa, pe loc drept.'), color: colors.orange, onPress: zero }
        : tiltAlert && tilt?.level === 1
          ? { text: tr('Atenție la înclinare'), color: colors.orange }
          : fresh && four
            ? { text: fourText(four), color: colors.orange }
          : !fresh
            ? { text: tr('Fără semnal GPS: traseul și întoarcerea așteaptă'), color: colors.orange }
            : tiltOn && !o.zero && tiltAlert
              ? { text: tr('Pune înclinometrul la zero pe loc drept, ca să pornească avertizarea de răsturnare.'), color: colors.orange, onPress: zero }
              : still != null && now - still > CAMP_MS
                ? { text: tr('Stai de {0} min. Rămâi aici? Pauza păstrează traseul deschis și cruță bateria.', { 0: Math.round((now - still) / 60_000) }), color: '#37d5ff', onPress: pauseTrail, pause: true }
                : null

  /** același mesaj, peste harta mare și peste imaginea pe tot ecranul */
  const loud = tiltAlert && tilt?.level === 2
  const danger = banner && (banner.quiet || !banner.onPress) ? { text: banner.text, color: banner.color, strong: loud } : null
  const way = { back: g ? { guidance: fresh ? g.guidance : null, total: g.guide.total } : null, onStart: () => goBack(), onStop: stopBacktrack, onNav: () => setSheet('nav') }

  const setCenter = (center: typeof o.center) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, center } }))
  const headingFrom = gpsHeading
    ? hdg == null
      ? tr('pornește, ca să aflu direcția')
      : moving
        ? tr('din GPS')
        : tr('ultima direcție din mers')
    : hdg == null
      ? tr('fără busolă')
      : null

  // în mijlocul busolei: camera, harta sau, fără nicio hartă, doar traseul desenat
  const source = useSteadySource(pos)
  const [mapBroken, setMapBroken] = useMapBroken(source, !lensOn)
  const mapOn = !lensOn && !!source && !!pos && !mapBroken
  const middle = Math.round(dial * HOLE)

  const compass = (
    <View style={{ alignItems: 'center', gap: low ? 0 : 8 }}>
      <View style={{ width: portrait && !tablet ? w - 20 : dial, alignItems: 'center' }}>
        <View ref={dialRef} collapsable={false} onLayout={place} style={{ width: dial, height: dial }}>
          {/* cât e deschisă harta mare, cea mică se oprește */}
          {mapOn && !map && (
            <View style={[st.middle, { width: middle, height: middle, borderRadius: middle / 2, left: (dial - middle) / 2, top: (dial - middle) / 2 }]}>
              <OffroadMap compact source={source} theme={mapTheme} pos={pos} heading={hdg} meters={SCALES[scale]} trail={trail?.pts} route={back} obstacles={marks} feet={s.speedUnit === 'mph'} onError={() => setMapBroken(true)} />
            </View>
          )}
          {lensOn && g && (
            <View pointerEvents="none" style={[st.middle, { width: middle, height: middle, borderRadius: middle / 2, left: (dial - middle) / 2, top: (dial - middle) / 2 }]}>
              <WayArrows compact width={middle} height={middle} heading={hdg} guidance={fresh ? g.guidance : null} />
            </View>
          )}
          <Pressable disabled={lensOn} onPress={() => setScale((x) => (x + 1) % SCALES.length)} accessibilityLabel={tr('Schimbă scara hărții')}>
            <Compass
              size={dial}
              heading={hdg}
              pos={pos}
              pts={trail?.pts ?? NONE}
              route={route}
              guidance={fresh ? g?.guidance ?? null : null}
              obstacles={obstacles}
              meters={SCALES[scale]}
              hole={lensOn || mapOn}
            />
          </Pressable>
        </View>
        {/* colțurile rămase libere în jurul cercului */}
        <View pointerEvents="none" style={st.cornerTL}>
          <Text style={[st.hdg, low && { fontSize: 21, lineHeight: 24 }]}>{hdg != null ? `${Math.round(hdg) % 360}°` : '—'}</Text>
          {hdg != null && <Text style={st.wind}>{windName(hdg)}</Text>}
        </View>
        <View style={st.cornerTR}>
          <Pressable
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={camOff ? tr('Panou cu senzori') : o.center === 'camera' ? tr('Arată harta în busolă') : tr('Arată camera în busolă')}
            onPress={() => (camOff ? setDash(true) : setCenter(o.center === 'camera' ? 'trail' : 'camera'))}
            style={({ pressed }) => [st.round, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name={camOff ? 'speedometer-outline' : o.center === 'camera' ? 'map-outline' : 'videocam-outline'} size={20} color={colors.text} />
          </Pressable>
          {/* în landscape cercul e prea aproape de colț: stă în rândul de jos */}
          {!low && (
            <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel={tr('Navigație')} onPress={() => setSheet('nav')} style={({ pressed }) => [st.round, pressed && { opacity: 0.6 }]}>
              <Ionicons name="search" size={20} color="#37d5ff" />
            </Pressable>
          )}
        </View>
        <View style={st.cornerBL}>
          {/* în landscape cercul e prea aproape de colț: butonul e pe camera mare */}
          {lensOn && !low && (
            <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel={tr('Vârfuri pe imaginea camerei')} onPress={showSights} style={({ pressed }) => [st.round, pressed && { opacity: 0.6 }]}>
              <PeakIcon size={22} color="#37d5ff" />
            </Pressable>
          )}
          <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={lensOn ? tr('Camera pe tot ecranul') : tr('Harta pe tot ecranul')} onPress={() => (lensOn ? setFull(true) : showMap())} style={({ pressed }) => [st.round, pressed && { opacity: 0.6 }]}>
            <Ionicons name="expand" size={20} color={colors.text} />
          </Pressable>
        </View>
        <View style={st.cornerBR}>
          {lensOn ? (
            <LensZoom />
          ) : (
            <Pressable hitSlop={8} onPress={() => setScale((x) => (x + 1) % SCALES.length)} accessibilityLabel={tr('Schimbă scara hărții')} style={({ pressed }) => [st.scale, pressed && { opacity: 0.6 }]}>
              <Text style={st.scaleText}>{fmtDist(SCALES[scale])}</Text>
            </Pressable>
          )}
        </View>
      </View>
      {headingFrom && !low && <Text style={st.muted}>{headingFrom}</Text>}
      {!low && <LensControls />}
    </View>
  )

  // harta cerută, dar fără de unde să vină: spunem de ce și ce se poate face
  const noMap = lensOn || mapOn || (!pos && !!source) ? null : source && source.kind !== 'online' ? tr('Harta de pe telefon nu s-a putut deschide.') : source ? tr('Harta nu s-a încărcat de pe internet. Cu harta României descărcată în telefon merge și fără semnal.') : tr('Nu ai harta pe telefon și nici internet, deci se vede doar traseul. Descarcă harta României (cam 500 MB), ca să meargă și fără semnal.')

  const notices = (
    <>
      {paused && trail && (
        <View style={[st.banner, { borderColor: '#ff9f1c', gap: 8 }]}>
          <Text style={[st.bannerText, { color: '#ff9f1c' }]}>
            {paused.auto ? tr('Aplicația a fost închisă pe traseu, {0}. Traseul te așteaptă în pauză.', { 0: when(paused.since) }) : tr('Traseu în pauză din {0}', { 0: when(paused.since) })}
          </Text>
          <Text style={[st.muted, { textAlign: 'center' }]}>{tr('{0} făcuți. Nu se adaugă nimic la traseu și nu se filmează.', { 0: fmtDist(trail.meter.meters) })}</Text>
          <View style={st.row}>
            <Btn icon="play" text={tr('Continuă')} color={colors.green} onPress={resumeTrail} />
            <Btn icon="return-up-back" text={tr('Înapoi pe drum')} color="#37d5ff" onPress={() => goBack(trail.pts)} />
            <Btn icon="stop" text={tr('Încheie')} color={colors.red} onPress={askFinish} />
          </View>
        </View>
      )}
      {noMap && (
        <Pressable onPress={() => (source ? setMapBroken(false) : setSheet('maps'))} style={[st.banner, { borderColor: colors.orange }]}>
          <Text style={[st.bannerText, { color: colors.orange }]}>{noMap}</Text>
          <View style={st.bannerBtn}>
            <Ionicons name={source ? 'refresh' : 'download-outline'} size={18} color="#202328" />
            <Text style={st.bannerBtnText}>{source ? tr('Încearcă din nou') : tr('Descarcă harta')}</Text>
          </View>
        </Pressable>
      )}
      {banner && (
        <View style={[st.banner, { borderColor: banner.color }, loud && { backgroundColor: colors.red }]}>
          <Text style={[st.bannerText, { color: loud ? '#fff' : banner.color }]}>{banner.text}</Text>
          {banner.onPress && (
            <Pressable hitSlop={8} accessibilityRole="button" onPress={banner.onPress} style={({ pressed }) => [st.bannerBtn, pressed && { opacity: 0.6 }]}>
              <Ionicons name={banner.pause ? 'pause' : !banner.quiet ? 'locate-outline' : o.tiltSound ? 'volume-mute' : 'eye-off-outline'} size={18} color="#202328" />
              <Text style={st.bannerBtnText}>{banner.pause ? tr('Pauză') : !banner.quiet ? tr('Pune la zero') : o.tiltSound ? tr('Oprește sunetul') : tr('Oprește ecranul roșu')}</Text>
            </Pressable>
          )}
        </View>
      )}
      {g && (
        <View style={st.guide}>
          <Ionicons name={wayBackwards() ? 'return-up-back' : 'navigate'} size={26} color="#37d5ff" />
          <View style={{ flex: 1 }}>
            <Text style={st.guideBig}>
              {fmtDist(wayLeft())} <Text style={st.muted}>{wayGoal()}</Text>
            </Text>
            <Text style={[st.muted, g.guidance?.offRoute && { color: colors.orange }]}>
              {fresh ? wayText(hdg) : tr('aștept semnalul GPS')}
            </Text>
          </View>
          <Pressable hitSlop={10} onPress={stopBacktrack} style={st.guideStop}>
            <Text style={st.btnText}>{tr('Oprește')}</Text>
          </Pressable>
        </View>
      )}
    </>
  )

  const tiltBlock = tiltOn && (
    <View style={{ gap: 12 }}>
      <Pressable style={st.gauges} onPress={() => setSheet('car')} accessibilityLabel={tr('Alege mașina')}>
        <Inclinometer
          kind="roll"
          deg={tilt && !tilt.moved ? tilt.roll : null}
          limit={o.rollLimit}
          label={tr('Ruliu')}
          note={!tilt || tilt.moved ? tr('nesetat') : Math.abs(tilt.roll) < 1 ? tr('drept') : tilt.roll > 0 ? tr('spre dreapta') : tr('spre stânga')}
          width={gauge}
          car={o.vehicle.id}
          color={o.vehicle.color}
        />
        <Inclinometer
          kind="pitch"
          deg={tilt && !tilt.moved ? tilt.pitch : null}
          limit={o.pitchLimit}
          label={tr('Tangaj')}
          note={!tilt || tilt.moved ? tr('nesetat') : Math.abs(tilt.pitch) < 1 ? tr('drept') : tilt.pitch > 0 ? tr('urci') : tr('cobori')}
          width={gauge}
          car={o.vehicle.id}
          color={o.vehicle.color}
        />
      </Pressable>
      <View style={st.row}>
        <Btn icon="car-sport-outline" text={carName(o.vehicle, tr) ?? tr('Alege mașina')} onPress={() => setSheet('car')} />
        <Btn icon="locate-outline" text={tr('Pune la zero')} onPress={zero} />
        <Btn icon={o.tiltSound ? 'volume-high-outline' : 'volume-mute-outline'} text={o.tiltSound ? tr('Alarmă pornită') : tr('Alarmă oprită')} on={o.tiltSound} onPress={quiet} />
      </View>
      {o.zero && tileMode(o, 'tiltChart') === 'chart' && <TiltChart width={tiltW} rollLimit={o.rollLimit} pitchLimit={o.pitchLimit} />}
    </View>
  )

  const rest = (
    <View style={{ gap: 12 }}>
      {!(portrait && tablet) && notices}
      {!(portrait && tablet) && tiltBlock}
      {obdOn && s.obd.engineAlerts !== false && <EngineAlert inline portrait={portrait} onOpen={onOpenObd} />}
      <Telemetry width={side} full={tablet} altitude={alt} speed={speed} onOpenObd={onOpenObd} onOpen={setMetric} />
      <View style={st.row}>
        <Btn
          icon="phone-portrait-outline"
          text={tr('Telefon în suport')}
          on={!free}
          onPress={() => {
            updateSettings((x) => ({ ...x, offroad: { ...x.offroad, phoneIn: free ? 'mount' : 'free' } }))
            notify(free ? tr('Telefon în suport: ruliul, tangajul și busola sunt pornite') : tr('Telefon liber: fără ruliu, tangaj și avertizare de răsturnare; direcția vine din GPS'))
          }}
        />
        <Btn icon="map-outline" text={tr('Harta pe tot ecranul')} onPress={() => showMap()} />
      </View>
      <View style={st.row}>
        <Btn icon="trail-sign-outline" text={tr('Trasee ({0})', { 0: savedTrails().length })} onPress={() => setSheet('trails')} />
        <Btn icon="warning-outline" text={tr('Obstacole ({0})', { 0: obstacles.length })} onPress={() => setSheet('obstacles')} />
        <Btn icon="location-outline" text={tr('Cort și mașină')} onPress={() => setSheet('places')} />
      </View>
    </View>
  )

  const actions = (
    <View style={st.row}>
      <Btn icon="warning" text={tr('Obstacol')} color="#ffd23f" big={!low} onPress={() => setSheet('mark')} />
      {low && <Btn icon="search" text={tr('Navigație')} color="#37d5ff" onPress={() => setSheet('nav')} />}
      <Btn icon="return-up-back" text={g ? tr('Oprește') : tr('Întoarcere')} color="#37d5ff" big={!low} onPress={() => (g ? stopBacktrack() : goBack())} />
      <Btn icon={trail ? 'stop' : 'play'} text={trail ? tr('Încheie') : tr('Traseu')} color={trail ? colors.red : colors.green} big={!low} onPress={() => (trail ? askFinish() : startTrail())} />
      <Btn icon="options" text={tr('Setări')} big={!low} onPress={() => setSheet('config')} />
    </View>
  )

  return (
    <View ref={root} collapsable={false} style={[st.fill, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }, lens && { backgroundColor: 'transparent' }]}>
      {lens && !camFull && <Mask w={win.width} h={win.height} lens={lens} />}
      {!camFull && (
        <>
      <View style={st.head}>
        <Pressable hitSlop={14} onPress={askFinish} style={st.exit} accessibilityRole="button" accessibilityLabel={tr('Ieși din Offroad')}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
          <Text style={st.btnText}>{tr('Ieși')}</Text>
        </Pressable>
        <Text style={st.title}>{tr('Offroad')}</Text>
        {trail && !paused && (
          <View style={st.rec}>
            <View style={st.recDot} />
            <Text style={st.muted}>{tr('traseu')}</Text>
          </View>
        )}
        {trail && (
          <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={paused ? tr('Continuă traseul') : tr('Pune traseul în pauză')} onPress={paused ? resumeTrail : pauseTrail} style={({ pressed }) => [st.pause, pressed && { opacity: 0.6 }]}>
            <Ionicons name={paused ? 'play' : 'pause'} size={16} color={paused ? '#ff9f1c' : colors.text} />
            <Text style={[st.btnText, paused && { color: '#ff9f1c' }]}>{paused ? tr('Continuă') : tr('Pauză')}</Text>
          </Pressable>
        )}
      </View>
      {portrait ? (
        <>
          {/* busola nu se derulează: camera trebuie să rămână sub ea */}
          {tablet ? (
            <View style={st.top}>
              <View style={{ width: dial }}>{compass}</View>
              <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
                {notices}
                {tiltBlock}
              </View>
            </View>
          ) : (
            <View style={{ paddingVertical: 8 }}>{compass}</View>
          )}
          <ScrollView style={st.scroll} contentContainerStyle={st.body}>
            {rest}
          </ScrollView>
          <View style={[st.foot, { paddingBottom: insets.bottom + 10 }]}>{actions}</View>
        </>
      ) : (
        <View style={[st.wide, { paddingBottom: insets.bottom }]}>
          <View style={{ width: dial, justifyContent: 'center' }}>{compass}</View>
          {low && (
            <View style={{ justifyContent: 'center' }}>
              <LensControls column />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ paddingVertical: 6 }}>{rest}</ScrollView>
            <View style={{ paddingVertical: 8 }}>{actions}</View>
          </View>
        </View>
      )}
        </>
      )}

      {camFull && !map && (
        <WayCamera
          theme={mapTheme}
          source={source}
          pos={pos}
          heading={hdg}
          altitude={alt}
          speed={speed}
          trail={trail?.pts ?? NONE}
          route={back}
          obstacles={marks}
          portrait={portrait}
          way={way}
          alert={danger}
          onSights={() => setSheet('sights')}
          onMark={() => setSheet('mark')}
          onMap={() => showMap()}
          onClose={() => setFull(false)}
        />
      )}

      {dash && camOff && (
        <CameraOffDash
          car={offView === 'obd'}
          gps={fresh ? fix : null}
          heading={hdg}
          altitude={alt}
          grade={orient.grade}
          alert={danger}
          onPower={() => cameraActions.current?.power()}
          onMap={() => {
            setDash(false)
            showMap()
          }}
          onMenu={onOpenSettings}
          onObd={onOpenObd}
          onClose={() => setDash(false)}
        />
      )}

      {map && (
        <MapScreen
          theme={mapTheme}
          pos={pos}
          heading={hdg}
          altitude={alt}
          speed={speed}
          trail={map.saved ?? trail?.pts ?? NONE}
          route={back}
          obstacles={marks}
          whole={!!map.saved}
          portrait={portrait}
          way={map.saved ? undefined : way}
          alert={danger}
          onMark={() => setSheet('mark')}
          onCamera={cam && !camOff && !map.saved ? () => (setMap(null), setFull(true)) : undefined}
          onSights={() => setSheet('sights')}
          onClose={() => setMap(null)}
        />
      )}

      {sheet === 'mark' && (
        <Sheet title={tr('Ce obstacol e aici?')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <View style={st.kinds}>
            {OBSTACLES.map((x) => (
              <Pressable
                key={x.kind}
                style={({ pressed }) => [st.kind, pressed && { opacity: 0.6 }]}
                onPress={() => {
                  markObstacle(x.kind)
                  setSheet(null)
                }}
              >
                <Ionicons name={x.icon as Icon} size={34} color={x.color} />
                <Text style={st.kindText}>{tr(x.label)}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={st.muted}>{tr('Se salvează locul în care e mașina acum. Data viitoare ești anunțat când te apropii de el.')}</Text>
        </Sheet>
      )}

      {sheet === 'maps' && (
        <Sheet title={tr('Hărți pe telefon')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <MapDownloads />
        </Sheet>
      )}

      {sheet === 'nav' && (
        <NavSheet
          pos={fresh ? pos : null}
          heading={hdg}
          portrait={portrait}
          bottom={insets.bottom}
          to={navTo}
          onClose={() => {
            setSheet(null)
            setNavTo(null)
          }}
        />
      )}

      {sheet === 'back' && (
        <Sheet title={tr('Pe ce traseu te întorci?')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <BackChoice pos={fresh ? pos : null} now={trail && trail.pts.length > 1 ? trail.meter.meters : null} onNow={() => goBack(trail!.pts)} onPick={(x) => goBack(readTrail(x.start))} />
        </Sheet>
      )}

      {sheet === 'places' && (
        <Sheet title={tr('Cort și mașină')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <Text style={st.muted}>{tr('Salvează locul în care e telefonul acum. Te duce înapoi pe drumurile tale; dacă niciunul nu ajunge acolo, caută pe hartă sau arată direcția.')}</Text>
          <View style={st.row}>
            {PLACES.map((x) => (
              <Btn key={x.kind} icon={x.icon as Icon} color={x.color} text={x.kind === 'tent' ? tr('Aici e cortul') : tr('Aici e mașina')} onPress={() => markPlace(x.kind)} />
            ))}
          </View>
          {places.map((x) => (
            <View key={x.id} style={st.item}>
              <Ionicons name={placeInfo(x.kind).icon as Icon} size={24} color={placeInfo(x.kind).color} />
              <View style={{ flex: 1 }}>
                <Text style={st.itemTitle}>{tr(placeInfo(x.kind).label)}</Text>
                <Text style={st.muted}>
                  {pos ? `${fmtDist(distM(pos, x))} · ` : ''}
                  {when(x.t)}
                </Text>
              </View>
              <Small icon="navigate-outline" text={tr('Du-mă')} onPress={() => goPlace(x)} />
              <Del title={tr('Ștergi locul?')} onYes={() => deletePlace(x.id)} />
            </View>
          ))}
        </Sheet>
      )}

      {sheet === 'sights' && (
        <Sheet title={tr('Vârfuri și repere')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <Text style={st.muted}>{!navSupported() ? tr('Versiunea asta a aplicației nu poate arăta vârfurile.') : navFile ? tr('Fișierul e pe telefon. Numele apar în direcția lor, peste imaginea camerei și la orizontul hărții 3D.') : tr('Numele și înălțimile vârfurilor stau în fișierul de navigație, separat de harta României. După descărcare merg și fără semnal.')}</Text>
          {navSupported() && <NavDownload />}
          {navFile && <ToggleRow label={tr('Vârfuri peste imaginea camerei și pe harta 3D')} value={s.nav.sights} onChange={(sights) => updateSettings((x) => ({ ...x, nav: { ...x.nav, sights } }))} />}
          {navFile && !camFull && !map && lensOn && (
            <TextButton
              title={tr('Deschide camera pe tot ecranul')}
              onPress={() => {
                setSheet(null)
                setFull(true)
              }}
            />
          )}
        </Sheet>
      )}

      {sheet === 'car' && (
        <Sheet title={tr('Mașina ta')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <CarChoice open />
        </Sheet>
      )}

      {sheet === 'config' && (
        <Sheet title={tr('Setări Offroad')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <OffroadOptions onOpenObd={onOpenObd} />
          <TextButton title={tr('Toate setările aplicației')} onPress={onOpenSettings} />
        </Sheet>
      )}

      {sheet === 'obstacles' && (
        <Sheet title={tr('Obstacole')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          {!obstacles.length && <Text style={st.muted}>{tr('Niciun obstacol marcat. Apasă Obstacol când ești lângă unul.')}</Text>}
          {[...obstacles]
            .map((x) => ({ x, d: pos ? distM(pos, x) : null }))
            .sort((a, b) => (a.d ?? 0) - (b.d ?? 0))
            .map(({ x, d }) => (
              <View key={x.id} style={st.item}>
                <Ionicons name={obstacleInfo(x.kind).icon as Icon} size={24} color={obstacleInfo(x.kind).color} />
                <View style={{ flex: 1 }}>
                  <Text style={st.itemTitle}>{tr(obstacleInfo(x.kind).label)}</Text>
                  <Text style={st.muted}>
                    {d != null ? `${fmtDist(d)} · ` : ''}
                    {new Date(x.t).toLocaleDateString(locale())}
                  </Text>
                </View>
                <Del title={tr('Ștergi obstacolul?')} onYes={() => deleteObstacle(x.id)} />
              </View>
            ))}
        </Sheet>
      )}

      {sheet === 'trails' && (
        <Sheet title={tr('Trasee')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          {trail && (
            <View style={st.item}>
              <View style={{ flex: 1 }}>
                <Text style={st.itemTitle}>{tr('Traseul de acum')}</Text>
                <Text style={st.muted}>{fmtDist(trail.meter.meters)}</Text>
              </View>
              <Small icon="share-outline" text="GPX" onPress={() => void shareTrail(trail.pts)} />
            </View>
          )}
          <TrailHistory onMap={showMap} onBacktrack={goBack} onFollow={follow} />
        </Sheet>
      )}

      {level && tiltOn && (
        <HorizonLevel
          onClose={() => setLevel(false)}
          offroad={{
            onZero: saveLevel,
            car: tilt && !tilt.moved ? tr('Acum: ruliu {0}°, tangaj {1}°', { 0: Math.round(tilt.roll), 1: Math.round(tilt.pitch) }) : null,
          }}
        />
      )}

      {metric && (
        <Sheet title={metric.label} onClose={() => setMetric(null)} portrait={portrait} bottom={insets.bottom}>
          <MetricDetail m={metric} width={Math.min(win.width, 620) - 28} minutes={o.chartMin} now={now} />
        </Sheet>
      )}
    </View>
  )
}

const NONE: TrailPoint[] = []

const when = (t: number) => new Date(t).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit', ...(Date.now() - t > 6 * 86_400_000 && { day: '2-digit', month: 'short' }) })

/** Dimineața la cort: traseele salvate, cel care trece cel mai aproape de tine primul. */
function BackChoice({ pos, now, onNow, onPick }: { pos: LatLon | null; /** m din traseul de acum; null = gol */ now: number | null; onNow: () => void; onPick: (t: TrailInfo) => void }) {
  const [list, setList] = useState<{ info: TrailInfo; d: number | null }[] | null>(null)
  // lista nu se reface la fiecare metru, doar când apare semnalul
  const at = useRef(pos)
  at.current = pos
  const ready = !!pos
  useEffect(() => {
    let live = true
    void trailsNear(at.current).then((x) => live && setList(x))
    return () => {
      live = false
    }
  }, [ready])
  return (
    <View style={{ gap: 4 }}>
      {now != null && <BackRow title={tr('Traseul de acum')} text={fmtDist(now)} onPress={onNow} />}
      {!list && <Text style={st.muted}>{tr('Caut traseele din apropiere…')}</Text>}
      {list?.slice(0, 15).map(({ info, d }) => (
        <BackRow
          key={info.start}
          title={info.name ?? when(info.start)}
          text={[fmtDist(info.meters), d == null ? null : d < 50 ? tr('ești pe el') : tr('la {0} de tine', { 0: fmtDist(d) })].filter(Boolean).join(' · ')}
          near={d != null && d < 500}
          onPress={() => onPick(info)}
        />
      ))}
      {!ready && <Text style={st.muted}>{tr('Fără semnal GPS încă: traseele sunt după dată, nu după distanță.')}</Text>}
    </View>
  )
}

function BackRow({ title, text, near, onPress }: { title: string; text: string; near?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [st.item, { minHeight: 56 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name="return-up-back" size={24} color={near ? '#37d5ff' : colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={st.itemTitle}>{title}</Text>
        <Text style={[st.muted, near && { color: '#37d5ff' }]}>{text}</Text>
      </View>
    </Pressable>
  )
}

/** fundalul ecranului, cu o gaură rotundă în locul imaginii */
const Mask = memo(function Mask({ w, h, lens }: { w: number; h: number; lens: LensRect }) {
  // cu un pixel mai mică decât cercul busolei, ca marginea să fie acoperită de inel
  const r = lens.size / 2 - 1
  const cy = lens.y + lens.size / 2
  const x = lens.x + lens.size / 2 - r
  return (
    <Svg pointerEvents="none" width={w} height={h} style={StyleSheet.absoluteFill}>
      <Path fillRule="evenodd" fill={colors.bg} d={`M0,0H${w}V${h}H0ZM${x},${cy}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0Z`} />
    </Svg>
  )
})

function Btn({ icon, text, onPress, color = colors.text, big, on }: { icon: Icon; text: string; onPress: () => void; color?: string; big?: boolean; /** comutator: verde cât e activ */ on?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={on == null ? 'button' : 'switch'}
      accessibilityState={on == null ? undefined : { checked: on }}
      style={({ pressed }) => [st.btn, big && st.btnBig, on && st.btnOn, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={big ? 26 : 20} color={on ? '#10140f' : color} />
      {/* un singur cuvânt nu se rupe pe două rânduri: se micșorează */}
      <Text style={[st.btnText, big && { fontSize: 13 }, on && { color: '#10140f' }]} numberOfLines={text.includes(' ') ? 2 : 1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2}>
        {text}
      </Text>
    </Pressable>
  )
}

function Small({ icon, text, onPress }: { icon: Icon; text: string; onPress: () => void }) {
  return (
    <Pressable hitSlop={4} onPress={onPress} style={({ pressed }) => [st.small, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={20} color={colors.text} />
      <Text style={st.smallText}>{text}</Text>
    </Pressable>
  )
}

function Del({ title, onYes }: { title: string; onYes: () => void }) {
  return (
    <Pressable
      hitSlop={8}
      accessibilityLabel={tr('Șterge')}
      onPress={() =>
        Alert.alert(title, undefined, [
          { text: tr('Nu'), style: 'cancel' },
          { text: tr('Șterge'), style: 'destructive', onPress: onYes },
        ])
      }
      style={{ padding: 4 }}
    >
      <Ionicons name="trash-outline" size={20} color={colors.muted} />
    </Pressable>
  )
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 48, backgroundColor: colors.header },
  exit: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingRight: 6 },
  title: { color: colors.text, fontSize: 19, fontWeight: '700' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pause: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, marginLeft: 'auto', paddingHorizontal: 12, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff9f1c' },
  scroll: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  body: { padding: 10, paddingBottom: 16, gap: 12 },
  top: { flexDirection: 'row', gap: 16, padding: 10 },
  wide: { flex: 1, flexDirection: 'row', gap: 12, paddingHorizontal: 6 },
  middle: { position: 'absolute', overflow: 'hidden' },
  cornerTL: { position: 'absolute', left: 0, top: 0 },
  cornerTR: { position: 'absolute', right: 0, top: 0, gap: 10 },
  cornerBL: { position: 'absolute', left: 0, bottom: 0, gap: 10 },
  cornerBR: { position: 'absolute', right: 0, bottom: 0 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  scale: { height: 36, borderRadius: 18, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  scaleText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  wind: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  hdg: { color: colors.text, fontSize: 27, lineHeight: 31, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  banner: { borderWidth: 1.5, borderRadius: 10, padding: 10 },
  bannerText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  bannerBtn: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 6, marginTop: 8, borderRadius: 8, backgroundColor: colors.orange, paddingHorizontal: 16, paddingVertical: 9 },
  bannerBtnText: { color: '#202328', fontSize: 14, fontWeight: '800' },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 12, padding: 12 },
  guideBig: { color: colors.text, fontSize: 24, fontWeight: '800' },
  guideStop: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, backgroundColor: colors.chip },
  gauges: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 8, paddingHorizontal: 4 },
  btnOn: { backgroundColor: colors.green, borderColor: colors.green },
  btnBig: { minHeight: 64, paddingVertical: 8, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  foot: { paddingHorizontal: 10, paddingTop: 10, backgroundColor: colors.header },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: { flexGrow: 1, flexBasis: '30%', minHeight: 92, borderRadius: 12, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 6 },
  kindText: { color: colors.text, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 10, padding: 12 },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  small: { alignItems: 'center', minWidth: 40 },
  smallText: { color: colors.muted, fontSize: 10, marginTop: 2 },
})
