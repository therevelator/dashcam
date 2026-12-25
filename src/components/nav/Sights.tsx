import { Ionicons } from '@expo/vector-icons'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line } from 'react-native-svg'
import { useLang } from '../../i18n'
import { attitudeUp, watchAttitude } from '../../lib/attitude'
import { useCameraLive } from '../../lib/lens'
import type { LatLon } from '../../lib/map/geo'
import { useOfflineNav } from '../../lib/map/offline'
import { metres, type Place, placeTags, projector, type Rect, sightsAround } from '../../lib/nav/core'
import { placesAround } from '../../lib/nav/places'
import { fmtAlt, fmtDist } from '../../lib/offroad'
import { useSettings } from '../../lib/settings'
import { colors } from '../ui'
import { kindIcon, kindName } from './kinds'

/** cât vede camera principală pe latura lungă, la zoom 1x; o medie a telefoanelor, nu o măsurătoare */
const FOV = 66
const BOX = { w: 132, h: 38 }
const RAD = Math.PI / 180

/**
 * Vârfuri, lacuri, dealuri, refugii… scrise peste imaginea camerei, în direcția lor. Direcția vine din busolă sau din
 * mers, înălțimea din cum e ținut telefonul; camera nu e calibrată, deci pot sta puțin alături.
 */
export const Sights = memo(function Sights({ width, height, pos, heading, altitude, room, taken, cover = false, max }: { width: number; height: number; pos: LatLon | null; heading: number | null; altitude: number | null; /** unde e voie să stea etichetele */ room: Rect; /** ce e deja acolo */ taken?: readonly Rect[]; /** imaginea umple ecranul și e tăiată; altfel se vede întreagă, cu margini negre */ cover?: boolean; max?: number }) {
  useLang()
  const wanted = useSettings().nav.sights
  const file = useOfflineNav().file
  const live = useCameraLive()
  const zoom = live?.zoom ?? 1
  const on = wanted && !live?.off && live?.road !== false && !!file && !!pos && heading != null
  const [places, setPlaces] = useState<Place[]>([])
  const asked = useRef<LatLon | null>(null)
  useEffect(() => {
    if (!on || !pos) return
    // lista de 25 km ține câțiva kilometri de mers
    if (asked.current && metres(asked.current, pos) < 2000) return
    asked.current = pos
    placesAround(pos).then(setPlaces, () => {})
  }, [on, pos])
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
  const sights = useMemo(() => (on && pos ? sightsAround(places, pos, altitude) : []), [on, places, pos, altitude])
  if (!on || !up || !sights.length || width < 40) return null
  const fov = (2 * Math.atan(Math.tan((FOV * RAD) / 2) / Math.max(0.5, zoom))) / RAD
  // imaginea nu are forma ecranului: calculul se face pe dreptunghiul ei
  const shape = live?.aspect ?? 16 / 9
  const [ax, ay] = width > height ? [shape, 1] : [1, shape]
  const size = (cover ? Math.max : Math.min)(width / ax, height / ay)
  const [iw, ih] = [ax * size, ay * size]
  const inPicture = projector(up, heading, iw, ih, fov)
  if (!inPicture) return null
  const tags = placeTags(
    sights,
    (b, e) => {
      const p = inPicture(b, e)
      return p && { x: p.x + (width - iw) / 2, y: p.y + (height - ih) / 2 }
    },
    room,
    BOX,
    taken,
    max,
  )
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
      {tags.map(({ s, left, top }) => (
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
      ))}
    </View>
  )
})

const st = StyleSheet.create({
  tag: { position: 'absolute', width: BOX.w, height: BOX.h, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(120,220,255,0.5)', backgroundColor: 'rgba(10,14,20,0.72)' },
  name: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  info: { color: 'rgba(255,255,255,0.78)', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
})
