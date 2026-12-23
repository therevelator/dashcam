import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { useGForce } from '../../hooks/useGForce'
import { ClusterHud } from './Cluster'
import { DriveHud } from './Drive'
import { GlassHud } from './Glass'
import { HudTheme } from './Hud'
import { obdTopInStatus, type HudProps } from './types'
import { ExposurePill } from '../ExposureControl'
import { ObdWidgets } from '../obd/ObdWidgets'
import { getSettings, useSettings } from '../../lib/settings'
import { FitBox, SlotsProvider, useHideOnOverflow, useHudSlots } from './layout'
import { AlertSlot } from './AlertSlot'
import { computeZones, MIN_SCALE, RAIL_RIGHT, SAFE_PAD } from './zones'
import { t, useLang } from '../../i18n'
import { DeckHud } from './deck'
import { DialHud } from './dials'
import { classicScale, isDeckTheme, isDialTheme } from './deck/skins'

export type UiTheme = 'frost' | 'neon' | 'crystal' | 'military' | 'carbon' | 'retro' | 'drive' | 'glass' | 'cluster' | 'hud'
export type { HudProps } from './types'

export const UI_THEMES: { value: UiTheme; label: string }[] = [
  { value: 'frost', label: 'Frost' },
  { value: 'neon', label: 'Neon' },
  { value: 'crystal', label: 'Crystal' },
  { value: 'military', label: 'Military' },
  { value: 'carbon', label: 'Carbon' },
  { value: 'retro', label: 'Retro' },
  { value: 'drive', label: 'Drive' },
  { value: 'glass', label: 'Glass' },
  { value: 'cluster', label: 'Cluster' },
  { value: 'hud', label: 'HUD' },
]

/**
 * Poziția camerei din față (PiP) pentru fiecare temă. Preview-ul e desenat de ecranul camerei,
 * nu de temă, ca la schimbarea temei / orientării să se mute doar chenarul, fără remontare.
 */
export function pipFrame(theme: UiTheme, portrait: boolean, i: { top: number; right: number; left: number }, winW: number, k = 1) {
  // pe tabletă totul crește odată cu HUD-ul (k), măsurat de la marginile sigure
  if (k !== 1) {
    const f = pipBase(theme, portrait, { top: 0, right: 0, left: 0 }, winW / k)
    return { ...f, width: f.width * k, height: f.height * k, top: i.top + f.top * k, right: isDeckTheme(theme) ? winW - i.left - (12 + f.width) * k : i.right + f.right * k }
  }
  return pipBase(theme, portrait, i, winW)
}

function pipBase(theme: UiTheme, portrait: boolean, i: { top: number; right: number; left: number }, winW: number) {
  // temele cu panouri jos: în stânga, sub banda de stare (în dreapta stau viteza, expunerea și zoom-ul)
  if (isDeckTheme(theme)) {
    const size = portrait ? { width: 96, height: 128 } : { width: 150, height: 84 }
    return { ...size, right: winW - i.left - 12 - size.width, top: i.top + (portrait ? (isDialTheme(theme) ? 170 : 100) : 56), borderRadius: 12, borderColor: 'rgba(255,255,255,0.7)' }
  }
  if (theme === 'cluster')
    return portrait
      ? { right: 14, top: i.top + 110, width: 100, height: 134, borderRadius: 12, borderColor: 'rgba(255,255,255,0.85)' }
      : { right: i.right + 14, top: i.top + 62, width: 180, height: 101, borderRadius: 12, borderColor: 'rgba(255,255,255,0.85)' }
  if (theme === 'hud')
    return portrait
      ? { right: 16, top: i.top + 86, width: 96, height: 128, borderRadius: 12, borderColor: '#ffb020' }
      : { right: i.right + 100, top: i.top + 22, width: 180, height: 101, borderRadius: 12, borderColor: '#ffb020' }
  return portrait
    ? { right: 16, top: i.top + 190, width: 120, height: 160, borderRadius: 14, borderColor: 'rgba(255,255,255,0.7)' }
    : { right: i.right + 136, top: i.top + 110, width: 190, height: 107, borderRadius: 14, borderColor: 'rgba(255,255,255,0.7)' }
}

