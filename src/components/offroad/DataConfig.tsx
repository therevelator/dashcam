import { useState } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { obdValue, useObd } from '../../lib/obd/obd'
import { METRICS, metricLabel, type ObdKey, type PidDef } from '../../lib/obd/pids'
import { offroadFix } from '../../lib/offroad'
import { carMode, type TileMode, tileMode, TILES } from '../../lib/offroadTiles'
import { type OffroadSettings, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ChoiceRow, colors, TextButton, ToggleRow } from '../ui'

/**
 * Sursele de date și ce se vede pe ecranul Offroad. Aceeași listă în bara de jos a ecranului și în
 * Setări → La volan → Offroad.
 */
export function DataConfig({ onOpenObd }: { onOpenObd?: () => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  const obd = useObd()
  const win = useWindowDimensions()
  const tablet = Math.min(win.width, win.height) >= 600
  const hud = s.obd.hudKeys ?? []
  const [all, setAll] = useState(false)
  const set = (patch: Partial<OffroadSettings>) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
  const show = (patch: Partial<OffroadSettings['show']>) => set({ show: { ...o.show, ...patch } })

  const mount = o.phoneIn === 'mount'
  const fix = offroadFix()
  const gps = fix && Date.now() - fix.t < 6000 ? tr('are semnal') : tr('fără semnal')
  const obdState = !s.obd.enabled ? tr('oprit') : obd.status === 'ready' ? tr('conectat') : obd.status === 'ecuOff' ? tr('contactul e oprit') : tr('neconectat')
  const carOn = s.obd.enabled && o.show.obd
  // întâi ce trimite mașina asta și ce ai ales deja; restul doar la cerere
  const known = METRICS.filter((d) => obdValue(d.key, 60_000) != null || carMode(o, d.key, tablet, hud) !== 'off')
  const rest = METRICS.filter((d) => !known.includes(d))
  const car = (d: PidDef) => (
    <Mode key={d.key} label={metricLabel(d)} chart value={carMode(o, d.key, tablet, hud)} onChange={(m) => set({ car: { ...o.car, [d.key]: m } as Partial<Record<ObdKey, TileMode>> })} />
  )
  const tiles = (from: 'sensors' | 'gps') =>
    TILES.filter((d) => d.from === from).map((d) => <Mode key={d.id} label={tr(d.label)} chart={d.chart} only={d.id === 'tiltChart'} value={tileMode(o, d.id)} onChange={(m) => set({ tiles: { ...o.tiles, [d.id]: m } })} />)

  return (
    <View style={{ gap: 4 }}>
      <ChoiceRow
        label={tr('În mijlocul busolei')}
        value={o.center}
        options={[
          { value: 'camera' as const, label: tr('Camera') },
          { value: 'trail' as const, label: tr('Harta') },
        ]}
        onChange={(center) => set({ center })}
      />
      <ChoiceRow label={tr('Cât timp arată graficele')} value={o.chartMin} options={[1, 5, 20].map((value) => ({ value, label: `${value} min` }))} onChange={(chartMin) => set({ chartMin })} />

      <Head title={tr('Senzorii telefonului')} state={mount ? tr('telefon în suport') : tr('telefon liber')} />
      {mount ? (
        <>
          <ToggleRow label={tr('Ruliu și tangaj')} hint={tr('Oprit: dispar de pe ecran, iar avertizarea de răsturnare nu mai merge.')} value={o.show.tilt} onChange={(tilt) => show({ tilt })} />
          {o.show.tilt && tiles('sensors')}
        </>
      ) : (
        <Text style={st.muted}>{tr('Ruliul și tangajul merg doar cu telefonul fix în suport.')}</Text>
      )}
      <ToggleRow label={tr('Barometru')} hint={tr('Altitudine mai precisă decât din GPS, dacă telefonul are senzorul.')} value={s.sensors.barometer} onChange={(barometer) => updateSettings((x) => ({ ...x, sensors: { ...x.sensors, barometer } }))} />

      <Head title="GPS" state={gps} />
      {tiles('gps')}

      <Head title={tr('Mașina (OBD-II)')} state={obdState} />
      {s.obd.enabled && <ToggleRow label={tr('Date OBD')} value={o.show.obd} onChange={(obdShow) => show({ obd: obdShow })} />}
      {onOpenObd && <TextButton title={s.obd.enabled ? tr('Deschide ecranul OBD') : tr('Pornește OBD-II')} onPress={onOpenObd} />}
      {carOn && (
        <>
          {known.map(car)}
          {all && rest.map(car)}
          <TextButton title={all ? tr('Arată mai puține') : tr('Încă {0} valori, dacă mașina le trimite', { 0: rest.length })} onPress={() => setAll((x) => !x)} />
          <Text style={st.muted}>{tr('Cu cât alegi mai multe, cu atât se citește mai rar fiecare. O valoare pe care mașina nu o trimite nu apare pe ecran.')}</Text>
        </>
      )}
    </View>
  )
}

function Head({ title, state }: { title: string; state: string }) {
  return (
    <View style={st.head}>
      <Text style={st.title}>{title}</Text>
      <Text style={st.muted}>{state}</Text>
    </View>
  )
}

/** ascuns / cifră / grafic, pe un rând */
function Mode({ label, chart, only, value, onChange }: { label: string; chart: boolean; /** doar grafic, fără cifră */ only?: boolean; value: TileMode; onChange: (m: TileMode) => void }) {
  const options: [TileMode, string][] = [['off', tr('Ascuns')], ...(only ? [] : ([['value', tr('Cifră')]] as [TileMode, string][])), ...(chart ? ([['chart', tr('Grafic')]] as [TileMode, string][]) : [])]
  return (
    <View style={st.row}>
      <Text style={st.label}>{label}</Text>
      <View style={st.seg}>
        {options.map(([m, text]) => (
          <Pressable key={m} accessibilityRole="button" accessibilityLabel={`${label}: ${text}`} accessibilityState={{ selected: m === value }} onPress={() => onChange(m)} style={[st.opt, m === value && (m === 'off' ? st.offOn : st.on)]}>
            <Text style={[st.optText, m === value && { color: m === 'off' ? colors.text : '#0e1013' }]}>{text}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 14, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  label: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  seg: { flexDirection: 'row', borderRadius: 10, backgroundColor: colors.card, padding: 3 },
  opt: { minWidth: 58, minHeight: 36, borderRadius: 8, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.green },
  offOn: { backgroundColor: colors.border },
  optText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
})
