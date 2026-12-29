import { Ionicons } from '@expo/vector-icons'
import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { t as tr, useLang } from '../../i18n'
import { inRomania, type LatLon } from '../../lib/map/geo'
import { useOfflineMap } from '../../lib/map/offline'
import { RELIEF_CREDIT, useRelief, useSteadySource } from '../../lib/map/source'
import { type MapTheme, PALETTES } from '../../lib/map/style'
import { fmtAlt } from '../../lib/nav/guide'
import type { TrailPoint } from '../../lib/nav/guideCore'
import { updateSettings, useSettings } from '../../lib/settings'
import { LedText } from '../hud/deck/parts'
import { ChoiceRow, colors } from '../ui'
import { LiveMap, type LiveMapRef } from './LiveMap'
import { INK, MapButton, type MapLook, MapPanel, useMapLook } from './look'
import { MapDock } from './MapDock'
import { MapDownloads } from './MapDownloads'
import { Sheet } from './Sheet'

/**
 * Harta pe tot ecranul, în tema aleasă pentru dashcam: urmează mașina, arată drumul făcut și ruta, cu navigația și
 * busola jos. Butoanele sunt mari, pentru apăsat din mers.
 */
export function MapScreen({ theme, pos, heading, altitude, speed, trail, route, portrait, live, onNav, onClose }: {
  theme: MapTheme
  pos: LatLon | null
  heading: number | null
  altitude: number | null
  /** m/s */
  speed: number | null
  trail: readonly TrailPoint[]
  route: readonly LatLon[] | null
  portrait: boolean
  /** e semnal GPS acum */
  live: boolean
  /** deschide căutarea și alegerea drumului */
  onNav: () => void
  onClose: () => void
}) {
  useLang()
  const look = useMapLook()
  const insets = useSafeAreaInsets()
  /** telefon culcat: butoanele stau pe rând, ca să rămână loc de hartă */
  const low = useWindowDimensions().height < 500
  const s = useSettings()
  const mph = s.speedUnit === 'mph'
  const { view3d, north } = s.map
  const offline = useOfflineMap()
  const relief = useRelief()
  const map = useRef<LiveMapRef>(null)
  const [follow, setFollow] = useState(true)
  const [center, setCenter] = useState<LatLon | null>(null)
  const [sheet, setSheet] = useState<'maps' | 'legend' | null>(null)
  const [broken, setBroken] = useState(false)
  const [hideOffer, setHideOffer] = useState(false)
  // mutată cu degetul, harta se alege după locul la care te uiți
  const at = follow ? pos : (center ?? pos)
  const source = useSteadySource(at)
  useEffect(() => setBroken(false), [source])
  // cât loc ia marginea de jos, ca mașina de pe hartă să rămână deasupra ei
  const [dock, setDock] = useState(0)
  const offer = source?.kind === 'online' && !offline.file && !offline.job && !hideOffer && (!at || inRomania(at))

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: PALETTES[theme].land }]}>
      {source && (
        <LiveMap
          ref={map}
          source={source}
          theme={theme}
          pos={pos}
          heading={heading}
          follow={follow}
          headingUp={!north && follow}
          trail={trail}
          route={route}
          feet={mph}
          tilted={view3d}
          below={dock ? dock + insets.bottom + 10 : 0}
          onPan={() => setFollow(false)}
          onCenter={setCenter}
          onError={() => setBroken(true)}
        />
      )}

      <View pointerEvents="box-none" style={[st.over, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10, paddingLeft: insets.left + 10, paddingRight: insets.right + 10 }]}>
        <View pointerEvents="box-none" style={st.top}>
          <MapButton look={look} icon="chevron-back" label={tr('Înapoi')} onPress={onClose} />
          {pos ? (
            <MapPanel look={look} style={st.info}>
              <Value look={look} v={speed != null ? String(Math.round(speed * (mph ? 2.23694 : 3.6))) : '—'} unit={mph ? 'mph' : 'km/h'} main />
              <Value look={look} v={altitude != null ? fmtAlt(altitude) : '—'} unit={tr('altitudine')} />
            </MapPanel>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <MapButton look={look} icon="layers-outline" label={tr('Hărți offline')} onPress={() => setSheet('maps')} />
        </View>

        {!source ? (
          <Note look={look} text={tr('Nicio hartă pentru locul ăsta, iar internetul lipsește. Descarcă harta ca să o ai și fără semnal.')} action={tr('Hărți offline')} onPress={() => setSheet('maps')} />
        ) : broken ? (
          <Note look={look} text={tr('Harta nu s-a putut încărca.')} action={tr('Hărți offline')} onPress={() => setSheet('maps')} />
        ) : (
          offer && <Note look={look} text={tr('Harta vine acum prin internet, fără curbe de nivel și grade. Descarcă România, ca să meargă și fără semnal.')} action={tr('Descarcă')} onPress={() => setSheet('maps')} onClose={() => setHideOffer(true)} />
        )}

        <View pointerEvents="none" style={{ flex: 1 }} />
        <View pointerEvents="box-none" style={st.bottom}>
          <View pointerEvents="box-none" style={{ flex: 1, gap: 8, alignItems: 'flex-start', justifyContent: 'flex-end' }}>
            <View pointerEvents="box-none" style={{ gap: 8, flexDirection: low ? 'row' : 'column' }}>
              <MapButton look={look} icon="videocam" label={tr('Arată camera')} onPress={onClose} />
              <MapButton look={look} icon="help" label={tr('Legenda hărții')} onPress={() => setSheet('legend')} />
            </View>
            {source && (
              <Text style={[st.credit, { color: PALETTES[theme].roadText, backgroundColor: PALETTES[theme].halo }]} numberOfLines={2}>
                {source.credit}
                {relief.tiles && source.kind === 'romania' && RELIEF_CREDIT}
              </Text>
            )}
          </View>
          <View style={{ gap: 8, flexDirection: low ? 'row' : 'column' }}>
            <MapButton look={look} text={view3d ? '2D' : '3D'} label={view3d ? tr('Harta plată') : tr('Harta 3D')} onPress={toggle3d} />
            <MapButton look={look} icon="add" label={tr('Apropie')} onPress={() => map.current?.zoomBy(1)} />
            <MapButton look={look} icon="remove" label={tr('Depărtează')} onPress={() => map.current?.zoomBy(-1)} />
            {follow ? (
              <MapButton look={look} icon={north ? 'compass-outline' : 'arrow-up'} label={north ? tr('Direcția de mers în sus') : tr('Nordul în sus')} onPress={() => updateSettings((x) => ({ ...x, map: { ...x.map, north: !north } }))} />
            ) : (
              <MapButton look={look} icon="locate" on label={tr('Înapoi la mașină')} onPress={() => setFollow(true)} />
            )}
          </View>
        </View>
        <View onLayout={(e) => setDock(e.nativeEvent.layout.height)}>
          <MapDock look={look} heading={heading} live={live} wide={!portrait} onNav={onNav} />
        </View>
      </View>

      {sheet === 'maps' && (
        <Sheet title={tr('Hărți offline')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <MapDownloads visible={source ? async () => (await map.current?.bounds()) ?? null : undefined} />
          <ThemeChoice />
        </Sheet>
      )}
      {sheet === 'legend' && (
        <Sheet title={tr('Legenda hărții')} onClose={() => setSheet(null)} portrait={portrait} bottom={insets.bottom}>
          <Legend theme={theme} />
        </Sheet>
      )}
    </View>
  )
}

/** Harta plată sau înclinată: aceeași alegere pe tot ecranul și cu camera oprită. */
export const toggle3d = () => updateSettings((x) => ({ ...x, map: { ...x.map, view3d: !x.map.view3d } }))

export function ThemeChoice() {
  const theme = useSettings().map.theme
  return (
    <ChoiceRow
      label={tr('Culorile hărții')}
      hint={tr('Automat: deschise ziua, închise noaptea.')}
      value={theme}
      options={[
        { value: 'auto' as const, label: tr('Automat') },
        { value: 'day' as const, label: tr('Zi') },
        { value: 'night' as const, label: tr('Noapte') },
        { value: 'hud' as const, label: tr('Negru') },
      ]}
      onChange={(theme) => updateSettings((x) => ({ ...x, map: { ...x.map, theme } }))}
    />
  )
}

function Legend({ theme }: { theme: MapTheme }) {
  const p = PALETTES[theme]
  const rows: { color: string; w: number; dash?: string; text: string; under?: string }[] = [
    { color: p.trackGood, w: 5, text: tr('Forestier bun: pietruit sau tare (grad 1–2)') },
    { color: p.trackHard, w: 5, dash: '10 5', text: tr('Forestier greu: pământ, moale (grad 3–5)') },
    { color: p.track, w: 5, dash: '15 4', text: tr('Forestier fără grad pe hartă') },
    { color: p.unpaved, w: 3, dash: '9 4', under: p.minor, text: tr('Drum obișnuit neasfaltat') },
    { color: p.path, w: 3, dash: '4 4', text: tr('Potecă') },
    { color: p.ford, w: 9, text: tr('Vad') },
    { color: p.contourMain, w: 2, text: tr('Curbă de nivel: la 20 m, groasă la 100 m') },
  ]
  return (
    <View style={{ gap: 8 }}>
      {rows.map((r) => (
        <View key={r.text} style={st.legend}>
          <Svg width={72} height={26} style={{ backgroundColor: p.land, borderRadius: 6 }}>
            {r.under && <Path d="M6,13H66" stroke={p.roadCase} strokeWidth={11} />}
            {r.under && <Path d="M6,13H66" stroke={r.under} strokeWidth={8} />}
            <Path d="M6,13H66" stroke={r.color} strokeWidth={r.w} strokeDasharray={r.dash} />
          </Svg>
          <Text style={st.legendText}>{r.text}</Text>
        </View>
      ))}
      <Text style={st.muted}>{tr('Un forestier mai șters e închis sau privat pe hartă. Gradele vin de la voluntarii OpenStreetMap și lipsesc sau greșesc uneori: starea drumului de azi o vezi doar tu.')}</Text>
    </View>
  )
}

function Value({ look, v, unit, main = false }: { look: MapLook; v: string; unit: string; /** viteza, în culoarea temei */ main?: boolean }) {
  const color = main ? look.accent : look.fg
  return (
    <View accessible accessibilityLabel={`${v} ${unit}`} style={{ alignItems: 'center', minWidth: 62 }}>
      {look.skin.led ? <View style={st.led}><LedText text={v} size={22} color={color} /></View> : <Text style={[st.value, { color }]}>{v}</Text>}
      <Text style={[st.muted, { color: look.muted }]}>{unit}</Text>
    </View>
  )
}

function Note({ look, text, action, onPress, onClose }: { look: MapLook; text: string; action: string; onPress: () => void; onClose?: () => void }) {
  return (
    <MapPanel look={look} style={st.note}>
      <Text style={[st.noteText, { color: look.fg }]}>{text}</Text>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress} style={[st.noteBtn, { backgroundColor: look.accent, borderRadius: Math.max(4, look.radius - 6) }]}>
        <Text style={st.noteBtnText}>{action}</Text>
      </Pressable>
      {onClose && (
        <Pressable accessibilityRole="button" hitSlop={10} accessibilityLabel={tr('Închide')} onPress={onClose}>
          <Ionicons name="close" size={20} color={look.muted} />
        </Pressable>
      )}
    </MapPanel>
  )
}

const st = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  info: { flexShrink: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 12, paddingVertical: 6 },
  value: { fontSize: 20, lineHeight: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  led: { height: 24, justifyContent: 'center' },
  muted: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  credit: { fontSize: 10, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, overflow: 'hidden', opacity: 0.85 },
  note: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', maxWidth: 620, gap: 12, padding: 12 },
  noteText: { flex: 1, fontSize: 13, lineHeight: 18 },
  noteBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  noteBtnText: { color: INK, fontSize: 14, fontWeight: '700' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  legendText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
})