export { RAIL_RIGHT } from './zones'
export { classicScale, hudScale, isDeckTheme, isDialTheme } from './deck/skins'

export function HudLayer(p: HudProps & { theme: UiTheme; alertsOn?: boolean }) {
  const textOnly = useSettings().hudTextOnly
  const { theme } = p
  const win = useWindowDimensions()
  if (isDialTheme(theme) && !textOnly) return <DialHud {...p} theme={theme} />
  if ((theme === 'frost' || theme === 'neon') && !textOnly) return <DeckHud {...p} theme={theme} />
  const k = classicScale(win.width, win.height)
  if (k === 1) return <ClassicHud {...p} />
  // temele mai vechi au mărimi fixe, de telefon: pe tabletă se așază ca pe un ecran mai mic și se măresc
  const i = p.insets
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, width: win.width / k, height: win.height / k, transform: [{ scale: k }], transformOrigin: 'top left' }}>
      <ClassicHud {...p} insets={{ top: i.top / k, bottom: i.bottom / k, left: i.left / k, right: i.right / k }} />
    </View>
  )
}

function ClassicHud({ theme, alertsOn, ...p }: HudProps & { theme: UiTheme; alertsOn?: boolean }) {
  const { insets: i, portrait } = p
  const { slots, bandFor } = useHudSlots()
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [rightW, setRightW] = useState(60)
  const stSettings = useSettings()
  const gPos = stSettings.gForcePos ?? 'left'
  const textOnly = stSettings.hudTextOnly
  const Theme = theme === 'drive' ? DriveHud : theme === 'cluster' ? ClusterHud : theme === 'hud' ? HudTheme : GlassHud
  const right = portrait ? i.right + SAFE_PAD + 2 : i.right + RAIL_RIGHT[theme]
  const band = (x0: number, x1: number) => {
    const b = bandFor(x0, x1)
    const top = (b.top ?? i.top + 110) + SAFE_PAD
    let bottom = (size.h <= 0 ? i.bottom + 130 : b.bottom != null ? Math.max(0, size.h - b.bottom) : i.bottom + 4) + SAFE_PAD
    // ecran foarte mic: măcar 64 de puncte, conținutul se micșorează în ele
    if (size.h > 0 && size.h - top - bottom < 64) bottom = Math.max(0, size.h - top - 64)
    return { top, bottom }
  }
  // zonele fixe: coloana din stânga nu trece de left rail, centrul rămâne liber pentru alertă
  const L = i.left + SAFE_PAD + 6
  const cb = band(size.w * 0.3, size.w * 0.7)
  const zones = computeZones(size.w, size.h, i, theme, { top: Math.max(0, cb.top - SAFE_PAD - i.top - SAFE_PAD), bottom: cb.bottom })
  const rightX = size.w - right - (hasRight(p) ? rightW + 10 : 0)
  const leftEnd = Math.max(L + 150, Math.min(zones.left.x + zones.left.w, rightX))
  const lb = band(L, leftEnd)
  const rb = band(size.w - right - rightW, size.w - right)
  // alerta: în centru, sub tot ce e sus pe porțiunea ei (banda temei + coloanele, dacă urcă acolo)
  const ab = band(Math.max(leftEnd, zones.alert.x), Math.min(zones.alert.x + zones.alert.w, rightX))
  const alertX = Math.max(leftEnd + SAFE_PAD, zones.alert.x)
  const alertW = Math.min(zones.alert.x + zones.alert.w, (hasRight(p) ? rightX : size.w - right) - SAFE_PAD) - alertX
  return (
    <SlotsProvider slots={slots}>
      {!textOnly && <Theme {...p} />}
      <View
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {textOnly ? (
          <TextOnlyHud {...p} top={i.top + SAFE_PAD} bottom={i.bottom + SAFE_PAD} left={L} right={i.right + SAFE_PAD} />
        ) : (
          <>
            <LeftStack {...p} theme={theme} band={lb} bandH={size.h - lb.top - lb.bottom} left={L} width={leftEnd - L} right={size.w > 0 ? size.w - leftEnd : '48%'} gPos={gPos} />
            <RightStack {...p} theme={theme} band={rb} bandH={size.h - rb.top - rb.bottom} right={right} onWidth={setRightW} gPos={gPos} />
            {gPos === 'top' && !!p.telemetry && (
              <View pointerEvents="none" style={{ position: 'absolute', top: lb.top, alignSelf: 'center' }}>
                {p.telemetry}
              </View>
            )}
            {gPos === 'bottom' && !!p.telemetry && (
              <View pointerEvents="none" style={{ position: 'absolute', bottom: lb.bottom, alignSelf: 'center' }}>
                {p.telemetry}
              </View>
            )}
          </>
        )}
        {alertsOn && size.w > 0 && <AlertSlot x={alertX} y={ab.top} w={alertW} engine={p.engineAlert} />}
      </View>
    </SlotsProvider>
  )
}

const fmtElapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * HUD-ul cu părțile care se schimbă des ținute aici, nu în ecranul camerei: ceasul segmentului
 * (2/s) și forța g (5/s). Așa se redesenează doar interfața de deasupra, nu tot ecranul cu
 * camerele, hook-urile și senzorii lui.
 */
export function LiveHud({
  segmentStartedAt,
  savingUntil,
  gforceOn,
  ...p
}: Omit<HudProps, 'elapsed' | 'savingLeft' | 'gforce'> & {
  theme: UiTheme
  segmentStartedAt: number
  savingUntil: number
  /** forța g pe ecran (setarea + ecranul vizibil) */
  gforceOn: boolean
  /** slotul de alertă pe ecran (camera vizibilă) */
  alertsOn?: boolean
}) {
  const [now, setNow] = useState(Date.now)
  const ticking = p.isRecording || savingUntil > Date.now()
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [ticking, savingUntil])
  const gforce = useGForce(gforceOn)
  const saving = savingUntil > now
  return (
    <HudLayer
      {...p}
      elapsed={fmtElapsed(now - segmentStartedAt)}
      savingLeft={saving ? Math.max(0, Math.ceil((savingUntil - now) / 1000)) : null}
      gforce={gforceOn ? gforce : undefined}
    />
  )
}

/**
 * Partea din stânga, în banda liberă dintre blocurile de sus și de jos: Parcare / Alerte, apoi
 * (în temele fără ele în linia de stare) parcarea, busola și limita; alături OBD-ul și forța g.
 * Dacă nu încape (ecran mic, multe widgeturi) se micșorează tot, nu intră peste nimic.
 */
