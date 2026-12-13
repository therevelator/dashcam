import { useEffect, useState } from 'react'
import { Alert, Linking, Platform, StyleSheet, Text, TextInput, View } from 'react-native'
import { obdAvailable } from '../../modules/dashcam-storage/src/obd'
import { useEngineInfo } from '../hooks/useEngineDetect'
import { measureVibe, onVibe, startVibe, vibeThreshold } from '../lib/engineVibe'
import {
  obdBondedDevices,
  obdClearDtc,
  obdEnsurePermission,
  obdReadDtc,
  obdRestart,
  obdValue,
  useObd,
} from '../lib/obd/obd'
import { DTC_TEXT, PIDS } from '../lib/obd/pids'
import { type ObdCarProfile, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, colors, FieldRow, Row, Section, TextButton, ToggleRow } from './ui'

const STATUS_TEXT = {
  off: 'Oprit',
  connecting: 'Conectare…',
  init: 'Inițializez adaptorul…',
  ready: 'Conectat, citesc date',
  ecuOff: 'Adaptor conectat, mașina nu răspunde (contact oprit?)',
  error: 'Eroare',
} as const

const FUEL = [
  { value: 'petrol' as const, label: 'Benzină' },
  { value: 'diesel' as const, label: 'Motorină' },
  { value: 'ev' as const, label: 'Electrică' },
  { value: 'unknown' as const, label: 'Necunoscut' },
]

const fmt = (v: number, digits = 0) => v.toFixed(digits).replace('.', ',')

