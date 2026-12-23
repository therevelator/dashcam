import { memo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { type ObdHudItem, useObd, useObdHudItems } from '../../lib/obd/obd'
import { PID_BY_KEY, type ObdKey } from '../../lib/obd/pids'
import { useSettings } from '../../lib/settings'
import { ArcGauge, themeOf } from './Gauges'
import { useLang } from '../../i18n'

/**
 * Widgeturile OBD de pe ecranul principal (1–4 valori alese pe ecranul OBD). Se abonează singure
 * la valori, deci ecranul camerei nu se re-randează când se schimbă turația. Trei aspecte:
 * indicatoare mici (arc, tema aleasă), bare, cifre. Apăsarea deschide ecranul OBD.
 */
export const ObdWidgets = memo(function ObdWidgets({
  keys,
  layout,
  onPress,
  dense,
  maxH,
  maxW,
}: {
  keys: readonly ObdKey[]
  /** rând (sus) sau coloană (lateral) */
  layout: 'row' | 'column'
  onPress?: () => void
  /** landscape, pe lateral: indicatoare mai mici */
  dense?: boolean
  /** coloană: înălțimea disponibilă (px); peste ea, valorile trec pe coloane alăturate, nu peste viteză */
  maxH?: number
  /** rând: lățimea disponibilă (px); peste ea, valorile trec pe rândul următor */
  maxW?: number
}) {
  useLang()
  const o = useSettings().obd
  const items = useObdHudItems(keys.length ? keys : null)
  if (!items?.length) return null
  const th = themeOf(o.gaugeTheme)
  const style = o.widgetStyle ?? 'gauges'
  const n = items.length
  // multe valori: indicatoare mai mici
  const size = dense || n > 6 ? 54 : 64
  const GAP = style === 'gauges' ? 8 : 12
  const itemW = style === 'gauges' ? size : style === 'bars' ? 86 : 78
  const itemH = style === 'gauges' ? size + 13 : style === 'bars' ? 42 : 36
  const padH = style === 'gauges' ? 6 : 12
  const padV = style === 'gauges' ? 4 : 7
  // coloană: câte încap una sub alta, restul pe coloane alăturate
  const perCol = layout === 'column' ? Math.max(1, Math.floor(((maxH ?? 9999) - padV * 2 + GAP) / (itemH + GAP))) : n
  const colsN = layout === 'column' ? Math.ceil(n / perCol) : 1
  const wrap = colsN > 1
  // chenarul intră și el în lățime: fără cele 2 puncte ultima valoare de pe rând cădea dedesubt
  const boxW = (cols: number) => cols * (itemW + GAP) - GAP + padH * 2 + 2
  // rând: câte încap unul lângă altul, restul pe rândul următor
  const perRow = layout === 'row' && maxW ? Math.max(1, Math.floor((maxW - padH * 2 - 2 + GAP) / (itemW + GAP))) : n

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[
        s.box,
        layout === 'row' ? s.row : s.column,
        { gap: GAP, paddingHorizontal: padH, paddingVertical: padV },
        layout === 'row' && perRow < n && { flexWrap: 'wrap', width: boxW(Math.min(perRow, n)) },
        // pe coloane: rânduri de câte `colsN`, ordinea se citește pe rând
        wrap && { flexDirection: 'row', flexWrap: 'wrap', width: boxW(colsN) },
      ]}
    >
      {items.map((it) => (
        // valoare veche (citire întârziată / legătura tocmai s-a rupt): estompată, nu ascunsă
        <View key={it.key} style={it.stale ? s.stale : null}>
          {style === 'gauges' ? (
            <GaugeItem it={it} size={size} theme={o.gaugeTheme} />
          ) : style === 'bars' ? (
            <BarItem it={it} color={th.from} warn={th.warn} alarm={th.alarm} />
          ) : (
            <NumItem it={it} warn={th.warn} alarm={th.alarm} width={wrap || perRow < n ? itemW : undefined} />
          )}
        </View>
      ))}
    </Pressable>
  )
})

function scaleOf(it: ObdHudItem): [number, number] {
  const def = PID_BY_KEY[it.key]
  if (!def) return [0, 100]
  if (it.key === 'rpm') return [0, Math.max(7000, it.value ?? 0)]
  return [Math.min(def.range[0], it.value ?? def.range[0]), Math.max(def.range[1], it.value ?? def.range[1])]
}