function LeftStack({
  theme,
  band,
  bandH,
  left,
  width,
  right,
  gPos,
  ...p
}: HudProps & { theme: UiTheme; band: { top: number; bottom: number }; bandH: number; left: number; width: number; right: number | `${number}%`; gPos: 'left' | 'right' | 'top' | 'bottom' }) {
  useLang()
  const obdPos = useSettings().obd.widgetPos ?? 'top'
  const drive = theme === 'drive'
  const { width: winW, height: winH } = useWindowDimensions()
  const topHere = obdPos === 'top' && !(drive && obdTopInStatus(p.portrait, winH / classicScale(winW, winH)))
  const obdAll = !!p.obdKeys?.length && (obdPos === 'left' || topHere) ? p.obdKeys : null
  // ce nu încape (sub MIN_SCALE) se ascunde în ordinea: busolă → forța g → OBD peste 2 → Parcare / Alerte
  const hasCompass = !drive && !!p.compass
  const hasLeftTele = gPos === 'left' && !!p.telemetry
  const resetKey = [Math.round(bandH), Math.round(width), hasCompass, hasLeftTele, obdAll?.length ?? 0, !!p.quick, p.notes?.length ?? 0, p.portrait].join('|')
  const { hide, onScale } = useHideOnOverflow(4, resetKey, MIN_SCALE)
  const compass = hasCompass && hide < 1 ? p.compass : null
  const telemetry = hasLeftTele && hide < 2 ? p.telemetry : null
  const obd = obdAll && hide >= 3 ? obdAll.slice(0, 2) : obdAll
  const quick = hide < 4 ? p.quick : null
  // a doua coloană: OBD-ul pus „în stânga” și forța g; restul în prima
  const second = (obd && obdPos === 'left') || !!telemetry
  return (
    <FitBox both onScale={onScale} style={{ position: 'absolute', left, top: band.top, bottom: band.bottom, right }} contentStyle={st.row} origin="top left">
      <View pointerEvents="box-none" style={st.col}>
        {quick}
        {!drive && p.parkingState != null && (
          <View style={[st.pill, st.parking]}>
            <Ionicons name="car" size={14} color="#fff" />
            <Text style={st.pillText}>{p.parkingState}</Text>
          </View>
        )}
        {p.notes?.map((n) => (
          <Pressable key={n.key} onPress={n.onPress} disabled={!n.onPress} style={[st.pill, st.note, { borderColor: n.color, maxWidth: width > 0 ? width : 220 }]}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: n.color }} />
            <Text style={[st.pillText, { flexShrink: 1 }]} numberOfLines={2}>
              {n.text}
            </Text>
          </Pressable>
        ))}
        {!!compass && (
          <View style={[st.pill, st.compass]}>
            <Ionicons name="compass-outline" size={14} color="#fff" />
            <Text style={st.pillText}>{compass}</Text>
          </View>
        )}
        {obd && obdPos === 'top' && <ObdWidgets keys={obd} layout="row" onPress={p.onObd} maxW={width > 0 ? width : undefined} />}
        {!drive && p.speedLimit > 0 && (
          <View style={[st.pill, p.speedOver ? st.over : st.limit]}>
            <Text style={st.pillText}>{p.speedLimit}</Text>
          </View>
        )}
      </View>
      {second && (
        <View pointerEvents="box-none" style={st.col}>
          {obd && obdPos === 'left' && <ObdWidgets keys={obd} layout="column" onPress={p.onObd} dense={!p.portrait} maxH={bandH > 0 ? bandH : undefined} />}
          {telemetry}
        </View>
      )}
    </FitBox>
  )
}

const hasRight = (p: HudProps) => {
  const s = getSettings()
  return !!p.zoom || !!p.exposure || (!!p.obdKeys?.length && s.obd.widgetPos === 'right') || ((s.gForcePos ?? 'left') === 'right' && !!p.telemetry)
}

/** Coloana din dreapta (lângă bara de comenzi): OBD-ul pus „în dreapta”, forța g, expunerea și zoom-ul. */
function RightStack({
  band,
  right,
  onWidth,
  bandH,
  gPos,
  ...p
}: HudProps & { theme: UiTheme; band: { top: number; bottom: number }; bandH: number; right: number; onWidth: (w: number) => void; gPos: 'left' | 'right' | 'top' | 'bottom' }) {
  const obdPos = useSettings().obd.widgetPos ?? 'top'
  const obdOn = !!p.obdKeys?.length && obdPos === 'right'
  const rightTele = gPos === 'right' ? p.telemetry : null
  // ascundere sub MIN_SCALE: OBD peste 2 → expunerea (zoom-ul rămâne, pinch merge oricum)
  const resetKey = [Math.round(bandH), obdOn ? p.obdKeys?.length : 0, !!rightTele, !!p.exposure, !!p.zoom, p.portrait].join('|')
  const { hide, onScale } = useHideOnOverflow(2, resetKey, MIN_SCALE)
  const keys = obdOn && p.obdKeys ? (hide >= 1 ? p.obdKeys.slice(0, 2) : p.obdKeys) : null
  const exposure = hide < 2 ? p.exposure : null
  if (!keys && !rightTele && !p.zoom && !exposure) return null
  return (
    <FitBox
      style={{ position: 'absolute', right, top: band.top, bottom: band.bottom, alignItems: 'flex-end' }}
      contentStyle={st.rightRow}
      origin="top right"
      onWidth={onWidth}
      onScale={onScale}
    >
      {rightTele}
      {keys && <ObdWidgets keys={keys} layout="column" onPress={p.onObd} dense={!p.portrait} maxH={bandH > 0 ? bandH : undefined} />}
      {/* în portret expunerea stă deasupra zoom-ului, nu lângă el */}
      <View pointerEvents="box-none" style={p.portrait ? { alignItems: 'flex-end', gap: 8 } : st.rightRow}>
        {exposure && <ExposurePill {...exposure} />}
        {p.zoom}
      </View>
    </FitBox>
  )
}

