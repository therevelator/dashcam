import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native'
import { t, useLang } from '../i18n'
import { Ionicons, Text } from './scaled'

/** Culorile ecranelor (meniu, liste): gri-antracit, carduri puțin mai deschise, verde = bine, portocaliu = atenție, roșu = rău. */
export const colors = {
  bg: '#24272c',
  /** bara de sus și cea de navigare */
  header: '#202328',
  card: '#2c2f35',
  border: '#3a3e45',
  text: '#f2f4f7',
  muted: '#9aa0a8',
  accent: '#ff5a4f',
  ok: '#3ccf6e',
  green: '#3ccf6e',
  orange: '#f5a524',
  red: '#ff5a4f',
  chip: '#34383f',
}

type IconName = ComponentProps<typeof Ionicons>['name']

export function RoundButton({
  icon,
  onPress,
  size = 56,
  color = 'rgba(0,0,0,0.55)',
  iconColor = '#fff',
  label,
}: {
  icon: IconName
  onPress: () => void
  size?: number
  color?: string
  iconColor?: string
  label?: string
}) {
  useLang()
  return (
    <View style={{ alignItems: 'center' }}>
      <Pressable
        onPress={onPress}
        hitSlop={8}
        style={({ pressed }) => [
          styles.round,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Ionicons name={icon} size={size * 0.45} color={iconColor} />
      </Pressable>
      {label ? <Text style={styles.roundLabel}>{t(label)}</Text> : null}
    </View>
  )
}

/**
 * Căutarea din meniul de setări: rândurile (Row/ToggleRow/ChoiceRow/FieldRow/TextButton) se
 * ascund singure când eticheta lor nu se potrivește, iar secțiunea fără niciun rând potrivit
 * dispare cu totul. Fără căutare (query gol) totul se vede ca înainte.
 */
const SearchCtx = createContext<{ q: string; hit: () => void }>({ q: '', hit: () => {} })

/** fără diacritice și litere mari, ca „setari” să găsească „Setări” */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function SearchScope({ query, children }: { query: string; children: ReactNode }) {
  return <SearchCtx.Provider value={{ q: fold(query.trim()), hit: () => {} }}>{children}</SearchCtx.Provider>
}

/** Conținut fără rânduri de setări (hărțile de descărcat): la căutare nu se vede. */
export function Unsearchable({ children }: { children: ReactNode }) {
  return useContext(SearchCtx).q ? null : children
}

/** se potrivește textul (în română sau în limba afișată)? */
function useSearchMatch(label: string): boolean {
  const { q, hit } = useContext(SearchCtx)
  const ok = !q || fold(label).includes(q) || fold(t(label)).includes(q)
  useEffect(() => {
    if (q && ok) hit()
  }, [q, ok, hit])
  return ok
}

/** `folded`: pliată până e atinsă (opțiunile „Avansat”); căutarea o desface singură */
export function Section({ title, folded, children }: { title: string; folded?: boolean; children: ReactNode }) {
  useLang()
  const { q } = useContext(SearchCtx)
  const [hits, setHits] = useState<string | null>(null)
  // potrivire în titlul secțiunii: se vede toată secțiunea
  const titleOk = !q || fold(title).includes(q) || fold(t(title)).includes(q)
  const inner = titleOk ? '' : q
  const visible = titleOk || hits === q
  const [open, setOpen] = useState(!folded)
  const shown = open || !!q
  return (
    <SearchCtx.Provider value={{ q: inner, hit: () => setHits(q) }}>
      <View style={[styles.section, !visible && { display: 'none' }]}>
        {folded ? (
          <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: shown }} style={styles.fold}>
            <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>{t(title)}</Text>
            <Ionicons name={shown ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Pressable>
        ) : (
          <Text style={styles.sectionTitle}>{t(title)}</Text>
        )}
        {shown && <View style={styles.card}>{children}</View>}
      </View>
    </SearchCtx.Provider>
  )
}

export function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  useLang()
  if (!useSearchMatch(label)) return null
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.rowLabel}>{t(label)}</Text>
        {hint ? <Text style={styles.rowHint}>{t(hint)}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/**
 * Rând pentru câmpuri de text: eticheta și explicația sus, câmpul pe toată lățimea dedesubt.
 * Într-un Row obișnuit, un TextInput cu valoare lungă (ex. token-ul mascat) creștea cât
 * conținutul și strivea eticheta la lățime zero: rândul devenea foarte înalt și câmpul
 * rămânea fără etichetă în mijlocul golului.
 */
export function FieldRow({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  useLang()
  if (!useSearchMatch(label)) return null
  return (
    <View style={[styles.row, styles.fieldRow]}>
      <Text style={styles.rowLabel}>{t(label)}</Text>
      {hint ? <Text style={styles.rowHint}>{t(hint)}</Text> : null}
      <View style={styles.fieldBody}>{children}</View>
    </View>
  )
}

export function ToggleRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint?: string
  value: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <Row label={label} hint={hint}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.green, false: colors.chip }} thumbColor="#f2f4f7" />
    </Row>
  )
}

