import { Camera, type CameraRef, GeoJSONSource, Layer, Map, type MapRef, type ViewStateChangeEvent } from '@maplibre/maplibre-react-native'
import { memo, type ReactNode, type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { type GestureResponderEvent, type NativeSyntheticEvent, StyleSheet, useWindowDimensions, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { useSnappedLine, useSnappedPos } from '../../hooks/useRoadSnap'
import type { MapView3D } from '../nav/Sights'
import { mapAssets } from '../../lib/map/assets'
import { type Box, type LatLon, zoomFor } from '../../lib/map/geo'
import { EYE, Glide, horizonAt, pitchFor } from '../../lib/map/glide'
import { type MapSource, useRelief } from '../../lib/map/source'
import { mapStyle, type MapTheme, PALETTES } from '../../lib/map/style'
import { currentTask } from '../../lib/offroad'
import { isGap, type TrailPoint } from '../../lib/offroadCore'
import { type OffroadSettings, updateSettings, useSettings } from '../../lib/settings'

const TRAIL = '#ff7a00'
const ROUTE = '#12a5e8'
/** punctele vechi ale traseului stau într-o sursă care se schimbă rar, ca să nu trecem 20 000 la fiecare metru */
const CHUNK = 200
/** harta 3D: cât din ecran e cer, de sus */
const SKY = 0.24
/** zoomul de pornire: 3D stă aproape de pământ, iar depărtarea se vede oricum până la orizont */
const ZOOM = 15
const ZOOM_3D = 17
/** cât se înclină 3D cu două degete, grade: sub minim ar fi harta plată, care are butonul ei */
const TILT_MIN = 10
const TILT_MAX = 80

const keepView = (patch: Partial<OffroadSettings['mapView']>) =>
  updateSettings((x) => ({ ...x, offroad: { ...x.offroad, mapView: { ...x.offroad.mapView, ...patch } } }))

export interface MapObstacle extends LatLon {
  id: string
  color: string
}
export interface OffroadMapRef {
  zoomBy: (d: number) => void
  fit: (box: Box) => void
  /** ce se vede acum pe ecran */
  bounds: () => Promise<Box | null>
}

type Feature = GeoJSON.Feature<GeoJSON.Geometry>
const collection = (features: Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const point = (p: LatLon, properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })
/** colecția cu o singură linie, ruptă în bucăți; goală dacă nu e nimic de desenat */
const line = (parts: [number, number][][]): GeoJSON.FeatureCollection => {
  const coordinates = parts.filter((x) => x.length > 1)
  return collection(coordinates.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } }] : [])
}

type Row = [number, number][]
const last = (r: Row) => r[r.length - 1]

/** traseul pus pe drum (`road`, câte puncte sunt gata), rupt acolo unde a lipsit semnalul */
function parts(pts: readonly TrailPoint[], road: readonly Row[], from: number, to: number): Row[] {
  const out: Row[] = []
  for (let i = from; i < to; i++) {
    const row = road[i] ?? [[pts[i].lon, pts[i].lat]]
    if (i === from || isGap(pts[i - 1], pts[i])) out.push([last(row)])
    else out[out.length - 1].push(...row)
  }
  return out
}

/**
 * Harta offroad: un stil, o cameră și ce știe modul Offroad (traseu, întoarcere, obstacole, mașina).
 * Nu descarcă și nu alege nimic singură: primește sursa. Folosită pe tot ecranul și în busolă.
 */