/** Setări → OBD-II: adaptorul, starea, valorile live (doar ce are mașina), profilul, erorile. */
export function ObdSection() {
  const s = useSettings()
  const o = s.obd
  const st = useObd()
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))
  const [devices, setDevices] = useState(() => obdBondedDevices())
  const [busy, setBusy] = useState(false)
  const car = s.obd.cars.find((c) => c.id === o.activeCarId) ?? null
  const setCar = (id: string, patch: Partial<ObdCarProfile>) =>
    updateSettings((x) => ({ ...x, obd: { ...x.obd, cars: x.obd.cars.map((c) => (c.id === id ? { ...c, ...patch } : c)) } }))

  if (Platform.OS !== 'android' || !obdAvailable())
    return (
      <Section title="OBD-II (date de la mașină)">
        <Row label="Doar pe Android" hint="Adaptorul ELM327 pe Bluetooth clasic nu funcționează pe iPhone (Apple permite doar adaptoare BLE / MFi)." />
      </Section>
    )

  const refresh = async () => {
    if (!(await obdEnsurePermission())) {
      Alert.alert('OBD', 'Fără permisiunea „Dispozitive din apropiere” adaptorul nu poate fi detectat.')
      return
    }
    setDevices(obdBondedDevices())
  }
  const options = [
    ...(o.address && !devices.some((d) => d.address === o.address) ? [{ value: o.address, label: o.name || o.address }] : []),
    ...devices.map((d) => ({ value: d.address, label: `${d.name}${/obd|elm|vlink|v-link|vgate|icar|hh/i.test(d.name) ? ' (OBD?)' : ''}` })),
  ]
  const live = PIDS.filter((p) => st.polling.includes(p.pid))
    .map((p) => ({ p, v: obdValue(p.key, 30_000) }))
    .filter((x) => x.v != null)
  const volt = obdValue('adapterVoltage', 60_000)

  return (
    <Section title="OBD-II (date de la mașină)">
      <ToggleRow
        label="Folosește adaptorul OBD-II"
        hint="ELM327 pe Bluetooth clasic (ex. „OBDII”, „V-LINK”, „HH OBD”). Împerechează-l o dată din Setările Bluetooth ale telefonului (PIN 1234 sau 0000), apoi selectează-l mai jos. Compatibil cu orice mașină cu OBD-II (benzină din 2001, motorină din 2004, electrice). Se citesc doar valorile declarate de mașină, fără estimări."
        value={o.enabled}
        onChange={async (enabled) => {
          if (enabled && !(await obdEnsurePermission())) {
            Alert.alert('OBD', 'Fără permisiunea „Dispozitive din apropiere” nu se poate comunica cu adaptorul.')
            return
          }
          set({ enabled })
          if (enabled) setDevices(obdBondedDevices())
        }}
      />
      {o.enabled && (
        <>
          <ChoiceRow
            label="Adaptorul"
            hint={
              devices.length
                ? 'Dispozitivele Bluetooth împerecheate cu telefonul.'
                : 'Niciun dispozitiv împerecheat. Împerechează adaptorul din Setările Bluetooth (cu contactul pus), apoi apasă Reîncarcă.'
            }
            value={o.address}
            options={options.length ? options : [{ value: '', label: '—' }]}
            onChange={(address) => {
              const d = devices.find((x) => x.address === address)
              set({ address, name: d?.name ?? address, transport: 'classic' })
            }}
          />
          <View style={styles.actions}>
            <TextButton title="Reîncarcă lista" onPress={refresh} />
            <TextButton title="Setări Bluetooth" onPress={() => Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => {})} />
            {!!o.address && <TextButton title="Reconectează" onPress={() => void obdRestart()} />}
          </View>
          <Row
            label={`Stare: ${STATUS_TEXT[st.status]}`}
            hint={[
              st.message,
              st.device && `Adaptor: ${st.device}${st.elm ? ` (${st.elm})` : ''}`,
              st.protocol && `Protocol: ${st.protocol}`,
              st.supported.length ? `Mașina declară ${st.supported.length} PID-uri, se citesc ${st.polling.length}` : '',
              volt != null ? `Baterie 12 V (la adaptor): ${fmt(volt, 1)} V` : '',
            ]
              .filter(Boolean)
              .join('\n')}
          />
          {live.length > 0 && (
            <View style={styles.grid}>
              {live.map(({ p, v }) => (
                <View key={p.key} style={styles.cell}>
                  <Text style={styles.cellValue}>
                    {fmt(v!, p.digits ?? 0)} <Text style={styles.cellUnit}>{p.unit}</Text>
                  </Text>
                  <Text style={styles.cellLabel}>{p.label}</Text>
                </View>
              ))}
            </View>
          )}
          {car && (
            <>
              <FieldRow label="Mașina" hint={[car.vin && `VIN ${car.vin}`, car.protocol].filter(Boolean).join(' · ') || 'Profil salvat după PID-urile și protocolul ei'}>
                <TextInput
                  value={car.name}
                  onChangeText={(name) => setCar(car.id, { name })}
                  placeholder="ex. Duster, BYD"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </FieldRow>
              <ChoiceRow
                label="Combustibil"
                hint="Pentru consum: din PID 5E dacă mașina îl dă, altfel din debitul de aer doar la benzină (la motorină debitul de aer nu indică consumul, deci nu se afișează). Electrică: fără consum, cu % baterie dacă e PID 5B."
                value={car.fuel}
                options={FUEL}
                onChange={(fuel) => setCar(car.id, { fuel })}
              />
            </>
          )}
          {s.obd.cars.length > 1 && (
            <Row
              label="Alte mașini salvate"
              hint={s.obd.cars
                .filter((c) => c.id !== o.activeCarId)
                .map((c) => `${c.name}${c.lastSeen ? ` · văzută ${new Date(c.lastSeen).toLocaleDateString('ro-RO')}` : ''}`)
                .join('\n')}
            >
              <TextButton
                title="Șterge-le"
                danger
                onPress={() => set({ cars: s.obd.cars.filter((c) => c.id === o.activeCarId) })}
              />
            </Row>
          )}
          <Row
            label={
              st.dtcReadAt
                ? st.dtcs.length + st.pendingDtcs.length
                  ? `Erori motor: ${st.dtcs.length} memorate, ${st.pendingDtcs.length} în așteptare`
                  : 'Erori motor: niciuna'
                : 'Erori motor: necitite încă'
            }
            hint={[...st.dtcs, ...st.pendingDtcs.map((c) => `${c} (în așteptare)`)]
              .map((c) => `${c}${DTC_TEXT[c.slice(0, 5)] ? `: ${DTC_TEXT[c.slice(0, 5)]}` : ''}`)
              .join('\n')}
          />
          <View style={styles.actions}>
            <TextButton
              title={busy ? 'Se citesc…' : 'Citește erorile'}
              onPress={async () => {
                if (st.status !== 'ready') return Alert.alert('OBD', 'Mașina trebuie să răspundă (contact pus, adaptor conectat).')
                setBusy(true)
                const r = await obdReadDtc(false).catch(() => null)
                setBusy(false)
                if (r == null) Alert.alert('OBD', 'Erorile nu au putut fi citite. Încearcă din nou.')
              }}
            />
            {[...st.dtcs, ...st.pendingDtcs].length > 0 && (
              <>
                <TextButton
                  title="Caută codurile"
                  onPress={() => Linking.openURL(`https://www.google.com/search?q=${encodeURIComponent([...st.dtcs, ...st.pendingDtcs].join(' '))}`)}
                />
                <TextButton
                  title="Șterge erorile"
                  danger
                  onPress={() =>
                    Alert.alert(
                      'Ștergi erorile?',
                      'Stinge martorul Check Engine și resetează testele de emisii. Dacă defectul e real, codul revine. Operațiunea se face cu motorul oprit și contactul pus.',
                      [
                        { text: 'Renunță', style: 'cancel' },
                        {
                          text: 'Șterge',
                          style: 'destructive',
                          onPress: async () => {
                            const ok = await obdClearDtc().catch(() => false)
                            Alert.alert('OBD', ok ? 'Erorile au fost șterse.' : 'Mașina a refuzat ștergerea codurilor.')
                          },
                        },
                      ],
                    )
                  }
                />
              </>
            )}
          </View>
          <ToggleRow label="Reconectare automată" hint="La pornirea aplicației și când revine adaptorul / mașina." value={o.autoConnect} onChange={(autoConnect) => set({ autoConnect })} />
          <ToggleRow label="Datele OBD pe ecran" hint="Turație, temperatură, tensiune, consum: doar ce raportează mașina." value={o.showInHud} onChange={(showInHud) => set({ showInHud })} />
          <ToggleRow label="Verifică erorile motorului" hint="La conectare și la 10 minute; erorile noi apar pe ecran, în Jurnal și pe Telegram." value={o.checkDtc} onChange={(checkDtc) => set({ checkDtc })} />
          <ChoiceRow
            label="Alertă baterie mașină sub"
            hint="Cu motorul oprit (parcare). Adaptorul și modulul de parcare trag din baterie; clonele ELM327 nu intră în repaus, așa că la staționări lungi se recomandă deconectarea lui."
            value={o.lowVoltage}
            options={[0, 11.6, 11.8, 11.9, 12.0, 12.2].map((v) => ({ value: v, label: v ? `${fmt(v, 1)} V` : 'Oprit' }))}
            onChange={(lowVoltage) => set({ lowVoltage })}
          />
        </>
      )}
    </Section>
  )
}

