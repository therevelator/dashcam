import { driveAvailable, uploadToDrive } from '../lib/drive'
import { Ionicons } from '@expo/vector-icons'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { type ComponentProps, useMemo, useState } from 'react'
import { Alert, FlatList, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { notify } from '../lib/events'
import {
  deleteJournal,
  type Journal,
  journalDuration,
  type JournalEvent,
  type JournalIndexItem,
  type JournalKind,
  journalPlates,
  listJournals,
  readJournal,
} from '../lib/journal'
import { NOT_MEASURED, SCORE_RULES, scoreColor, scoreJournal, scoreWord, type DriverScore } from '../lib/score'
import { getSettings, useSettings } from '../lib/settings'
import { toUri } from '../lib/storage-paths'
import type { ClipTrack } from '../lib/track'
import { formatDuration, tripScore } from '../lib/trip'
import { RouteMap } from './RouteMap'
import { colors } from './ui'

type IconName = ComponentProps<typeof Ionicons>['name']

/** Ora cu secunde, la fiecare eveniment. */
export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateLong = (ms: number) =>
  new Date(ms).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const dateShort = (ms: number) => new Date(ms).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })
export const gmaps = (lat: number, lon: number) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`

const KIND_ICON: Record<JournalKind, IconName> = {
  start: 'play-circle-outline',
  stop: 'stop-circle-outline',
  save: 'bookmark-outline',
  impact: 'warning-outline',
  brake: 'hand-left-outline',
  accel: 'rocket-outline',
  turn: 'return-up-forward-outline',
  pothole: 'trail-sign-outline',
  accident: 'medkit-outline',
  overLimit: 'speedometer-outline',
  sign: 'alert-circle-outline',
  thermal: 'thermometer-outline',
  power: 'flash-outline',
  mode: 'swap-horizontal-outline',
  halt: 'pause-circle-outline',
  clip: 'film-outline',
  info: 'information-circle-outline',
}
const SEV_COLOR = [colors.muted, '#f9a825', colors.accent]

// ---- lista de jurnale (tab „Jurnal”) ----

export function JournalList({ onPlay }: { onPlay: (uri: string) => void }) {
  const insets = useSafeAreaInsets()
  const [rev, setRev] = useState(0)
  const items = useMemo(() => listJournals(), [rev])
  const [open, setOpen] = useState<{ id: string; focus?: number } | null>(null)
  const settings = useSettings()
  const mph = settings.speedUnit === 'mph'

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(j) => j.id}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {settings.journal.enabled
              ? 'Niciun drum în jurnal încă. Jurnalul se scrie singur cât înregistrezi la condus (drumurile sub un minut nu intră).'
              : 'Jurnalul e oprit din Setări → Jurnal de călătorie.'}
          </Text>
        }
        renderItem={({ item }) => <JournalRow item={item} mph={mph} onPress={() => setOpen({ id: item.id })} />}
      />
      <Modal visible={!!open} animationType="slide" onRequestClose={() => setOpen(null)}>
        {open && (
          <JournalDetail
            id={open.id}
            focus={open.focus}
            onPlay={onPlay}
            onClose={() => setOpen(null)}
            onDeleted={() => {
              setOpen(null)
              setRev((r) => r + 1)
            }}
          />
        )}
      </Modal>
    </>
  )
}

function JournalRow({ item, mph, onPress }: { item: JournalIndexItem; mph: boolean; onPress: () => void }) {
  const km = mph ? item.distance / 1609.34 : item.distance / 1000
  return (
    <Pressable style={styles.card} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>
          {dateLong(item.start)}
        </Text>
        <Text style={styles.cardHint}>
          {clock(item.start)} – {clock(item.end)} · {formatDuration(item.end - item.start)} · {km.toFixed(1)}{' '}
          {mph ? 'mi' : 'km'} · {item.events} evenimente
        </Text>
      </View>
      {item.score != null && <ScorePill score={item.score} />}
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </Pressable>
  )
}

function ScorePill({ score, big }: { score: number; big?: boolean }) {
  return (
    <View style={[styles.pill, big && styles.pillBig, { backgroundColor: scoreColor(score) }]}>
      <Text style={[styles.pillText, big && styles.pillTextBig]}>{score}</Text>
    </View>
  )
}

// ---- un drum ----

export function JournalDetail({
  id,
  focus,
  onClose,
  onPlay,
  onDeleted,
}: {
  id: string
  /** momentul venit din Scor șofer: evenimentele din jurul lui sunt evidențiate și listate sus */
  focus?: number
  onClose: () => void
  onPlay?: (uri: string) => void
  onDeleted?: () => void
}) {
  const insets = useSafeAreaInsets()
  const settings = useSettings()
  const j = useMemo(() => readJournal(id), [id])
  const score = useMemo(() => (j ? scoreJournal(j) : null), [j])
  const plates = useMemo(() => (j ? journalPlates(j) : []), [j])
  const [map, setMap] = useState(false)
  const [showScore, setShowScore] = useState(false)
  const mph = settings.speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`

  if (!j)
    return (
      <View style={[styles.fill, { paddingTop: insets.top + 8 }]}>
        <Head title="Jurnal" onClose={onClose} />
        <Text style={styles.empty}>Jurnalul nu mai există.</Text>
      </View>
    )

  const s = j.summary
  const near = (e: JournalEvent) => focus != null && Math.abs(e.t - focus) <= 3000
  const focused = j.events.filter(near)
  const temps = j.temps?.filter((x) => x[1] != null) ?? []
  const tMin = temps.length ? Math.min(...temps.map((x) => x[1] as number)) : null
  const tMax = temps.length ? Math.max(...temps.map((x) => x[1] as number)) : null
  const batt = j.temps?.filter((x) => x[3] != null) ?? []
  const track: ClipTrack | null =
    j.route && j.route.length >= 2 ? { v: 1, start: j.start, end: j.end, samples: j.route } : null

  const del = () =>
    Alert.alert('Ștergi jurnalul drumului?', 'Clipurile nu se șterg.', [
      { text: 'Nu', style: 'cancel' },
      {
        text: 'Șterge',
        style: 'destructive',
        onPress: () => {
          deleteJournal(j.id)
          onDeleted?.()
        },
      },
    ])

  return (
    <View style={[styles.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Head title="Jurnal de călătorie" onClose={onClose} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.h1}>{dateLong(j.start)}</Text>
        <Text style={styles.sub}>
          {clock(j.start)} – {clock(j.end)}
          {j.mode ? ` · mod ${j.mode}` : ''}
        </Text>

        {focused.length > 0 && (
          <>
            <Text style={styles.section}>Momentul marcat</Text>
            {focused.map((e, i) => (
              <EventRow key={`f${i}`} e={e} hl />
            ))}
          </>
        )}

        <View style={styles.grid}>
          {s && (
            <>
              <Stat label="Distanță" value={mph ? `${(s.distance / 1609.34).toFixed(1)} mi` : `${(s.distance / 1000).toFixed(1)} km`} />
              <Stat label="Durată" value={formatDuration(s.end - s.start)} />
              <Stat label="În mișcare" value={formatDuration(s.movingMs)} />
              <Stat label="Viteză medie" value={spd(s.avgSpeed)} />
              <Stat label="Viteză maximă" value={spd(s.maxSpeed)} />
              <Stat label="Impacturi / frânări" value={`${s.impacts} / ${s.brakes}`} />
              <Stat label="Accelerări / viraje" value={`${s.accels ?? 0} / ${s.turns ?? 0}`} />
              <Stat
                label="Peste limită"
                value={s.overLimitMs ? `${journalDuration(s.overLimitMs)}, max +${Math.round(s.maxOverKmh ?? 0)}` : '—'}
              />
              <Stat label="Urcare / coborâre" value={`${Math.round(s.climb ?? 0)} / ${Math.round(s.descent ?? 0)} m`} />
            </>
          )}
          <Stat label="Forță g maximă" value={`${j.gMax.toFixed(2)} g`} />
          <Stat label="Opriri" value={`${j.halts.length}`} />
          <Stat label="Semne văzute" value={`${j.signs.length}`} />
          {tMax != null && <Stat label="Temperatură" value={`${tMin!.toFixed(0)}–${tMax.toFixed(0)} °C`} />}
          {batt.length > 0 && <Stat label="Baterie" value={`${batt[0][3]}% → ${batt[batt.length - 1][3]}%`} />}
          {j.longestStintMs > 0 && <Stat label="Cel mai lung fără pauză" value={formatDuration(j.longestStintMs)} />}
          {j.nightMs > 0 && <Stat label="Condus noaptea" value={formatDuration(j.nightMs)} />}
        </View>

        <View style={styles.actions}>
          {score && (
            <Pressable style={styles.btn} onPress={() => setShowScore((x) => !x)}>
              <Text style={styles.btnText}>
                Scor șofer {score.total}/100 {showScore ? '▲' : '▼'}
              </Text>
            </Pressable>
          )}
          {track && (
            <Pressable style={styles.btn} onPress={() => setMap(true)}>
              <Text style={styles.btnText}>Traseul pe hartă</Text>
            </Pressable>
          )}
          <Pressable style={styles.btn} onPress={() => void exportJournal(j, 'txt')}>
            <Text style={styles.btnText}>Trimite ca text</Text>
          </Pressable>
          {track && (
            <Pressable style={styles.btn} onPress={() => void exportJournal(j, 'gpx')}>
              <Text style={styles.btnText}>GPX</Text>
            </Pressable>
          )}
          <Pressable style={styles.btn} onPress={() => void exportJournal(j, 'json')}>
            <Text style={styles.btnText}>JSON</Text>
          </Pressable>
          {driveAvailable() && (
            <Pressable style={styles.btn} onPress={() => void exportJournalDrive(j, !!track)}>
              <Text style={styles.btnText}>Urcă în Drive</Text>
            </Pressable>
          )}
        </View>
        {showScore && score && <ScoreBreakdown score={score} />}

        <Text style={styles.section}>Cronologie</Text>
        {j.events.map((e, i) => (
          <EventRow key={i} e={e} hl={near(e)} />
        ))}

        {j.halts.length > 0 && (
          <>
            <Text style={styles.section}>Opriri</Text>
            {j.halts.map((h, i) => (
              <View key={i} style={styles.evRow}>
                <Ionicons name="pause-circle-outline" size={16} color={colors.muted} style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.evText}>
                    <Text style={styles.time}>
                      {clock(h.start)} – {clock(h.end)}
                    </Text>
                    {'  '}
                    {journalDuration(h.end - h.start)}
                  </Text>
                  <MapsLink lat={h.lat} lon={h.lon} />
                </View>
              </View>
            ))}
          </>
        )}

        {j.signChecks.length > 0 && (
          <>
            <Text style={styles.section}>Stop și Cedează</Text>
            {j.signChecks.map((c, i) => (
              <Text key={i} style={styles.row}>
                <Text style={styles.time}>{clock(c.t)}</Text>  {c.sign}: minim {c.minKmh} km/h{' '}
                <Text style={{ color: c.ok ? colors.ok : colors.accent }}>{c.ok ? '✓ respectat' : '✗ nerespectat'}</Text>
              </Text>
            ))}
          </>
        )}

        {settings.plates.save && settings.journal.plates && (
          <>
            <Text style={styles.section}>Numere de înmatriculare</Text>
            {plates.length ? (
              plates.map((p, i) => (
                <Text key={i} style={styles.row}>
                  <Text style={styles.time}>{clock(p.t)}</Text>  <Text style={styles.plate}>{p.plate}</Text>
                </Text>
              ))
            ) : (
              <Text style={styles.muted}>Niciun număr găsit în clipurile drumului (se caută din detaliile clipului).</Text>
            )}
          </>
        )}

        {temps.length > 0 && (
          <>
            <Text style={styles.section}>Temperatură și baterie</Text>
            {(j.temps ?? [])
              .filter((_, i, a) => i % 5 === 0 || i === a.length - 1)
              .map((x, i) => (
                <Text key={i} style={styles.row}>
                  <Text style={styles.time}>{clock(x[0])}</Text>  {x[1] != null ? `${x[1].toFixed(1)} °C` : '—'}
                  {x[3] != null ? ` · baterie ${x[3]}%` : ''}
                  {x[4] ? ' · la încărcat' : ' · pe baterie'}
                </Text>
              ))}
          </>
        )}

        {j.clips.length > 0 && (
          <>
            <Text style={styles.section}>Clipuri păstrate</Text>
            {j.clips.map((c, i) => {
              const uri = toUri(c.path)
              const exists = (() => {
                try {
                  return new File(uri).exists
                } catch {
                  return false
                }
              })()
              return (
                <Pressable key={i} style={styles.evRow} disabled={!exists || !onPlay} onPress={() => onPlay?.(uri)}>
                  <Ionicons name="film-outline" size={16} color={exists ? colors.text : colors.muted} style={{ marginTop: 2 }} />
                  <Text style={[styles.evText, !exists && { color: colors.muted }]}>
                    <Text style={styles.time}>{clock(c.t)}</Text>  {c.label} · {c.reason}
                    {exists ? '' : ' (șters)'}
                  </Text>
                </Pressable>
              )
            })}
          </>
        )}

        <Pressable style={[styles.btn, { marginTop: 24, alignSelf: 'flex-start' }]} onPress={del}>
          <Text style={[styles.btnText, { color: colors.accent }]}>Șterge jurnalul</Text>
        </Pressable>
      </ScrollView>
      <Modal visible={map} animationType="slide" onRequestClose={() => setMap(false)}>
        {map && track && <RouteMap track={track} onClose={() => setMap(false)} />}
      </Modal>
    </View>
  )
}

