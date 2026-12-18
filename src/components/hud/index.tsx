import { Ionicons } from '@expo/vector-icons'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useGForce } from '../../hooks/useGForce'
import { ClusterHud } from './Cluster'
import { DriveHud } from './Drive'
import { GlassHud } from './Glass'
import { HudTheme } from './Hud'
import { obdTopInStatus, type HudProps } from './types'
import { ObdWidgets } from '../obd/ObdWidgets'
import { getSettings, useSettings } from '../../lib/settings'
import { FitBox, SlotsProvider, useHudSlots } from './layout'
import { useLang } from '../../i18n'

export type UiTheme = 'drive' | 'glass' | 'cluster' | 'hud'
export type { HudProps } from './types'

export const UI_THEMES: { value: UiTheme; label: string }[] = [
  { value: 'drive', label: 'Drive' },
  { value: 'glass', label: 'Glass' },
  { value: 'cluster', label: 'Cluster' },
  { value: 'hud', label: 'HUD' },
]

/**
 * Poziția camerei din față (PiP) pentru fiecare temă. Preview-ul e desenat de ecranul camerei,
 * nu de temă, ca la schimbarea temei / orientării să se mute doar chenarul, fără remontare.
 */
export function pipFrame(theme: UiTheme, portrait: boolean, i: { top: number; right: number }) {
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

/** cât loc ocupă bara de comenzi din dreapta în landscape (zoom-ul / OBD-ul stau la stânga ei) */
export const RAIL_RIGHT: Record<UiTheme, number> = { drive: 102, glass: 124, hud: 110, cluster: 14 }

export function HudLayer({ theme, ...p }: HudProps & { theme: UiTheme }) {
  const { insets: i, portrait } = p
  const { slots, bandFor } = useHudSlots()
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [rightW, setRightW] = useState(60)
  const Theme = theme === 'drive' ? DriveHud : theme === 'cluster' ? ClusterHud : theme === 'hud' ? HudTheme : GlassHud
  const right = portrait ? i.right + 10 : i.right + RAIL_RIGHT[theme]
  // coloana din stânga se oprește înainte de cea din dreapta (în landscape cel mult la jumătate)
  const rightX = size.w - right - (hasRight(p) ? rightW + 10 : 0)
  const leftEnd = Math.max(i.left + 160, portrait ? rightX : Math.min(size.w * 0.52, rightX))
  const band = (x0: number, x1: number) => {
    const b = bandFor(x0, x1)
    const top = (b.top ?? i.top + 110) + 8
    let bottom = (size.h <= 0 ? i.bottom + 130 : b.bottom != null ? Math.max(0, size.h - b.bottom) : i.bottom + 4) + 8
    // ecran foarte mic: măcar 64 de puncte, conținutul se micșorează în ele
    if (size.h > 0 && size.h - top - bottom < 64) bottom = Math.max(0, size.h - top - 64)
    return { top, bottom }
  }
  const lb = band(i.left + 14, leftEnd)
  const rb = band(size.w - right - rightW, size.w - right)
  return (
    <SlotsProvider slots={slots}>
      <Theme {...p} />
      <View
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        <LeftStack {...p} theme={theme} band={lb} bandH={size.h - lb.top - lb.bottom} width={leftEnd - i.left - 14} right={size.w > 0 ? size.w - leftEnd : '48%'} />
        <RightStack {...p} theme={theme} band={rb} bandH={size.h - rb.top - rb.bottom} right={right} onWidth={setRightW} />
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
  width,
  right,
  ...p
}: HudProps & { theme: UiTheme; band: { top: number; bottom: number }; bandH: number; width: number; right: number | `${number}%` }) {
  useLang()
  const { insets: i } = p
  const obdPos = useSettings().obd.widgetPos ?? 'top'
  const drive = theme === 'drive'
  const { height: winH } = useWindowDimensions()
  const topHere = obdPos === 'top' && !(drive && obdTopInStatus(p.portrait, winH))
  const obd = !!p.obdKeys?.length && (obdPos === 'left' || topHere) ? p.obdKeys : null
  // a doua coloană: OBD-ul pus „în stânga” și forța g; restul în prima
  const second = (obd && obdPos === 'left') || !!p.telemetry
  return (
    <FitBox both style={{ position: 'absolute', left: i.left + 14, top: band.top, bottom: band.bottom, right }} contentStyle={st.row} origin="top left">
      <View pointerEvents="box-none" style={st.col}>
        {p.quick}
        {!drive && p.parkingState != null && (
          <View style={[st.pill, st.parking]}>
            <Ionicons name="car" size={14} color="#fff" />
            <Text style={st.pillText}>{p.parkingState}</Text>
          </View>
        )}
        {!drive && !!p.compass && (
          <View style={[st.pill, st.compass]}>
            <Ionicons name="compass-outline" size={14} color="#fff" />
            <Text style={st.pillText}>{p.compass}</Text>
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
          {p.telemetry}
        </View>
      )}
    </FitBox>
  )
}

const hasRight = (p: HudProps) => !!p.zoom || !!p.exposure || (!!p.obdKeys?.length && getSettings().obd.widgetPos === 'right')

/** Coloana din dreapta (lângă bara de comenzi): OBD-ul pus „în dreapta”, expunerea și zoom-ul. */
function RightStack({
  band,
  right,
  onWidth,
  bandH,
  ...p
}: HudProps & { theme: UiTheme; band: { top: number; bottom: number }; bandH: number; right: number; onWidth: (w: number) => void }) {
  const obdPos = useSettings().obd.widgetPos ?? 'top'
  const obd = !!p.obdKeys?.length && obdPos === 'right'
  if (!obd && !p.zoom && !p.exposure) return null
  return (
    <FitBox
      style={{ position: 'absolute', right, top: band.top, bottom: band.bottom, alignItems: 'flex-end' }}
      contentStyle={st.rightRow}
      origin="top right"
      onWidth={onWidth}
    >
      {obd && p.obdKeys && <ObdWidgets keys={p.obdKeys} layout="column" onPress={p.onObd} dense={!p.portrait} maxH={bandH > 0 ? bandH : undefined} />}
      {p.exposure}
      {p.zoom}
    </FitBox>
  )
}

const st = StyleSheet.create({
  col: { gap: 10, alignItems: 'flex-start' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  rightRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 30, borderRadius: 15 },
  parking: { backgroundColor: 'rgba(30,90,200,0.85)' },
  compass: { backgroundColor: 'rgba(12,14,18,0.6)' },
  limit: { backgroundColor: 'rgba(12,14,18,0.6)', borderWidth: 2, borderColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  over: { backgroundColor: '#ff3b30', minWidth: 46, justifyContent: 'center' },
  pillText: { color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
})
