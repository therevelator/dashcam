import { Ionicons } from '@expo/vector-icons'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { t, useLang } from '../../../i18n'
import { useSettings } from '../../../lib/settings'
import { ObdWidgets } from '../../obd/ObdWidgets'
import { AlertSlot } from '../AlertSlot'
import { FitBox } from '../layout'
import type { HudProps } from '../types'
import { ALERT_MAX_W } from '../zones'
import { CompassCard, GCard, GpsCard, ObdCard, SystemCard, TripCardDeck } from './cards'
import { useDeckObd } from './data'
import { Dashboard, Frame } from './Frame'
import { type Icon, T } from './parts'
import { type DeckSize, deckSize, type DeckTheme, type Skin, SKINS } from './skins'
import { TopBar } from './TopBar'

/**
 * Temele Frost, Neon și Cockpit. Totul e așezat cu flex din marginile sigure, fără poziții fixe:
 *
 * landscape: [ sus: stare │ semne + viteză ]          portret: [ stare ]
 *            [ mijloc liber │ expunere, zoom ] [bară]          [ semne + viteză ]
 *            [ G · GPS · busolă · drum · ADAS ]                [ mijloc liber │ expunere, zoom ]
 *                                                              [ panouri pe 2 rânduri ] [ bară ]
 *
 * Cât OBD-ul trimite date, ultimele trei panouri devin valorile mașinii (Setări → Widgeturi OBD).
 */
export function DeckHud({ theme, alertsOn, ...p }: HudProps & { theme: DeckTheme; alertsOn?: boolean }) {
  useLang()
  const win = useWindowDimensions()
  const skin = SKINS[theme]
  const { insets: i, portrait } = p
  const z = deckSize(win.width, win.height, i)
  const { u, pad, gap } = z
  const [mid, setMid] = useState({ w: 0, h: 0 })
  const [sideW, setSideW] = useState(0)
  const [deckH, setDeckH] = useState(0)
  const shown = p.speed != null && p.speed !== '—' ? Number(p.speed) : null
  const kmh = shown == null ? null : p.speedUnit === 'mph' ? shown * 1.609 : shown
  const obd = useSettings().obd
  const hasSide = !!p.zoom || !!p.exposure

  const speedBox = p.speed != null && (
    <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', alignSelf: portrait ? 'flex-end' : 'flex-start', gap: 9 * u }}>
      {p.signs}
      {!p.signs && p.speedLimit > 0 && <Limit value={p.speedLimit} over={p.speedOver} u={u} />}
      <View style={{ alignItems: 'flex-end', minWidth: 62 * u }}>
        <T
          size={50 * u}
          color={p.speedColor ?? skin.speed}
          weight="800"
          style={{ lineHeight: 52 * u, letterSpacing: -1.5 * u, textShadowColor: skin.glow, textShadowRadius: 9 * u, textShadowOffset: { width: 0, height: 0 } }}
        >
          {p.speed}
        </T>
        <T
          size={13 * u}
          color={skin.id === 'frost' ? '#ffffff' : skin.accent2}
          weight="700"
          style={{ marginTop: -4 * u, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } }}
        >
          {p.speedUnit}
        </T>
      </View>
    </View>
  )

  const alertW = Math.min(ALERT_MAX_W, mid.w - (hasSide ? sideW + pad : 0))
  const main = (
    <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, gap }}>
      <View pointerEvents="box-none" style={portrait ? { gap } : { flexDirection: 'row', gap: 10 * u }}>
        <View pointerEvents="box-none" style={portrait ? null : { flex: 1, minWidth: 0 }}>
          <TopBar p={p} skin={skin} u={u} kmh={kmh} />
        </View>
        {speedBox}
      </View>
      <View
        pointerEvents="box-none"
        style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}
        onLayout={(e) => setMid({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        <FitBox style={{ flex: 1, minWidth: 0 }} contentStyle={{ alignItems: 'flex-start' }} origin="top left">
          {/* zona de jos rămâne pe informații: widgeturile OBD stau aici, ca în celelalte teme */}
          {obd.deck === 'info' && !!p.obdKeys?.length && mid.w > 0 && (
            <ObdWidgets keys={p.obdKeys} layout="row" onPress={p.onObd} maxW={Math.max(80, mid.w - sideW - pad)} />
          )}
        </FitBox>
        {hasSide && (
          <FitBox style={{ alignItems: 'flex-end' }} contentStyle={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 * u }} origin="top right" onWidth={setSideW}>
            {p.exposure}
            {p.zoom}
          </FitBox>
        )}
        {alertsOn && mid.w > 0 && <AlertSlot x={(mid.w - (hasSide ? sideW + pad : 0) - alertW) / 2} y={2} w={alertW} engine={p.engineAlert} />}
      </View>
      <View pointerEvents="box-none" onLayout={(e) => setDeckH(e.nativeEvent.layout.height)}>
        <Panels p={p} skin={skin} z={z} speed={shown} />
      </View>
    </View>
  )

  const under = i.bottom + pad + deckH + (portrait ? z.rail + gap : 0) + 9 * u
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {theme === 'cockpit' && deckH > 0 && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: under }}>
          <Dashboard w={win.width} h={under} u={u} />
        </View>
      )}
      <View
        pointerEvents="box-none"
        style={{
          flex: 1,
          flexDirection: portrait ? 'column' : 'row',
          gap,
          paddingTop: i.top + pad,
          paddingBottom: i.bottom + pad,
          paddingLeft: i.left + pad,
          paddingRight: i.right + pad,
        }}
      >
        {main}
        <Rail p={p} skin={skin} z={z} />
      </View>
    </View>
  )
}

