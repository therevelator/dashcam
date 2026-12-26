import { Ionicons } from '@expo/vector-icons'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import { t as tr, useLang, windName } from '../../i18n'
import { debugLog } from '../../lib/debugLog'
import { attitudeUp, watchAttitude } from '../../lib/attitude'
import { useCameraLive } from '../../lib/lens'
import type { LatLon } from '../../lib/map/geo'
import { useOfflineNav } from '../../lib/map/offline'
import { horizonTags, metres, type Place, placeTags, projector, type Rect, sightsAround, type Sight, type SightsWhy, sightsWhy, type Tag } from '../../lib/nav/core'
import { navSupported } from '../../lib/nav/engine'
import { placesAround } from '../../lib/nav/places'
import { fmtAlt, fmtDist } from '../../lib/offroad'
import { useSettings } from '../../lib/settings'
import { colors } from '../ui'
import { kindIcon, kindName } from './kinds'

/** cât vede camera principală pe latura lungă, la zoom 1x; o medie a telefoanelor, nu o măsurătoare */
const FOV = 66
const BOX = { w: 132, h: 38 }
const RAD = Math.PI / 180
/** după o citire nereușită a fișierului încercăm iar, dar nu la fiecare poziție */
const RETRY_MS = 10_000
/** cât se spune că nu e nimic în cadru: în mers s-ar aprinde și s-ar stinge la fiecare curbă */
const HINT_MS = 15_000

/** Locurile din jur, citite din fișierul de navigație cât `on`. */
function usePlaces(on: boolean, pos: LatLon | null) {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [broken, setBroken] = useState(false)
  const failedAt = useRef(0)
  const asked = useRef<LatLon | null>(null)
  useEffect(() => {
    if (!on || !pos) return
    // lista de 25 km ține câțiva kilometri de mers
    if (asked.current && metres(asked.current, pos) < 2000) return
    if (Date.now() - failedAt.current < RETRY_MS) return
    asked.current = pos
    placesAround(pos).then(
      (p) => {
        setPlaces(p)
        setBroken(false)
      },
      (e) => {
        // fără asta nu s-ar mai încerca până la următorii 2 km
        asked.current = null
        failedAt.current = Date.now()
        setBroken(true)
        debugLog('W', 'repere', `fișierul nu s-a citit: ${String(e)}`)
      },
    )
  }, [on, pos])
  return { places, broken }
}

/** Un munte: semnul butoanelor care arată vârfurile. */
export const PeakIcon = ({ size, color }: { size: number; color: string }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M1.5,20L9,6L13.2,13.6L15.6,9.8L22.500,20Z" fill={color} />
  </Svg>
)

/** ce lipsește ca să apară vârfurile, spus pe ecran în loc de o imagine goală */
function whyText(why: SightsWhy, near: Sight | undefined): string {
  switch (why) {
    case 'build': return tr('Versiunea asta a aplicației nu poate arăta vârfurile.')
    case 'file': return tr('Vârfurile au nevoie de fișierul de navigație, separat de hartă. Apasă ca să-l descarci.')
    case 'camera': return tr('Vârfuri: camera e oprită.')
    case 'front': return tr('Vârfurile se văd doar pe camera din spate.')
    case 'gps': return tr('Vârfuri: aștept poziția GPS.')
    case 'heading': return tr('Vârfuri: nu știu încotro privește telefonul. Pornește de pe loc sau verifică busola.')
    case 'broken': return tr('Fișierul de navigație nu se poate citi. Apasă, șterge-l și descarcă-l din nou.')
    case 'loading': return tr('Se încarcă vârfurile…')
    case 'none': return tr('Niciun vârf sau reper pe o rază de 25 km. Fișierul acoperă doar România.')
    case 'tilt': return tr('Vârfuri: ține telefonul drept, cu camera spre orizont.')
    case 'view': return near ? tr('Niciun vârf în cadru. Caută {0}, spre {1}, la {2}.', { 0: near.p.name || kindName(near.p.kind), 1: windName(near.bearing), 2: fmtDist(near.m) }) : tr('Niciun vârf în cadru.')
  }
}

/**
 * Vârfuri, lacuri, dealuri, refugii… scrise peste imaginea camerei, în direcția lor. Direcția vine din busolă sau din
 * mers, înălțimea din cum e ținut telefonul; camera nu e calibrată, deci pot sta puțin alături.
 */
