import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { t as tr, useLang } from '../../i18n'
import { CAR_COLORS, CARS, type Car, carById } from '../../lib/offroadCar'
import { type OffroadSettings, updateSettings, useSettings } from '../../lib/settings'
import { ChoiceRow, colors, fold, TextButton } from '../ui'
import { CarPreview } from './Inclinometer'

const nameOf = (c: Car) => (c.make ? `${c.make} ${c.name}` : tr(c.name))

/** Mașina din Offroad: modelul, culoarea și tracțiunea. Desenul ei apare imediat pe înclinometre. */
export function CarChoice() {
  useLang()
  const v = useSettings().offroad.vehicle
  const car = carById(v.id)
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')
  const set = (patch: Partial<OffroadSettings['vehicle']>) =>
    updateSettings((s) => ({ ...s, offroad: { ...s.offroad, vehicle: { ...s.offroad.vehicle, ...patch } } }))
  const words = fold(query).split(/\s+/).filter(Boolean)
  const found = CARS.filter((c) => {
    const n = fold(nameOf(c))
    return words.every((w) => n.includes(w))
  })
  // o mașină care nu e în listă: rămân formele generale, nu un ecran gol
  const list = found.length ? found : CARS.filter((c) => !c.make)

  return (
    <View style={{ gap: 8 }}>
      <View style={st.head}>
        {car && (
          <View style={{ flexDirection: 'row' }}>
            <CarPreview id={car.id} color={v.color} view="rear" width={96} />
            <CarPreview id={car.id} color={v.color} view="side" width={96} />
          </View>
        )}
        <Text style={st.name}>{car ? nameOf(car) : tr('Nicio mașină aleasă')}</Text>
      </View>
      <Text style={st.hint}>{tr('Mașina aleasă apare desenată pe înclinometre, din spate și din lateral. E un desen după proporțiile modelului, nu o fotografie.')}</Text>
      <TextButton title={picking ? tr('Închide lista') : car ? tr('Schimbă mașina') : tr('Alege mașina')} onPress={() => setPicking(!picking)} />
      {picking && (
        <>
          <TextInput
            style={st.input}
            value={query}
            onChangeText={setQuery}
            placeholder={tr('Caută marca sau modelul')}
            placeholderTextColor={colors.muted}
            autoCorrect={false}
          />
          {!found.length && <Text style={st.hint}>{tr('Modelul nu e în listă. Alege forma cea mai apropiată.')}</Text>}
          <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {list.map((c) => (
              <Pressable
                key={c.id}
                style={[st.item, c.id === v.id && { borderColor: colors.green }]}
                onPress={() => {
                  set({ id: c.id })
                  setPicking(false)
                  setQuery('')
                }}
              >
                <CarPreview id={c.id} color={v.color} view="side" width={120} />
                <Text style={st.itemText} numberOfLines={2}>
                  {nameOf(c)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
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
      {car && <TextButton title={tr('Scoate mașina')} onPress={() => set({ id: null })} />}
    </View>
  )
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  name: { color: colors.text, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  hint: { color: colors.muted, fontSize: 13 },
  input: { color: colors.text, backgroundColor: colors.card, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  item: { width: 136, padding: 8, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center' },
  itemText: { color: colors.text, fontSize: 13, textAlign: 'center' },
})
