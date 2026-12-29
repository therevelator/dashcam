import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { t as tr, useLang } from '../../i18n'
import { debugLog } from '../../lib/debugLog'
import { boxOf, type LatLon } from '../../lib/map/geo'
import { useOfflineNav } from '../../lib/map/offline'
import { useSteadySource } from '../../lib/map/source'
import { blaze, foldText, metres, NEAR_M, type Place, type Plan, planM, planSecs, rankPlans, type Trail, trailFrom, trailLines } from '../../lib/nav/core'
import { findPlans, navSupported } from '../../lib/nav/engine'
import { navigating, startNav, stopNav } from '../../lib/nav/nav'
import { findPlaces, findTrails, type HouseAnswer, loadPlaces } from '../../lib/nav/places'
import { fmtAlt, fmtDist } from '../../lib/offroad'
import { updateSettings, useSettings } from '../../lib/settings'
import { errorText } from '../../lib/share'
import { OffroadMap } from '../offroad/OffroadMap'
import { Sheet } from '../offroad/Sheet'
import { NavDownload } from '../offroad/MapDownloads'
import { colors, TextButton, ToggleRow } from '../ui'
import { kindIcon, kindName } from './kinds'

type Icon = ComponentProps<typeof Ionicons>['name']
interface Target extends LatLon {
  name: string
  trail?: { lines: LatLon[][]; color: string }
}
/** pe harta de dinainte de plecare */
const CAR = '#12a5e8'
const FOOT = '#24a854'

/**
 * Unde mergem: caută un loc sau un trasee marcat, alege drumul, pornește. Înainte de plecare spune dacă se ajunge cu
 * mașina, pe jos, sau cu mașina până la un punct și apoi pe jos.
 */
export function NavSheet({ pos, heading, portrait, bottom, to: first = null, onClose }: { pos: LatLon | null; heading: number | null; portrait: boolean; bottom: number; /** ales deja, ex. cortul */ to?: (LatLon & { name: string }) | null; onClose: () => void }) {
  useLang()
  const file = useOfflineNav().file
  const s = useSettings()
  const [to, setTo] = useState<Target | null>(first)
  const on = navigating()
  // Înapoi: de la alegerea drumului la căutare, apoi închide
  const back = useRef(() => {})
  back.current = to ? () => setTo(null) : onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (back.current(), true))
    return () => sub.remove()
  }, [])
  return (
    <Sheet title={to ? to.name : tr('Navigație')} onClose={onClose} portrait={portrait} bottom={bottom}>
      {!navSupported() ? (
        <Text style={st.muted}>{tr('Versiunea asta a aplicației nu are motorul de rute.')}</Text>
      ) : !file ? (
        <>
          <Text style={st.text}>{tr('Navigația merge fără internet, dar are nevoie de fișierul cu drumurile, potecile și locurile din România.')}</Text>
          <NavDownload />
        </>
      ) : to ? (
        <Plans key={`${to.lat},${to.lon}`} to={to} pos={pos} heading={heading} onBack={() => setTo(null)} onStart={onClose} />
      ) : (
        <>
          {on && (
            <View style={st.card}>
              <Text style={st.title}>{tr('Mergi spre {0}', { 0: on.name })}</Text>
              <TextButton
                title={tr('Oprește navigația')}
                danger
                onPress={() => {
                  stopNav()
                  onClose()
                }}
              />
            </View>
          )}
          <Search pos={pos} onPick={setTo} />
          <ToggleRow label={tr('Indicații cu voce')} value={s.nav.voice} onChange={(voice) => updateSettings((x) => ({ ...x, nav: { ...x.nav, voice } }))} />
          <NavDownload />
        </>
      )}
    </Sheet>
  )
}

