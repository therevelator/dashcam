import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps, ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

export const colors = {
  bg: '#0b0d10',
  card: '#161a20',
  border: '#262c35',
  text: '#f2f4f7',
  muted: '#8a94a3',
  accent: '#ff3b30',
  ok: '#34c759',
  chip: '#222832',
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
      {label ? <Text style={styles.roundLabel}>{label}</Text> : null}
    </View>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  )
}

export function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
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
  return (
    <View style={[styles.row, styles.fieldRow]}>
      <Text style={styles.rowLabel}>{label}</Text>
      {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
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
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent }} />
    </Row>
  )
}

/** Rând cu opțiuni ca „chip-uri” (în loc de slider / dropdown). */
export function ChoiceRow<T extends string | number | null>({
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
  const chips = options.map((o) => {
    const active = o.value === value
    return (
      <Pressable
        key={String(o.value)}
        onPress={() => onChange(o.value)}
        style={[styles.chip, active && styles.chipActive, vertical && styles.chipVertical]}
      >
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
        {o.detail ? <Text style={styles.chipDetail}>{o.detail}</Text> : null}
      </Pressable>
    )
  })
  return (
    <View style={styles.choice}>
      <Text style={styles.rowLabel}>{label}</Text>
      {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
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
  return (
    <View style={styles.header}>
      {/*
        onPressIn, nu onPress: pe unele telefoane gestul era preluat de un view nativ de dedesubt
        (preview-ul camerei) și Pressable primea „cancel” în loc de „press”, deci back-ul nu mergea.
      */}
      <Pressable onPressIn={onBack} hitSlop={16} style={styles.backBtn}>
        <Ionicons name="chevron-back" size={28} color={colors.text} />
      </Pressable>
      <Text style={styles.headerTitle}>{title}</Text>
      <View style={{ flex: 1 }} />
      {right}
    </View>
  )
}

export function TextButton({ title, onPress, danger }: { title: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.textBtn, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[styles.textBtnText, danger && { color: colors.accent }]}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  round: { alignItems: 'center', justifyContent: 'center' },
  roundLabel: { color: '#fff', fontSize: 10, marginTop: 2, textShadowColor: '#000', textShadowRadius: 3 },
  section: { marginBottom: 20 },
  sectionTitle: { color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6, marginLeft: 4, textTransform: 'uppercase' },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { color: colors.text, fontSize: 15 },
  fieldRow: { flexDirection: 'column', alignItems: 'stretch' },
  fieldBody: { marginTop: 8 },
  rowHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  choice: { paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  chips: { gap: 8, paddingTop: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.chip },
  chipVertical: { borderRadius: 10 },
  chipActive: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13 },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  chipDetail: { color: colors.muted, fontSize: 11, marginTop: 2 },
  backBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  headerTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
  textBtn: { paddingHorizontal: 12, paddingVertical: 8 },
  textBtnText: { color: colors.text, fontSize: 15, fontWeight: '600' },
})