export const Sights = memo(function Sights({ width, height, pos, heading, altitude, room, cover = false, max, quiet = false, chipTop, onFile }: { width: number; height: number; pos: LatLon | null; heading: number | null; altitude: number | null; /** unde e voie să stea etichetele */ room: Rect; /** imaginea umple ecranul și e tăiată; altfel se vede întreagă, cu margini negre */ cover?: boolean; max?: number; /** un avertisment mai important ocupă locul mesajului */ quiet?: boolean; /** unde stă mesajul care spune ce lipsește */ chipTop: number; /** deschide descărcarea fișierului */ onFile: () => void }) {
  useLang()
  const wanted = useSettings().nav.sights
  const file = useOfflineNav().file
  const live = useCameraLive()
  const zoom = live?.zoom ?? 1
  const [hints, setHints] = useState(true)
  useEffect(() => {
    if (!wanted) return
    setHints(true)
    const id = setTimeout(() => setHints(false), HINT_MS)
    return () => clearTimeout(id)
  }, [wanted])
  const [engine, front] = [navSupported(), live?.road === false]
  const on = wanted && engine && !live?.off && !front && !!file && !!pos && heading != null
  const { places, broken } = usePlaces(on, pos)
  const [up, setUp] = useState<readonly [number, number, number] | null>(null)
  useEffect(() => {
    if (!on) return
    const stop = watchAttitude()
    const id = setInterval(() => {
      const u = attitudeUp()
      setUp((p) => (u && p && Math.abs(u[0] - p[0]) + Math.abs(u[1] - p[1]) + Math.abs(u[2] - p[2]) < 0.015 ? p : u ? [u[0], u[1], u[2]] : null))
    }, 250)
    return () => {
      clearInterval(id)
      stop()
    }
  }, [on])
  const sights = useMemo(() => (on && pos && places ? sightsAround(places, pos, altitude) : []), [on, places, pos, altitude])
  const fov = (2 * Math.atan(Math.tan((FOV * RAD) / 2) / Math.max(0.5, zoom))) / RAD
  // imaginea nu are forma ecranului: calculul se face pe dreptunghiul ei
  const shape = live?.aspect ?? 16 / 9
  const [ax, ay] = width > height ? [shape, 1] : [1, shape]
  const size = (cover ? Math.max : Math.min)(width / ax, height / ay)
  const [iw, ih] = [ax * size, ay * size]
  const inPicture = on && up && width >= 40 ? projector(up, heading, iw, ih, fov) : null
  const tags = !inPicture ? [] : placeTags(
    sights,
    (b, e) => {
      const p = inPicture(b, e)
      return p && { x: p.x + (width - iw) / 2, y: p.y + (height - ih) / 2 }
    },
    room,
    BOX,
    max,
  )
  const why = wanted ? sightsWhy({ engine, file: !!file, cameraOff: !!live?.off, front, pos: !!pos, heading: heading != null, broken, loaded: !!places && !!up, around: sights.length, upright: !!inPicture, shown: tags.length }) : null
  useEffect(() => {
    if (why && why !== 'view') debugLog('I', 'repere', `nu se arată: ${why}`)
  }, [why])
  if (why) {
    const fix = why === 'file' || why === 'broken'
    if (quiet || (!hints && (why === 'view' || why === 'none' || why === 'tilt'))) return null
    return (
      <View pointerEvents="box-none" style={[st.why, { top: chipTop, left: room.x, width: room.w }]}>
        <Pressable disabled={!fix} onPress={onFile} accessibilityRole={fix ? 'button' : 'text'} style={({ pressed }) => [st.whyBox, fix && { borderColor: colors.orange }, pressed && { opacity: 0.6 }]}>
          {fix ? <Ionicons name="download-outline" size={20} color={colors.orange} /> : <PeakIcon size={18} color="#9fe8ff" />}
          <Text maxFontSizeMultiplier={1.2} style={st.whyText}>{whyText(why, sights[0])}</Text>
        </Pressable>
      </View>
    )
  }
  if (!tags.length) return null
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {tags.map(({ s, x, y, top }) => (
          <Line key={`${s.p.lat},${s.p.lon}`} x1={x} y1={top + BOX.h} x2={x} y2={y} stroke="#fff" strokeOpacity={0.75} strokeWidth={1.5} />
        ))}
        {tags.map(({ s, x, y }) => (
          <Circle key={`${s.p.lat},${s.p.lon}`} cx={x} cy={y} r={3.5} fill="#37d5ff" stroke="#fff" strokeWidth={1} />
        ))}
      </Svg>
      <TagBoxes tags={tags} />
    </View>
  )
})