export const OffroadMap = memo(function OffroadMap({
  source,
  theme,
  pos: gps,
  heading,
  follow = true,
  headingUp = true,
  meters,
  trail = NONE,
  painted,
  pad = 80,
  below = 0,
  route = null,
  obstacles = CLEAR,
  feet = false,
  compact = false,
  tilted = false,
  start,
  onPan,
  onCenter,
  onError,
  over,
  ref,
}: {
  source: MapSource
  theme: MapTheme
  pos: LatLon | null
  heading: number | null
  /** harta stă pe mașină */
  follow?: boolean
  /** sus e direcția de mers; altfel nordul */
  headingUp?: boolean
  /** raza din jurul mașinii, m. Lipsește = zoomul îl alege omul, cu degetele */
  meters?: number
  trail?: readonly TrailPoint[]
  /** traseul în bucăți colorate (pantă, viteză…); ia locul liniei portocalii */
  painted?: readonly { color: string; line: [number, number][] }[]
  /** marginea liberă din jurul lui `start`, în puncte */
  pad?: number
  /** cât acoperă de jos busola-bandă, în puncte: mașina stă deasupra ei */
  below?: number
  route?: readonly LatLon[] | null
  obstacles?: readonly MapObstacle[]
  feet?: boolean
  /** în busolă: fără gesturi, iar cercul e tăiat de cine o pune acolo */
  compact?: boolean
  /** 3D: privită din spatele mașinii, cu relief */
  tilted?: boolean
  /** unde se deschide, dacă nu pe mașină */
  start?: Box | null
  /** omul a mutat harta cu degetul */
  onPan?: () => void
  onCenter?: (p: LatLon) => void
  onError?: () => void
  /** ce se pune peste harta 3D cât urmează mașina, după orizontul ei */
  over?: (view: MapView3D) => ReactNode
  ref?: Ref<OffroadMapRef>
}) {
  const pos = useSnappedPos(source, gps, heading)
  const [assets, setAssets] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const win = useWindowDimensions()
  const map = useRef<MapRef>(null)
  const camera = useRef<CameraRef>(null)
  /** degetul e pe hartă: camera nu o trage înapoi */
  const touching = useRef(false)
  const saved = useSettings().offroad.mapView
  /** apropierea lăsată data trecută, pentru 2D sau 3D */
  const kept = tilted ? saved.zoom3d : saved.zoom
  const zoom = useRef(kept ?? (tilted ? ZOOM_3D : ZOOM))
  const failed = useRef(onError)
  failed.current = onError

  useEffect(() => {
    let on = true
    mapAssets().then(
      (a) => on && setAssets(a),
      (e) => {
        console.warn('Fonturile hărții', e)
        if (on) failed.current?.()
      },
    )
    return () => {
      on = false
    }
  }, [])

  const { schema, url, tiles } = source
  const heights = useRelief()
  // busola și harta din colț sunt mici: umbrele nu s-ar vedea, dar ar costa
  const relief = compact ? null : heights
  const style = useMemo(() => (assets ? mapStyle({ schema, url, tiles, theme, assets, feet, relief, raised: tilted }) : null), [assets, schema, url, tiles, theme, feet, relief, tilted])
  // pe tot ecranul mașina stă jos, ca să se vadă drumul din față
  const tall = size.h || win.height
  const lookAhead = !compact && headingUp ? Math.round((tall - below) * (tilted ? 0.48 : 0.3)) : 0
  const car = 0.5 + (lookAhead - below) / 2 / tall
  const pitch = !tilted ? 0 : (!compact && saved.tilt) || pitchFor(car, SKY)
  const flat = useRef(!tilted)
  if (flat.current === tilted) {
    flat.current = !tilted
    zoom.current = kept ?? Math.max(5, Math.min(19, zoom.current + (tilted ? ZOOM_3D - ZOOM : ZOOM - ZOOM_3D)))
  }

  const glide = useRef(new Glide()).current
  const next = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** duce camera unde va fi mașina la capătul mișcării, apoi se cheamă singură cât timp mașina merge */
  const drive = useRef<(ms?: number) => void>(() => {})
  drive.current = (ms) => {
    clearTimeout(next.current)
    if (!follow || !pos || touching.current || !size.w) return
    const now = Date.now()
    const live = glide.live(now)
    const span = ms ?? glide.span(now)
    const to = glide.at(now + span) ?? pos
    if (meters != null) zoom.current = zoomFor(to.lat, meters, size.w / 2)
    try {
      camera.current?.easeTo({
        center: [to.lon, to.lat],
        zoom: zoom.current,
        ...(headingUp ? heading != null && { bearing: heading } : { bearing: 0 }),
        padding: { top: lookAhead, right: 0, bottom: below, left: 0 },
        pitch,
        duration: span,
        easing: 'linear',
      })
    } catch {
      // camera nu e încă legată de hartă: vine următoarea poziție
    }
    if (live) next.current = setTimeout(() => drive.current(), span * 0.8)
  }
  useEffect(() => {
    if (pos) glide.fix(pos, Date.now())
    drive.current()
  }, [glide, pos, follow, heading, headingUp, meters, size.w, lookAhead, below, style, pitch])
  useEffect(() => () => clearTimeout(next.current), [])
  // mutată cu degetul, harta nu mai e condusă de efectul de mai sus: înclinarea se schimbă separat
  useEffect(() => {
    try {
      if (!follow) camera.current?.zoomTo(zoom.current, { pitch, duration: 400 })
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitch])

  // cerul se desenează după înclinarea pe care o are harta cu adevărat, nu după cea cerută
  const [real, setReal] = useState<number | null>(null)
  const measure = () => map.current?.getPitch().then((p) => setReal(Math.round(p * 2) / 2), () => {})
  useEffect(() => {
    if (!pitch) return setReal(null)
    const t = setTimeout(measure, 1500)
    return () => clearTimeout(t)
  }, [pitch, style, size.w])
  const horizon = Math.round(tall * horizonAt(car, pitch ? real ?? pitch : 0))

  // Degetele se urmăresc aici, nu din evenimentele hărții: cu harta mereu în mers, ea nu mai anunță când începe un gest.
  const hand = useRef({ x: 0, y: 0, many: false, moved: false, down: false })
  const later = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** cât două degete înclină harta, cerul coboară sau urcă odată cu ele */
  const watch = useRef<ReturnType<typeof setInterval>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(later.current)
      clearInterval(watch.current)
    },
    [],
  )
  const letGo = async () => {
    clearTimeout(later.current)
    clearInterval(watch.current)
    const tilt = tilted && hand.current.many ? await map.current?.getPitch().catch(() => null) : null
    // între timp degetul poate fi iar pe hartă
    if (hand.current.down) return
    hand.current.many = false
    touching.current = false
    const next = tilt == null ? pitch : Math.max(TILT_MIN, Math.min(TILT_MAX, Math.round(tilt)))
    // înclinarea nouă pornește ea camera, prin `pitch`
    if (Math.abs(next - pitch) > 1) {
      setReal(next)
      keepView({ tilt: next })
    } else drive.current()
  }
  /** apropierea aleasă pe mașină se păstrează; cea din jurul altui loc nu */
  const keepZoom = () => {
    if (follow && Math.abs(zoom.current - (kept ?? (tilted ? ZOOM_3D : ZOOM))) > 0.05) keepView({ [tilted ? 'zoom3d' : 'zoom']: Math.round(zoom.current * 100) / 100 })
  }
  const touch = compact
    ? undefined
    : {
        onTouchStart: ({ nativeEvent: e }: GestureResponderEvent) => {
          clearTimeout(later.current)
          clearTimeout(next.current)
          touching.current = true
          if (e.touches.length > 1) {
            hand.current.many = true
            clearInterval(watch.current)
            if (tilted) watch.current = setInterval(measure, 80)
          } else hand.current = { x: e.pageX, y: e.pageY, many: false, moved: false, down: true }
        },
        // doar apropiată sau rotită, harta rămâne pe mașină; trasă cu peste o optime de ecran, nu
        onTouchMove: ({ nativeEvent: e }: GestureResponderEvent) => {
          const h = hand.current
          if (h.many || h.moved || !follow || Math.hypot(e.pageX - h.x, e.pageY - h.y) < Math.min(size.w, size.h) / 8) return
          h.moved = true
          onPan?.()
        },
        onTouchEnd: ({ nativeEvent: e }: GestureResponderEvent) => {
          // harta mai alunecă puțin după deget; onMoved spune când s-a oprit
          if (e.touches.length) return
          hand.current.down = false
          later.current = setTimeout(letGo, 1200)
        },
        onTouchCancel: () => {
          hand.current.down = false
          later.current = setTimeout(letGo, 1200)
        },
      }

  const settle = async (v: Partial<{ zoom: number; box: Box }>) => {
    if (v.zoom != null) zoom.current = v.zoom
    // pe mașină, zoomul merge odată cu mersul: o mutare separată l-ar opri pe loc
    if (follow && !v.box) {
      keepZoom()
      return drive.current(350)
    }
    try {
      if (v.box) camera.current?.fitBounds(v.box, { padding: { top: 90, right: 70, bottom: 90 + below, left: 70 }, duration: 500, easing: 'ease' })
      else camera.current?.zoomTo(zoom.current, { duration: 200 })
    } catch {}
  }
  useImperativeHandle(ref, () => ({
    zoomBy: (d) => void settle({ zoom: Math.max(5, Math.min(19, zoom.current + d)) }),
    fit: (box) => void settle({ box }),
    bounds: async () => ((await map.current?.getBounds()) as Box | undefined) ?? null,
  }))

  const onMoved = (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    const v = e.nativeEvent
    const center = { lon: v.center[0], lat: v.center[1] }
    if (touching.current) {
      if (v.userInteraction) {
        zoom.current = v.zoom
        // cu degetele încă pe hartă gestul nu s-a încheiat
        if (hand.current.down) return
        keepZoom()
        void letGo()
      }
    } else if (!follow) zoom.current = v.zoom
    onCenter?.(center)
  }

  const cut = Math.floor(trail.length / CHUNK) * CHUNK
  const plain = !painted
  const road = useSnappedLine(source, plain ? trail : NONE)
  // cât din partea veche e pus pe drum: se redesenează doar cât mai e de pus
  const oldTo = Math.min(cut + 1, trail.length)
  const oldDone = Math.min(road.length, oldTo)
  const old = useMemo(
    () => line(plain ? parts(trail, road, 0, oldTo) : []),
    // tablourile cresc pe loc: lungimile spun că s-au schimbat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trail, road, oldTo, oldDone, plain],
  )
  const fresh = useMemo(
    () => line(plain ? parts(trail, road, cut, trail.length) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trail, road, cut, trail.length, Math.max(cut, road.length), plain],
  )
  const inks = useMemo(() => (painted ?? []).flatMap((x) => x.line.map(([lon, lat]) => ({ lon, lat }))), [painted])
  const inked = useSnappedLine(source, inks)
  const paint = useMemo(
    () => {
      let i = 0
      return collection(
        (painted ?? []).map(({ color, line }) => {
          const at = line.map((p) => inked[i++] ?? [p])
          return { type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: at.flatMap((r, n) => (n ? r : [last(r)])) } }
        }),
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [painted, inked, inked.length],
  )
  // drumul navigației e deja pe drumurile hărții; cel înapoi e făcut din puncte măsurate
  const walked = route && !currentTask() ? route : NONE
  const wayRoad = useSnappedLine(source, walked)
  const back = useMemo(
    () => line(route ? [route.flatMap((p, i) => (i ? wayRoad[i] : wayRoad[i]?.slice(-1)) ?? [[p.lon, p.lat]])] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route, wayRoad, wayRoad.length],
  )
  const first = trail[0]
  const marks = useMemo(() => collection([...(first ? [point(first, { color: '#24a854' })] : []), ...obstacles.map((o) => point(o, { color: o.color }))]), [first, obstacles])
  // pe mașină, săgeata stă fixă pe ecran și în modul cu nordul în sus: pusă pe hartă ar sări la fiecare poziție GPS
  const arrow = follow
  const me = useMemo(() => collection(pos && !arrow ? [point(pos, { heading: heading ?? 0, icon: heading == null ? 'dot' : 'me' })] : []), [pos, heading, arrow])

  if (!style) return <View style={[StyleSheet.absoluteFill, { backgroundColor: PALETTES[theme].land }]} />
  const initial = start ? { bounds: start, padding: { top: pad, right: pad, bottom: pad, left: pad } } : { center: (pos ? [pos.lon, pos.lat] : [25, 45.9]) as [number, number], zoom: pos ? zoom.current : 6, pitch, bearing: headingUp ? heading ?? 0 : 0, padding: { top: follow ? lookAhead : 0, right: 0, bottom: follow ? below : 0, left: 0 } }
  return (
    <View style={StyleSheet.absoluteFill} {...touch} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Map
        // altă sursă = altă hartă; motorul nu schimbă bine sursele unui stil pornit
        key={url ?? tiles?.[0]}
        ref={map}
        style={StyleSheet.absoluteFill}
        mapStyle={style}
        // o suprafață separată n-ar putea fi tăiată rotund și ar trece peste preview-ul camerei
        androidView="texture"
        preferredFramesPerSecond={compact ? 30 : 60}
        dragPan={!compact}
        touchZoom={!compact}
        doubleTapZoom={!compact}
        touchRotate={!compact && !headingUp}
        touchPitch={!compact && tilted}
        attribution={false}
        logo={false}
        compass={false}
        scaleBar={false}
        onRegionDidChange={onMoved}
        onDidFailLoadingMap={onError}
      >
        <Camera ref={camera} initialViewState={initial} minZoom={5} maxZoom={19} />
        <GeoJSONSource id="trail-old" data={old}>
          <Layer id="trail-old-case" type="line" layout={ROUND} paint={{ 'line-color': '#fff', 'line-width': 8 }} />
          <Layer id="trail-old" type="line" layout={ROUND} paint={{ 'line-color': TRAIL, 'line-width': 5 }} />
        </GeoJSONSource>
        <GeoJSONSource id="trail-new" data={fresh}>
          <Layer id="trail-new-case" type="line" layout={ROUND} paint={{ 'line-color': '#fff', 'line-width': 8 }} />
          <Layer id="trail-new" type="line" layout={ROUND} paint={{ 'line-color': TRAIL, 'line-width': 5 }} />
        </GeoJSONSource>
        <GeoJSONSource id="painted" data={paint}>
          <Layer id="painted-case" type="line" layout={ROUND} paint={{ 'line-color': '#fff', 'line-width': 8 }} />
          <Layer id="painted" type="line" layout={ROUND} paint={{ 'line-color': ['get', 'color'], 'line-width': 5 }} />
        </GeoJSONSource>
        <GeoJSONSource id="route" data={back}>
          <Layer id="route-case" type="line" layout={ROUND} paint={{ 'line-color': ROUTE, 'line-width': WAY_WIDTH, 'line-opacity': 0.3 }} />
          <Layer id="route" type="line" layout={ROUND} paint={{ 'line-color': ROUTE, 'line-width': compact ? 4 : 5, 'line-opacity': 0.75 }} />
        </GeoJSONSource>
        <GeoJSONSource id="marks" data={marks}>
          <Layer id="marks" type="circle" paint={{ 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 }} />
        </GeoJSONSource>
        <GeoJSONSource id="me" data={me}>
          <Layer
            id="me"
            type="symbol"
            layout={{ 'icon-image': ['get', 'icon'], 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }}
          />
        </GeoJSONSource>
      </Map>
      {horizon > 0 && <Sky theme={theme} horizon={horizon} tall={tall} />}
      {tilted && follow && size.w > 0 && over?.({ horizon, pitch: real ?? pitch, focal: EYE * tall, bearing: headingUp ? heading : 0, w: size.w })}
      {/* cât harta urmează mașina, săgeata stă pe loc și drumul curge pe sub ea */}
      {arrow && pos && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingTop: lookAhead, paddingBottom: below }]}>
          <Svg width={40} height={40} style={{ transform: [...(tilted ? [{ perspective: 300 }, { rotateX: `${Math.round(Math.min(55, pitch * 0.75))}deg` }, { scale: 1.35 }] : []), { rotateZ: `${headingUp ? 0 : heading ?? 0}deg` }] }}>
            <Path d={heading == null ? 'M20,11a9,9 0 1 0 0.01,0Z' : 'M20,4L33,35L20,28L7,35Z'} fill="#1f8fff" stroke="#fff" strokeWidth={3.5} strokeLinejoin="round" />
          </Svg>
        </View>
      )}
    </View>
  )
})

const SKIES: Record<MapTheme, [string, string]> = { day: ['#5f9fd6', '#dcebf5'], night: ['#05080f', '#2b3a4d'], hud: ['#000000', '#101820'] }
/** Cerul de deasupra orizontului și ceața în care se pierde depărtarea. Motorul hărții nu le desenează. */
const Sky = memo(function Sky({ theme, horizon, tall }: { theme: MapTheme; horizon: number; tall: number }) {
  const [top, low] = SKIES[theme]
  const haze = Math.round(tall * 0.11)
  const h = horizon + haze
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: h }}>
      <Svg width="100%" height={h}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2={h} gradientUnits="userSpaceOnUse">
            <Stop offset={0} stopColor={top} />
            <Stop offset={horizon / h} stopColor={low} />
            <Stop offset={(horizon + haze * 0.4) / h} stopColor={low} stopOpacity={0.85} />
            <Stop offset={1} stopColor={low} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={h} fill="url(#sky)" />
      </Svg>
    </View>
  )
})

const NONE: readonly TrailPoint[] = []
const WAY_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 9, 15, 16, 18, 26]
const CLEAR: MapObstacle[] = []
const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const
