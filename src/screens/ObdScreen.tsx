import { memo, useMemo, useState } from 'react'
import { Alert, FlatList, Linking, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArcGauge, GAUGE_THEMES, type GTheme, LineChart, SignedBars, themeOf, ZoneBar, zonesFor } from '../components/obd/Gauges'
import { colors } from '../components/ui'
import { series } from '../lib/obd/history'
import { obdClearDtc, obdFmt, obdLevel, obdQuality, obdReadDtc, obdRestart, obdSource, obdUnit, obdValue, useObd, useObdScreen } from '../lib/obd/obd'
import { clearIssueHistory, useEngineIssues, useIssueHistory, verdict } from '../lib/obd/engineHealth'
import { issueTag, SEV_COLOR } from '../components/obd/EngineAlert'
import { defsOfPid, METRICS, metricLabel, OBD_GROUPS, type ObdKey, PID_BY_KEY, type PidDef } from '../lib/obd/pids'
import { type GaugeTheme, updateSettings, useSettings } from '../lib/settings'
import { locale, t as tr, useLang } from '../i18n'
import { BottomNav, type NavTarget } from '../components/NavFrame'
import { Ionicons, Text } from '../components/scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

/** peste atâtea valori bifate, fiecare se citește mai rar (adaptorul răspunde la ~100 ms pe cerere) */
const MANY = 10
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
  const { split, contentW: width } = useScreenLayout()
  const settings = useSettings()
  const o = settings.obd
  const st = useObd()
  const th = themeOf(o.gaugeTheme)
  const windowMs = (o.chartMin || 2) * 60_000
  const now = Date.now()
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))

  const avail = METRICS.filter((m) =>
    m.key === 'adapterVoltage' ? obdValue('adapterVoltage', 120_000) != null : st.polling.includes(m.pid) && (st.values[m.key] != null || defsOfPid(m.pid).length === 1),
  )
  const has = (k: ObdKey) => avail.some((m) => m.key === k)
  // lista cu bife: ce are mașina acum; neconectat, ce a declarat ultima dată (sau tot)
  const known = st.car?.pids ?? (o.cars.find((c) => c.id === o.activeCarId)?.pids ?? [])
  const candidates =
    st.status === 'ready'
      ? avail
      : known.length
        ? METRICS.filter((m) => m.key === 'adapterVoltage' || known.includes(m.pid))
        : METRICS
  const inner = width - insets.left - insets.right - 28
  const cols = inner >= 1000 ? 3 : inner >= 560 ? 2 : 1
  // pe tabletă: motorul și ceasurile în stânga, alegerea valorilor în dreapta
  const heroW = split ? (inner - 14) / 2 : inner
  const cardW = (inner - (cols - 1) * 12) / cols
  const diesel = st.car?.fuel === 'diesel'
  const hero = (['rpm', 'speed'] as ObdKey[]).filter(has)
  // cardurile, pe rânduri de câte `cols` (lista se randează doar cât se vede: pot fi 60+ valori)
  const byGroup = OBD_GROUPS.flatMap(([g]) => avail.filter((m) => m.group === g && !hero.includes(m.key)))
  const rows: PidDef[][] = []
  for (let i = 0; i < byGroup.length; i += cols) rows.push(byGroup.slice(i, i + cols))
  const heroSize = Math.min(240, (heroW - 12) / Math.max(1, hero.length), hero.length === 1 ? 260 : 999)

  const toggleHud = (k: ObdKey) => {
    const cur = o.hudKeys ?? []
    if (cur.includes(k)) set({ hudKeys: cur.filter((x) => x !== k) })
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
  // calitatea legăturii: timpul pe cerere, câte valori pe cerere, dacă valorile lente sunt rărite
  const linkText =
    st.status === 'ready' && st.latencyMs
      ? [
          tr('{ms} ms/cerere', { ms: st.latencyMs }),
          st.multiPid > 1 ? tr('până la {n} valori/cerere', { n: st.multiPid }) : tr('o valoare/cerere'),
          st.stretch > 1 ? tr('valorile lente de {n}× mai rar', { n: st.stretch }) : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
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
          {!!linkText && (
            <Text style={s.statusText} numberOfLines={1}>
              {linkText}
            </Text>
          )}
        </View>
        <Pressable hitSlop={14} onPressIn={() => onNav('settings')} style={s.headSide}>
          <Ionicons name="options-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.map((m) => m.key).join('|')}
        contentContainerStyle={{ padding: 14, paddingBottom: 30 }}
        initialNumToRender={4}
        windowSize={5}
        ListHeaderComponent={
          <>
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

            {o.enabled && st.status === 'ready' && st.gateway && (
              <View style={[s.card, { backgroundColor: th.card, borderColor: th.warn, marginBottom: 14 }]}>
                <Text style={[s.cardTitle, { color: th.text }]}>{tr('Mașina are gateway de securitate')}</Text>
                <Text style={[s.hint, { color: th.sub }]}>
                  {tr('Răspund doar {n} din {total} valori declarate. Aplicația le citește doar pe acelea și nu mai insistă pe restul (ar consuma bateria și ar trezi module). E normal la multe mașini noi și electrice.', {
                    n: st.polling.length,
                    total: st.supported.length,
                  })}
                </Text>
              </View>
            )}

            <View style={split ? { flexDirection: 'row', gap: 14 } : undefined}>
              <View style={split ? { flex: 1, minWidth: 0 } : undefined}>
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
                            text={v == null ? '—' : tach ? String(Math.round(v)) : String(Math.round(v))}
                            unit={tach ? 'RPM' : 'KM/H'}
                            redFrom={tach ? (diesel ? 4500 : 6500) : undefined}
                            ticks={tach ? max / 1000 : max / 20}
                            tickLabel={(x) => (tach ? String(Math.round(x / 1000)) : String(Math.round(x)))}
                            label={metricLabel(def).toUpperCase()}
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
              </View>
              <View style={split ? { flex: 1, minWidth: 0, marginTop: -12 } : undefined}>
                <OverlayPicker
                  th={th}
                  candidates={candidates}
                  connected={st.status === 'ready'}
                  onToggle={toggleHud}
                  onMove={move}
                  onSet={(hudKeys) => set({ hudKeys, showInHud: hudKeys.length ? true : o.showInHud })}
                />
              </View>
            </View>
            <View style={{ height: 12 }} />
          </>
        }
        renderItem={({ item }) => (
          <View style={[s.grid, { gap: 12, marginBottom: 12 }]}>
            {item.map((m) => (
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
        )}
        ListFooterComponent={
          <>
            {o.enabled && st.status === 'ready' && avail.length === 0 && (
              <Text style={[s.hint, { color: colors.muted, marginTop: 12 }]}>{tr('Mașina nu a declarat încă nicio valoare citibilă.')}</Text>
            )}
            {Object.keys(st.raw).length > 0 && (
              <View style={[s.card, { backgroundColor: th.card, borderColor: th.border }]}>
                <Text style={[s.cardTitle, { color: th.text }]}>{tr('Alte date declarate de mașină')}</Text>
                <Text style={[s.hint, { color: th.sub }]}>
                  {tr('PID-uri fără formulă standard (specifice producătorului sau rare): octeții bruți, ca să vezi că vin.')}
                </Text>
                {Object.entries(st.raw)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([pid, hex]) => (
                    <Text key={pid} style={[s.mm, { color: th.text }]}>{`PID ${pid}: ${hex}`}</Text>
                  ))}
              </View>
            )}
          </>
        }
      />
      <BottomNav at="obd" onNav={onNav} bottom={insets.bottom} />
    </View>
  )
}

/**
 * Ce apare în overlay (pe ecranul camerei și pe clipurile / pozele exportate): lista tuturor
 * valorilor mașinii, pe grupuri, cu bifă. Cele bifate, în ordinea de sus, cu săgeți de mutat.
 * Nicio limită de număr: widgeturile se așază pe coloane, iar pe video rândurile se rup singure.
 */
function OverlayPicker({
  th,
  candidates,
  connected,
  onToggle,
  onMove,
  onSet,
}: {
  th: GTheme
  candidates: PidDef[]
  connected: boolean
  onToggle: (k: ObdKey) => void
  onMove: (k: ObdKey, d: -1 | 1) => void
  onSet: (keys: ObdKey[]) => void
}) {
  useLang()
  const o = useSettings().obd
  const sel = o.hudKeys ?? []
  const { split } = useScreenLayout()
  // pe tabletă lista pornește strânsă, ca graficele să se vadă fără derulare
  const [open, setOpen] = useState(!split)
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))
  const groups = useMemo(
    () => OBD_GROUPS.map(([g, name]) => [name, candidates.filter((m) => m.group === g)] as const).filter(([, l]) => l.length),
    [candidates],
  )

  return (
    <View style={[s.card, { backgroundColor: th.card, borderColor: th.border, marginTop: 12 }]}>
      <Text style={[s.cardTitle, { color: th.text }]}>
        {tr('În overlay')} <Text style={{ color: th.sub, fontWeight: '500' }}>{tr('{n} bifate', { n: sel.length })}</Text>
      </Text>
      <Text style={[s.hint, { color: th.sub }]}>
        {tr('Bifează ce vrei să vezi peste imaginea camerei și pe clipurile și pozele exportate. Valorile bifate se citesc continuu în timpul condusului; cu cât sunt mai multe, cu atât fiecare se actualizează mai rar.')}
      </Text>
      {sel.length > MANY && <Text style={[s.hint, { color: th.warn }]}>{tr('Ai bifat {n} valori: fiecare se actualizează cam o dată la {s} s.', { n: sel.length, s: Math.max(1, Math.round(sel.length * 0.12)) })}</Text>}

      {sel.map((k, i) => {
        const def = PID_BY_KEY[k]
        return (
          <View key={k} style={s.hudItem}>
            <Pressable hitSlop={8} onPress={() => onToggle(k)}>
              <Ionicons name="checkbox" size={22} color={th.from} />
            </Pressable>
            <Text style={[s.hudItemText, { color: th.text }]} numberOfLines={1}>
              {i + 1}. {def ? metricLabel(def) : k}
            </Text>
            <Pressable hitSlop={8} onPress={() => onMove(k, -1)} disabled={i === 0}>
              <Ionicons name="chevron-up" size={20} color={i === 0 ? th.tick : th.text} />
            </Pressable>
            <Pressable hitSlop={8} onPress={() => onMove(k, 1)} disabled={i === sel.length - 1}>
              <Ionicons name="chevron-down" size={20} color={i === sel.length - 1 ? th.tick : th.text} />
            </Pressable>
          </View>
        )
      })}

      <View style={[s.row, { marginTop: 4 }]}>
        <Chip text={open ? tr('Ascunde lista') : tr('Toți parametrii ({n})', { n: candidates.length })} on={open} onPress={() => setOpen(!open)} th={th} />
        {sel.length > 0 && <Chip text={tr('Debifează tot')} onPress={() => onSet([])} th={th} />}
      </View>
      {open && !connected && candidates.length > 0 && (
        <Text style={[s.hint, { color: th.sub }]}>{tr('Mașina nu e conectată acum: lista arată ce a declarat ultima dată (sau toate valorile standard).')}</Text>
      )}
      {open &&
        groups.map(([name, list]) => (
          <View key={name}>
            <Text style={[s.label, { color: th.sub }]}>{tr(name)}</Text>
            {list.map((m) => {
              const on = sel.includes(m.key)
              const v = obdValue(m.key, 30_000)
              const unit = obdUnit(m.key)
              return (
                <Pressable key={m.key} onPress={() => onToggle(m.key)} style={({ pressed }) => [s.pickRow, pressed && { opacity: 0.6 }]}>
                  <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? th.from : th.sub} />
                  <Text style={[s.hudItemText, { color: th.text }]} numberOfLines={1}>
                    {metricLabel(m)}
                  </Text>
                  <Text style={[s.mm, { color: th.sub }]} numberOfLines={1}>
                    {v == null ? '' : `${obdFmt(m.key, v)}${unit ? ` ${unit}` : ''}`}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ))}

      <Text style={[s.label, { color: th.sub }]}>{tr('Aspect pe ecran')}</Text>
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
  const stale = v != null && obdQuality(k) === 'stale'
  const src = obdSource(k)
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
  const text = v == null ? '—' : def.key === 'runtime' ? fmtRuntime(v) : obdFmt(k, v)
  const zones = zonesFor(def.kind, def.key, th)
  const showArc = def.kind === 'percent' && width >= 200

  return (
    <View style={[s.card, { width, backgroundColor: th.card, borderColor: pinned ? th.from : th.border }]}>
      <View style={s.cardHead}>
        <Text style={[s.cardLabel, { color: th.sub }]} numberOfLines={1}>
          {metricLabel(def).toUpperCase()}
        </Text>
        {/* de unde vine valoarea și dacă e veche: „ADAPTOR” = măsurată de adaptor, nu de la mașină */}
        {(src !== 'ecu' || stale) && (
          <Text style={[s.tag, { color: stale ? th.warn : th.sub, borderColor: stale ? th.warn : th.border }]}>
            {stale ? tr('VECHE') : tr('ADAPTOR')}
          </Text>
        )}
        <Pressable hitSlop={10} onPress={onPin} accessibilityLabel={tr('În overlay')}>
          <Ionicons name={pinned ? 'pin' : 'pin-outline'} size={18} color={pinned ? th.from : th.sub} />
        </Pressable>
      </View>
      <View style={[s.row, { alignItems: 'center', gap: 12, marginTop: 2 }]}>
        {showArc && <ArcGauge value={v} min={0} max={100} size={74} theme={th} text={v == null ? '—' : String(Math.round(v))} />}
        <View style={{ flex: 1 }}>
          <Text style={[s.big, { color: lvlColor }, stale && { opacity: 0.45 }]} numberOfLines={1}>
            {text}
            {def.key !== 'runtime' && <Text style={[s.unit, { color: th.sub }]}> {obdUnit(k)}</Text>}
          </Text>
          {def.kind !== 'number' && (
            <Text style={[s.mm, { color: th.sub }]}>
              {`min ${sr.min != null ? obdFmt(k, sr.min) : '—'} · ${tr('medie')} ${sr.mean != null ? obdFmt(k, sr.mean) : '—'} · max ${sr.max != null ? obdFmt(k, sr.max) : '—'}`}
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
  tag: { fontSize: 9, fontWeight: '700', borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, marginRight: 6 },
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
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  hudItemText: { flex: 1, fontSize: 14, fontWeight: '600' },
})
