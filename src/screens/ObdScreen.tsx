import { Ionicons } from '@expo/vector-icons'
import { memo, useState } from 'react'
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArcGauge, GAUGE_THEMES, type GTheme, LineChart, SignedBars, themeOf, ZoneBar, zonesFor } from '../components/obd/Gauges'
import { colors } from '../components/ui'
import { series } from '../lib/obd/history'
import { obdClearDtc, obdFmt, obdLevel, obdReadDtc, obdRestart, obdValue, useObd, useObdScreen } from '../lib/obd/obd'
import { clearIssueHistory, useEngineIssues, useIssueHistory, verdict } from '../lib/obd/engineHealth'
import { issueTag, SEV_COLOR } from '../components/obd/EngineAlert'
import { METRICS, type ObdKey, type PidDef } from '../lib/obd/pids'
import { type GaugeTheme, updateSettings, useSettings } from '../lib/settings'
import { locale, t as tr, useLang } from '../i18n'
import { BottomNav, type NavTarget } from './DriveScreen'

const MAX_HUD = 4
const COLS = 90

/**
 * Ecranul OBD-II: un grafic pentru fiecare valoare pe care o are mașina (turometru și viteză
 * mari, apoi carduri cu indicator / bară cu zone / bare ± și linia în timp), istoricul scurt
 * (1–10 min), tema indicatoarelor și alegerea widgeturilor de pe ecranul principal.
 * Cât timp e deschis, se citesc toate valorile mașinii; la ieșire, doar cele alese.
 */
