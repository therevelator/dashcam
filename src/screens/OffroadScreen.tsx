import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { EngineAlert } from '../components/obd/EngineAlert'
import { ObdStatusDot, ObdWidgets } from '../components/obd/ObdWidgets'
import { Compass } from '../components/offroad/Compass'
import { Inclinometer } from '../components/offroad/Inclinometer'
import { type MapMarker, RouteMap } from '../components/RouteMap'
import { BigNum, colors } from '../components/ui'
import { useOffroadState } from '../hooks/useOffroad'
import { useOrientationSensors } from '../hooks/useOrientationSensors'
import type { GpsFix } from '../hooks/useLocation'
import {
  currentCarTilt,
  currentGuide,
  currentTrail,
  deleteObstacle,
  deleteTrail,
  fmtAlt,
  fmtDist,
  listObstacles,
  loadOffroad,
  markObstacle,
  obstacleInfo,
  OBSTACLES,
  obstaclesOn,
  offroadFix,
  readTrail,
  savedTrails,
  saveZero,
  shareTrail,
  startBacktrack,
  startTrail,
  stopBacktrack,
  stopTrail,
  type TiltState,
  watchTilt,
} from '../lib/offroad'
import { distM, type LatLon, type TrailPoint } from '../lib/offroadCore'
import { notify } from '../lib/events'
import { offroadTilt, updateSettings, useSettings } from '../lib/settings'
import type { ObdKey } from '../lib/obd/pids'
import type { ClipTrack } from '../lib/track'
import { locale, N_, t as tr, useLang } from '../i18n'

type Icon = ComponentProps<typeof Ionicons>['name']
const POINTS = [N_('N'), N_('NE'), N_('E'), N_('SE'), N_('S'), N_('SV'), N_('V'), N_('NV')]
/** raza hărții din mijlocul busolei, m */
const SCALES = [100, 250, 500, 1000, 2500]
const FIX_STALE_MS = 6000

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

/** harta mare folosește formatul traseului unui clip */
const asTrack = (pts: readonly TrailPoint[]): ClipTrack => ({
  v: 1,
  start: pts[0].t,
  end: pts[pts.length - 1].t,
  samples: pts.map((p, i) => {
    const q = pts[i - 1]
    const dt = q ? (p.t - q.t) / 1000 : 0
    return [p.t - pts[0].t, p.lat, p.lon, q && dt > 0 ? distM(q, p) / dt : 0]
  }),
})

/**
 * Ecranul Offroad: busola mare cu traseul în mijloc, înclinarea mașinii cu avertizare, întoarcerea
 * pe același drum și marcarea obstacolelor. Camera rămâne montată dedesubt și înregistrează.
 */