function GaugeItem({ it, size, theme }: { it: ObdHudItem; size: number; theme: Parameters<typeof themeOf>[0] }) {
  const th = themeOf(theme)
  // valorile-text (treapta, bucla de combustibil): fără arc, doar textul
  if (PID_BY_KEY[it.key]?.fmt)
    return (
      <View style={{ width: size, height: size + 13, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[s.v, { fontSize: it.text.length > 3 ? 11 : 20, textAlign: 'center' }]} numberOfLines={2}>
          {it.text}
        </Text>
        <Text style={s.k} numberOfLines={1}>
          {it.short}
        </Text>
      </View>
    )
  const [lo, hi] = scaleOf(it)
  const txt = it.key === 'rpm' && it.value != null && it.value >= 1000 ? `${(it.value / 1000).toFixed(1)}k` : it.text
  return (
    <View style={{ alignItems: 'center', width: size }}>
      <ArcGauge value={it.value} min={lo} max={hi} size={size} theme={th} text={txt} level={it.level} redFrom={it.key === 'rpm' ? 6500 : undefined} />
      <Text style={s.k} numberOfLines={1}>
        {it.short}
        {it.unit && it.unit !== '%' && it.key !== 'rpm' ? ` ${it.unit}` : it.unit === '%' ? ' %' : ''}
      </Text>
    </View>
  )
}

function BarItem({ it, color, warn, alarm }: { it: ObdHudItem; color: string; warn: string; alarm: string }) {
  const [lo, hi] = scaleOf(it)
  const frac = it.value == null ? 0 : Math.max(0, Math.min(1, (it.value - lo) / (hi - lo || 1)))
  const c = it.level === 2 ? alarm : it.level === 1 ? warn : color
  return (
    <View style={{ width: 86 }}>
      <Text style={[s.v, it.level ? { color: c } : null]} numberOfLines={1}>
        {it.text}
        <Text style={s.u}> {it.unit}</Text>
      </Text>
      <View style={s.barTrack}>
        <View style={[s.barFill, { width: `${frac * 100}%`, backgroundColor: c }]} />
      </View>
      <Text style={s.k} numberOfLines={1}>
        {it.short}
      </Text>
    </View>
  )
}

function NumItem({ it, warn, alarm, width }: { it: ObdHudItem; warn: string; alarm: string; width?: number }) {
  const c = it.level === 2 ? alarm : it.level === 1 ? warn : '#fff'
  return (
    <View style={width ? { width } : null}>
      <Text style={[s.v, { color: c }]} numberOfLines={1}>
        {it.text}
        <Text style={s.u}> {it.unit}</Text>
      </Text>
      <Text style={s.k} numberOfLines={1}>
        {it.short}
      </Text>
    </View>
  )
}

/** Punctul „OBD” din linia de stare: verde = citește, portocaliu = contact oprit / erori, gri = neconectat. */
/**
 * Punctul de stare OBD. dotOnly (starea compactă): doar punctul, cu text numai la probleme
 * (deconectat / eroare / coduri de eroare). Deconectat = roșu, widgeturile rămân cu „—”.
 */
export const ObdStatusDot = memo(function ObdStatusDot({ textStyle, dotOnly }: { textStyle: object; dotOnly?: boolean }) {
  const st = useObd()
  const color =
    st.status === 'ready'
      ? st.dtcs.length
        ? '#f5a524'
        : '#3ccf6e'
      : st.status === 'ecuOff' || st.status === 'connecting' || st.status === 'init'
        ? '#f5a524'
        : '#ff5a4f'
  const bad = st.status === 'error' || st.status === 'off' || st.dtcs.length > 0
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      {(!dotOnly || bad) && <Text style={textStyle}>{st.dtcs.length ? `OBD ⚠ ${st.dtcs.length}` : 'OBD' /* i18n-ignore */}</Text>}
    </View>
  )
})

const s = StyleSheet.create({
  stale: { opacity: 0.45 },
  box: {
    backgroundColor: 'rgba(20,22,26,0.8)',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  column: { flexDirection: 'column', alignItems: 'flex-start' },
  v: { color: '#fff', fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  u: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '600' },
  k: { color: 'rgba(255,255,255,0.78)', fontSize: 9, fontWeight: '800', letterSpacing: 0.5, marginTop: 1 },
  barTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', marginTop: 3, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
})
