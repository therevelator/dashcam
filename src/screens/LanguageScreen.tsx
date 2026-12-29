import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '../components/ui'
import { type Lang, LANGS } from '../i18n'
import { Text } from '../components/scaled'

/** limba telefonului, dacă o avem; altfel engleza */
const phoneLang = (): Lang => {
  try {
    return /^ro\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ro' : 'en'
  } catch {
    return 'en'
  }
}

/** Prima pornire: alegerea limbii (cea a telefonului e preselectată). Se poate schimba oricând din Setări → Sistem. */
export function LanguageScreen({ onDone }: { onDone: (lang: Lang) => void }) {
  const insets = useSafeAreaInsets()
  const [sel, setSel] = useState<Lang>(phoneLang)
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.box}>
        <Text style={styles.title}>{sel === 'ro' ? 'Alege limba' /* i18n-ignore */ : 'Choose your language'}</Text>
        <Text style={styles.sub}>
          {sel === 'ro' ? 'O poți schimba oricând din Setări → Sistem.' /* i18n-ignore */ : 'You can change it anytime in Settings → System.'}
        </Text>
        <View style={styles.list}>
          {LANGS.map((l) => (
            <Pressable key={l.id} onPress={() => setSel(l.id)} style={[styles.opt, sel === l.id && styles.optOn]}>
              <Text style={[styles.optText, sel === l.id && styles.optTextOn]}>{l.label}</Text>
              <View style={[styles.radio, sel === l.id && styles.radioOn]} />
            </Pressable>
          ))}
        </View>
        <Pressable style={styles.btn} onPress={() => onDone(sel)}>
          <Text style={styles.btnText}>{sel === 'ro' ? 'Continuă' /* i18n-ignore */ : 'Continue'}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 28, justifyContent: 'center' },
  /** pe tabletă rămâne o coloană în mijloc */
  box: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 15, marginBottom: 28 },
  list: { gap: 12 },
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#3a3e45',
    backgroundColor: '#2c2f35',
  },
  optOn: { borderColor: colors.accent },
  optText: { color: colors.text, fontSize: 18, fontWeight: '600' },
  optTextOn: { fontWeight: '800' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.muted },
  radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  btn: { marginTop: 32, backgroundColor: colors.accent, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 17 },
})