function Panels({ p, skin, z, speed }: { p: HudProps; skin: Skin; z: DeckSize; speed: number | null }) {
  const on = useSettings().obd.deck === 'auto' && !!p.obdKeys
  const items = useDeckObd(on)
  const live = !!items?.length
  // comutarea de mână ține cât vin date; la următoarea conectare OBD-ul revine singur
  const [info, setInfo] = useState(false)
  useEffect(() => {
    if (!live) setInfo(false)
  }, [live])
  const { u, gap, row: h } = z
  const c = { p, skin, u, h }
  const left: ReactNode[] = []
  if (p.gforce !== undefined) left.push(<GCard key="g" {...c} index={0} />)
  if (p.gps !== undefined) left.push(<GpsCard key="gps" {...c} index={1} />)
  const obdView = live && !info
  const rest = obdView
    ? [<ObdCard key="obd" {...c} index={2} items={items} flex={z.oneRow ? 3 : 1} swap={() => setInfo(true)} />]
    : [
        <CompassCard key="compass" {...c} index={2} swap={live ? () => setInfo(false) : undefined} />,
        <TripCardDeck key="trip" {...c} index={3} />,
        <SystemCard key="sys" {...c} index={4} speed={speed} />,
      ]
  const all = [...left, ...rest]
  // portret: cel mult 3 pe rând; panoul OBD ia un rând întreg
  const rows = z.oneRow || all.length <= (obdView ? 1 : 3) ? [all] : obdView ? [left, rest] : all.length === 4 ? [all.slice(0, 2), all.slice(2)] : [all.slice(0, 3), all.slice(3)]
  return (
    <View pointerEvents="box-none" style={{ gap }}>
      {rows.map((r, k) => (
        <View key={k} pointerEvents="box-none" style={{ flexDirection: 'row', gap }}>
          {r}
        </View>
      ))}
    </View>
  )
}

function Limit({ value, over, u }: { value: number; over: boolean; u: number }) {
  const d = 46 * u
  return (
    <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 5.5 * u, borderColor: '#e3241b', backgroundColor: over ? '#e3241b' : '#fff', alignItems: 'center', justifyContent: 'center' }}>
      <T size={(value >= 100 ? 14 : 18) * u} color={over ? '#fff' : '#111'} weight="800">
        {value}
      </T>
    </View>
  )
}

function Rail({ p, skin, z }: { p: HudProps; skin: Skin; z: DeckSize }) {
  const { u, rail } = z
  const btn = (key: string, icon: Icon, onPress: () => void, label: string, color = skin.icon) => (
    <Pressable
      key={key}
      onPress={onPress}
      hitSlop={5}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={({ pressed }) => ({ width: 40 * u, height: 40 * u, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={24 * u} color={color} />
    </Pressable>
  )
  const items = [
    btn('set', 'menu', p.onSettings, t('Setări')),
    btn('quick', 'options-outline', p.onQuick, t('Acces rapid')),
    p.obdOn != null ? btn('obd', 'hardware-chip-outline', p.onObdToggle, t('Widgeturi OBD'), p.obdOn ? skin.ok : 'rgba(255,255,255,0.5)') : null,
    p.obdOn != null && p.onObd ? btn('stats', 'stats-chart', p.onObd, t('Ecranul OBD')) : null,
    <Pressable
      key="save"
      onPress={p.onSave}
      hitSlop={5}
      accessibilityLabel={t('Salvează clipul')}
      accessibilityRole="button"
      style={({ pressed }) => ({
        width: 46 * u,
        height: 46 * u,
        borderRadius: 23 * u,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.14)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.32)',
      })}
    >
      <Ionicons name="bookmark-outline" size={23 * u} color={skin.icon} />
    </Pressable>,
    <Pressable
      key="rec"
      onPress={p.onRecord}
      hitSlop={5}
      accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}
      accessibilityRole="button"
      style={({ pressed }) => ({
        width: 56 * u,
        height: 56 * u,
        borderRadius: 28 * u,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 3 * u,
        borderColor: skin.id === 'frost' ? '#ffffff' : '#ff4a4a',
        backgroundColor: 'rgba(255,40,40,0.22)',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {/* pătrat = filmează (atingerea oprește), cerc = oprit */}
      <View style={{ width: (p.isRecording ? 23 : 42) * u, height: (p.isRecording ? 23 : 42) * u, borderRadius: (p.isRecording ? 6 : 21) * u, backgroundColor: '#ff3b3b' }} />
    </Pressable>,
    btn('photo', 'camera-outline', p.onPhoto, t('Fotografie')),
  ].filter(Boolean)
  return (
    <View pointerEvents="box-none" style={p.portrait ? { height: rail } : { width: rail }}>
      <Frame skin={skin} kind="rail" u={u} />
      <FitBox
        horizontal={p.portrait}
        fill
        origin="center"
        style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}
        contentStyle={{ flexDirection: p.portrait ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly', gap: 4 * u, padding: 6 * u }}
      >
        {p.portrait ? [...items].reverse() : items}
      </FitBox>
    </View>
  )
}