/** Setări → Motor și Parcare automată: semnalele de motor pornit/oprit și calibrarea vibrațiilor. */
export function EngineSection() {
  const s = useSettings()
  const e = s.engine
  const info = useEngineInfo()
  const set = (patch: Partial<typeof e>) => updateSettings((x) => ({ ...x, engine: { ...x.engine, ...patch } }))
  const [measuring, setMeasuring] = useState<'on' | 'off' | null>(null)
  const [liveVibe, setLiveVibe] = useState<number | null>(null)
  useEffect(() => {
    if (!e.vibration) return
    const stop = startVibe()
    const off = onVibe(setLiveVibe)
    return () => {
      off()
      stop()
    }
  }, [e.vibration])
  const thr = vibeThreshold(e.vibOn, e.vibOff)
  const calibrate = async (which: 'on' | 'off') => {
    setMeasuring(which)
    const v = await measureVibe(15_000)
    setMeasuring(null)
    if (v == null) return Alert.alert('Calibrare', 'Accelerometrul nu a dat valori.')
    set(which === 'on' ? { vibOn: v } : { vibOff: v })
  }
  const stateText = info.state === 'running' ? 'pornit' : info.state === 'off' ? 'oprit' : 'nedeterminat'

  return (
    <Section title="Motor și Parcare automată">
      <Row
        label={`Motor acum: ${stateText}`}
        hint={`${info.why ? `De ce: ${info.why}. ` : ''}Telefonul e mereu în priză (modulul de parcare), deci încărcarea nu indică starea motorului. Se folosesc, în ordine: OBD-II, Bluetooth-ul mașinii, mersul din GPS, vibrațiile motorului; fără ele, timpul stat pe loc.`}
      />
      <ToggleRow
        label="Comutare automată Parcare / Condus"
        hint="Motor oprit: modul Parcare (supraveghere, înregistrare doar la evenimente). La plecare: modul de condus anterior. Dacă Parcarea e aleasă manual, revenirea pe condus se face doar când mașina se deplasează."
        value={e.autoParking}
        onChange={(autoParking) => set({ autoParking })}
      />
      <ChoiceRow
        label="Fără alte semne, Parcare după"
        hint="Timpul de staționare după care se trece pe Parcare, când nu există OBD, Bluetooth sau vibrații. Cu acestea, trecerea e mai rapidă (~1 min)."
        value={e.parkAfterMin}
        options={[3, 5, 10, 15, 20, 30].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(parkAfterMin) => set({ parkAfterMin })}
      />
      <ToggleRow
        label="Bluetooth-ul mașinii"
        hint={
          s.autoRecord.btDevice
            ? `Folosesc „${s.autoRecord.btDevice}” (din Pornire automată): conectat = contact pus.`
            : 'Alege mașina în Pornire automată → Mașina mea (fără această alegere nu se folosește, ca să nu fie confundate căștile cu mașina).'
        }
        value={e.useBluetooth}
        onChange={(useBluetooth) => set({ useBluetooth })}
      />
      <ToggleRow
        label="OBD-II"
        hint="Turația, tensiunea bateriei (≥ 13,2 V = alternator / DC-DC pornit, funcționează și la electrice) și ECU-ul care nu mai răspunde la contact luat. Cel mai sigur semnal."
        value={e.useObd}
        onChange={(useObd) => set({ useObd })}
      />
      <ToggleRow
        label="Vibrațiile motorului (accelerometru)"
        hint="Telefonul din suport simte ralantiul. Fiecare mașină vibrează altfel: calibrează o dată cu motorul pornit (pe loc) și o dată oprit. Nu funcționează la mașinile electrice."
        value={e.vibration}
        onChange={(vibration) => set({ vibration })}
      />
      {e.vibration && (
        <>
          <Row
            label={`Vibrații acum: ${liveVibe != null ? fmt(liveVibe, 1) : '…'} mg`}
            hint={[
              `Pornit: ${e.vibOn != null ? `${fmt(e.vibOn, 1)} mg` : 'necalibrat'} · Oprit: ${e.vibOff != null ? `${fmt(e.vibOff, 1)} mg` : 'necalibrat'}`,
              e.vibOn != null && e.vibOff != null
                ? thr != null
                  ? `Prag: ${fmt(thr, 1)} mg. Merge.`
                  : 'Diferența e prea mică ca să fie de încredere (suport moale, motor foarte silențios sau mașină electrică): vibrațiile nu se folosesc.'
                : 'Ține telefonul în suport, pe loc, 15 s pentru fiecare.',
            ].join('\n')}
          />
          <View style={styles.actions}>
            <TextButton title={measuring === 'on' ? 'Se măsoară 15 s…' : 'Măsoară: motor pornit'} onPress={() => !measuring && void calibrate('on')} />
            <TextButton title={measuring === 'off' ? 'Se măsoară 15 s…' : 'Măsoară: motor oprit'} onPress={() => !measuring && void calibrate('off')} />
          </View>
        </>
      )}
    </Section>
  )
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingHorizontal: 16, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 6 },
  cell: { width: '33.3%', paddingHorizontal: 4, paddingVertical: 6 },
  cellValue: { color: colors.text, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cellUnit: { color: colors.muted, fontSize: 12, fontWeight: '400' },
  cellLabel: { color: colors.muted, fontSize: 11 },
  input: {
    color: colors.text,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.muted,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 15,
  },
})
