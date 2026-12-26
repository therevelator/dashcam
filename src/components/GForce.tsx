import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { gColumns, gStats } from '../lib/gstats'
import type { Journal } from '../lib/journal'
import { colors } from './ui'
import { locale, t, useLang, decSep } from '../i18n'
import { Text } from './scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const f2 = (v: number) => v.toFixed(2).replace('.', decSep())

/** Forța g a drumului: cifre, profil cu semn (frânare / accelerare, stânga / dreapta) și cercul g-g. */
export const GForceSection = memo(function GForceSection({ j }: { j: Journal }) {
  useLang()
  const tele = j.tele ?? []
  const st = useMemo(() => gStats(tele), [tele])
  const lon = useMemo(() => (st.axes ? gColumns(tele, 1) : []), [tele, st.axes])
  const lat = useMemo(() => (st.axes ? gColumns(tele, 2) : []), [tele, st.axes])
  const hor = useMemo(() => (st.axes ? [] : gColumns(tele, 4)), [tele, st.axes])
  // cercul g-g: cel mult 600 de puncte, doar cele peste 0,05 g (restul e mers liniștit)
  const dots = useMemo(() => {
    if (!st.axes) return []
    const xs = tele.filter((p) => Math.hypot(p[1], p[2]) >= 0.05)
    const step = Math.max(1, Math.ceil(xs.length / 600))
    return xs.filter((_, i) => i % step === 0)
  }, [tele, st.axes])

  return (
    <>
      <Text style={styles.section}>{t('Forța g')}</Text>
      <View style={styles.grid}>
        {st.axes ? (
          <>
            <Stat label={t('Frânare maximă')} value={`${f2(st.maxBrake)} g`} hint={st.maxBrake ? clock(j.start + st.brakeAt) : undefined} />
            <Stat label={t('Accelerare maximă')} value={`${f2(st.maxAccel)} g`} hint={st.maxAccel ? clock(j.start + st.accelAt) : undefined} />
            <Stat label={t('Lateral stânga / dreapta')} value={`${f2(st.maxLeft)} / ${f2(st.maxRight)} g`} />
            <Stat label={t('Secunde peste 0,3 g')} value={t('{hardBrakeS} frână · {hardAccelS} acc · {hardTurnS} viraj', { hardBrakeS: st.hardBrakeS, hardAccelS: st.hardAccelS, hardTurnS: st.hardTurnS })} />
          </>
        ) : (
          <Stat label={t('Forță orizontală maximă')} value={`${f2(st.maxHoriz)} g`} />
        )}
        <Stat label={t('Denivelări (vertical max)')} value={`${f2(st.maxVert)} g`} />
        <Stat label={t('Netezime (medie orizontală)')} value={`${f2(st.smooth)} g`} />
      </View>
      {!st.axes && (
        <Text style={styles.muted}>
          {t('Axa de mers a telefonului nu era încă determinată pe acest drum, așa că frânările și virajele nu pot fi separate. Se determină automat după câteva accelerări și frânări (sau Setări → Video și imagine → Calibrează orizontul).')}
        </Text>
      )}
      {st.axes ? (
        <>
          <Text style={styles.sub}>{t('Față / spate (sus accelerare, jos frânare)')}</Text>
          <Signed values={lon} pos="#34c759" neg="#ff3b30" />
          <Text style={styles.sub}>{t('Lateral (sus dreapta, jos stânga)')}</Text>
          <Signed values={lat} pos="#5c8ddb" neg="#ff9500" />
          <Text style={styles.sub}>{t('Cercul g-g')}</Text>
          <GG dots={dots.map((p) => [p[2], p[1]])} />
        </>
      ) : (
        <>
          <Text style={styles.sub}>{t('Forța orizontală pe parcurs')}</Text>
          <Signed values={hor} pos="#ff9500" neg="#ff9500" />
        </>
      )}
    </>
  )
})

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const { k } = useScreenLayout()
  return (
    <View style={[styles.stat, { width: 150 * k }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>
        {label}
        {hint ? ` · ${hint}` : ''}
      </Text>
    </View>
  )
}

/** Bare cu semn față de o linie de zero la mijloc. */
export function Signed({ values, pos, neg }: { values: number[]; pos: string; neg: string }) {
  const m = Math.max(0.3, ...values.map(Math.abs))
  return (
    <View style={styles.signed}>
      <View style={styles.zero} />
      {values.map((v, i) => (
        <View key={i} style={styles.col}>
          <View style={styles.half}>{v > 0 && <View style={{ height: `${(100 * v) / m}%`, backgroundColor: pos, borderRadius: 1 }} />}</View>
          <View style={[styles.half, { justifyContent: 'flex-start' }]}>
            {v < 0 && <View style={{ height: `${(100 * -v) / m}%`, backgroundColor: neg, borderRadius: 1 }} />}
          </View>
        </View>
      ))}
      <Text style={styles.scale}>±{f2(m)} g</Text>
    </View>
  )
}

const GG_SIZE = 200
const GG_MAX = 0.8

/** Punctele [lateral, față/spate] pe un cerc cu inele la 0,2 / 0,4 / 0,6 / 0,8 g. */
function GG({ dots }: { dots: [number, number][] }) {
  useLang()
  const r = GG_SIZE / 2
  const px = (g: number) => (Math.max(-GG_MAX, Math.min(GG_MAX, g)) / GG_MAX) * r
  return (
    <View style={{ alignItems: 'center', marginTop: 6 }}>
      <View style={styles.gg}>
        {[0.2, 0.4, 0.6, 0.8].map((g) => (
          <View
            key={g}
            style={[styles.ring, { width: 2 * px(g), height: 2 * px(g), borderRadius: px(g), left: r - px(g), top: r - px(g) }]}
          />
        ))}
        <View style={[styles.axis, { left: r, top: 0, width: 1, height: GG_SIZE }]} />
        <View style={[styles.axis, { top: r, left: 0, height: 1, width: GG_SIZE }]} />
        {dots.map(([lat, lon], i) => {
          const g = Math.hypot(lat, lon)
          return (
            <View
              key={i}
              style={[
                styles.dot,
                { left: r + px(lat) - 2, top: r - px(lon) - 2, backgroundColor: g > 0.4 ? '#ff3b30' : g > 0.25 ? '#ffcc00' : '#34c759' },
              ]}
            />
          )
        })}
        <Text style={[styles.ggLabel, { top: 2, left: r + 4 }]}>{t('accel.')}</Text>
        <Text style={[styles.ggLabel, { bottom: 2, left: r + 4 }]}>{t('frână')}</Text>
        <Text style={[styles.ggLabel, { top: r + 2, left: 4 }]}>{t('st.')}</Text>
        <Text style={[styles.ggLabel, { top: r + 2, right: 4 }]}>{t('dr.')}</Text>
      </View>
      <Text style={styles.muted}>{t('inele la 0,2 · 0,4 · 0,6 · 0,8 g')}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 12, marginBottom: 4 },
  muted: { color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 17 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { width: 150 },
  statValue: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 12 },
  signed: { flexDirection: 'row', height: 90, gap: 1, backgroundColor: colors.card, borderRadius: 12, padding: 6 },
  zero: { position: 'absolute', left: 6, right: 6, top: 45, height: 1, backgroundColor: colors.muted, opacity: 0.4 },
  col: { flex: 1 },
  half: { flex: 1, justifyContent: 'flex-end' },
  scale: { position: 'absolute', right: 8, top: 4, color: colors.muted, fontSize: 10 },
  gg: { width: GG_SIZE, height: GG_SIZE, backgroundColor: colors.card, borderRadius: GG_SIZE / 2, overflow: 'hidden' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  axis: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.15)' },
  dot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, opacity: 0.8 },
  ggLabel: { position: 'absolute', color: colors.muted, fontSize: 10 },
})
