import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { t as tr, useLang } from '../../i18n'
import { CAR_COLORS, CARS, type Car, carById, carName, MAKES } from '../../lib/offroadCar'
import { type OffroadSettings, updateSettings, useSettings } from '../../lib/settings'
import { ChoiceRow, colors, fold, TextButton } from '../ui'
import { CarPreview } from './Inclinometer'

const SHAPES = CARS.filter((c) => !c.make)
/** câte desene apar odată la căutare: fiecare are zeci de linii */
const MAX = 12

/**
 * Mașina din Offroad: marca, apoi modelul, culoarea și tracțiunea. Un model care nu e în listă se scrie de mână,
 * cu forma cea mai apropiată. Desenul apare imediat pe înclinometre.
 */
export function CarChoice({ open = false }: { /** lista e deschisă de la început, dacă nu e aleasă nicio mașină */ open?: boolean }) {
  useLang()
  const v = useSettings().offroad.vehicle
  const car = carById(v.id)
  const [picking, setPicking] = useState(open && !car)
  const [query, setQuery] = useState('')
  const [make, setMake] = useState<string | null>(null)
  /** numele scris de mână; null = se alege din listă */
  const [own, setOwn] = useState<string | null>(null)
  const set = (patch: Partial<OffroadSettings['vehicle']>) =>
    updateSettings((s) => ({ ...s, offroad: { ...s.offroad, vehicle: { ...s.offroad.vehicle, ...patch } } }))
  const reset = (on: boolean) => {
    setPicking(on)
    setQuery('')
    setMake(null)
    setOwn(null)
  }
  const pick = (c: Car) => {
    set({ id: c.id, name: c.make ? undefined : own?.trim() || undefined })
    reset(false)
  }
  const words = fold(query).split(/\s+/).filter(Boolean)
  const found = words.length ? CARS.filter((c) => c.make && words.every((w) => fold(`${c.make} ${c.name}`).includes(w))) : make ? CARS.filter((c) => c.make === make) : []

  const cards = (list: Car[]) => (
    <View style={st.grid}>
      {list.map((c) => (
        <Pressable key={c.id} accessibilityRole="button" style={({ pressed }) => [st.item, c.id === v.id && { borderColor: colors.green }, pressed && { opacity: 0.6 }]} onPress={() => pick(c)}>
          <CarPreview id={c.id} color={v.color} view="side" width={120} />
          <Text style={st.itemText} numberOfLines={2}>
            {!c.make ? tr(c.name) : words.length ? `${c.make} ${c.name}` : c.name}
          </Text>
        </Pressable>
      ))}
    </View>
  )

  return (
    <View style={{ gap: 10 }}>
      <View style={st.head}>
        {car && (
          <View style={{ flexDirection: 'row' }}>
            <CarPreview id={car.id} color={v.color} view="rear" width={96} />
            <CarPreview id={car.id} color={v.color} view="side" width={96} />
          </View>
        )}
        <Text style={st.name}>{carName(v, tr) ?? tr('Nicio mașină aleasă')}</Text>
      </View>
      <Text style={st.hint}>{tr('Mașina aleasă apare desenată pe înclinometre, din spate și din lateral. E un desen după proporțiile modelului, nu o fotografie.')}</Text>
      <Pressable accessibilityRole="button" onPress={() => reset(!picking)} style={({ pressed }) => [st.main, picking && st.mainOpen, pressed && { opacity: 0.6 }]}>
        <Text style={[st.mainText, picking && { color: colors.text }]}>{picking ? tr('Închide lista') : car ? tr('Schimbă mașina') : tr('Alege marca și modelul')}</Text>
      </Pressable>

      {picking && own == null && (
        <>
          <TextInput style={st.input} value={query} onChangeText={setQuery} placeholder={tr('Caută marca sau modelul')} placeholderTextColor={colors.muted} autoCorrect={false} />
          {!words.length && (
            <>
              <Text style={st.step}>{tr('Marca')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
                {[MAKES.filter((_, i) => i % 3 === 0), MAKES.filter((_, i) => i % 3 === 1), MAKES.filter((_, i) => i % 3 === 2)]
                  .reduce<string[][]>((cols, row, r) => (row.forEach((m, i) => ((cols[i] ??= [])[r] = m)), cols), [])
                  .map((col) => (
                    <View key={col[0]} style={{ gap: 8 }}>
                      {col.map((m) => (
                        <Pressable key={m} accessibilityRole="button" accessibilityState={{ selected: m === make }} onPress={() => setMake(m === make ? null : m)} style={[st.chip, m === make && { backgroundColor: colors.green }]}>
                          <Text style={[st.chipText, m === make && { color: '#10140f' }]}>{m}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ))}
              </ScrollView>
            </>
          )}
          {!!found.length && (
            <>
              <Text style={st.step}>{tr('Modelul')}</Text>
              {cards(words.length ? found.slice(0, MAX) : found)}
              {words.length > 0 && found.length > MAX && <Text style={st.hint}>{tr('Mai sunt {0}. Scrie și modelul.', { 0: found.length - MAX })}</Text>}
            </>
          )}
          {words.length > 0 && !found.length && <Text style={st.hint}>{tr('Modelul nu e în listă, dar îl poți scrie tu.')}</Text>}
          <Pressable accessibilityRole="button" onPress={() => setOwn(query.trim() || (make ? `${make} ` : ''))} style={({ pressed }) => [st.main, st.mainOpen, pressed && { opacity: 0.6 }]}>
            <Text style={[st.mainText, { color: colors.text }]}>{tr('Alt model: îl scriu eu')}</Text>
          </Pressable>
        </>
      )}

      {picking && own != null && (
        <>
          <TextInput style={st.input} value={own} onChangeText={setOwn} maxLength={40} placeholder={tr('Marca și modelul')} placeholderTextColor={colors.muted} autoCorrect={false} />
          <Text style={st.step}>{tr('Forma cea mai apropiată')}</Text>
          {cards(SHAPES)}
          <TextButton title={tr('Înapoi la listă')} onPress={() => setOwn(null)} />
        </>
      )}

      {car && <ChoiceRow label={tr('Culoarea')} value={v.color} options={CAR_COLORS.map((c) => ({ value: c.id, label: tr(c.label) }))} onChange={(color) => set({ color })} />}
      <ChoiceRow
        label={tr('Tracțiunea')}
        value={v.drive}
        options={[
          { value: null, label: tr('Nu știu') },
          { value: 'fwd' as const, label: tr('Față') },
          { value: 'rwd' as const, label: tr('Spate') },
          { value: '4x4' as const, label: '4x4' },
        ]}
        onChange={(drive) => set({ drive })}
      />
      {car && <TextButton title={tr('Scoate mașina')} onPress={() => set({ id: null, name: undefined })} />}
    </View>
  )
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  name: { color: colors.text, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 13 },
  step: { color: colors.text, fontSize: 15, fontWeight: '700' },
  main: { minHeight: 48, borderRadius: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.green },
  mainOpen: { backgroundColor: colors.chip },
  mainText: { color: '#10140f', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.chip },
  chipText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  input: { color: colors.text, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  item: { width: 136, flexGrow: 1, maxWidth: 200, padding: 8, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center' },
  itemText: { color: colors.text, fontSize: 13, textAlign: 'center' },
})
