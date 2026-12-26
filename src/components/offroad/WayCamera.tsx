import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cameraActions, useCameraLive } from '../../lib/lens'
import type { LatLon } from '../../lib/map/geo'
import type { MapSource } from '../../lib/map/source'
import type { MapTheme } from '../../lib/map/style'
import { fmtAlt } from '../../lib/offroad'
import type { TrailPoint } from '../../lib/offroadCore'
import { updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { useOfflineNav } from '../../lib/map/offline'
import { PeakIcon, Sights } from '../nav/Sights'
import { colors } from '../ui'
import { MapDock, type Way } from './HeadingTape'
import { LensZoom } from './LensControls'
import { Round, Value } from './MapScreen'
import { AlertArea, MiniFloat, MiniSlot, useMiniMoved } from './MiniFloat'
import { MiniMap } from './MiniMap'
import type { MapObstacle } from './OffroadMap'
import { WayArrows } from './WayArrows'

const two = (n: number) => String(n).padStart(2, '0')

/** cât s-a filmat din clipul de acum */
function RecChip() {
  const c = useCameraLive()
  const on = !!c?.recording
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  if (!c) return null
  const secs = Math.max(0, Math.floor((now - c.startedAt) / 1000))
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? tr('Oprește înregistrarea') : tr('Pornește înregistrarea')}
      onPress={() => cameraActions.current?.record()}
      style={({ pressed }) => [st.rec, pressed && { opacity: 0.6 }]}
    >
      <View style={[st.dot, !on && { backgroundColor: 'transparent', borderWidth: 2, borderColor: colors.red }]} />
      <Text style={st.recText}>{on ? `${two(Math.floor(secs / 60))}:${two(secs % 60)}` : 'REC'}</Text>
    </Pressable>
  )
}

/**
 * Imaginea camerei pe tot ecranul, în Offroad: săgețile drumului înapoi peste ea, o hartă mică în colț și
 * aceeași margine de jos ca la harta mare. Imaginea vine de dedesubt (vezi lib/lens), deci aici fundalul e gol.
 */
export function WayCamera({
  theme,
  source,
  pos,
  heading,
  altitude,
  speed,
  trail,
  route,
  obstacles,
  portrait,
  way,
  alert,
  onSights,
  onMark,
  onMap,
  onClose,
}: {
  theme: MapTheme
  source: MapSource | null
  pos: LatLon | null
  heading: number | null
  altitude: number | null
  /** m/s */
  speed: number | null
  trail: readonly TrailPoint[]
  route: readonly LatLon[] | null
  obstacles: readonly MapObstacle[]
  portrait: boolean
  way: Way
  alert?: { text: string; color: string; strong: boolean } | null
  /** descărcarea fișierului cu vârfuri */
  onSights: () => void
  onMark: () => void
  onMap: () => void
  onClose: () => void
}) {
  useLang()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const live = useCameraLive()
  const { speedUnit, nav } = useSettings()
  // fără fișier nu e nimic de ascuns: butonul rămâne stins și duce la descărcare
  const hasFile = !!useOfflineNav().file
  const sightsOn = nav.sights && hasFile
  const mph = speedUnit === 'mph'
  const low = win.height < 500
  const miniMoved = useMiniMoved('offroad', portrait)
  const inset = Math.round(Math.min(230, Math.min(win.width, win.height) * 0.36))
  return (
    <View style={StyleSheet.absoluteFill}>
      <Sights width={win.width} height={win.height} pos={pos} heading={heading} altitude={altitude} cover room={{ x: insets.left + 6, y: insets.top + (portrait ? 74 : 10), w: win.width - insets.left - insets.right - 12, h: win.height * (portrait ? 0.45 : 0.55) }} max={way.back ? 5 : 8} quiet={!!alert} chipTop={insets.top + 74} onFile={onSights} />
      {way.back && <WayArrows width={win.width} height={win.height} heading={heading} guidance={way.back.guidance} label floor={portrait ? 0.72 : 0.68} roof={portrait ? undefined : 0.3} />}
      <View pointerEvents="box-none" style={[st.over, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10, paddingLeft: insets.left + 10, paddingRight: insets.right + 10 }]}>
        <View pointerEvents="box-none" style={st.top}>
          <Round icon="chevron-back" label={tr('Înapoi')} onPress={onClose} />
          <RecChip />
          <View pointerEvents="none" style={st.info}>
            <Value v={speed != null ? String(Math.round(speed * (mph ? 2.23694 : 3.6))) : '—'} unit={mph ? 'mph' : 'km/h'} />
            <Value v={altitude != null ? fmtAlt(altitude) : '—'} unit={tr('altitudine')} />
          </View>
        </View>
        {alert && (
          <AlertArea accessibilityRole="alert" style={[st.alert, { borderColor: alert.color }, alert.strong && { backgroundColor: alert.color }]}>
            <Text style={[st.alertText, { color: alert.strong ? '#fff' : alert.color }]}>{alert.text}</Text>
          </AlertArea>
        )}
        <View pointerEvents="none" style={{ flex: 1 }} />
        <View pointerEvents="box-none" style={st.bottom}>
          <View pointerEvents="box-none" style={{ gap: 8, alignItems: 'flex-start', flexDirection: low ? 'row' : 'column' }}>
            <Round icon="warning" color="#ffd23f" label={tr('Marchează un obstacol')} onPress={onMark} />
            <Round icon="camera" label={tr('Fă o poză')} onPress={() => cameraActions.current?.photo()} />
            <Round icon={live && live.savingUntil > Date.now() ? 'checkmark' : 'bookmark'} label={tr('Salvează clipul')} onPress={() => cameraActions.current?.save()} />
            <Round
              art={<PeakIcon size={28} color={sightsOn ? '#37d5ff' : colors.muted} />}
              label={sightsOn ? tr('Ascunde vârfurile și reperele') : tr('Arată vârfurile și reperele')}
              onPress={() => {
                updateSettings((x) => ({ ...x, nav: { ...x.nav, sights: !sightsOn } }))
                if (!hasFile) onSights()
              }}
            />
            <LensZoom />
          </View>
          {!miniMoved && <MiniSlot screen="offroad" width={low ? inset * 1.3 : inset} height={inset} />}
        </View>
        <MapDock heading={heading} way={way} wide={!portrait} />
      </View>
      <MiniFloat screen="offroad" portrait={portrait}>
        {(width, height, onHold, wasDragged) => (
          <MiniMap width={width} height={height} source={source} theme={theme} pos={pos} heading={heading} trail={trail} route={route} obstacles={obstacles} feet={mph} onPress={onMap} onHold={onHold} wasDragged={wasDragged} />
        )}
      </MiniFloat>
    </View>
  )
}

const BG = 'rgba(24,26,30,0.86)'
const st = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  info: { flexShrink: 1, marginLeft: 'auto', flexDirection: 'row', gap: 10, backgroundColor: BG, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  rec: { height: 54, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: BG, borderRadius: 27, paddingHorizontal: 16 },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.red },
  recText: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  alert: { alignSelf: 'center', maxWidth: 620, borderWidth: 1.5, borderRadius: 12, backgroundColor: BG, paddingHorizontal: 16, paddingVertical: 10 },
  alertText: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
})