/** Rând cu opțiuni ca „chip-uri” (în loc de slider / dropdown). */
export function ChoiceRow<T extends string | number | boolean | null>({
  label,
  hint,
  value,
  options,
  onChange,
  vertical,
}: {
  label: string
  hint?: string
  value: T
  options: { value: T; label: string; detail?: string }[]
  onChange: (v: T) => void
  vertical?: boolean
}) {
  useLang()
  const match = useSearchMatch(label)
  if (!match) return null
  const chips = options.map((o) => {
    const active = o.value === value
    return (
      <Pressable
        key={String(o.value)}
        onPress={() => onChange(o.value)}
        style={[styles.chip, active && styles.chipActive, vertical && styles.chipVertical]}
      >
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{t(o.label)}</Text>
        {o.detail ? <Text style={styles.chipDetail}>{t(o.detail)}</Text> : null}
      </Pressable>
    )
  })
  return (
    <View style={styles.choice}>
      <Text style={styles.rowLabel}>{t(label)}</Text>
      {hint ? <Text style={styles.rowHint}>{t(hint)}</Text> : null}
      {vertical ? (
        <View style={{ marginTop: 8, gap: 6 }}>{chips}</View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {chips}
        </ScrollView>
      )}
    </View>
  )
}

export function Header({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  useLang()
  return (
    <View style={styles.header}>
      {/*
        onPressIn, nu onPress: pe unele telefoane gestul era preluat de un view nativ de dedesubt
        (preview-ul camerei) și Pressable primea „cancel” în loc de „press”, deci back-ul nu mergea.
      */}
      <Pressable onPressIn={onBack} hitSlop={16} style={styles.backBtn}>
        <Ionicons name="chevron-back" size={28} color={colors.text} />
      </Pressable>
      {title ? <Text style={styles.headerTitle}>{t(title)}</Text> : null}
      {title ? <View style={{ flex: 1 }} /> : null}
      {right}
    </View>
  )
}

export function TextButton({ title, onPress, danger }: { title: string; onPress: () => void; danger?: boolean }) {
  useLang()
  if (!useSearchMatch(title)) return null
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.textBtn, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[styles.textBtnText, danger && { color: colors.accent }]}>{t(title)}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  round: { alignItems: 'center', justifyContent: 'center' },
  roundLabel: { color: '#fff', fontSize: 10, marginTop: 2, textShadowColor: '#000', textShadowRadius: 3 },
  section: { marginBottom: 20 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, marginBottom: 4 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 10, marginLeft: 2 },
  card: { backgroundColor: colors.card, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { color: colors.text, fontSize: 15 },
  fieldRow: { flexDirection: 'column', alignItems: 'stretch' },
  fieldBody: { marginTop: 8 },
  rowHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  choice: { paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  chips: { gap: 8, paddingTop: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.chip },
  chipVertical: { borderRadius: 10 },
  chipActive: { backgroundColor: colors.green },
  chipText: { color: colors.text, fontSize: 13 },
  chipTextActive: { color: '#10140f', fontWeight: '700' },
  chipDetail: { color: colors.muted, fontSize: 11, marginTop: 2 },
  backBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 6, backgroundColor: colors.header },
  headerTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  textBtn: { paddingHorizontal: 12, paddingVertical: 8 },
  textBtnText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  bigLabel: { color: colors.muted, fontSize: 11, marginBottom: 3 },
  bigRow: { flexDirection: 'row', alignItems: 'flex-start' },
  bigInt: { fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
  bigSmall: { fontWeight: '700', marginLeft: 1 },
  dcard: { backgroundColor: colors.card, borderRadius: 8, padding: 14 },
})

/**
 * Cifră mare: partea întreagă mare, zecimalele și unitatea mici, sus
 * (ex. 23⁴ km). `value` e deja formatat cu punct sau virgulă zecimală.
 */
export function BigNum({
  label,
  value,
  unit,
  color = colors.text,
  size = 32,
}: {
  label?: string
  value: string
  unit?: string
  color?: string
  size?: number
}) {
  const m = /^([^.,]*)([.,]\d+)?(.*)$/.exec(value)
  const int = m?.[1] ?? value
  const dec = m?.[2] ? `.${m[2].slice(1)}` : ''
  const small = Math.max(10, Math.round(size * 0.4))
  return (
    <View>
      {label ? <Text style={styles.bigLabel}>{label}</Text> : null}
      <View style={styles.bigRow}>
        <Text style={[styles.bigInt, { color, fontSize: size, lineHeight: size * 1.1 }]}>{int}</Text>
        {dec || unit ? (
          <Text style={[styles.bigSmall, { color, fontSize: small, marginTop: size * 0.12 }]}>
            {dec}
            {unit ? ` ${unit}` : ''}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/** Card: fundal puțin mai deschis, colțuri mici. */
export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.dcard, style]}>{children}</View>
}
