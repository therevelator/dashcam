import { StaticMapImageManager } from '@maplibre/maplibre-react-native'
import { mapAssets } from './assets'
import { type Box, inRomania } from './geo'
import { savedMapUrl } from './offline'
import { mapStyle } from './style'

const TIMEOUT_MS = 8000
/** atâta loc în plus în jurul traseului, din lățimea lui, și cel puțin atâtea grade (~200 m) */
const MARGIN = 0.12
const MIN_MARGIN = 0.002

/**
 * Harta topografică (curbe de nivel, forestiere) cu traseul pe ea, ca imagine pentru PDF. null = fără
 * harta României pe telefon, în afara ei, sau motorul hărții n-a răspuns: raportul merge și fără.
 */
export async function contourImage(painted: readonly { color: string; line: [number, number][] }[], box: Box, w: number, h: number, feet: boolean): Promise<string | null> {
  const url = savedMapUrl()
  const [west, south, east, north] = box
  if (!url || !inRomania({ lat: (south + north) / 2, lon: (west + east) / 2 })) return null
  try {
    const style = mapStyle({ schema: 'own', theme: 'day', url, assets: await mapAssets(), feet })
    const line = (id: string, color: unknown, width: number) => ({ id, type: 'line', source: 'drum', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }) // i18n-ignore
    const data = {
      type: 'FeatureCollection',
      features: painted.map((x) => ({ type: 'Feature', properties: { color: x.color }, geometry: { type: 'LineString', coordinates: x.line } })),
    }
    const [x, y] = [Math.max(MIN_MARGIN, (east - west) * MARGIN), Math.max(MIN_MARGIN, (north - south) * MARGIN)]
    const image = StaticMapImageManager.createImage({
      mapStyle: { ...style, sources: { ...style.sources, drum: { type: 'geojson', data } }, layers: [...style.layers, line('drum-case', '#fff', 7), line('drum', ['get', 'color'], 4.5)] }, // i18n-ignore
      bounds: [west - x, south - y, east + x, north + y],
      width: w,
      height: h,
      output: 'base64',
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    const got = await Promise.race([image, new Promise<null>((r) => (timer = setTimeout(() => r(null), TIMEOUT_MS)))])
    clearTimeout(timer)
    return got && (got.startsWith('data:') ? got : `data:image/png;base64,${got}`)
  } catch (e) {
    console.warn('Harta cu curbe de nivel pentru PDF', e)
    return null
  }
}