/** grosimea barei de butoane din modul doar text */
const TEXT_RAIL = 60
/** în portret are Record și, sub el, Parcare */
const TEXT_RAIL_H = 84

/**
 * Butoanele din modul doar text: fără ele nu se mai poate înregistra și nici ieși din mod.
 * Jos în portret, în dreapta în landscape; pe ecrane mici se micșorează, nu se taie.
 */
function TextRail(p: HudProps) {
  useLang()
  const btn = (key: string, name: ComponentProps<typeof Ionicons>['name'], onPress: () => void, label: string, color = '#fff') => (
    <Pressable key={key} onPress={onPress} hitSlop={4} accessibilityLabel={label} accessibilityRole="button" style={({ pressed }) => [st.railBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name={name} size={22} color={color} />
    </Pressable>
  )
  const items = [
    btn('set', 'menu', p.onSettings, t('Setări')),
    btn('quick', 'options-outline', p.onQuick, t('Acces rapid')),
    p.obdOn != null ? btn('obd', 'hardware-chip-outline', p.onObdToggle, t('Widgeturi OBD'), p.obdOn ? '#6ff0a4' : 'rgba(255,255,255,0.5)') : null,
    btn('save', 'bookmark-outline', p.onSave, t('Salvează clipul')),
    <RecordPark key="rec" p={p} size={56} scale={p.portrait ? 0.82 : 1} w={48} h={p.portrait ? 28 : 34}>
      <Pressable
        onPress={p.onRecord}
        hitSlop={4}
        accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}
        accessibilityRole="button"
        style={({ pressed }) => [st.railRec, pressed && { opacity: 0.7 }]}
      >
        {/* pătrat = filmează (atingerea oprește), cerc = oprit */}
        <View style={p.isRecording ? st.railStop : st.railStart} />
      </Pressable>
    </RecordPark>,
    btn('photo', 'camera-outline', p.onPhoto, t('Fotografie')),
    btn('power', p.cameraOff ? 'videocam-off' : 'videocam-outline', p.onCameraPower, p.cameraOff ? t('Pornește camera') : t('Oprește camera'), p.cameraOff ? '#ff4a4a' : '#fff'),
  ].filter(Boolean)
  return (
    <FitBox
      horizontal={p.portrait}
      fill
      origin="center"
      style={{ flex: 1, alignItems: 'center' }}
      contentStyle={{ flexDirection: p.portrait ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly', gap: 6 }}
    >
      {p.portrait ? [...items].reverse() : items}
    </FitBox>
  )
}

/** Mod doar text pentru toate temele: limita de viteză ca cerc, informațiile ca text simplu și butoanele. */
function TextOnlyHud({
  top,
  bottom: edge,
  left,
  right: rightEdge,
  ...p
}: HudProps & { top: number; bottom: number; left: number; right: number }) {
  // textele se opresc înaintea barei de butoane
  const bottom = p.portrait ? edge + TEXT_RAIL_H + 8 : edge
  const right = p.portrait ? rightEdge : rightEdge + TEXT_RAIL + 8
  const gPos = useSettings().gForcePos ?? 'left'
  const gVal = p.gforce ? `${p.gforce.g.toFixed(2)}g` : null
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="box-none" style={{ position: 'absolute', top, left, right, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={st.textBox}>
            <Text style={st.textLine}>
              {p.isRecording ? `REC ${p.elapsed}` : 'STOP'}
              {p.savingLeft != null ? ` · SAVE ${p.savingLeft}s` : ''}
            </Text>
            {/* modul, camera și rezoluția se schimbă prin atingere, ca în celelalte teme */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 }}>
              {(
                [
                  [p.modeName, p.onMode],
                  [p.camLabel, p.onCamera],
                  [p.resLabel, p.onRes],
                ] as const
              ).map(([label, onPress], k) => (
                <Pressable key={k} onPress={onPress} hitSlop={6} accessibilityRole="button" style={{ paddingVertical: 5 }}>
                  <Text style={[st.textLine, { textDecorationLine: 'underline' }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {p.speed != null && (
              <Text style={st.textBig}>
                {p.speed} {p.speedUnit}
                {p.compass ? ` · ${p.compass}` : ''}
              </Text>
            )}
            {p.gps && (
              <Text style={st.textLine}>
                {p.gps.latitude.toFixed(5)}°, {p.gps.longitude.toFixed(5)}°
                {p.gps.altitude != null ? ` · ${Math.round(p.gps.altitude)}m` : ''}
              </Text>
            )}
            {gVal && <Text style={st.textLine}>G: {gVal} (max {(p.gforce?.peak ?? 0).toFixed(2)}g)</Text>}
            {!!p.obdKeys?.length && <ObdWidgets keys={p.obdKeys} layout="row" onPress={p.onObd} />}
            {!!p.parkingState && <Text style={st.textLine}>{p.parkingState}</Text>}
            {p.notes?.map((n) => (
              <Text key={n.key} style={[st.textLine, { color: n.color }]} numberOfLines={2} onPress={n.onPress}>
                {n.text}
              </Text>
            ))}
          </View>
          {p.speedLimit > 0 && (
            <View style={[st.limitCircle, p.speedOver && st.overCircle]}>
              <Text style={st.limitCircleText}>{p.speedLimit}</Text>
            </View>
          )}
        </View>
        {p.quick}
      </View>
      {!!p.telemetry && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            ...(gPos === 'top' ? { top: top + 90, alignSelf: 'center' } : gPos === 'bottom' ? { bottom: bottom + 64, alignSelf: 'center' } : gPos === 'right' ? { right, bottom: bottom + 64 } : { left, bottom: bottom + 64 }),
          }}
        >
          {p.telemetry}
        </View>
      )}
      <View pointerEvents="box-none" style={{ position: 'absolute', bottom, left, right, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <View style={st.textBox}>
          <Text style={st.textLine}>
            {p.storageLabel} · {p.telegramOn ? 'TG ON' : 'TG OFF'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          {p.zoom}
        </View>
      </View>
      <View
        pointerEvents="box-none"
        style={
          p.portrait
            ? { position: 'absolute', left, right: rightEdge, bottom: edge, height: TEXT_RAIL_H, flexDirection: 'row' }
            : { position: 'absolute', right: rightEdge, top, bottom: edge, width: TEXT_RAIL, flexDirection: 'column' }
        }
      >
        <TextRail {...p} />
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  col: { gap: 10, alignItems: 'flex-start' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  rightRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 30, borderRadius: 15 },
  parking: { backgroundColor: 'rgba(30,90,200,0.85)' },
  note: { height: undefined, minHeight: 30, paddingVertical: 4, borderWidth: 1, backgroundColor: 'rgba(12,14,18,0.75)' },
  compass: { backgroundColor: 'rgba(12,14,18,0.6)' },
  limit: { backgroundColor: 'rgba(12,14,18,0.6)', borderWidth: 2, borderColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  over: { backgroundColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  pillText: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  textBox: { flexShrink: 1, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, gap: 2 },
  textLine: { color: '#fff', fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  textBig: { color: '#fff', fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  railBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  railRec: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff', backgroundColor: 'rgba(0,0,0,0.45)' },
  railStop: { width: 22, height: 22, borderRadius: 5, backgroundColor: '#ff3b30' },
  railStart: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#ff3b30' },
  limitCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', borderWidth: 4, borderColor: '#d0021b', alignItems: 'center', justifyContent: 'center' },
  overCircle: { backgroundColor: '#d0021b' },
  limitCircleText: { color: '#000', fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
})
