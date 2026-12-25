import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, memo, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { buttonLabel } from './labels'
import { getLive, type LiveTele, onLive } from '../../lib/telemetry'
import { liveTrip } from '../../lib/trip'
import { gColor, gRatio, gText, NA, obdTopInStatus, type HudProps } from './types'
import { ObdStatusDot, ObdWidgets } from '../obd/ObdWidgets'
import { useSettings } from '../../lib/settings'
import { FitBox, useSlot } from './layout'
import { useObdLinked } from '../../lib/obd/obd'
import { MapChip } from './MapChip'
import { t as tr, useLang } from '../../i18n'
import { classicScale } from './deck/skins'

type Icon = ComponentProps<typeof Ionicons>['name']

const GREEN = '#3ccf6e'
const ORANGE = '#f5a524'
const RED = '#ff5a4f'

/**
 * Tema „Drive” (implicită): stare sus într-o linie, viteza + limita + semnul jos în stânga,
 * călătoria live jos la mijloc (km, durată, medie, forța g pe axe), toate comenzile în bara din
 * dreapta (în portret: un panou jos). Parcarea, OBD-ul și busola stau în linia de stare.
 */
export function DriveHud(p: HudProps) {
  useLang()
  const { insets: i, portrait } = p
  const obdPos = useSettings().obd.widgetPos ?? 'top'
  const win = useWindowDimensions()
  // pe tabletă tema e așezată pe un ecran de k ori mai mic, apoi mărită (HudLayer)
  const k = classicScale(win.width, win.height)
  const winW = win.width / k
  const winH = win.height / k
  // lățimea rândului de sus: widgeturile OBD trec pe rândul următor, nu ies din ecran
  const topW = winW - i.left - 14 - (i.right + (portrait ? 14 : 100))
  const linked = useObdLinked()
  const topSlot = useSlot('top')
  const speedSlot = useSlot('bottom', p.speed != null)
  // lățimea vitezei + limitei + semnelor: banda cu călătoria începe după ea (landscape)
  const [speedW, setSpeedW] = useState(200)
  const barSlot = useSlot('bottom', portrait)
  const rail = [
    <Btn key="set" icon="menu" onPress={p.onSettings} />,
    <Btn key="quick" icon="options-outline" onPress={p.onQuick} />,
    p.obdOn != null ? <Btn key="obd" icon="hardware-chip-outline" color={p.obdOn && linked ? GREEN : 'rgba(255,255,255,0.45)'} onPress={p.onObdToggle} /> : null,
    p.obdOn != null && p.onObd ? <Btn key="obdscreen" icon="stats-chart-outline" onPress={p.onObd} /> : null,
    <Pressable key="save" onPress={p.onSave} style={[s.btn, s.save]} hitSlop={6} accessibilityLabel={tr('Salvează clipul')}>
      <Ionicons name="bookmark" size={24} color="#202328" />
    </Pressable>,
    <RecordPark key="rec" p={p} row={portrait} size={42} color="#fff" box={s.btn}>
      <Pressable onPress={p.onRecord} style={s.rec} hitSlop={6} accessibilityLabel={p.isRecording ? tr('Oprește') : tr('Pornește')}>
        <View style={p.isRecording ? s.recStop : s.recDot} />
      </Pressable>
    </RecordPark>,
    <Btn key="photo" icon="camera-outline" onPress={p.onPhoto} />,
    <Btn key="power" icon={p.cameraOff ? 'videocam-off' : 'videocam-outline'} color={p.cameraOff ? '#ff4a4a' : undefined} onPress={p.onCameraPower} />,
  ].filter(Boolean)

  return (
    <>
      {/* sus: înregistrarea și alegerile, apoi linia de stare */}
      <View
        pointerEvents="box-none"
        onLayout={topSlot}
        style={[s.top, { top: i.top + 12, left: i.left + 14, right: i.right + (portrait ? 14 : 100) }]}
      >
        <View pointerEvents="box-none" style={[s.row, { flexWrap: 'wrap' }]}>
          <View style={[s.chip, p.isRecording ? s.recChip : s.glass]}>
            <View style={[s.dot, { backgroundColor: p.isRecording ? '#fff' : '#888' }]} />
            <Text style={s.chipText}>{p.isRecording ? p.elapsed : tr('OPRIT')}</Text>
          </View>
          <Chip text={p.modeName} mark="▾" onPress={p.onMode} />
          <Chip text={p.camLabel} mark="⟳" onPress={p.onCamera} />
          <Chip text={p.resLabel} mark="▾" onPress={p.onRes} />
          <MapChip p={p} style={[s.chip, s.glass]} />
          {p.savingLeft != null && (
            <View style={[s.chip, { backgroundColor: 'rgba(60,207,110,0.95)' }]}>
              <Text style={[s.chipText, { color: '#10140f' }]}>{tr('SALVEZ {n}s', { n: p.savingLeft })}</Text>
            </View>
          )}
          {p.parkingState != null && (
            <View style={[s.chip, { backgroundColor: 'rgba(30,90,200,0.9)' }]}>
              <Ionicons name="car" size={13} color="#fff" />
              <Text style={s.chipText}>{p.parkingState}</Text>
            </View>
          )}
        </View>
        {/* linia de stare pe fundal închis propriu: pe cer luminos textul alb nu se mai pierde.
            Compact (presetul Drive): doar puncte colorate, text doar când ceva nu e în regulă;
            tap = se desface cu tot textul. */}
        <StatusLine p={p} />
        {obdPos === 'top' && obdTopInStatus(portrait, winH) && !!p.obdKeys?.length && (
          <View style={{ marginTop: 7 }}>
            <ObdWidgets keys={p.obdKeys} layout="row" onPress={p.onObd} maxW={topW} />
          </View>
        )}
      </View>

      {/* jos în stânga: viteza, limita și semnul */}
      {p.speed != null && (
        <View
          pointerEvents="box-none"
          onLayout={(e) => {
            speedSlot(e)
            setSpeedW(Math.round(e.nativeEvent.layout.width))
          }}
          style={[
            s.speedWrap,
            portrait ? { left: 14, bottom: i.bottom + 112 } : { left: i.left + 14, bottom: i.bottom + 14 },
          ]}
        >
          <View style={[s.speedBox, p.speedColor ? [s.speedOver, { borderColor: p.speedColor }] : p.speedOver && s.speedOver]}>
            <Text style={[s.speed, portrait && { fontSize: 46, lineHeight: 50 }, p.speedColor ? { color: p.speedColor } : null]}>{p.speed}</Text>
            <Text style={[s.unit, s.upper]}>{p.speedUnit}</Text>
          </View>
          {p.speedLimit > 0 && (
            <View style={[s.limit, p.speedOver && { backgroundColor: RED }]}>
              <Text style={[s.limitText, p.speedOver && { color: '#fff' }]}>{p.speedLimit}</Text>
            </View>
          )}
          {p.signs}
        </View>
      )}

      {/* călătoria live + forța g */}
      <TripStrip p={p} leftX={i.left + 14 + (p.speed != null ? speedW + 12 : 0)} />

      {/* comenzile: se micșorează dacă nu încap pe înălțime (landscape) / lățime (portret) */}
      <FitBox
        horizontal={portrait}
        fill
        origin="center"
        style={[
          s.glass,
          portrait
            ? [s.barH, { left: 12, right: 12, bottom: i.bottom + 14 }]
            : [s.barV, { right: i.right + 14, top: i.top + 12, bottom: i.bottom + 12 }],
        ]}
        contentStyle={portrait ? s.barHIn : s.barVIn}
      >
        {portrait ? [...rail].reverse() : rail}
      </FitBox>
      {portrait && <View pointerEvents="none" onLayout={barSlot} style={{ position: 'absolute', left: 0, right: 0, bottom: i.bottom + 14, height: 80 }} />}
    </>
  )
}