export function ObdScreen({ onNav }: { onNav: (t: NavTarget) => void }) {
  useLang()
  useObdScreen()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const settings = useSettings()
  const o = settings.obd
  const st = useObd()
  const th = themeOf(o.gaugeTheme)
  const windowMs = (o.chartMin || 2) * 60_000
  const now = Date.now()
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))

  const avail = METRICS.filter((m) => (m.key === 'adapterVoltage' ? obdValue('adapterVoltage', 120_000) != null : st.polling.includes(m.pid)))
  const has = (k: ObdKey) => avail.some((m) => m.key === k)
  const inner = width - insets.left - insets.right - 28
  const cols = inner >= 1000 ? 3 : inner >= 560 ? 2 : 1
  const cardW = (inner - (cols - 1) * 12) / cols
  const diesel = st.car?.fuel === 'diesel'
  const hero = (['rpm', 'speed'] as ObdKey[]).filter(has)
  const heroSize = Math.min(240, (inner - 12) / Math.max(1, hero.length), hero.length === 1 ? 260 : 999)

  const toggleHud = (k: ObdKey) => {
    const cur = o.hudKeys ?? []
    if (cur.includes(k)) set({ hudKeys: cur.filter((x) => x !== k) })
    else if (cur.length >= MAX_HUD) Alert.alert('OBD', tr('Pe ecranul principal încap cel mult {n} valori. Scoate una întâi.', { n: MAX_HUD }))
    else set({ hudKeys: [...cur, k], showInHud: true })
  }
  const move = (k: ObdKey, d: -1 | 1) => {
    const cur = [...(o.hudKeys ?? [])]
    const i = cur.indexOf(k)
    const j = i + d
    if (i < 0 || j < 0 || j >= cur.length) return
    ;[cur[i], cur[j]] = [cur[j], cur[i]]
    set({ hudKeys: cur })
  }

  const statusText =
    !o.enabled
      ? tr('OBD-II e oprit. Pornește-l din Setări → OBD-II.')
      : st.status === 'ready'
        ? [st.car?.name, st.protocol, st.device].filter(Boolean).join(' · ')
        : st.status === 'ecuOff'
          ? tr('Adaptor conectat, mașina nu răspunde (contact oprit?)')
          : st.message || (st.status === 'off' ? tr('Neconectat') : tr('Conectare…'))
  const statusColor = st.status === 'ready' ? colors.green : st.status === 'error' ? colors.red : colors.orange

  return (
    <View style={[s.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={[s.head, { paddingTop: insets.top + 10 }]}>
        <Pressable hitSlop={14} onPressIn={() => onNav('camera')} style={s.headSide}>
          <Ionicons name="videocam-outline" size={22} color={colors.text} />
        </Pressable>
        <View style={{ alignItems: 'center', flex: 1 }}>
          <Text style={s.title}>OBD-II</Text>
          <View style={s.statusRow}>
            <View style={[s.dot, { backgroundColor: statusColor }]} />
            <Text style={s.statusText} numberOfLines={1}>
              {statusText}
            </Text>
          </View>
        </View>
        <Pressable hitSlop={14} onPressIn={() => onNav('settings')} style={s.headSide}>
          <Ionicons name="options-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 30 }}>
        {(st.status !== 'ready' || !o.enabled) && (
          <View style={[s.card, { backgroundColor: th.card, borderColor: th.border, marginBottom: 14 }]}>
            <Text style={[s.cardTitle, { color: th.text }]}>{o.enabled ? tr('Fără date de la mașină acum') : tr('OBD-II nu e pornit')}</Text>
            <Text style={[s.hint, { color: th.sub }]}>
              {tr('1. Adaptorul în priza OBD (sub volan), contactul pus.\n2. Setări → OBD-II → Folosește adaptorul → Caută adaptoare BLE → alege-l.\n3. Revino aici: graficele pornesc singure.')}
            </Text>
            <View style={s.row}>
              <Chip text={tr('Setări OBD-II')} on onPress={() => onNav('settings')} th={th} />
              {o.enabled && !!o.address && <Chip text={tr('Reconectează')} onPress={() => void obdRestart()} th={th} />}
            </View>
          </View>
        )}

        {o.enabled && <EngineCard th={th} ready={st.status === 'ready'} codes={[...st.dtcs, ...st.pendingDtcs]} readAt={st.dtcReadAt} />}

        {hero.length > 0 && (
          <View style={[s.heroRow, { justifyContent: hero.length === 1 ? 'center' : 'space-around' }]}>
            {hero.map((k) => {
              const def = METRICS.find((m) => m.key === k)!
              const v = obdValue(k, 5000)
              const tach = k === 'rpm'
              const sr = series(k, windowMs, 1, now)
              const max = tach ? Math.max(diesel ? 5000 : 7000, Math.ceil((sr.max ?? 0) / 1000) * 1000) : Math.max(160, Math.ceil(((sr.max ?? 0) + 10) / 20) * 20)
              return (
                <View key={k} style={{ alignItems: 'center' }}>
                  <ArcGauge
                    value={v}
                    min={0}
                    max={max}
                    size={heroSize}
                    theme={th}
                    text={v == null ? '--' : tach ? String(Math.round(v)) : String(Math.round(v))}
                    unit={tach ? 'RPM' : 'KM/H'}
                    redFrom={tach ? (diesel ? 4500 : 6500) : undefined}
                    ticks={tach ? max / 1000 : max / 20}
                    tickLabel={(x) => (tach ? String(Math.round(x / 1000)) : String(Math.round(x)))}
                    label={tr(def.label).toUpperCase()}
                  />
                </View>
              )
            })}
          </View>
        )}

        {/* tema + fereastra graficelor */}
        <View style={[s.row, { marginTop: 6 }]}>
          {(Object.keys(GAUGE_THEMES) as GaugeTheme[]).map((id) => (
            <Chip key={id} text={tr(GAUGE_THEMES[id].label)} on={o.gaugeTheme === id} onPress={() => set({ gaugeTheme: id })} th={th} />
          ))}
          <View style={{ width: 10 }} />
          {[1, 2, 5, 10].map((m) => (
            <Chip key={m} text={`${m} min`} on={(o.chartMin || 2) === m} onPress={() => set({ chartMin: m })} th={th} />
          ))}
        </View>

        {/* widgeturile de pe ecranul principal */}
        <View style={[s.card, { backgroundColor: th.card, borderColor: th.border, marginTop: 12 }]}>
          <Text style={[s.cardTitle, { color: th.text }]}>
            {tr('Pe ecranul principal')} <Text style={{ color: th.sub, fontWeight: '500' }}>{`${(o.hudKeys ?? []).length}/${MAX_HUD}`}</Text>
          </Text>
          <Text style={[s.hint, { color: th.sub }]}>
            {tr('Apasă pe pioneza unei valori ca s-o adaugi. Doar valorile alese se citesc în timpul condusului, deci se actualizează mai des. Tot ele pot intra în overlay-ul clipurilor.')}
          </Text>
          {(o.hudKeys ?? []).map((k, i) => {
            const def = METRICS.find((m) => m.key === k)
            return (
              <View key={k} style={s.hudItem}>
                <Text style={[s.hudItemText, { color: th.text }]}>
                  {i + 1}. {def ? tr(def.label) : k}
                </Text>
                <Pressable hitSlop={8} onPress={() => move(k, -1)} disabled={i === 0}>
                  <Ionicons name="chevron-up" size={20} color={i === 0 ? th.tick : th.text} />
                </Pressable>
                <Pressable hitSlop={8} onPress={() => move(k, 1)} disabled={i === (o.hudKeys ?? []).length - 1}>
                  <Ionicons name="chevron-down" size={20} color={i === (o.hudKeys ?? []).length - 1 ? th.tick : th.text} />
                </Pressable>
                <Pressable hitSlop={8} onPress={() => toggleHud(k)}>
                  <Ionicons name="close" size={20} color={th.alarm} />
                </Pressable>
              </View>
            )
          })}
          <Text style={[s.label, { color: th.sub }]}>{tr('Aspect')}</Text>
          <View style={s.row}>
            {(
              [
                ['gauges', tr('Indicatoare')],
                ['bars', tr('Bare')],
                ['numbers', tr('Cifre')],
              ] as const
            ).map(([v, l]) => (
              <Chip key={v} text={l} on={o.widgetStyle === v} onPress={() => set({ widgetStyle: v })} th={th} />
            ))}
          </View>
          <Text style={[s.label, { color: th.sub }]}>{tr('Poziție')}</Text>
          <View style={s.row}>
            {(
              [
                ['top', tr('Sus, sub stare')],
                ['left', tr('Coloană stânga')],
                ['right', tr('Coloană dreapta')],
              ] as const
            ).map(([v, l]) => (
              <Chip key={v} text={l} on={o.widgetPos === v} onPress={() => set({ widgetPos: v })} th={th} />
            ))}
            <Chip text={o.showInHud ? tr('Afișate') : tr('Ascunse')} on={o.showInHud} onPress={() => set({ showInHud: !o.showInHud })} th={th} />
          </View>
        </View>

        <View style={[s.grid, { gap: 12, marginTop: 12 }]}>
          {avail.map((m) => (
            <MetricCard
              key={m.key}
              def={m}
              width={cardW}
              th={th}
              windowMs={windowMs}
              now={now}
              pinned={(o.hudKeys ?? []).includes(m.key)}
              onPin={() => toggleHud(m.key)}
            />
          ))}
        </View>
        {o.enabled && st.status === 'ready' && avail.length === 0 && (
          <Text style={[s.hint, { color: colors.muted, marginTop: 12 }]}>{tr('Mașina nu a declarat încă nicio valoare citibilă.')}</Text>
        )}
      </ScrollView>
      <BottomNav at="obd" onNav={onNav} bottom={insets.bottom} />
    </View>
  )
}

/**
 * Problemele motorului: ce e acum (coduri + martor + praguri live) cu recomandarea, butoanele de
 * citire / ștergere (cu confirmare) și istoricul ultimelor probleme văzute pe fiecare mașină.
 */
function EngineCard({ th, ready, codes, readAt }: { th: GTheme; ready: boolean; codes: string[]; readAt: number }) {
  useLang()
  const issues = useEngineIssues()
  const history = useIssueHistory()
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const read = async () => {
    if (!ready) return Alert.alert('OBD', tr('Mașina trebuie să răspundă (contact pus, adaptor conectat).'))
    setBusy(true)
    const r = await obdReadDtc(false).catch(() => null)
    setBusy(false)
    if (r == null) Alert.alert('OBD', tr('Erorile nu au putut fi citite. Încearcă din nou.'))
  }
  const clear = () =>
    Alert.alert(
      tr('Ștergi erorile?'),
      tr('Stinge martorul Check Engine și resetează testele de emisii. Dacă defectul e real, codul revine. Operațiunea se face cu motorul oprit și contactul pus.'),
      [
        { text: tr('Renunță'), style: 'cancel' },
        {
          text: tr('Șterge'),
          style: 'destructive',
          onPress: async () => {
            const ok = await obdClearDtc().catch(() => false)
            Alert.alert('OBD', ok ? tr('Erorile au fost șterse.') : tr('Mașina a refuzat ștergerea codurilor.'))
          },
        },
      ],
    )
  const hist = showAll ? history : history.slice(0, 5)
  const fmtDate = (ms: number) => new Date(ms).toLocaleString(locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  const worst = issues[0]?.severity

  return (
    <View style={[s.card, { backgroundColor: th.card, borderColor: worst ? SEV_COLOR[worst] : th.border, marginBottom: 14 }]}>
      <View style={s.cardHead}>
        <Text style={[s.cardTitle, { color: th.text }]}>{tr('Starea motorului')}</Text>
        <Ionicons name={worst ? 'warning' : 'checkmark-circle'} size={20} color={worst ? SEV_COLOR[worst] : colors.green} />
      </View>
      {issues.length === 0 ? (
        <Text style={[s.hint, { color: th.sub }]}>
          {readAt
            ? tr('Nicio eroare. Ultima verificare: {0}.', { 0: new Date(readAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })
            : tr('Erorile se citesc la conectare, apoi la 5 minute și imediat ce se aprinde martorul Check Engine.')}
        </Text>
      ) : (
        issues.map((i) => (
          <View key={i.id} style={[s.issue, { borderLeftColor: SEV_COLOR[i.severity] }]}>
            <Text style={[s.issueTitle, { color: th.text }]}>
              {[issueTag(i), tr(i.title)].filter(Boolean).join(' · ')}
              {i.pending ? <Text style={{ color: th.sub, fontWeight: '500' }}>{` · ${tr('în așteptare')}`}</Text> : null}
            </Text>
            <Text style={[s.issueVerdict, { color: SEV_COLOR[i.severity] }]}>{verdict(i.severity)}</Text>
            <Text style={[s.hint, { color: th.sub }]}>{tr(i.advice)}</Text>
          </View>
        ))
      )}
      <View style={s.row}>
        <Chip text={busy ? tr('Se citesc…') : tr('Citește erorile')} onPress={() => void read()} th={th} />
        {codes.length > 0 && (
          <>
            <Chip text={tr('Caută codurile')} onPress={() => void Linking.openURL(`https://www.google.com/search?q=${encodeURIComponent(codes.join(' '))}`)} th={th} />
            <Chip text={tr('Șterge erorile')} onPress={clear} th={th} />
          </>
        )}
      </View>
      {history.length > 0 && (
        <>
          <Text style={[s.label, { color: th.sub }]}>{tr('Istoric probleme')}</Text>
          {hist.map((h) => (
            <View key={`${h.carId}|${h.id}`} style={s.histRow}>
              <View style={[s.histDot, { backgroundColor: SEV_COLOR[h.severity] }]} />
              <View style={{ flex: 1 }}>
                <Text style={[s.histTitle, { color: th.text }]} numberOfLines={2}>
                  {[h.code, tr(h.title)].filter(Boolean).join(' · ')}
                  {h.value ? ` (${h.value})` : ''}
                </Text>
                <Text style={[s.mm, { color: th.sub }]}>
                  {[h.carName, h.first === h.last ? fmtDate(h.first) : `${fmtDate(h.first)} → ${fmtDate(h.last)}`].join(' · ')}
                </Text>
              </View>
            </View>
          ))}
          <View style={s.row}>
            {history.length > 5 && <Chip text={showAll ? tr('Mai puțin') : tr('Tot istoricul ({n})', { n: history.length })} onPress={() => setShowAll(!showAll)} th={th} />}
            <Chip
              text={tr('Golește istoricul')}
              onPress={() =>
                Alert.alert(tr('Golești istoricul?'), tr('Se șterge doar lista din aplicație; codurile din mașină rămân.'), [
                  { text: tr('Renunță'), style: 'cancel' },
                  { text: tr('Golește'), style: 'destructive', onPress: clearIssueHistory },
                ])
              }
              th={th}
            />
          </View>
        </>
      )}
    </View>
  )
}

const fmtRuntime = (sec: number) => {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h ? `${h} h ${m} min` : `${m} min ${Math.floor(sec % 60)} s`
}

/** Un card: titlul, cifra mare, indicatorul potrivit felului valorii și linia în timp. */
const MetricCard = memo(function MetricCard({
  def,
  width,
  th,
  windowMs,
  now,
  pinned,
  onPin,
}: {
  def: PidDef
  width: number
  th: GTheme
  windowMs: number
  now: number
  pinned: boolean
  onPin: () => void
}) {
  useLang()
  const k = def.key
  const v = obdValue(k, def.fast ? 5000 : 30_000)
  const sr = series(k, windowMs, COLS, now)
  const level = obdLevel(k, v)
  const lvlColor = level === 2 ? th.alarm : level === 1 ? th.warn : th.text
  // scala: fixă pentru procente / temperaturi / tensiune, automată pentru restul
  let lo = def.range[0]
  let hi = def.range[1]
  if (def.kind === 'line' || def.kind === 'tach' || def.kind === 'speed') {
    lo = def.key === 'baro' ? Math.floor((sr.min ?? lo) - 2) : 0
    hi = Math.max((sr.max ?? 0) * 1.15, def.kind === 'line' ? (def.range[1] - def.range[0]) / 10 : def.range[1] / 2, lo + 1)
  } else if (def.kind === 'signed') {
    const m = Math.max(5, Math.abs(sr.min ?? 0), Math.abs(sr.max ?? 0)) * 1.2
    lo = -m
    hi = m
  } else {
    if (sr.min != null) lo = Math.min(lo, sr.min)
    if (sr.max != null) hi = Math.max(hi, sr.max)
  }
  const chartW = width - 28
  const text = v == null ? '--' : def.key === 'runtime' ? fmtRuntime(v) : obdFmt(k, v)
  const zones = zonesFor(def.kind, def.key, th)
  const showArc = def.kind === 'percent' && width >= 200

  return (
    <View style={[s.card, { width, backgroundColor: th.card, borderColor: pinned ? th.from : th.border }]}>
      <View style={s.cardHead}>
        <Text style={[s.cardLabel, { color: th.sub }]} numberOfLines={1}>
          {tr(def.label).toUpperCase()}
        </Text>
        <Pressable hitSlop={10} onPress={onPin} accessibilityLabel={tr('Pe ecranul principal')}>
          <Ionicons name={pinned ? 'pin' : 'pin-outline'} size={18} color={pinned ? th.from : th.sub} />
        </Pressable>
      </View>
      <View style={[s.row, { alignItems: 'center', gap: 12, marginTop: 2 }]}>
        {showArc && <ArcGauge value={v} min={0} max={100} size={74} theme={th} text={v == null ? '--' : String(Math.round(v))} />}
        <View style={{ flex: 1 }}>
          <Text style={[s.big, { color: lvlColor }]} numberOfLines={1}>
            {text}
            {def.key !== 'runtime' && <Text style={[s.unit, { color: th.sub }]}> {def.unit}</Text>}
          </Text>
          {def.kind !== 'number' && (
            <Text style={[s.mm, { color: th.sub }]}>
              {`min ${sr.min != null ? obdFmt(k, sr.min) : '--'} · ${tr('medie')} ${sr.mean != null ? obdFmt(k, sr.mean) : '--'} · max ${sr.max != null ? obdFmt(k, sr.max) : '--'}`}
            </Text>
          )}
        </View>
      </View>
      {zones && <ZoneBar value={v} min={def.range[0]} max={def.range[1]} width={chartW} theme={th} zones={zones} />}
      {def.kind === 'signed' ? (
        <SignedBars values={sr.avg.filter((_, i) => i % 2 === 0)} min={lo} max={hi} width={chartW} height={64} theme={th} />
      ) : def.kind !== 'number' ? (
        <LineChart values={sr.avg} min={lo} max={hi} width={chartW} height={def.kind === 'tach' || def.kind === 'speed' ? 90 : 64} theme={th} color={level ? lvlColor : undefined} />
      ) : null}
    </View>
  )
})

function Chip({ text, on, onPress, th }: { text: string; on?: boolean; onPress: () => void; th: GTheme }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.chip, { borderColor: on ? th.from : th.tick, backgroundColor: on ? th.track : 'transparent' }, pressed && { opacity: 0.6 }]}
    >
      <Text style={[s.chipText, { color: on ? th.text : th.sub }]}>{text}</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#0d0f12' },
  head: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.header, paddingHorizontal: 16, paddingBottom: 10 },
  headSide: { width: 40, alignItems: 'center' },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, maxWidth: '100%' },
  statusText: { color: colors.muted, fontSize: 11 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  heroRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  cardLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, flex: 1 },
  big: { fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 13, fontWeight: '600' },
  mm: { fontSize: 11, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, lineHeight: 17 },
  label: { fontSize: 11, fontWeight: '700', marginTop: 6 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 12, fontWeight: '700' },
  issue: { borderLeftWidth: 3, paddingLeft: 10, gap: 2, marginVertical: 2 },
  issueTitle: { fontSize: 14, fontWeight: '700' },
  issueVerdict: { fontSize: 13, fontWeight: '800' },
  histRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 3 },
  histDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  histTitle: { fontSize: 13, fontWeight: '600' },
  hudItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 },
  hudItemText: { flex: 1, fontSize: 14, fontWeight: '600' },
})