export function OffroadScreen({ onBack, onOpenSettings, onOpenObd }: { onBack: () => void; onOpenSettings: () => void; onOpenObd: () => void }) {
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
  const mph = s.speedUnit === 'mph'

  useEffect(() => {
    loadOffroad()
    if (o.enabled && o.autoTrack && !currentTrail()) startTrail()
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
  const [sheet, setSheet] = useState<'mark' | 'obstacles' | 'trails' | null>(null)
  const [map, setMap] = useState<{ track: ClipTrack; markers: MapMarker[] } | null>(null)

  const lat = fix?.latitude
  const lon = fix?.longitude
  const pos = useMemo<LatLon | null>(() => (lat != null && lon != null ? { lat, lon } : null), [lat, lon])
  const trail = currentTrail()
  const g = currentGuide()
  const route = useMemo(
    () => (g ? g.guide.ahead() : null),
    // restul drumului se scurtează odată cu poziția
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g?.guide, pos],
  )
  const obstacles = listObstacles()

  const portrait = win.height > win.width
  const w = win.width - insets.left - insets.right
  const h = win.height - insets.top - insets.bottom
  const dial = Math.floor(portrait ? Math.min(w - 16, h * 0.44, 520) : Math.min(h - 68, w * 0.46))
  const side = portrait ? w : w - dial - 24
  // înclinarea trebuie să se vadă fără derulare
  const gauge = Math.min(portrait ? 230 : 180, Math.floor((side - 34) / 2))

  const showMap = (pts: readonly TrailPoint[]) => {
    if (pts.length < 2) return notify(tr('Traseul e încă gol'), 'error')
    setSheet(null)
    setMap({
      track: asTrack(pts),
      markers: obstaclesOn(pts).map((x) => ({ lat: x.lat, lon: x.lon, color: obstacleInfo(x.kind).color, label: tr(obstacleInfo(x.kind).label), big: true })),
    })
  }
  const goBack = (pts?: readonly TrailPoint[]) => {
    if (startBacktrack(pts)) setSheet(null)
    else notify(tr('Traseul e prea scurt ca să te întorci pe el'), 'error')
  }
  const endTrail = () =>
    Alert.alert(tr('Închei traseul?'), tr('Rămâne în Trasee, cu hartă, GPX și întoarcere.'), [
      { text: tr('Nu'), style: 'cancel' },
      { text: tr('Încheie'), onPress: () => notify(stopTrail() ? tr('Traseu salvat') : tr('Traseu prea scurt sau nesalvat')) },
    ])
  const zero = () =>
    Alert.alert(tr('Mașina e oprită pe loc drept?'), tr('Înclinarea de acum devine zero. Pune telefonul în suport așa cum rămâne la drum și repetă dacă îl muți.'), [
      { text: tr('Nu'), style: 'cancel' },
      { text: tr('Da, pune la zero'), onPress: () => (saveZero() ? notify(tr('Înclinometru pus la zero')) : notify(tr('Lipsesc datele de la accelerometru'), 'error')) },
    ])

  // telefonul nu e fix (sau nu are magnetometru): direcția vine doar din mersul GPS și rămâne ultima când stai
  const gpsHeading = free || orient.hasMag === false
  const lastHdg = useRef<number | null>(null)
  const moving = fresh && fix?.heading != null && (fix.speed ?? 0) > 1
  if (moving) lastHdg.current = fix.heading
  const hdg = gpsHeading ? lastHdg.current : orient.heading
  const alt = orient.altitude ?? (fresh ? fix?.altitude ?? null : null)
  const speed = fresh ? fix?.speed ?? null : null

  // un singur mesaj sub busolă: cel mai important
  const banner: { text: string; color: string; onPress?: () => void } | null =
    tilt?.level === 2
      ? { text: tr('PERICOL DE RĂSTURNARE'), color: colors.red }
      : tilt?.moved
        ? { text: tr('Telefonul s-a mișcat în suport. Pune înclinometrul la zero pe loc drept.'), color: colors.orange, onPress: zero }
        : tilt?.level === 1
          ? { text: tr('Atenție la înclinare'), color: colors.orange }
          : !fresh
            ? { text: tr('Fără semnal GPS: traseul și întoarcerea așteaptă'), color: colors.orange }
            : tiltOn && !o.zero
              ? { text: tr('Pune înclinometrul la zero pe loc drept, ca să pornească avertizarea de răsturnare.'), color: colors.orange, onPress: zero }
              : null

  const compass = (
    <View style={{ alignItems: 'center' }}>
      <Pressable onPress={() => setScale((x) => (x + 1) % SCALES.length)} accessibilityLabel={tr('Schimbă scara hărții')}>
        <Compass
          size={dial}
          heading={hdg}
          pos={pos}
          pts={trail?.pts ?? NONE}
          route={route}
          guidance={fresh ? g?.guidance ?? null : null}
          obstacles={obstacles}
          meters={SCALES[scale]}
        />
      </Pressable>
      <View style={st.hdgRow}>
        <Text style={st.hdg}>{hdg != null ? `${Math.round(hdg) % 360}° ${tr(POINTS[Math.round(hdg / 45) % 8])}` : '—'}</Text>
        <Text style={st.muted}>
          {gpsHeading ? (hdg == null ? tr('pornește, ca să aflu direcția') : moving ? tr('din GPS') : tr('ultima direcție din mers')) : hdg == null ? tr('fără busolă') : orient.headingSrc === 'gps' ? tr('din GPS') : tr('din busolă')}
          {' · '}
          {tr('raza {0}', { 0: fmtDist(SCALES[scale]) })}
        </Text>
      </View>
    </View>
  )

  const rest = (
    <View style={{ gap: 12 }}>
      {banner && (
        <Pressable disabled={!banner.onPress} onPress={banner.onPress} style={[st.banner, { borderColor: banner.color }, tilt?.level === 2 && { backgroundColor: colors.red }]}>
          <Text style={[st.bannerText, { color: tilt?.level === 2 ? '#fff' : banner.color }]}>{banner.text}</Text>
        </Pressable>
      )}
      {g && (
        <View style={st.guide}>
          <Ionicons name="return-up-back" size={26} color="#37d5ff" />
          <View style={{ flex: 1 }}>
            <Text style={st.guideBig}>
              {fmtDist(g.guidance?.remaining ?? g.guide.total)} <Text style={st.muted}>{tr('până la start')}</Text>
            </Text>
            <Text style={[st.muted, g.guidance?.offRoute && { color: colors.orange }]}>
              {g.guidance?.offRoute ? tr('ești la {0} de traseu, săgeata arată spre el', { 0: fmtDist(g.guidance.off) }) : tr('urmează săgeata albastră')}
            </Text>
          </View>
          <Pressable hitSlop={10} onPress={stopBacktrack} style={st.guideStop}>
            <Text style={st.btnText}>{tr('Oprește')}</Text>
          </Pressable>
        </View>
      )}
      {tiltOn && (
        <View style={st.gauges}>
          <Inclinometer
            kind="roll"
            deg={tilt && !tilt.moved ? tilt.roll : null}
            limit={o.rollLimit}
            label={tr('Ruliu')}
            note={!tilt || tilt.moved ? tr('nesetat') : Math.abs(tilt.roll) < 1 ? tr('drept') : tilt.roll > 0 ? tr('spre dreapta') : tr('spre stânga')}
            width={gauge}
          />
          <Inclinometer
            kind="pitch"
            deg={tilt && !tilt.moved ? tilt.pitch : null}
            limit={o.pitchLimit}
            label={tr('Tangaj')}
            note={!tilt || tilt.moved ? tr('nesetat') : Math.abs(tilt.pitch) < 1 ? tr('drept') : tilt.pitch > 0 ? tr('urci') : tr('cobori')}
            width={gauge}
          />
        </View>
      )}
      <View style={st.nums}>
        {o.show.altitude && <BigNum label={tr('Altitudine')} value={alt != null ? fmtAlt(alt).split(' ')[0] : '—'} unit={mph ? 'ft' : 'm'} size={34} />}
        {o.show.speed && <BigNum label={tr('Viteză')} value={speed != null ? String(Math.round(speed * (mph ? 2.23694 : 3.6))) : '—'} unit={mph ? 'mph' : 'km/h'} size={34} color={colors.green} />}
        {o.show.distance && <BigNum label={tr('Traseu')} value={trail ? fmtDist(trail.meter.meters).split(' ')[0] : '—'} unit={trail ? fmtDist(trail.meter.meters).split(' ')[1] : undefined} size={34} color="#ff9f1c" />}
        {o.show.climb && <BigNum label={tr('Urcat')} value={trail ? fmtAlt(trail.meter.climb).split(' ')[0] : '—'} unit={mph ? 'ft' : 'm'} size={34} />}
      </View>
      {obdOn && (
        <View style={st.obd}>
          <Pressable hitSlop={8} onPress={onOpenObd}>
            <ObdStatusDot textStyle={st.muted} />
          </Pressable>
          {s.obd.engineAlerts !== false && <EngineAlert inline portrait={portrait} onOpen={onOpenObd} />}
          <ObdWidgets keys={s.obd.hudKeys ?? NO_KEYS} layout="row" maxW={side - 20} onPress={onOpenObd} />
        </View>
      )}
      <View style={st.row}>
        <Btn
          icon="phone-portrait-outline"
          text={free ? tr('Telefon liber') : tr('Telefon în suport')}
          onPress={() => {
            updateSettings((x) => ({ ...x, offroad: { ...x.offroad, phoneIn: free ? 'mount' : 'free' } }))
            notify(free ? tr('Telefon în suport: ruliul, tangajul și busola sunt pornite') : tr('Telefon liber: fără ruliu, tangaj și avertizare de răsturnare; direcția vine din GPS'))
          }}
        />
        {tiltOn && <Btn icon="locate-outline" text={tr('Pune la zero')} onPress={zero} />}
        <Btn icon="map-outline" text={tr('Hartă')} onPress={() => showMap(trail?.pts ?? [])} />
      </View>
      <View style={st.row}>
        <Btn icon="trail-sign-outline" text={tr('Trasee ({0})', { 0: savedTrails().length })} onPress={() => setSheet('trails')} />
        <Btn icon="warning-outline" text={tr('Obstacole ({0})', { 0: obstacles.length })} onPress={() => setSheet('obstacles')} />
      </View>
    </View>
  )

  const actions = (
    <View style={st.row}>
      <Btn icon="warning" text={tr('Obstacol')} color="#ffd23f" big onPress={() => setSheet('mark')} />
      <Btn icon="return-up-back" text={g ? tr('Oprește') : tr('Înapoi pe traseu')} color="#37d5ff" big onPress={() => (g ? stopBacktrack() : goBack())} />
      <Btn icon={trail ? 'stop' : 'play'} text={trail ? tr('Încheie') : tr('Traseu')} color={trail ? colors.red : colors.green} big onPress={() => (trail ? endTrail() : startTrail())} />
    </View>
  )

  return (
    <View style={[st.fill, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={st.head}>
        <Pressable hitSlop={14} onPressIn={onBack} style={st.headBtn}>
          <Ionicons name="videocam-outline" size={24} color={colors.text} />
        </Pressable>
        <Text style={st.title}>{tr('Offroad')}</Text>
        {trail && (
          <View style={st.rec}>
            <View style={st.recDot} />
            <Text style={st.muted}>{tr('traseu')}</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <Pressable hitSlop={14} onPress={onOpenSettings} style={st.headBtn}>
          <Ionicons name="settings-outline" size={22} color={colors.text} />
        </Pressable>
      </View>
      {portrait ? (
        <>
          <ScrollView contentContainerStyle={st.body}>
            {compass}
            {rest}
          </ScrollView>
          <View style={[st.foot, { paddingBottom: insets.bottom + 10 }]}>{actions}</View>
        </>
      ) : (
        <View style={[st.wide, { paddingBottom: insets.bottom }]}>
          <View style={{ width: dial, justifyContent: 'center' }}>{compass}</View>
          <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ paddingVertical: 6 }}>{rest}</ScrollView>
            <View style={{ paddingVertical: 8 }}>{actions}</View>
          </View>
        </View>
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
          {!trail && !savedTrails().length && <Text style={st.muted}>{tr('Niciun traseu salvat.')}</Text>}
          {savedTrails().map((x) => (
            <View key={x.start} style={st.item}>
              <View style={{ flex: 1 }}>
                <Text style={st.itemTitle}>{new Date(x.start).toLocaleString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
                <Text style={st.muted}>
                  {fmtDist(x.meters)} · ↗ {fmtAlt(x.climb)}
                </Text>
              </View>
              <Small icon="map-outline" text={tr('Hartă')} onPress={() => showMap(readTrail(x.start))} />
              <Small icon="return-up-back" text={tr('Înapoi')} onPress={() => goBack(readTrail(x.start))} />
              <Small icon="share-outline" text="GPX" onPress={() => void shareTrail(readTrail(x.start))} />
              <Del title={tr('Ștergi traseul?')} onYes={() => deleteTrail(x.start)} />
            </View>
          ))}
        </Sheet>
      )}

      {map && (
        <View style={StyleSheet.absoluteFill}>
          <RouteMap track={map.track} markers={map.markers} onClose={() => setMap(null)} />
        </View>
      )}
    </View>
  )
}

const NONE: TrailPoint[] = []
const NO_KEYS: ObdKey[] = []

function Btn({ icon, text, onPress, color = colors.text, big }: { icon: Icon; text: string; onPress: () => void; color?: string; big?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.btn, big && st.btnBig, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={big ? 26 : 18} color={color} />
      <Text style={[st.btnText, big && { fontSize: 13, textAlign: 'center' }]} numberOfLines={2}>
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

function Sheet({ title, onClose, portrait, bottom, children }: { title: string; onClose: () => void; portrait: boolean; bottom: number; children: React.ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', alignItems: 'center' }]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} onPress={onClose} accessibilityLabel={tr('Închide')} />
      <View style={[st.sheet, { maxHeight: portrait ? '75%' : '92%', paddingBottom: bottom + 12 }]}>
        <View style={st.sheetHead}>
          <Text style={st.title}>{title}</Text>
          <View style={{ flex: 1 }} />
          <Pressable hitSlop={14} onPress={onClose}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 8 }}>{children}</ScrollView>
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 48, backgroundColor: colors.header },
  headBtn: { width: 36, alignItems: 'center' },
  title: { color: colors.text, fontSize: 19, fontWeight: '700' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff9f1c' },
  body: { padding: 8, paddingBottom: 16, gap: 12 },
  wide: { flex: 1, flexDirection: 'row', gap: 12, paddingHorizontal: 6 },
  hdgRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 },
  hdg: { color: colors.text, fontSize: 28, lineHeight: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  banner: { borderWidth: 1.5, borderRadius: 10, padding: 10 },
  bannerText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 12, padding: 12 },
  guideBig: { color: colors.text, fontSize: 24, fontWeight: '800' },
  guideStop: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, backgroundColor: colors.chip },
  nums: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', gap: 10 },
  gauges: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
  obd: { gap: 6, alignItems: 'center' },
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 11, paddingHorizontal: 6 },
  btnBig: { flexDirection: 'column', gap: 3, minHeight: 64, paddingVertical: 8, backgroundColor: colors.chip },
  btnText: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  foot: { paddingHorizontal: 10, paddingTop: 10, backgroundColor: colors.header },
  sheet: { width: '100%', maxWidth: 620, backgroundColor: colors.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: { flexGrow: 1, flexBasis: '30%', minHeight: 92, borderRadius: 12, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 6 },
  kindText: { color: colors.text, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 10, padding: 12 },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  small: { alignItems: 'center', minWidth: 40 },
  smallText: { color: colors.muted, fontSize: 10, marginTop: 2 },
})
