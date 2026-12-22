import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useScreenLayout } from '../hooks/useScreenLayout'
import { colors, Header } from '../components/ui'
import { checkSystem, type CheckLevel, type SystemCheck } from '../lib/systemStatus'
import { t, useLang } from '../i18n'
import { Ionicons, Text } from '../components/scaled'

const LEVEL: Record<CheckLevel, { icon: 'checkmark-circle' | 'alert-circle' | 'close-circle' | 'information-circle'; color: string }> = {
  ok: { icon: 'checkmark-circle', color: colors.green },
  warn: { icon: 'alert-circle', color: colors.orange },
  bad: { icon: 'close-circle', color: colors.red },
  info: { icon: 'information-circle', color: colors.muted },
}
/** problemele sus, apoi recomandările, apoi ce e în regulă */
const ORDER: Record<CheckLevel, number> = { bad: 0, warn: 1, info: 2, ok: 3 }

/**
 * Stare sistem: bife verzi / roșii pentru tot ce poate opri înregistrarea, cu „Rezolvă” care
 * deschide direct setarea. Se recitește la revenirea din setările sistemului.
 * `firstRun`: deschis automat la prima pornire, cu butonul „Continuă” jos.
 */
export function SystemStatusScreen({ onBack, firstRun }: { onBack: () => void; firstRun?: boolean }) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet } = useScreenLayout()
  const [checks, setChecks] = useState<SystemCheck[] | null>(null)
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const n = ++seq.current
    const list = await checkSystem().catch(() => [] as SystemCheck[])
    if (n === seq.current) setChecks([...list].sort((a, b) => ORDER[a.level] - ORDER[b.level]))
  }, [])

  useEffect(() => {
    void refresh()
    // după „Rezolvă” utilizatorul e în setările Android / iOS; la întoarcere recitim tot
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void refresh()
    })
    return () => sub.remove()
  }, [refresh])

  const bad = checks?.filter((c) => c.level === 'bad').length ?? 0
  const warn = checks?.filter((c) => c.level === 'warn').length ?? 0
  const summary = !checks
    ? t('Se verifică…')
    : bad
      ? t('{bad} {0} înregistrarea', { bad, 0: bad === 1 ? t('problemă afectează') : t('probleme afectează') })
      : warn
        ? t('Totul funcționează; {warn} {0}', { warn, 0: warn === 1 ? t('recomandare') : t('recomandări') })
        : t('Totul este în regulă')
  const sumColor = !checks ? colors.muted : bad ? colors.red : warn ? colors.orange : colors.green

  return (
    <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Header
        title={t('Stare sistem')}
        onBack={onBack}
        right={
          <Pressable onPress={() => void refresh()} hitSlop={12} style={styles.reload}>
            <Ionicons name="refresh" size={22} color={colors.text} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={[styles.content, tablet && styles.readable, { paddingBottom: insets.bottom + 40 }]}>
        <View style={styles.summary}>
          {checks ? (
            <Ionicons name={bad ? 'close-circle' : warn ? 'alert-circle' : 'checkmark-circle'} size={28} color={sumColor} />
          ) : (
            <ActivityIndicator color={colors.muted} />
          )}
          <Text style={[styles.summaryText, { color: sumColor }]}>{summary}</Text>
        </View>
        {firstRun ? (
          <Text style={styles.intro}>
            {t('Setările de mai jos pot opri camera sau GPS-ul fără avertizare. „Rezolvă” deschide direct pagina din sistem; la întoarcere, starea se actualizează singură. Ecranul rămâne disponibil în Setări → Stare sistem.')}
          </Text>
        ) : null}

        <View style={styles.card}>
          {(checks ?? []).map((c, i) => {
            const l = LEVEL[c.level]
            return (
              <View key={c.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                <Ionicons name={l.icon} size={24} color={l.color} style={styles.icon} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{c.title}</Text>
                  <Text style={[styles.status, { color: c.level === 'ok' || c.level === 'info' ? colors.muted : l.color }]}>{c.status}</Text>
                  {c.level !== 'ok' ? <Text style={styles.why}>{c.why}</Text> : null}
                  {c.level !== 'ok' && c.hint ? <Text style={styles.hint}>{c.hint}</Text> : null}
                </View>
                {c.fix ? (
                  <Pressable
                    onPress={async () => {
                      await Promise.resolve(c.fix?.()).catch(() => {})
                      // dialogurile din aplicație (permisiuni) nu trec prin fundal: recitim și aici
                      void refresh()
                    }}
                    style={({ pressed }) => [styles.fixBtn, { borderColor: l.color, opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Text style={[styles.fixText, { color: l.color }]}>{t('Rezolvă')}</Text>
                  </Pressable>
                ) : null}
              </View>
            )
          })}
        </View>

        {firstRun ? (
          <Pressable onPress={onBack} style={({ pressed }) => [styles.continue, { opacity: pressed ? 0.7 : 1 }]}>
            <Text style={styles.continueText}>{t('Continuă')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16 },
  readable: { width: '100%', maxWidth: 860, alignSelf: 'center' },
  reload: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  summaryText: { fontSize: 17, fontWeight: '700', flex: 1 },
  intro: { color: colors.muted, fontSize: 13, lineHeight: 18, marginBottom: 14 },
  card: { backgroundColor: colors.card, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  icon: { marginTop: 1 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  status: { fontSize: 13, marginTop: 2 },
  why: { color: colors.muted, fontSize: 12, marginTop: 4, lineHeight: 16 },
  hint: { color: colors.text, fontSize: 12, marginTop: 4, lineHeight: 16, opacity: 0.85 },
  fixBtn: { alignSelf: 'center', borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  fixText: { fontSize: 13, fontWeight: '700' },
  continue: { marginTop: 20, backgroundColor: colors.green, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  continueText: { color: '#10140f', fontSize: 16, fontWeight: '700' },
})
