import { Pressable, StyleSheet, View } from 'react-native'
import { useSettings } from '../lib/settings'
import { formatDuration, tripAvg, tripExtraLines, tripPausesText, type TripSummary } from '../lib/trip'
import { locale, t, useLang } from '../i18n'
import { Text } from './scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

/** Cardul de la final de traseu: distanță, viteze, durată, evenimente. Se închide cu o atingere. */
export function TripCard({
  trip,
  mph,
  onClose,
  onOpen,
}: {
  trip: TripSummary
  mph: boolean
  onClose: () => void
  /** deschide călătoria completă (hartă, cronologie) */
  onOpen?: () => void
}) {
  useLang()
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = mph ? `${(trip.distance / 1609.34).toFixed(1)} mi` : `${(trip.distance / 1000).toFixed(1)} km`
  const events = trip.impacts + trip.brakes
  const extra = [...(trip.pauses?.length ? [tripPausesText(trip)] : []), ...tripExtraLines(trip, mph, useSettings().tripStats)]
  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose}>
      <View style={styles.card}>
        <Text style={styles.title}>{trip.offroad ? t('Rezumat Offroad') : t('Rezumat călătorie')}</Text>
        <Text style={styles.sub}>
          {new Date(trip.start).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} –{' '}
          {new Date(trip.end).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}
        </Text>
        <View style={styles.grid}>
          <Stat label={t('Distanță')} value={dist} />
          <Stat label={t('Durată')} value={formatDuration(trip.end - trip.start)} />
          <Stat label={t('Viteză medie')} value={spd(tripAvg(trip))} />
          <Stat label={t('Viteză maximă')} value={spd(trip.maxSpeed)} />
        </View>
        <Text style={[styles.events, events > 0 && styles.eventsWarn]}>
          {events === 0
            ? t('Fără impacturi sau frânări bruște')
            : [
                trip.impacts ? `${trip.impacts} ${trip.impacts === 1 ? t('impact') : t('impacturi')}` : '',
                trip.brakes ? `${trip.brakes} ${trip.brakes === 1 ? t('frânare bruscă') : t('frânări bruște')}` : '',
              ]
                .filter(Boolean)
                .join(' · ') + t(' (clipurile sunt în Impact)')}
        </Text>
        {extra.map((l) => (
          <Text key={l} style={styles.extra}>
            {l}
          </Text>
        ))}
        {onOpen && (
          <Pressable style={styles.open} onPress={onOpen} hitSlop={6}>
            <Text style={styles.openText}>{trip.offroad ? t('Vezi harta și relieful drumului') : t('Vezi călătoria completă')}</Text>
          </Pressable>
        )}
        <Text style={styles.hint}>{t('Atinge în afara cardului pentru a închide')}</Text>
      </View>
    </Pressable>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  const { k } = useScreenLayout()
  return (
    <View style={[styles.stat, { width: 130 * k }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

/** Banner de avertizare la pornire (spațiu / baterie). La mijlocul ecranului: sus și pe margini ar acoperi butoane. */
export function WarningBanner({ lines, onClose }: { lines: string[]; onClose: () => void }) {
  useLang()
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.bannerWrap]}>
      <Pressable style={styles.banner} onPress={onClose}>
        {lines.map((l) => (
          <Text key={l} style={styles.bannerText}>
            ⚠️ {l}
          </Text>
        ))}
        <Text style={styles.bannerHint}>{t('Atinge pentru a ascunde')}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: 'rgba(18,20,24,0.97)', borderRadius: 18, padding: 18, minWidth: 280, maxWidth: '86%', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.15)' },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  sub: { color: '#9aa', fontSize: 13, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, gap: 10 },
  stat: { width: 130 },
  statValue: { color: '#fff', fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: '#9aa', fontSize: 12 },
  events: { color: '#8fd19e', fontSize: 14, fontWeight: '600', marginTop: 14 },
  eventsWarn: { color: '#ffb340' },
  hint: { color: '#667', fontSize: 11, marginTop: 10 },
  open: { marginTop: 14, alignSelf: 'flex-start', backgroundColor: '#ff3b30', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  openText: { color: '#fff', fontWeight: '800' },
  extra: { color: '#cdd', fontSize: 13, marginTop: 6 },
  bannerWrap: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 64 },
  banner: { maxWidth: 420, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: 'rgba(170,90,0,0.94)', gap: 2 },
  bannerText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  bannerHint: { color: 'rgba(255,255,255,0.75)', fontSize: 11, marginTop: 2 },
})
