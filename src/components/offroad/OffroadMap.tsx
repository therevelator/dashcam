import { Camera, type CameraRef, GeoJSONSource, Layer, Map, type MapRef, type ViewStateChangeEvent } from '@maplibre/maplibre-react-native'
import { memo, type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { type NativeSyntheticEvent, StyleSheet, useWindowDimensions, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { mapAssets } from '../../lib/map/assets'
import { type Box, type LatLon, zoomFor } from '../../lib/map/geo'
import { type MapSource, useRelief } from '../../lib/map/source'
import { mapStyle, type MapTheme, PALETTES } from '../../lib/map/style'
import { distM, isGap, type TrailPoint } from '../../lib/offroadCore'

const TRAIL = '#ff7a00'
const ROUTE = '#12a5e8'
/** punctele vechi ale traseului stau într-o sursă care se schimbă rar, ca să nu trecem 20 000 la fiecare metru */
const CHUNK = 200
/** cât se înclină harta 3D; peste atât numele din depărtare se calcă */
const TILT = 55
/** cât durează o mutare a camerei: puțin peste pasul busolei, ca mișcarea să curgă */
const EASE_MS = 300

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

/** traseul, rupt acolo unde a lipsit semnalul */
function parts(pts: readonly TrailPoint[], from: number, to: number): [number, number][][] {
  const out: [number, number][][] = []
  for (let i = from; i < to; i++) {
    if (i === from || isGap(pts[i - 1], pts[i])) out.push([])
    out[out.length - 1].push([pts[i].lon, pts[i].lat])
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
  pos,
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
  ref?: Ref<OffroadMapRef>
}) {
  const [assets, setAssets] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const win = useWindowDimensions()
  const map = useRef<MapRef>(null)
  const camera = useRef<CameraRef>(null)
  /** degetul e pe hartă: camera nu o trage înapoi */
  const touching = useRef(false)
  // înclinată se vede departe: puțin mai de sus, ca să încapă și dealurile
  const zoom = useRef(tilted ? 14 : 15)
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
  const pitch = tilted ? TILT : 0

  // pe tot ecranul mașina stă în treimea de jos, ca să se vadă drumul din față
  const lookAhead = !compact && headingUp ? Math.round(((size.h || win.height) - below) * 0.3) : 0
  const place = follow ? pos : null
  useEffect(() => {
    if (!place || touching.current || !size.w) return
    if (meters != null) zoom.current = zoomFor(place.lat, meters, size.w / 2)
    try {
      camera.current?.easeTo({
        center: [place.lon, place.lat],
        zoom: zoom.current,
        ...(headingUp ? heading != null && { bearing: heading } : { bearing: 0 }),
        padding: { top: lookAhead, right: 0, bottom: below, left: 0 },
        pitch,
        duration: EASE_MS,
        easing: 'linear',
      })
    } catch {
      // camera nu e încă legată de hartă: vine următoarea poziție
    }
  }, [place, heading, headingUp, meters, size.w, lookAhead, below, style, pitch])
  // mutată cu degetul, harta nu mai e condusă de efectul de mai sus: înclinarea se schimbă separat
  useEffect(() => {
    try {
      if (!follow) camera.current?.zoomTo(zoom.current, { pitch, duration: 400 })
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitch])

  const settle = async (v: Partial<{ zoom: number; box: Box }>) => {
    if (v.zoom != null) zoom.current = v.zoom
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
    if (v.userInteraction) {
      zoom.current = v.zoom
      // doar apropiată sau rotită, harta rămâne pe mașină; mutată cu peste o optime de ecran, nu;
      // înclinată, partea de sus e mult mai departe, deci pragul crește
      const perPoint = ((40_075_016.686 * Math.cos((center.lat * Math.PI) / 180)) / 512 / 2 ** v.zoom) * (tilted ? 2 : 1)
      if (pos && follow && distM(center, pos) / perPoint > Math.abs(lookAhead - below) / 2 + Math.min(size.w, size.h) / 8) onPan?.()
    } else if (!follow) zoom.current = v.zoom
    touching.current = false
    onCenter?.(center)
  }

  const cut = Math.floor(trail.length / CHUNK) * CHUNK
  const plain = !painted
  const old = useMemo(() => line(plain ? parts(trail, 0, Math.min(cut + 1, trail.length)) : []), [trail, cut, plain])
  const fresh = useMemo(
    () => line(plain ? parts(trail, cut, trail.length) : []),
    // tabloul de puncte crește pe loc: lungimea spune că s-a schimbat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trail, cut, trail.length, plain],
  )
  const paint = useMemo(
    () => collection((painted ?? []).map(({ color, line }) => ({ type: 'Feature', properties: { color }, geometry: { type: 'LineString', coordinates: line } }))),
    [painted],
  )
  const back = useMemo(() => line(route ? [route.map((p) => [p.lon, p.lat])] : []), [route])
  const first = trail[0]
  const marks = useMemo(() => collection([...(first ? [point(first, { color: '#24a854' })] : []), ...obstacles.map((o) => point(o, { color: o.color }))]), [first, obstacles])
  const arrow = follow && (headingUp || heading == null)
  const me = useMemo(() => collection(pos && !arrow ? [point(pos, { heading: heading ?? 0, icon: heading == null ? 'dot' : 'me' })] : []), [pos, heading, arrow])

  if (!style) return <View style={[StyleSheet.absoluteFill, { backgroundColor: PALETTES[theme].land }]} />
  const initial = start ? { bounds: start, padding: { top: pad, right: pad, bottom: pad, left: pad } } : { center: (pos ? [pos.lon, pos.lat] : [25, 45.9]) as [number, number], zoom: pos ? zoom.current : 6, pitch, bearing: headingUp ? heading ?? 0 : 0, padding: { top: follow ? lookAhead : 0, right: 0, bottom: follow ? below : 0, left: 0 } }
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Map
        // altă sursă = altă hartă; motorul nu schimbă bine sursele unui stil pornit
        key={url ?? tiles?.[0]}
        ref={map}
        style={StyleSheet.absoluteFill}
        mapStyle={style}
        // o suprafață separată n-ar putea fi tăiată rotund și ar trece peste preview-ul camerei
        androidView="texture"
        preferredFramesPerSecond={compact ? 20 : 30}
        dragPan={!compact}
        touchZoom={!compact}
        doubleTapZoom={!compact}
        touchRotate={!compact && !headingUp}
        touchPitch={false}
        attribution={false}
        logo={false}
        compass={false}
        scaleBar={false}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) touching.current = true
        }}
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
          {/* săgeți culcate pe drum, spre start. Fără icon-padding: pe Android biblioteca îl vrea listă și închide aplicația */}
          <Layer
            id="route-way"
            type="symbol"
            layout={{ 'symbol-placement': 'line', 'symbol-spacing': compact ? 46 : 58, 'icon-image': 'way', 'icon-size': compact ? 0.6 : WAY_SIZE, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map' }}
            paint={{ 'icon-opacity': 0.9 }}
          />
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
      {/* cât harta urmează mașina, săgeata stă pe loc și drumul curge pe sub ea */}
      {arrow && pos && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingTop: lookAhead, paddingBottom: below }]}>
          <Svg width={40} height={40} style={tilted ? { transform: [{ perspective: 300 }, { rotateX: `${TILT - 10}deg` }, { scale: 1.35 }] } : undefined}>
            <Path d={heading == null ? 'M20,11a9,9 0 1 0 0.01,0Z' : 'M20,4L33,35L20,28L7,35Z'} fill="#1f8fff" stroke="#fff" strokeWidth={3.5} strokeLinejoin="round" />
          </Svg>
        </View>
      )}
    </View>
  )
})

const NONE: TrailPoint[] = []
const WAY_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 9, 15, 16, 18, 26]
const WAY_SIZE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 0.6, 15, 0.85, 18, 1.3]
const CLEAR: MapObstacle[] = []
const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const
