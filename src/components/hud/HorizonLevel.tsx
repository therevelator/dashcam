import { memo, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { attitudeUp, currentTilt, watchAttitude } from '../../lib/attitude'
import type { Tilt } from '../../lib/attitudeCore'
import { notify } from '../../lib/events'
import { vehicleFrame } from '../../lib/telemetry'
import { t as tr, useLang } from '../../i18n'

/** sub atâtea grade orizontul e „drept” */
const OK_ROLL = 1.5
/** camera ușor în jos (mai mult drum decât cer) e ideal pentru dashcam */
const PITCH_MIN = -12
const PITCH_MAX = 3

/**
 * Nivela de orizont: o linie peste imagine care arată unde e orizontul adevărat, cu gradele de
 * rotire și cât privește camera în jos / sus. „Salvează nivelul” ține minte poziția din suport
 * pentru telemetrie (gravitația de referință); se face cu mașina oprită, pe loc drept.
 * Cu `offroad`, aceeași nivelă pune inclinometrul la zero: contează mașina, nu cât de drept stă telefonul.
 */
export const HorizonLevel = memo(function HorizonLevel({ onClose, offroad }: { onClose: () => void; offroad?: { car: string | null; onZero: () => boolean } }) {
  useLang()
  const [t, setT] = useState<Tilt | null>(null)
  useEffect(() => {
    const unwatch = watchAttitude()
    const id = setInterval(() => setT(currentTilt()), 100)
    return () => {
      unwatch()
      clearInterval(id)
    }
  }, [])
  // în Offroad panoul rămâne și fără accelerometru: altfel ar fi un ecran întunecat, fără explicație
  if (!t && !offroad) return null
  // culcat pe spate / pe ecran: nu există „drept”
  const roll = t?.roll ?? 0
  const rollOk = t?.roll != null && Math.abs(roll) <= OK_ROLL
  const pitch = t?.pitch ?? 0
  const pitchOk = pitch >= PITCH_MIN && pitch <= PITCH_MAX
  const color = rollOk && pitchOk ? '#34c759' : rollOk || pitchOk ? '#ffcc00' : '#ff3b30'
  const save = () => {
    const g = vehicleFrame.saveLevel(attitudeUp())
    notify(g ? tr('Nivel salvat: telemetria folosește această poziție ca referință') : tr('Lipsesc datele de la accelerometru'), g ? 'info' : 'error')
    onClose()
  }
  if (offroad)
    return (
      <View style={[StyleSheet.absoluteFill, st.dim]}>
        <View pointerEvents="none" style={st.center}>
          {t?.roll != null && <View style={[st.line, { backgroundColor: color, transform: [{ rotate: `${-roll}deg` }] }]} />}
        </View>
        <View style={[st.panel, st.card]}>
          <Text style={st.title}>{tr('Pune inclinometrul la zero')}</Text>
          <Text style={[st.small, st.text]}>{tr('Oprește mașina pe loc drept, cu telefonul în suport așa cum rămâne la drum. Repetă dacă îl muți.')}</Text>
          <Text style={[st.big, { color: t ? '#fff' : '#ff3b30' }]}>
            {!t ? tr('Lipsesc datele de la accelerometru') : (offroad.car ?? (t.roll == null ? tr('Telefonul stă culcat') : rollOk ? tr('Orizont drept') : tr('Rotit {0}° {1}', { 0: Math.abs(roll).toFixed(1), 1: roll > 0 ? tr('spre dreapta') : tr('spre stânga') })))}
          </Text>
          <View style={st.row}>
            <Pressable style={[st.btn, st.btnBig]} onPress={() => offroad.onZero() && onClose()}>
              <Text style={st.btnText}>{tr('Pune la zero')}</Text>
            </Pressable>
            <Pressable style={[st.btn, st.btnBig, st.btnGhost]} onPress={onClose}>
              <Text style={st.btnText}>{tr('Închide')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    )
  if (!t) return null
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={st.center}>
        {/* orizontul adevărat: rotit invers față de telefon */}
        <View style={[st.line, { backgroundColor: color, transform: [{ rotate: `${-roll}deg` }] }]} />
        <View style={[st.ref]} />
      </View>
      <View style={st.panel}>
        <Text style={[st.big, { color }]}>
          {t.roll == null ? tr('Telefonul stă culcat') : rollOk ? tr('Orizont drept') : tr('Rotit {0}° {1}', { 0: Math.abs(roll).toFixed(1), 1: roll > 0 ? tr('spre dreapta') : tr('spre stânga') })}
        </Text>
        <Text style={st.small}>
          {tr('Camera privește')}{' '}{Math.abs(t.pitch) < 0.5 ? tr('drept înainte') : tr('{0}° în {1}', { 0: Math.abs(t.pitch).toFixed(0), 1: t.pitch < 0 ? tr('jos') : tr('sus') })}
          {pitchOk ? '' : t.pitch < PITCH_MIN ? tr(' (prea înclinată spre drum)') : tr(' (prea înclinată spre cer)')}
        </Text>
        <View style={st.row}>
          <Pressable style={st.btn} onPress={save}>
            <Text style={st.btnText}>{tr('Salvează nivelul')}</Text>
          </Pressable>
          <Pressable style={[st.btn, st.btnGhost]} onPress={onClose}>
            <Text style={st.btnText}>{tr('Închide')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
})

const st = StyleSheet.create({
  center: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  line: { width: '80%', height: 3, borderRadius: 2, opacity: 0.9 },
  ref: { position: 'absolute', width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
  panel: {
    position: 'absolute',
    alignSelf: 'center',
    top: '58%',
    backgroundColor: 'rgba(12,14,18,0.75)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 4,
  },
  dim: { backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  card: { position: 'relative', top: 0, maxWidth: 440, marginHorizontal: 16, paddingVertical: 14, gap: 8, backgroundColor: 'rgba(12,14,18,0.94)' },
  title: { color: '#fff', fontSize: 18, fontWeight: '800', textAlign: 'center' },
  text: { fontSize: 13, textAlign: 'center' },
  btnBig: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center' },
  big: { fontSize: 15, fontWeight: '800' },
  small: { color: '#fff', fontSize: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 6 },
  btn: { backgroundColor: '#1e88e5', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.15)' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
})