function Search({ pos, onPick }: { pos: LatLon | null; onPick: (t: Target) => void }) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'places' | 'trails'>('places')
  const [found, setFound] = useState<Place[]>([])
  const [answer, setAnswer] = useState<HouseAnswer | null>(null)
  const [routes, setRoutes] = useState<Trail[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  /** ce s-a căutat deja; până atunci nu spunem că nu e nimic */
  const [asked, setAsked] = useState('')
  // poziția se schimbă din mers; lista nu are voie să sară de sub deget
  const at = useRef(pos)
  at.current = pos
  useEffect(() => {
    setBusy(true)
    setError(null)
    // eroarea o spune căutarea de mai jos, care citește aceleași texte
    loadPlaces().then(() => setBusy(false), () => setBusy(false))
  }, [tries])
  useEffect(() => {
    let live = true
    const run = async () => {
      if (tab === 'places') {
        const r = await findPlaces(query, at.current)
        if (live) {
          setFound(r.list)
          setAnswer(r.house)
        }
      } else {
        const words = foldText(query).split(' ').filter(Boolean)
        const r = await findTrails(at.current, (t) => {
          const text = foldText(`${t.name} ${t.ends} ${t.area}`)
          return words.every((w) => text.includes(w))
        })
        if (live) setRoutes(r)
      }
      if (live) {
        setAsked(`${tab}:${query}`)
        setError(null)
      }
    }
    const id = setTimeout(() => {
      run().catch((e) => {
        debugLog('E', 'navigație', 'căutarea', e)
        if (live) setError(errorText(e))
      })
    }, 200)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [query, tab, busy])
  const done = !busy && !error && asked === `${tab}:${query}`
  const house = tab === 'places' && done ? answer : null

  return (
    <View style={{ gap: 8 }}>
      <View style={st.tabs}>
        {(['places', 'trails'] as const).map((x) => (
          <Pressable key={x} accessibilityRole="button" onPress={() => setTab(x)} style={[st.tab, tab === x && st.tabOn]}>
            <Text style={[st.tabText, tab === x && { color: colors.text }]}>{x === 'places' ? tr('Locuri') : tr('Trasee marcate')}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={st.input}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        placeholder={tab === 'places' ? tr('Caută: vf. Leaota, Bran, strada…') : tr('Caută un traseu sau vezi-le pe cele din apropiere')}
        placeholderTextColor={colors.muted}
      />
      {busy && <ActivityIndicator color={colors.text} />}
      {error && !busy && (
        <>
          <Text style={{ color: colors.red }}>{tr('Nu pot citi fișierul de navigație: {0}. Dacă se repetă, șterge-l și descarcă-l din nou.', { 0: error })}</Text>
          <TextButton title={tr('Încearcă din nou')} onPress={() => setTries(tries + 1)} />
        </>
      )}
      {house && house.how !== 'exact' && <Text style={st.muted}>{houseNote(house, found[0]?.name)}</Text>}
      {tab === 'places'
        ? found.map((p, i) => (
            <Row
              key={`${p.lat},${p.lon},${i}`}
              icon={kindIcon(p.kind)}
              title={p.name || kindName(p.kind)}
              text={[p.name && kindName(p.kind), p.ele != null && fmtAlt(p.ele), p.area].filter(Boolean).join(' · ')}
              right={pos ? fmtDist(metres(pos, p)) : undefined}
              onPress={() => onPick({ lat: p.lat, lon: p.lon, name: p.name || kindName(p.kind) })}
            />
          ))
        : routes.map((t, i) => (
            <Row
              key={`${t.lat},${t.lon},${i}`}
              mark={t.symbol}
              title={t.name || t.ends || tr('Traseu fără nume')}
              text={[fmtDist(t.km * 1000), t.area].filter(Boolean).join(' · ')}
              right={pos ? fmtDist(metres(pos, t)) : undefined}
              onPress={() => onPick(nearEnd(t, pos))}
            />
          ))}
      {done && tab === 'places' && query.length > 1 && !found.length && <Text style={st.muted}>{tr('Nu am găsit nimic cu numele ăsta în România. Încearcă doar numele străzii și orașul.')}</Text>}
      {done && tab === 'trails' && !routes.length && <Text style={st.muted}>{tr('Niciun traseu marcat cu numele ăsta pe hartă.')}</Text>}
    </View>
  )
}

function houseNote({ asked, how }: HouseAnswer, near: string): string {
  const no = asked.toUpperCase()
  if (how === 'near') return tr('Numărul {0} nu e pe hartă. Cel mai apropiat trecut pe ea: {1}.', { 0: no, 1: near })
  const street = tr('Te duc spre mijlocul străzii; dacă strada apare de mai multe ori, fiecare rând e altă bucată din ea.')
  return `${how === 'old' ? tr('Fișierul de navigație de pe telefon e mai vechi și nu are numere de case. Actualizează-l ca să le ai.') : tr('Numărul {0} nu e pe hartă.', { 0: no })} ${street}`
}

/** Un traseu marcat: te ducem la capătul lui mai apropiat. */
function nearEnd(t: Trail, pos: LatLon | null): Target {
  const ends = trailLines(t).flatMap((l) => [l[0], l[l.length - 1]])
  const p = pos ? ends.reduce((a, b) => (metres(pos, b) < metres(pos, a) ? b : a)) : ends[0]
  return { ...p, name: t.name || t.ends || tr('Traseu fără nume'), trail: { lines: trailLines(t), color: blaze(t.symbol)?.color ?? '#b0309a' } }
}

/** Semnul de pe copaci, dacă se poate citi din hartă. */
function Blaze({ symbol }: { symbol: string }) {
  const b = blaze(symbol)
  if (!b) return <Ionicons name="walk" size={24} color={colors.muted} />
  return (
    <Svg width={26} height={26} viewBox="0 0 26 26">
      <Rect x={1} y={1} width={24} height={24} rx={3} fill="#fff" />
      {b.shape === 'stripe' && <Rect x={9} y={1} width={8} height={24} fill={b.color} />}
      {b.shape === 'cross' && <Path d="M10,4H16V10H22V16H16V22H10V16H4V10H10Z" fill={b.color} />}
      {b.shape === 'triangle' && <Path d="M13,4L23,21H3Z" fill={b.color} />}
      {b.shape === 'dot' && <Circle cx={13} cy={13} r={8} fill={b.color} />}
    </Svg>
  )
}

function Row({ icon, mark, title, text, right, onPress }: { icon?: Icon; mark?: string; title: string; text: string; right?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [st.row, pressed && { opacity: 0.6 }]}>
      <View style={{ width: 28, alignItems: 'center' }}>{icon ? <Ionicons name={icon} size={22} color={colors.text} /> : <Blaze symbol={mark ?? ''} />}</View>
      <View style={{ flex: 1 }}>
        <Text style={st.title} numberOfLines={2}>
          {title}
        </Text>
        {!!text && <Text style={st.muted}>{text}</Text>}
      </View>
      {right && <Text style={st.muted}>{right}</Text>}
    </Pressable>
  )
}

export function fmtTime(secs: number): string {
  const min = Math.max(1, Math.round(secs / 60))
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

function Plans({ to, pos, heading, onBack, onStart }: { to: Target; pos: LatLon | null; heading: number | null; onBack: () => void; onStart: () => void }) {
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const offroad = useSettings().offroad.enabled
  const from = useRef(pos)
  from.current = pos
  const dir = useRef(heading)
  dir.current = heading
  const ready = !!pos
  const [pick, setPick] = useState(0)
  const plan = plans?.[pick]
  const follow = useMemo(() => (to.trail && pos ? trailFrom(to.trail.lines, pos) : null), [to, pos])
  const go = (p: Plan) => {
    startNav(to.name, p)
    onStart()
  }
  useEffect(() => {
    if (!ready) return
    let live = true
    setPlans(null)
    setPick(0)
    setError(null)
    findPlans(from.current!, to, offroad, null).then(
      (p) => live && setPlans(rankPlans(p)),
      (e) => live && setError(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [ready, to, offroad, tries])

  return (
    <View style={{ gap: 10 }}>
      <TextButton title={tr('Alt loc')} onPress={onBack} />
      <Preview to={to} plan={plan} />
      {follow && <TextButton title={tr('Urmează traseul marcat de aici: {0}', { 0: fmtDist(follow.m) })} onPress={() => go({ id: 'trail', kind: 'foot', legs: [follow], gap: 0 })} />}
      {to.trail && <Text style={st.muted}>{tr('Drumul de mai jos duce la capătul mai apropiat al traseului. Ajuns acolo, îl poți urma tot de aici.')}</Text>}
      {!ready ? (
        <Text style={st.muted}>{tr('Aștept semnalul GPS, ca să știu de unde pleci.')}</Text>
      ) : error ? (
        <>
          <Text style={{ color: colors.red }}>{tr('Ruta nu s-a putut calcula: {0}', { 0: error })}</Text>
          <TextButton title={tr('Încearcă din nou')} onPress={() => setTries(tries + 1)} />
        </>
      ) : !plans ? (
        <ActivityIndicator color={colors.text} size="large" />
      ) : !plans.length ? (
        <Text style={st.text}>{tr('Pe hartă nu există drum sau potecă de aici până acolo.')}</Text>
      ) : (
        plans.map((p, i) => (
          <PlanCard
            key={p.id}
            plan={p}
            best={i === 0}
            on={i === pick}
            onPress={() => setPick(i)}
            onGo={() => go(p)}
          />
        ))
      )}
      {!!plans?.length && <Text style={st.muted}>{tr('Drumurile vin de pe OpenStreetMap. O barieră, un drum rupt sau o interdicție pot lipsi de pe hartă: pe forestiere și prin arii protejate respectă semnele de la fața locului. Pe poteci nu se intră cu mașina.')}</Text>}
    </View>
  )
}

/** Drumul ales și traseul marcat, văzute întregi pe hartă. */
function Preview({ to, plan }: { to: Target; plan: Plan | undefined }) {
  const s = useSettings()
  const [broken, setBroken] = useState(false)
  const source = useSteadySource(to)
  const painted = useMemo(
    () => [...(to.trail?.lines.map((l) => ({ color: to.trail!.color, line: l })) ?? []), ...(plan?.legs.map((l) => ({ color: l.mode === 'auto' ? CAR : FOOT, line: l.pts })) ?? [])].map((x) => ({ ...x, line: x.line.map((p): [number, number] => [p.lon, p.lat]) })),
    [to, plan],
  )
  const box = useMemo(() => boxOf([to, ...(to.trail?.lines.flat() ?? []), ...(plan?.legs.flatMap((l) => l.pts) ?? [])]), [to, plan])
  const marks = useMemo(() => [{ id: 'to', lat: to.lat, lon: to.lon, color: '#e6007a' }], [to])
  if (!source || broken || (!plan && !to.trail)) return null
  return (
    <View style={st.map} pointerEvents="none">
      <OffroadMap compact key={`${plan?.id}`} source={source} theme={s.offroad.mapTheme === 'auto' ? 'day' : s.offroad.mapTheme} pos={null} heading={null} follow={false} headingUp={false} painted={painted} obstacles={marks} feet={s.speedUnit === 'mph'} start={box} pad={28} onError={() => setBroken(true)} />
      <Text style={st.credit}>{source.credit}</Text>
    </View>
  )
}

function PlanCard({ plan, best, on, onPress, onGo }: { plan: Plan; best: boolean; /** ales, arătat pe hartă */ on: boolean; onPress: () => void; onGo: () => void }) {
  const icons: Icon[] = plan.kind === 'car' ? ['car'] : plan.kind === 'foot' ? ['walk'] : ['car', 'walk']
  const title = plan.kind === 'car' ? tr('Cu mașina') : plan.kind === 'foot' ? tr('Pe jos') : tr('Cu mașina, apoi pe jos')
  const facts: string[] = []
  for (const l of plan.legs) {
    if (plan.legs.length > 1) facts.push(`${l.mode === 'auto' ? tr('Mașina') : tr('Pe jos')}: ${fmtDist(l.m)}, ${fmtTime(l.secs)}`)
    if (l.mode === 'auto') {
      if (l.track == null) facts.push(tr('Nu știu cât din drum e forestier'))
      else if (l.track > 50) facts.push(tr('{0} pe drum forestier sau de câmp; starea lui nu o știu', { 0: fmtDist(l.track) }))
    } else {
      if (l.path) facts.push(tr('{0} pe potecă', { 0: fmtDist(l.path) }))
      facts.push(l.sac == null ? tr('Dificultatea potecii nu e trecută pe hartă') : l.sac <= 1 ? tr('Potecă ușoară') : l.sac === 2 ? tr('Potecă de munte, cu porțiuni abrupte') : tr('Potecă grea: porțiuni expuse, cere experiență'))
    }
  }
  if (plan.gap > NEAR_M) facts.push(tr('Ultimii {0} nu au drum sau potecă pe hartă', { 0: fmtDist(plan.gap) }))
  return (
    <Pressable accessibilityRole="button" onPress={onPress} accessibilityState={{ selected: on }} style={({ pressed }) => [st.card, on && { borderColor: colors.green }, pressed && { opacity: 0.6 }]}>
      <View style={st.planTop}>
        {icons.map((x) => (
          <Ionicons key={x} name={x} size={24} color={best ? colors.green : colors.text} />
        ))}
        <Text style={[st.title, { flex: 1 }]}>{title}</Text>
        {best && <Text style={st.best}>{tr('Recomandat')}</Text>}
      </View>
      <Text style={st.big}>
        {fmtDist(planM(plan))} · {fmtTime(planSecs(plan))}
      </Text>
      {facts.map((x) => (
        <Text key={x} style={st.muted}>
          {x}
        </Text>
      ))}
      {on && (
        <Pressable accessibilityRole="button" onPress={onGo} style={({ pressed }) => [st.go, pressed && { opacity: 0.6 }]}>
          <Ionicons name="navigate" size={20} color="#fff" />
          <Text style={st.goText}>{tr('Pornește navigația')}</Text>
        </Pressable>
      )}
    </Pressable>
  )
}

const st = StyleSheet.create({
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  big: { color: colors.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.card },
  tabOn: { backgroundColor: colors.chip },
  tabText: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  input: { color: colors.text, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 12, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, padding: 12, gap: 4 },
  planTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  best: { color: colors.green, fontSize: 13, fontWeight: '800' },
  go: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, marginTop: 8, borderRadius: 10, backgroundColor: '#1f8a45' },
  goText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  map: { height: 220, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.card },
  credit: { position: 'absolute', right: 6, bottom: 3, color: '#333', fontSize: 10 },
})