const TagBoxes = ({ tags }: { tags: readonly Tag[] }) =>
  tags.map(({ s, left, top }) => (
    <View key={`${s.p.lat},${s.p.lon}`} style={[st.tag, { left, top }]}>
      <Ionicons name={kindIcon(s.p.kind)} size={14} color="#9fe8ff" />
      <View style={{ flexShrink: 1 }}>
        <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={st.name}>
          {s.p.name || kindName(s.p.kind)}
        </Text>
        <Text maxFontSizeMultiplier={1.1} numberOfLines={1} style={st.info}>
          {[s.p.ele != null && fmtAlt(s.p.ele), fmtDist(s.m)].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  ))

/** ce știe harta despre ce se vede: unde e orizontul și încotro privește */
export interface MapView3D {
  horizon: number
  pitch: number
  focal: number
  bearing: number | null
  w: number
}

/** Vârfurile la orizontul hărții 3D din Offroad. `asked` = butonul tocmai a fost apăsat: abia atunci spune ce lipsește. */
export const MapSights = memo(function MapSights({ view, pos, altitude, left, right, below, chipTop, asked }: { view: MapView3D; pos: LatLon | null; altitude: number | null; left: number; right: number; /** etichetele stau sub orizont */ below: boolean; chipTop: number; asked: boolean }) {
  useLang()
  const wanted = useSettings().nav.sights
  const file = useOfflineNav().file
  const engine = navSupported()
  const { bearing, horizon } = view
  const on = wanted && engine && !!file && !!pos
  const { places, broken } = usePlaces(on, pos)
  const sights = useMemo(() => (on && pos && places ? sightsAround(places, pos, altitude).filter((s) => s.p.kind === 'peak' || s.p.kind === 'hill') : []), [on, places, pos, altitude])
  const seen = horizon > 0
  const tags = seen && bearing != null ? horizonTags(sights, { ...view, bearing }, { left, right }, BOX, below) : []
  const why = wanted ? sightsWhy({ engine, file: !!file, cameraOff: false, front: false, pos: !!pos, heading: bearing != null, broken, loaded: !!places, around: sights.length, upright: seen, shown: tags.length }) : null
  if (why)
    return asked ? (
      <View pointerEvents="none" style={[st.why, { top: chipTop, left, right }]}>
        <View style={st.whyBox}>
          <PeakIcon size={18} color="#9fe8ff" />
          <Text maxFontSizeMultiplier={1.2} style={st.whyText}>{why === 'tilt' ? tr('Înclină harta cu două degete, până se vede orizontul.') : why === 'broken' ? tr('Fișierul de navigație nu se poate citi. Șterge-l și descarcă-l din nou, din Hărți offline.') : whyText(why, sights[0])}</Text>
        </View>
      </View>
    ) : null
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        {tags.map(({ s, x, y, top }) => (
          <Line key={`${s.p.lat},${s.p.lon}`} x1={x} y1={below ? top : top + BOX.h} x2={x} y2={y} stroke="#fff" strokeOpacity={0.75} strokeWidth={1.5} />
        ))}
        {tags.map(({ s, x, y }) => (
          <Circle key={`${s.p.lat},${s.p.lon}`} cx={x} cy={y} r={3.5} fill="#37d5ff" stroke="#fff" strokeWidth={1} />
        ))}
      </Svg>
      <TagBoxes tags={tags} />
    </View>
  )
})

const st = StyleSheet.create({
  why: { position: 'absolute', alignItems: 'center' },
  whyBox: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 460, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(120,220,255,0.5)', backgroundColor: 'rgba(10,14,20,0.82)' },
  whyText: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  tag: { position: 'absolute', width: BOX.w, height: BOX.h, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(120,220,255,0.5)', backgroundColor: 'rgba(10,14,20,0.72)' },
  name: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  info: { color: 'rgba(255,255,255,0.78)', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
})
