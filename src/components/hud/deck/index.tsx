import { type ReactElement, useEffect, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { useLang } from '../../../i18n'
import { useSettings } from '../../../lib/settings'
import { ObdWidgets } from '../../obd/ObdWidgets'
import { AlertSlot } from '../AlertSlot'
import { FitBox } from '../layout'
import { type HudProps, miniMapSize } from '../types'
import { ALERT_MAX_W } from '../zones'
import { type CardProps, CompassCard, GCard, GpsCard, ObdCard, SystemCard, TripCardDeck } from './cards'
import { useDeckObd } from './data'
import { T } from './parts'
import { Limit, Rail } from './Rail'
import { type DeckSize, deckSize, type Skin, SKINS } from './skins'
import { TopBar } from './TopBar'

/**
 * Temele Frost și Neon. Totul e așezat cu flex din marginile sigure, fără poziții fixe:
 *
 * landscape: [ stare, expunere │ semne + viteză ]   portret: [ stare, expunere ]
 *            [ mijloc liber │ zoom ] [bară]                  [ semne + viteză ]
 *            [ G · GPS · busolă · drum · ADAS ]              [ mijloc liber │ zoom ]
 *                                                            [ panouri pe 2 rânduri ] [ bară ]
 *
 * Cât OBD-ul trimite date, ultimele trei panouri devin valorile mașinii (Setări → Widgeturi OBD).
 * Pe tabletă e loc pentru amândouă: toate panourile și, deasupra lor, un rând întreg cu valorile OBD.
 */
export function DeckHud({ theme, alertsOn, ...p }: HudProps & { theme: 'frost' | 'neon'; alertsOn?: boolean }) {
  useLang()
  const win = useWindowDimensions()
  const skin = SKINS[theme]
  const { insets: i, portrait } = p
  const z = deckSize(win.width, win.height, i)
  const { u, pad, gap } = z
  const [mid, setMid] = useState({ w: 0, h: 0 })
  const [sideW, setSideW] = useState(0)
  const shown = p.speed != null && p.speed !== '—' ? Number(p.speed) : null
  const obd = useSettings().obd
  const hasSide = !!p.zoom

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
          color={skin.id === 'frost' ? '#ffffff' : skin.accent}
          weight="700"
          style={{ marginTop: -4 * u, textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } }}
        >
          {p.speedUnit}
        </T>
      </View>
    </View>
  )

  const alertW = Math.min(ALERT_MAX_W * (z.tablet ? u : 1), mid.w - (hasSide ? sideW + pad : 0))
  const mini = p.map?.on && !p.map.moved && mid.w > 0 ? miniMapSize(mid.w, mid.h, portrait, u) : null
  const main = (
    <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, gap }}>
      <View pointerEvents="box-none" style={portrait ? { gap } : { flexDirection: 'row', gap: 10 * u }}>
        <View pointerEvents="box-none" style={portrait ? null : { flex: 1, minWidth: 0 }}>
          <TopBar p={p} skin={skin} u={u} />
        </View>
        {speedBox}
      </View>
      <View
        pointerEvents="box-none"
        style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}
        onLayout={(e) => setMid({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        <FitBox style={{ flex: 1, minWidth: 0, marginBottom: mini ? mini.height + gap : 0 }} contentStyle={{ alignItems: 'flex-start' }} origin="top left">
          {/* zona de jos rămâne pe informații: widgeturile OBD stau aici, ca în celelalte teme */}
          {obd.deck === 'info' && !!p.obdKeys?.length && mid.w > 0 && (
            <ObdWidgets keys={p.obdKeys} layout="row" onPress={p.onObd} maxW={Math.max(80, mid.w - sideW - pad)} />
          )}
        </FitBox>
        {hasSide && (
          <FitBox style={{ alignItems: 'flex-end' }} contentStyle={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 * u }} origin="top right" onWidth={setSideW}>
            {p.zoom}
          </FitBox>
        )}
        {mini && (
          <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, bottom: 0 }}>
            {p.map?.view(mini.width, mini.height)}
          </View>
        )}
        {alertsOn && mid.w > 0 && <AlertSlot x={(mid.w - (hasSide ? sideW + pad : 0) - alertW) / 2} y={2} w={alertW} k={z.tablet ? u : 1} engine={p.engineAlert} />}
      </View>
      <Panels p={p} skin={skin} z={z} speed={shown} />
    </View>
  )

  return (
    <View
      pointerEvents="box-none"
      style={[
        StyleSheet.absoluteFill,
        {
          flexDirection: portrait ? 'column' : 'row',
          gap,
          paddingTop: i.top + pad,
          paddingBottom: i.bottom + pad,
          paddingLeft: i.left + pad,
          paddingRight: i.right + pad,
        },
      ]}
    >
      {main}
      <Rail p={p} skin={skin} z={z} />
    </View>
  )
}

function Panels({ p, skin, z, speed }: { p: HudProps; skin: Skin; z: DeckSize; speed: number | null }) {
  const on = useSettings().obd.deck === 'auto' && !!p.obdKeys
  const both = z.tablet
  const items = useDeckObd(on, both ? 8 : 0)
  const live = !!items?.length
  // comutarea de mână ține cât vin date; la următoarea conectare OBD-ul revine singur
  const [info, setInfo] = useState(false)
  useEffect(() => {
    if (!live) setInfo(false)
  }, [live])
  const { u, gap, row: h } = z
  const c = { p, skin, u, h }
  const { obdRow } = z
  const left: ReactElement<CardProps>[] = []
  if (p.gforce !== undefined) left.push(<GCard key="g" {...c} />)
  if (p.gps !== undefined) left.push(<GpsCard key="gps" {...c} />)
  const obdView = live && !info && !both
  const rest = obdView
    ? [<ObdCard key="obd" {...c} items={items} flex={z.oneRow ? 3 : 1} swap={() => setInfo(true)} />]
    : [
        <CompassCard key="compass" {...c} swap={live && !both ? () => setInfo(false) : undefined} />,
        <TripCardDeck key="trip" {...c} />,
        <SystemCard key="sys" {...c} speed={speed} />,
      ]
  const all = [...left, ...rest]
  // portret: cel mult 3 pe rând; panoul OBD ia un rând întreg
  const rows = z.oneRow || all.length <= (obdView ? 1 : 3) ? [all] : obdView ? [left, rest] : all.length === 4 ? [all.slice(0, 2), all.slice(2)] : [all.slice(0, 3), all.slice(3)]
  return (
    <View pointerEvents="box-none" style={{ gap }}>
      {both && live && (
        <View pointerEvents="box-none" style={{ flexDirection: 'row' }}>
          <ObdCard {...c} h={obdRow} items={items} flex={1} />
        </View>
      )}
      {rows.map((r, k) => (
        <View key={k} pointerEvents="box-none" style={{ flexDirection: 'row', gap }}>
          {r}
        </View>
      ))}
    </View>
  )
}
