import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { useGForce } from '../../hooks/useGForce'
import { MapChip } from './MapChip'
import type { HudProps } from './types'
import { ObdWidgets } from '../obd/ObdWidgets'
import { useSettings } from '../../lib/settings'
import { FitBox } from './layout'
import { AlertSlot } from './AlertSlot'
import { SAFE_PAD, TEXT_RAIL, textAlertBox } from './zones'
import { t, useLang } from '../../i18n'
import { DialHud } from './dials'
import type { DialTheme } from './dials/art'
import { AvionicsHud } from './avionics'
import { textScale } from './deck/skins'

export type UiTheme = DialTheme | 'avionics'
export type { HudProps } from './types'

export const UI_THEMES: { value: UiTheme; label: string }[] = [
  { value: 'slate', label: 'Slate' },
  { value: 'glass', label: 'Glass' },
  { value: 'carbon', label: 'Carbon' },
  { value: 'neon', label: 'Neon' },
  { value: 'retro', label: 'Retro' },
  { value: 'military', label: 'Military' },
  { value: 'timemachine', label: 'Time Machine' },
  { value: 'classic', label: 'Classic' },
  { value: 'avionics', label: 'Avionics' },
]

/**
 * Poziția camerei din față (PiP), aceeași în toate temele. Preview-ul e desenat de ecranul camerei,
 * nu de temă, ca la schimbarea temei / orientării să se mute doar chenarul, fără remontare.
 */
export function pipFrame(portrait: boolean, i: { top: number; left: number }, winW: number, k = 1) {
  // în stânga, sub banda de stare (în dreapta stau viteza, expunerea și zoom-ul); pe tabletă crește cu HUD-ul (k)
  const size = portrait ? { width: 96, height: 128 } : { width: 150, height: 84 }
  return {
    width: size.width * k,
    height: size.height * k,
    right: winW - i.left - (12 + size.width) * k,
    top: i.top + (portrait ? 170 : 56) * k,
    borderRadius: 12,
    borderColor: 'rgba(255,255,255,0.7)',
  }
}

export { hudScale, textScale } from './deck/skins'

export function HudLayer({ theme, alertsOn, ...p }: HudProps & { theme: UiTheme; alertsOn?: boolean }) {
  const textOnly = useSettings().hudTextOnly
  if (textOnly) return <TextHud {...p} alertsOn={alertsOn} />
  if (theme === 'avionics') return <AvionicsHud {...p} alertsOn={alertsOn} />
  return <DialHud {...p} theme={theme} alertsOn={alertsOn} />
}

/** Modul doar text are mărimi fixe, de telefon: pe tabletă se așază ca pe un ecran mai mic și se mărește. */
function TextHud({ alertsOn, ...p }: HudProps & { alertsOn?: boolean }) {
  const win = useWindowDimensions()
  const k = textScale(win.width, win.height)
  const w = win.width / k
  const h = win.height / k
  const i = { top: p.insets.top / k, bottom: p.insets.bottom / k, left: p.insets.left / k, right: p.insets.right / k }
  const a = textAlertBox(w, i, p.portrait)
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, transform: [{ scale: k }], transformOrigin: 'top left' }}>
      <TextOnlyHud {...p} insets={i} top={i.top + SAFE_PAD} bottom={i.bottom + SAFE_PAD} left={i.left + SAFE_PAD + 6} right={i.right + SAFE_PAD} />
      {alertsOn && <AlertSlot x={a.x} y={a.y} w={a.w} engine={p.engineAlert} />}
    </View>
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
  impactG,
  ...p
}: Omit<HudProps, 'elapsed' | 'savingLeft' | 'gforce'> & {
  theme: UiTheme
  segmentStartedAt: number
  savingUntil: number
  /** forța g pe ecran (setarea + ecranul vizibil) */
  gforceOn: boolean
  /** ultima lovitură (10 s): „max” nu arată mai puțin decât ea */
  impactG?: number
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
  const live = useGForce(gforceOn)
  const gforce = live && impactG ? { ...live, peak: Math.max(live.peak, impactG) } : live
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

/** înălțimea barei de butoane din modul doar text, în portret */
const TEXT_RAIL_H = 66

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
    <RecordPark key="rec" p={p} row={p.portrait} size={44} color="#fff" box={st.railBtn}>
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

/** Mod doar text, oricare ar fi tema: limita de viteză ca cerc, informațiile ca text simplu și butoanele. */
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
  const gVal = p.gforce ? `${p.gforce.g.toFixed(2)}g` : null
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="box-none" style={{ position: 'absolute', top, left, right, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={st.textBox}>
            <Text style={st.textLine}>
              {p.isRecording ? `${p.noVideo ? t('DRUM') : 'REC'} ${p.elapsed}` : 'STOP'}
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
              <MapChip p={p} style={{ paddingVertical: 5 }} />
            </View>
            {p.speed != null && (
              <Text style={st.textBig}>
                {p.speed} {p.speedUnit}
              </Text>
            )}
            {!!p.compass && <Text style={st.textLine}>{p.compass}</Text>}
            {p.gps && (
              <Text style={st.textLine}>
                {p.gps.latitude.toFixed(5)}°, {p.gps.longitude.toFixed(5)}°
                {p.gps.altitude != null ? ` · ${Math.round(p.gps.altitude)}m` : ''}
              </Text>
            )}
            {gVal && <Text style={st.textLine}>G: {gVal} (max {(p.gforce?.peak ?? 0).toFixed(2)}g)</Text>}
            {!!p.obdKeys?.length && <ObdWidgets keys={p.obdKeys} onPress={p.onObd} />}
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
      <View pointerEvents="box-none" style={{ position: 'absolute', left, bottom: bottom + 64 }}>
        {p.map?.on && (p.portrait ? p.map.view(140, 140) : p.map.view(150, 110))}
      </View>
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
