import { Accelerometer } from 'expo-sensors'
import { memo, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { notify } from '../../lib/events'
import { vehicleFrame } from '../../lib/telemetry'
import { tilt, type Vec } from '../../lib/vehicleFrame'
import { t as tr, useLang } from '../../i18n'

/** sub atâtea grade orizontul e „drept” */
const OK_ROLL = 1.5
/** camera ușor în jos (mai mult drum decât cer) e ideal pentru dashcam */
const PITCH_MIN = -3
const PITCH_MAX = 12

/**
 * Nivela de orizont: o linie peste imagine care arată unde e orizontul adevărat, cu gradele de
 * rotire și cât privește camera în jos / sus. „Salvează nivelul” ține minte poziția din suport
 * pentru telemetrie (gravitația de referință); se face cu mașina oprită, pe loc drept.
 */
export const HorizonLevel = memo(function HorizonLevel({ onClose }: { onClose: () => void }) {
  useLang()
  const [t, setT] = useState<{ roll: number; pitch: number } | null>(null)
  const last = useRef<Vec | null>(null)
  useEffect(() => {
    const sign = Platform.OS === 'ios' ? -1 : 1
    let sx = 0
    let sy = 0
    let sz = 0
    let primed = false
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const a: Vec = [x * sign, y * sign, z * sign]
      if (!primed) {
        ;[sx, sy, sz] = a
        primed = true
      }
      // netezit (vibrațiile motorului)
      sx += (a[0] - sx) * 0.15
      sy += (a[1] - sy) * 0.15
      sz += (a[2] - sz) * 0.15
      last.current = [sx, sy, sz]
    })
    const id = setInterval(() => last.current && setT(tilt(last.current)), 100)
    return () => {
      sub.remove()
      clearInterval(id)
    }
  }, [])
  if (!t) return null
  const rollOk = Math.abs(t.roll) <= OK_ROLL
  const pitchOk = t.pitch >= PITCH_MIN && t.pitch <= PITCH_MAX
  const color = rollOk && pitchOk ? '#34c759' : rollOk || pitchOk ? '#ffcc00' : '#ff3b30'
  const save = () => {
    const g = vehicleFrame.saveLevel()
    notify(g ? tr('Nivel salvat: telemetria folosește această poziție ca referință') : tr('Lipsesc datele de la accelerometru'), g ? 'info' : 'error')
    onClose()
  }
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View pointerEvents="none" style={st.center}>
        {/* orizontul adevărat: rotit invers față de telefon */}
        <View style={[st.line, { backgroundColor: color, transform: [{ rotate: `${t.roll}deg` }] }]} />
        <View style={[st.ref]} />
      </View>
      <View style={st.panel}>
        <Text style={[st.big, { color }]}>
          {rollOk ? tr('Orizont drept') : tr('Rotit {0}° {1}', { 0: Math.abs(t.roll).toFixed(1), 1: t.roll > 0 ? tr('spre dreapta') : tr('spre stânga') })}
        </Text>
        <Text style={st.small}>
          {tr('Camera privește')}{' '}{Math.abs(t.pitch) < 0.5 ? tr('drept înainte') : tr('{0}° în {1}', { 0: Math.abs(t.pitch).toFixed(0), 1: t.pitch > 0 ? tr('jos') : tr('sus') })}
          {pitchOk ? '' : t.pitch > PITCH_MAX ? tr(' (prea înclinată spre drum)') : tr(' (prea înclinată spre cer)')}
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
  big: { fontSize: 15, fontWeight: '800' },
  small: { color: '#fff', fontSize: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 6 },
  btn: { backgroundColor: '#1e88e5', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.15)' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
})