function EventRow({ e, hl }: { e: JournalEvent; hl?: boolean }) {
  return (
    <View style={[styles.evRow, hl && styles.hl]}>
      <Ionicons name={KIND_ICON[e.kind] ?? 'ellipse-outline'} size={16} color={SEV_COLOR[e.sev ?? 0]} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={styles.evText}>
          <Text style={styles.time}>{clock(e.t)}</Text>  {e.text}
        </Text>
        {e.lat != null && e.lon != null && (e.kind === 'halt' || e.kind === 'stop' || e.kind === 'start' || (e.sev ?? 0) > 0) && (
          <MapsLink lat={e.lat} lon={e.lon} />
        )}
      </View>
    </View>
  )
}

function MapsLink({ lat, lon }: { lat: number; lon: number }) {
  const url = gmaps(lat, lon)
  return (
    <Text style={styles.link} onPress={() => void Linking.openURL(url)}>
      {url}
    </Text>
  )
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Pressable hitSlop={10} onPress={onClose}>
        <Ionicons name="chevron-back" size={26} color={colors.text} />
      </Pressable>
      <Text style={styles.title}>{title}</Text>
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

// ---- scorul pe componente ----

function ScoreBreakdown({ score, onMoment }: { score: DriverScore; onMoment?: (t: number) => void }) {
  return (
    <View style={{ marginTop: 12 }}>
      {score.components.map((c) => (
        <View key={c.key} style={styles.comp}>
          <View style={styles.compHead}>
            <Text style={styles.compLabel}>
              {c.label} <Text style={styles.muted}>· pondere {c.weight}%</Text>
            </Text>
            <Text style={[styles.compScore, { color: c.score == null ? colors.muted : scoreColor(c.score) }]}>
              {c.score == null ? 'nemăsurat' : c.score}
            </Text>
          </View>
          {c.score != null && (
            <View style={styles.barBg}>
              <View style={[styles.barFg, { width: `${c.score}%`, backgroundColor: scoreColor(c.score) }]} />
            </View>
          )}
          {c.why.map((w, i) => (
            <Text key={i} style={styles.why}>
              • {w}
            </Text>
          ))}
          {c.moments.length > 0 && (
            <View style={styles.chips}>
              {c.moments.slice(0, 12).map((t) => (
                <Pressable key={t} style={styles.chip} disabled={!onMoment} onPress={() => onMoment?.(t)}>
                  <Text style={styles.chipText}>{clock(t)}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ))}
    </View>
  )
}

// ---- tab „Scor șofer” ----

interface Scored {
  item: JournalIndexItem
  score: DriverScore
}

export function DriverScoreView({ onPlay }: { onPlay: (uri: string) => void }) {
  const insets = useSafeAreaInsets()
  const [rev, setRev] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [journal, setJournal] = useState<{ id: string; focus?: number } | null>(null)
  const [rules, setRules] = useState(false)
  // citim jurnalele din ultimele 90 de zile (scorul pe componente nu e în index)
  const scored = useMemo<Scored[]>(() => {
    const limit = Date.now() - 90 * 86_400_000
    return listJournals()
      .filter((j) => j.start >= limit)
      .map((item) => {
        const j = readJournal(item.id)
        return j ? { item, score: scoreJournal(j) } : null
      })
      .filter((x): x is Scored => !!x)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev])

  // media pe perioadă, ponderată cu distanța (un drum lung contează mai mult decât unul de 2 km)
  const avg = (days: number) => {
    const from = Date.now() - days * 86_400_000
    const xs = scored.filter((s) => s.item.start >= from)
    const w = xs.reduce((a, s) => a + Math.max(1, s.item.distance), 0)
    return xs.length ? Math.round(xs.reduce((a, s) => a + s.score.total * Math.max(1, s.item.distance), 0) / w) : null
  }
  const week = avg(7)
  const month = avg(30)
  const prevWeek = (() => {
    const xs = scored.filter((s) => s.item.start < Date.now() - 7 * 86_400_000 && s.item.start >= Date.now() - 14 * 86_400_000)
    return xs.length ? Math.round(xs.reduce((a, s) => a + s.score.total, 0) / xs.length) : null
  })()
  const comps = SCORE_RULES.map((r) => {
    const xs = scored
      .filter((s) => s.item.start >= Date.now() - 30 * 86_400_000)
      .map((s) => s.score.components.find((c) => c.key === r.key)?.score)
      .filter((x): x is number => x != null)
    return { ...r, avg: xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null }
  })
  const last = [...scored].slice(0, 20).reverse()
  const openScored = scored.find((s) => s.item.id === open)

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
        {!scored.length ? (
          <Text style={styles.empty}>
            Scorul se calculează din Jurnalul de călătorie. După primul drum (cu înregistrarea pornită la condus) apare aici.
          </Text>
        ) : (
          <>
            <View style={styles.scoreTop}>
              <ScorePill score={week ?? month ?? scored[0].score.total} big />
              <View style={{ flex: 1 }}>
                <Text style={styles.h1}>{scoreWord(week ?? month ?? scored[0].score.total)}</Text>
                <Text style={styles.sub}>
                  Ultimele 7 zile: {week ?? '—'} · 30 de zile: {month ?? '—'}
                  {week != null && prevWeek != null
                    ? ` · față de săptămâna trecută ${week - prevWeek >= 0 ? '+' : ''}${week - prevWeek}`
                    : ''}
                </Text>
              </View>
            </View>

            <Text style={styles.section}>Tendință (ultimele {last.length} drumuri)</Text>
            <View style={styles.chart}>
              {last.map((s) => (
                <Pressable key={s.item.id} style={styles.chartCol} onPress={() => setOpen(s.item.id)}>
                  <View style={[styles.chartBar, { height: `${Math.max(4, s.score.total)}%`, backgroundColor: scoreColor(s.score.total) }]} />
                </Pressable>
              ))}
            </View>
            <View style={styles.chartAxis}>
              <Text style={styles.muted}>{last.length ? dateShort(last[0].item.start) : ''}</Text>
              <Text style={styles.muted}>{last.length ? dateShort(last[last.length - 1].item.start) : ''}</Text>
            </View>

            <Text style={styles.section}>Pe componente (30 de zile)</Text>
            {comps.map((c) => (
              <View key={c.key} style={styles.comp}>
                <View style={styles.compHead}>
                  <Text style={styles.compLabel}>
                    {c.label} <Text style={styles.muted}>· {c.weight}%</Text>
                  </Text>
                  <Text style={[styles.compScore, { color: c.avg == null ? colors.muted : scoreColor(c.avg) }]}>
                    {c.avg ?? 'nemăsurat'}
                  </Text>
                </View>
                {c.avg != null && (
                  <View style={styles.barBg}>
                    <View style={[styles.barFg, { width: `${c.avg}%`, backgroundColor: scoreColor(c.avg) }]} />
                  </View>
                )}
              </View>
            ))}

            <Text style={styles.section}>Drumuri</Text>
            {scored.map((s) => {
              const worst = s.score.components
                .filter((c) => c.score != null && (c.score as number) < 100)
                .sort((a, b) => (a.score as number) - (b.score as number))[0]
              return (
                <Pressable key={s.item.id} style={styles.card} onPress={() => setOpen(s.item.id)}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>
                      {dateShort(s.item.start)} · {clock(s.item.start)} · {(s.item.distance / 1000).toFixed(1)} km
                    </Text>
                    <Text style={styles.cardHint}>{worst ? `A scăzut la: ${worst.label.toLowerCase()} (${worst.score})` : 'Fără scăderi'}</Text>
                  </View>
                  <ScorePill score={s.score.total} />
                </Pressable>
              )
            })}
          </>
        )}

        <Pressable onPress={() => setRules((x) => !x)}>
          <Text style={styles.section}>Cum se calculează {rules ? '▲' : '▼'}</Text>
        </Pressable>
        {rules && (
          <>
            <Text style={styles.why}>
              Fiecare componentă pornește de la 100 și scade după regula ei. Scorul drumului e media ponderată a
              componentelor măsurate; o componentă nemăsurată (de ex. fără semne recunoscute) nu intră în medie.
              Media pe perioadă e ponderată cu distanța. Pragurile vin din aceleași detecții ca rezumatul de
              călătorie (GPS 1/s, accelerometru).
            </Text>
            {SCORE_RULES.map((r) => (
              <Text key={r.key} style={styles.why}>
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {r.label} ({r.weight}%):
                </Text>{' '}
                {r.rule}
              </Text>
            ))}
            <Text style={[styles.why, { marginTop: 8 }]}>
              <Text style={{ fontWeight: '700', color: colors.text }}>Ce nu se poate măsura cu telefonul:</Text>{' '}
              {NOT_MEASURED.join('; ')}
              .
            </Text>
          </>
        )}
      </ScrollView>

      <Modal visible={!!openScored} animationType="slide" onRequestClose={() => setOpen(null)}>
        {openScored && (
          <TripScore
            s={openScored}
            onClose={() => setOpen(null)}
            onJournal={(focus) => setJournal({ id: openScored.item.id, focus })}
          />
        )}
        <Modal visible={!!journal} animationType="slide" onRequestClose={() => setJournal(null)}>
          {journal && (
            <JournalDetail
              id={journal.id}
              focus={journal.focus}
              onPlay={onPlay}
              onClose={() => setJournal(null)}
              onDeleted={() => {
                setJournal(null)
                setOpen(null)
                setRev((r) => r + 1)
              }}
            />
          )}
        </Modal>
      </Modal>
    </>
  )
}

function TripScore({ s, onClose, onJournal }: { s: Scored; onClose: () => void; onJournal: (focus?: number) => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Head title="Scor șofer" onClose={onClose} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
        <View style={styles.scoreTop}>
          <ScorePill score={s.score.total} big />
          <View style={{ flex: 1 }}>
            <Text style={styles.h1}>{scoreWord(s.score.total)}</Text>
            <Text style={styles.sub}>
              {dateLong(s.item.start)}, {clock(s.item.start)} – {clock(s.item.end)}
            </Text>
          </View>
        </View>
        <Pressable style={[styles.btn, { alignSelf: 'flex-start', marginTop: 12 }]} onPress={() => onJournal()}>
          <Text style={styles.btnText}>Deschide jurnalul drumului</Text>
        </Pressable>
        <Text style={[styles.muted, { marginTop: 12 }]}>Apasă pe o oră ca să vezi momentul în jurnal.</Text>
        <ScoreBreakdown score={s.score} onMoment={(t) => onJournal(t)} />
      </ScrollView>
    </View>
  )
}

// ---- export: text / GPX / JSON ----

export function journalText(j: Journal, mph: boolean): string {
  const s = j.summary
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const out: string[] = []
  out.push(`JURNAL DE CĂLĂTORIE · ${dateLong(j.start)}`)
  out.push(`${clock(j.start)} – ${clock(j.end)}${j.mode ? ` · mod ${j.mode}` : ''}`)
  out.push('')
  if (s) {
    out.push(`Distanță: ${mph ? `${(s.distance / 1609.34).toFixed(1)} mi` : `${(s.distance / 1000).toFixed(1)} km`}`)
    out.push(`Durată: ${formatDuration(s.end - s.start)} (în mișcare ${formatDuration(s.movingMs)})`)
    out.push(`Viteză medie: ${spd(s.avgSpeed)} · maximă: ${spd(s.maxSpeed)}`)
    out.push(`Impacturi: ${s.impacts} · Frânări bruște: ${s.brakes} · Accelerări bruște: ${s.accels ?? 0} · Viraje strânse: ${s.turns ?? 0}`)
    if (s.overLimitMs) out.push(`Peste limită: ${journalDuration(s.overLimitMs)}, maxim +${Math.round(s.maxOverKmh ?? 0)} km/h`)
    out.push(`Urcare: ${Math.round(s.climb ?? 0)} m · Coborâre: ${Math.round(s.descent ?? 0)} m`)
    out.push(`Scor (rezumat): ${tripScore(s)}/100`)
  }
  const sc = scoreJournal(j)
  out.push(`Scor șofer: ${sc.total}/100 (${scoreWord(sc.total)})`)
  for (const c of sc.components) out.push(`  ${c.label}: ${c.score ?? 'nemăsurat'}${c.why.length ? ` — ${c.why.join('; ')}` : ''}`)
  out.push(`Forță g maximă: ${j.gMax.toFixed(2)} g`)
  out.push('')
  out.push('CRONOLOGIE')
  for (const e of j.events)
    out.push(`${clock(e.t)}  ${e.text}${e.lat != null && e.lon != null ? `  ${gmaps(e.lat, e.lon)}` : ''}`)
  if (j.halts.length) {
    out.push('')
    out.push('OPRIRI')
    for (const h of j.halts)
      out.push(`${clock(h.start)} – ${clock(h.end)}  ${journalDuration(h.end - h.start)}  ${gmaps(h.lat, h.lon)}`)
  }
  if (j.signs.length) {
    out.push('')
    out.push('SEMNE')
    for (const [t, l] of j.signs) out.push(`${clock(t)}  ${l}`)
  }
  const plates = journalPlates(j)
  if (plates.length) {
    out.push('')
    out.push('NUMERE DE ÎNMATRICULARE')
    for (const p of plates) out.push(`${clock(p.t)}  ${p.plate}`)
  }
  if (j.temps?.length) {
    out.push('')
    out.push('TEMPERATURĂ ȘI BATERIE')
    for (const x of j.temps)
      out.push(`${clock(x[0])}  ${x[1] != null ? `${x[1].toFixed(1)} °C` : '—'}${x[3] != null ? ` · ${x[3]}%` : ''}${x[4] ? ' · la încărcat' : ''}`)
  }
  if (j.clips.length) {
    out.push('')
    out.push('CLIPURI')
    for (const c of j.clips) out.push(`${clock(c.t)}  ${c.label} · ${c.reason} · ${c.path.split('/').pop()}`)
  }
  return out.join('\n')
}

function journalGpx(j: Journal): string {
  const pts = (j.route ?? [])
    .map(
      (p) =>
        `<trkpt lat="${p[1]}" lon="${p[2]}">${p[4] !== -9999 ? `<ele>${p[4]}</ele>` : ''}<time>${new Date(j.start + p[0]).toISOString()}</time>${p[3] >= 0 ? `<extensions><speed>${p[3]}</speed></extensions>` : ''}</trkpt>`,
    )
    .join('\n')
  const wpts = j.events
    .filter((e) => e.lat != null && e.lon != null && e.kind !== 'sign')
    .map((e) => `<wpt lat="${e.lat}" lon="${e.lon}"><time>${new Date(e.t).toISOString()}</time><name>${esc(e.text)}</name></wpt>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="DashCam" xmlns="http://www.topografix.com/GPX/1/1">
${wpts}
<trk><name>Drum ${new Date(j.start).toLocaleString('ro-RO')}</name><trkseg>
${pts}
</trkseg></trk>
</gpx>`
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function journalFile(j: Journal, kind: 'txt' | 'gpx' | 'json'): File {
  const mph = getSettings().speedUnit === 'mph'
  const stamp = new Date(j.start).toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const f = new File(Paths.cache, `jurnal_${stamp}.${kind}`)
  const body =
    kind === 'txt'
      ? journalText(j, mph)
      : kind === 'gpx'
        ? journalGpx(j)
        : JSON.stringify({ ...j, plates: journalPlates(j) }, null, 1)
  f.write(body)
  return f
}

/** text + GPX + JSON deodată, în aplicația Drive (alegi folderul acolo) */
async function exportJournalDrive(j: Journal, withGpx: boolean) {
  try {
    const kinds: ('txt' | 'gpx' | 'json')[] = withGpx ? ['txt', 'gpx', 'json'] : ['txt', 'json']
    const files = kinds.map((k) => journalFile(j, k).uri)
    if (!(await uploadToDrive(files, '*/*'))) await exportJournal(j, 'txt')
  } catch (e) {
    notify(`Nu am putut urca jurnalul: ${(e as Error).message}`, 'error')
  }
}

async function exportJournal(j: Journal, kind: 'txt' | 'gpx' | 'json') {
  try {
    const f = journalFile(j, kind)
    const mime = kind === 'txt' ? 'text/plain' : kind === 'gpx' ? 'application/gpx+xml' : 'application/json'
    await Sharing.shareAsync(f.uri, { mimeType: mime, dialogTitle: 'Trimite jurnalul' })
  } catch (e) {
    notify(`Nu am putut exporta jurnalul: ${(e as Error).message}`, 'error')
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  h1: { color: colors.text, fontSize: 18, fontWeight: '800', textTransform: 'capitalize' },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  empty: { color: colors.muted, padding: 24, lineHeight: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700', textTransform: 'capitalize' },
  cardHint: { color: colors.muted, fontSize: 12, marginTop: 3 },
  pill: { minWidth: 40, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, alignItems: 'center' },
  pillBig: { minWidth: 72, paddingVertical: 14, borderRadius: 20 },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  pillTextBig: { fontSize: 30 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  stat: { width: 150 },
  statValue: { color: colors.text, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 12 },
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  row: { color: colors.text, fontSize: 14, paddingVertical: 3 },
  time: { fontVariant: ['tabular-nums'], color: colors.muted, fontWeight: '700' },
  evRow: { flexDirection: 'row', gap: 8, paddingVertical: 5, paddingHorizontal: 4, borderRadius: 8 },
  evText: { color: colors.text, fontSize: 14, flexShrink: 1 },
  hl: { backgroundColor: 'rgba(255,59,48,0.18)' },
  link: { color: '#64a8ff', fontSize: 12, marginTop: 2 },
  plate: { fontWeight: '800', letterSpacing: 1 },
  muted: { color: colors.muted, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontWeight: '700' },
  comp: { marginBottom: 14 },
  compHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  compLabel: { color: colors.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  compScore: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  barBg: { height: 6, borderRadius: 3, backgroundColor: colors.chip, marginTop: 6, overflow: 'hidden' },
  barFg: { height: 6, borderRadius: 3 },
  why: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { backgroundColor: colors.chip, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { color: colors.text, fontSize: 12, fontVariant: ['tabular-nums'] },
  scoreTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 110, gap: 4, backgroundColor: colors.card, borderRadius: 12, padding: 8 },
  chartCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  chartBar: { borderRadius: 3, minHeight: 3 },
  chartAxis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
})