/** Banda de jos: km, durată, medie din călătoria curentă + forța g pe axe (sau totală). */
const TripStrip = memo(function TripStrip({ p, leftX }: { p: HudProps; leftX: number }) {
  useLang()
  const { insets: i, portrait } = p
  const [trip, setTrip] = useState(liveTrip)
  const [tele, setTele] = useState<LiveTele | null>(getLive)
  useEffect(() => {
    const t = setInterval(() => setTrip(liveTrip()), 2000)
    const off = onLive(setTele)
    return () => {
      clearInterval(t)
      off()
    }
  }, [])
  const mph = p.speedUnit === 'mph'
  const g = p.gforce
  const slot = useSlot('bottom', !!trip || g !== undefined || !!tele)
  if (!trip && g === undefined && !tele) return null
  const min = trip ? Math.floor((Date.now() - trip.start) / 60000) : 0
  const ratio = gRatio(p)
  // landscape: între viteză și bara de comenzi; dacă nu încape, se micșorează (nu intră sub bară)
  return (
    <FitBox
      horizontal
      origin="center"
      onLayout={slot}
      style={
        portrait
          ? { position: 'absolute', left: 14, right: 14, bottom: i.bottom + 198 }
          : { position: 'absolute', left: leftX, right: i.right + 102, bottom: i.bottom + 14 }
      }
      contentStyle={s.strip}
    >
      {tele ? (
        <Pressable onPress={p.onSensitivity}>
          <GG lon={tele.lon} lat={tele.lat} horiz={tele.horiz} learned={tele.learned} />
        </Pressable>
      ) : g !== undefined ? (
        <Pressable onPress={p.onSensitivity}>
          <Text style={[s.v, { color: gColor(ratio, '#fff') }]}>{g ? `${gText(g.g)} g` : NA}</Text>
          <Text style={[s.k, s.upper]}>{p.sensitivityLabel}</Text>
        </Pressable>
      ) : null}
      {tele && !tele.learned && (
        <View>
          <Text style={[s.v, { color: tele.horiz > 0.4 ? RED : tele.horiz > 0.25 ? ORANGE : '#fff' }]}>{tele.horiz.toFixed(2)} g</Text>
          <Text style={s.k}>{tr('SE ÎNVAȚĂ AXA')}</Text>
        </View>
      )}
      {tele?.learned && (
        <View>
          <Text style={[s.v, { color: tele.lon < -0.25 ? RED : tele.lon > 0.25 ? ORANGE : '#fff' }]}>
            {tele.lon >= 0 ? '▲' : '▼'} {Math.abs(tele.lon).toFixed(2)} g
          </Text>
          <Text style={s.k}>{tele.lon >= 0 ? tr('ACCELERARE') : tr('FRÂNARE')}</Text>
        </View>
      )}
      {trip && (
        <>
          <View>
            <Text style={s.v}>{mph ? (trip.distance / 1609.34).toFixed(1) : (trip.distance / 1000).toFixed(1)}</Text>
            <Text style={[s.k, s.upper]}>{mph ? 'mi' : 'km' /* i18n-ignore: unitate */}</Text>
          </View>
          <View>
            <Text style={s.v}>{min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60}`}</Text>
            <Text style={[s.k, s.upper]}>{tr('Durată')}</Text>
          </View>
          <View>
            <Text style={s.v}>{Math.round(trip.avgSpeed * (mph ? 2.23694 : 3.6))}</Text>
            <Text style={s.k}>{tr('MEDIE')}</Text>
          </View>
        </>
      )}
    </FitBox>
  )
})

const GG_SIZE = 40
/**
 * Cercul g-g. Cât timp axa de mers nu e învățată nu știm încotro trage mașina, așa că punctul
 * stă în centru, iar inelul crește cu forța g orizontală (cercul nu mai dispare până la învățare).
 */
function GG({ lon, lat, horiz, learned }: { lon: number; lat: number; horiz: number; learned: boolean }) {
  const r = GG_SIZE / 2
  const c = (v: number) => (Math.max(-0.6, Math.min(0.6, v)) / 0.6) * (r - 4)
  const g = learned ? Math.hypot(lon, lat) : horiz
  const color = g > 0.4 ? RED : g > 0.25 ? ORANGE : GREEN
  const ring = Math.max(8, Math.min(GG_SIZE - 2, 8 + (Math.min(g, 0.6) / 0.6) * (GG_SIZE - 10)))
  return (
    <View style={s.gg}>
      <View style={[s.ggAxis, { left: r, top: 0, width: 1, height: GG_SIZE }]} />
      <View style={[s.ggAxis, { top: r, left: 0, height: 1, width: GG_SIZE }]} />
      {learned ? (
        <View style={[s.ggDot, { left: r + c(lat) - 4, top: r - c(lon) - 4, backgroundColor: color }]} />
      ) : (
        <View
          style={[
            s.ggRing,
            { width: ring, height: ring, borderRadius: ring / 2, left: r - ring / 2, top: r - ring / 2, borderColor: color },
          ]}
        />
      )}
    </View>
  )
}

/** GPS fără fix: la pornire (< 30 s) doar punct gri, apoi „Fără GPS” */
function gpsStat(p: HudProps): { color: string; text: string | null; bad: boolean } {
  if (p.gps) return { color: GREEN, text: p.gps.accuracy != null ? tr('GPS ±{m} m', { m: Math.round(p.gps.accuracy) }) : 'GPS' /* i18n-ignore */, bad: false }
  return p.gpsStale ? { color: ORANGE, text: tr('Fără GPS'), bad: true } : { color: '#777', text: null, bad: false }
}

function StatusLine({ p }: { p: HudProps }) {
  useLang()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(false), 6000)
    return () => clearTimeout(t)
  }, [open])
  const gps = p.gps !== undefined ? gpsStat(p) : null
  const obdShown = useObdLinked() && p.obdKeys != null
  if (p.compact && !open) {
    // puncte: GPS, stocare, Telegram, OBD; textul apare doar la GPS lipsă (după 30 s)
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={[s.row, s.status, s.glass, s.dots]} accessibilityLabel={tr('Stare')}>
        {gps && <View style={[s.sdot, s.dotC, { backgroundColor: gps.color }]} />}
        {gps?.bad && !!gps.text && <Text style={s.statusText}>{gps.text}</Text>}
        <View style={[s.sdot, s.dotC, { backgroundColor: GREEN }]} />
        <View style={[s.sdot, s.dotC, { backgroundColor: p.telegramOn ? '#2aa7ff' : '#777' }]} />
        {obdShown && <ObdStatusDot textStyle={s.statusText} dotOnly />}
      </Pressable>
    )
  }
  return (
    <Pressable onPress={() => p.compact && setOpen(false)} disabled={!p.compact} style={[s.row, s.status, s.glass]}>
      {gps && (gps.text ? <Stat color={gps.color} text={gps.text} /> : <View style={[s.sdot, s.dotC, { backgroundColor: gps.color }]} />)}
      <Stat color={GREEN} text={p.storageLabel} />
      <Stat color={p.telegramOn ? '#2aa7ff' : '#777'} text={tr('Telegram')} />
      {obdShown && <ObdStatusDot textStyle={s.statusText} />}
      {!!p.compass && <Text style={s.statusText}>{p.compass}</Text>}
    </Pressable>
  )
}

function Stat({ color, text }: { color: string; text: string }) {
  return (
    <View style={s.row}>
      <View style={[s.sdot, { backgroundColor: color }]} />
      <Text style={s.statusText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  )
}

function Chip({ text, mark, onPress }: { text: string; mark: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, s.glass]} hitSlop={4}>
      <Text style={s.chipText}>{text}</Text>
      <Text style={s.chev}>{mark}</Text>
    </Pressable>
  )
}

function Btn({ icon, onPress, color = '#fff' }: { icon: Icon; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={s.btn} hitSlop={6} accessibilityRole="button" accessibilityLabel={buttonLabel(icon)}>
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  )
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }
const s = StyleSheet.create({
  top: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  glass: { backgroundColor: 'rgba(32,35,40,0.82)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16 },
  recChip: { backgroundColor: 'rgba(255,90,79,0.95)' },
  chipText: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chev: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  status: { marginTop: 7, flexWrap: 'wrap', columnGap: 12, rowGap: 3, alignSelf: 'flex-start', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: 'rgba(20,22,26,0.82)' },
  sdot: { width: 8, height: 8, borderRadius: 4, marginRight: -3 },
  dotC: { marginRight: 0 },
  dots: { gap: 8, paddingVertical: 8 },
  upper: { textTransform: 'uppercase' },
  statusText: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], ...shadow },
  speedWrap: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  speedBox: { backgroundColor: 'rgba(32,35,40,0.82)', borderRadius: 18, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  speedOver: { borderColor: RED, borderWidth: 2 },
  speed: { color: '#fff', fontSize: 58, lineHeight: 62, fontWeight: '800', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  unit: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '700', letterSpacing: 1, marginTop: -2 },
  limit: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff', borderWidth: 8, borderColor: '#e3241b', alignItems: 'center', justifyContent: 'center' },
  limitText: { color: '#111', fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: 'rgba(32,35,40,0.82)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  v: { color: '#fff', fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  k: { color: 'rgba(255,255,255,0.78)', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  gg: { width: GG_SIZE, height: GG_SIZE, borderRadius: GG_SIZE / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  ggAxis: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.2)' },
  ggDot: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  ggRing: { position: 'absolute', borderWidth: 2 },
  barV: { position: 'absolute', width: 76, borderRadius: 38, alignItems: 'center', overflow: 'visible' },
  barVIn: { alignItems: 'center', justifyContent: 'space-evenly', paddingVertical: 8, gap: 8 },
  barH: { position: 'absolute', height: 80, borderRadius: 28, alignItems: 'center' },
  barHIn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 6, gap: 6 },
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  save: { backgroundColor: '#fff', width: 50, height: 50, borderRadius: 25 },
  rec: { width: 58, height: 58, borderRadius: 29, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  recStop: { width: 24, height: 24, borderRadius: 6, backgroundColor: RED },
  recDot: { width: 42, height: 42, borderRadius: 21, backgroundColor: RED },
})
