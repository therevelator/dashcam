import { useEffect, useState } from 'react'
import { Alert, Linking, Platform, StyleSheet, View } from 'react-native'
import { obdAvailable } from '../../modules/dashcam-storage/src/obd'
import { useEngineInfo } from '../hooks/useEngineDetect'
import { measureVibe, onVibe, startVibe, vibeThreshold } from '../lib/engineVibe'
import {
  obdBondedDevices,
  obdClearDtc,
  obdEnsurePermission,
  obdReadDtc,
  obdRestart,
  obdScanBle,
  obdTransport,
  obdFmt,
  obdUnit,
  obdValue,
  useObd,
} from '../lib/obd/obd'
import { metricLabel, PIDS } from '../lib/obd/pids'
import { dtcTitle } from '../lib/obd/engineHealth'
import { type ObdCarProfile, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, colors, FieldRow, Row, Section, TextButton, ToggleRow } from './ui'
import { locale, N_, t, useLang, decSep } from '../i18n'
import { Text, TextInput } from './scaled'

const STATUS_TEXT = {
  off: N_('Oprit'),
  connecting: N_('Conectare…'),
  init: N_('Inițializez adaptorul…'),
  ready: N_('Conectat, citesc date'),
  ecuOff: N_('Adaptor conectat, mașina nu răspunde (contact oprit?)'),
  error: N_('Eroare'),
} as const

const FUEL = [
  { value: 'petrol' as const, label: N_('Benzină') },
  { value: 'diesel' as const, label: N_('Motorină') },
  { value: 'ev' as const, label: N_('Electrică') },
  { value: 'unknown' as const, label: N_('Necunoscut') },
]

const fmt = (v: number, digits = 0) => v.toFixed(digits).replace('.', decSep())

/** Setări → OBD-II: adaptorul, starea, valorile live (doar ce are mașina), profilul, erorile. */
export function ObdSection({ onOpenObd }: { onOpenObd?: () => void } = {}) {
  useLang()
  const s = useSettings()
  const o = s.obd
  const st = useObd()
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))
  const [devices, setDevices] = useState(() => obdBondedDevices())
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<{ name: string; address: string; rssi: number; obd: boolean }[]>([])
  const [scanning, setScanning] = useState(false)
  const ios = Platform.OS === 'ios'
  const transport = obdTransport()
  const car = s.obd.cars.find((c) => c.id === o.activeCarId) ?? null
  const setCar = (id: string, patch: Partial<ObdCarProfile>) =>
    updateSettings((x) => ({ ...x, obd: { ...x.obd, cars: x.obd.cars.map((c) => (c.id === id ? { ...c, ...patch } : c)) } }))

  if (!obdAvailable())
    return (
      <Section title={t('OBD-II (date de la mașină)')}>
        <Row label={t('Indisponibil în această versiune')} hint={t('Modulul Bluetooth OBD lipsește din build. Instalează versiunea nouă a aplicației.')} />
      </Section>
    )

  const scan = async () => {
    setScanning(true)
    try {
      const list = await obdScanBle(8000)
      setFound(list)
      if (!list.length)
        Alert.alert(
          'OBD',
          t('Niciun dispozitiv BLE găsit. Adaptorul trebuie să fie în priza OBD cu contactul pus (LED aprins) și să nu fie conectat la altă aplicație. Pe Android, nu-l împerechea din Setările Bluetooth.'),
        )
    } catch (e) {
      Alert.alert('OBD', (e as Error)?.message ?? String(e))
    } finally {
      setScanning(false)
    }
  }

  const refresh = async () => {
    if (!(await obdEnsurePermission())) {
      Alert.alert('OBD', t('Fără permisiunea „Dispozitive din apropiere” adaptorul nu poate fi detectat.'))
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
    <Section title={t('OBD-II (date de la mașină)')}>
      <ToggleRow
        label={t('Folosește adaptorul OBD-II')}
        hint={t('Adaptor ELM327 Bluetooth: BLE („4.0”, ex. Vgate iCar Pro BLE, Veepeak BLE, OBDLink CX) sau clasic (Android). Compatibil cu orice mașină cu OBD-II (benzină din 2001, motorină din 2004, electrice). Se citesc doar valorile declarate de mașină, fără estimări.')}
        value={o.enabled}
        onChange={async (enabled) => {
          if (enabled && !(await obdEnsurePermission(transport === 'ble'))) {
            Alert.alert('OBD', t('Fără permisiunea „Dispozitive din apropiere” nu se poate comunica cu adaptorul.'))
            return
          }
          set({ enabled })
          if (enabled) setDevices(obdBondedDevices())
        }}
      />
      {o.enabled && (
        <>
          {!ios && (
            <ChoiceRow
              label={t('Tipul adaptorului')}
              hint={
                transport === 'ble'
                  ? t('BLE: NU se împerechează din Setările Bluetooth. Se caută de aici, cu adaptorul în priză și contactul pus.')
                  : t('Clasic: se împerechează o dată din Setările Bluetooth ale telefonului (PIN 1234 sau 0000), apoi se alege din listă.')
              }
              value={transport}
              options={[
                { value: 'ble' as const, label: t('Bluetooth LE (BLE / 4.0)') },
                { value: 'classic' as const, label: t('Bluetooth clasic') },
              ]}
              onChange={(tr2) => set({ transport: tr2, address: '', name: '' })}
            />
          )}
          {transport === 'ble' ? (
            <>
              <ChoiceRow
                label={t('Adaptorul')}
                hint={
                  found.length
                    ? t('Dispozitivele BLE găsite. Cele marcate (OBD) au nume de adaptor; cel mai apropiat e primul.')
                    : o.address
                      ? t('Adaptorul ales. Apasă Caută pentru altul.')
                      : t('Apasă „Caută adaptoare BLE”, cu adaptorul în priză și contactul pus.')
                }
                value={o.address}
                options={[
                  ...(o.address && !found.some((d) => d.address === o.address) ? [{ value: o.address, label: o.name || o.address }] : []),
                  ...found.map((d) => ({ value: d.address, label: `${d.name}${d.obd ? ' (OBD)' : ''} · ${d.rssi} dBm` })),
                ].concat(!o.address && !found.length ? [{ value: '', label: '—' }] : [])}
                onChange={(address) => {
                  const d = found.find((x) => x.address === address)
                  set({ address, name: d?.name ?? address, transport: 'ble' })
                }}
              />
              <View style={styles.actions}>
                <TextButton title={scanning ? t('Se caută… (8 s)') : t('Caută adaptoare BLE')} onPress={() => !scanning && void scan()} />
                {!!o.address && <TextButton title={t('Reconectează')} onPress={() => void obdRestart()} />}
                {!!onOpenObd && <TextButton title={t('Ecranul OBD (grafice)')} onPress={onOpenObd} />}
              </View>
            </>
          ) : (
            <>
              <ChoiceRow
                label={t('Adaptorul')}
                hint={
                  devices.length
                    ? t('Dispozitivele Bluetooth împerecheate cu telefonul.')
                    : t('Niciun dispozitiv împerecheat. Împerechează adaptorul din Setările Bluetooth (cu contactul pus), apoi apasă Reîncarcă.')
                }
                value={o.address}
                options={options.length ? options : [{ value: '', label: '—' }]}
                onChange={(address) => {
                  const d = devices.find((x) => x.address === address)
                  // un dispozitiv „doar BLE” (tip 2) apărut în lista de împerecheate merge pe BLE
                  set({ address, name: d?.name ?? address, transport: d?.type === 2 ? 'ble' : 'classic' })
                }}
              />
              <View style={styles.actions}>
                <TextButton title={t('Reîncarcă lista')} onPress={refresh} />
                <TextButton title={t('Setări Bluetooth')} onPress={() => Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => {})} />
                {!!o.address && <TextButton title={t('Reconectează')} onPress={() => void obdRestart()} />}
                {!!onOpenObd && <TextButton title={t('Ecranul OBD (grafice)')} onPress={onOpenObd} />}
              </View>
            </>
          )}
          <Row
            label={t('Stare: {0}', { 0: t(STATUS_TEXT[st.status]) })}
            hint={[
              st.message,
              st.device && t('Adaptor: {device}{0}', { device: st.device, 0: st.elm ? ` (${st.elm})` : '' }),
              st.protocol && t('Protocol: {protocol}', { protocol: st.protocol }),
              st.supported.length ? t('Mașina declară {length} PID-uri, se citesc {length2}', { length: st.supported.length, length2: st.polling.length }) : '',
              volt != null ? t('Baterie 12 V (la adaptor): {0} V', { 0: fmt(volt, 1) }) : '',
            ]
              .filter(Boolean)
              .join('\n')}
          />
          {live.length > 0 && (
            <View style={styles.grid}>
              {live.map(({ p, v }) => (
                <View key={p.key} style={styles.cell}>
                  <Text style={styles.cellValue}>
                    {obdFmt(p.key, v!)} <Text style={styles.cellUnit}>{obdUnit(p.key)}</Text>
                  </Text>
                  <Text style={styles.cellLabel}>{metricLabel(p)}</Text>
                </View>
              ))}
            </View>
          )}
          {car && (
            <>
              <FieldRow label={t('Mașina')} hint={[car.vin && `VIN ${car.vin}` /* i18n-ignore */, car.protocol].filter(Boolean).join(' · ') || t('Profil salvat după PID-urile și protocolul ei')}>
                <TextInput
                  value={car.name}
                  onChangeText={(name) => setCar(car.id, { name })}
                  placeholder={t('ex. Duster, BYD')}
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </FieldRow>
              <ChoiceRow
                label={t('Combustibil')}
                hint={t('Pentru consum: din PID 5E dacă mașina îl dă, altfel din debitul de aer doar la benzină (la motorină debitul de aer nu indică consumul, deci nu se afișează). Electrică: fără consum, cu % baterie dacă e PID 5B.')}
                value={car.fuel}
                options={FUEL}
                onChange={(fuel) => setCar(car.id, { fuel })}
              />
            </>
          )}
          {s.obd.cars.length > 1 && (
            <Row
              label={t('Alte mașini salvate')}
              hint={s.obd.cars
                .filter((c) => c.id !== o.activeCarId)
                .map((c) => `${c.name}${c.lastSeen ? t(' · văzută {0}', { 0: new Date(c.lastSeen).toLocaleDateString(locale()) }) : ''}`)
                .join('\n')}
            >
              <TextButton
                title={t('Șterge-le')}
                danger
                onPress={() => set({ cars: s.obd.cars.filter((c) => c.id === o.activeCarId) })}
              />
            </Row>
          )}
          <Row
            label={
              st.dtcReadAt
                ? st.dtcs.length + st.pendingDtcs.length
                  ? t('Erori motor: {length} memorate, {length2} în așteptare', { length: st.dtcs.length, length2: st.pendingDtcs.length })
                  : t('Erori motor: niciuna')
                : t('Erori motor: necitite încă')
            }
            hint={[...st.dtcs, ...st.pendingDtcs.map((c) => t('{c} (în așteptare)', { c }))]
              .map((c) => {
                const d = dtcTitle(c.slice(0, 5))
                return `${c}${d ? `: ${t(d)}` : ''}`
              })
              .join('\n')}
          />
          <View style={styles.actions}>
            <TextButton
              title={busy ? t('Se citesc…') : t('Citește erorile')}
              onPress={async () => {
                if (st.status !== 'ready') return Alert.alert('OBD', t('Mașina trebuie să răspundă (contact pus, adaptor conectat).'))
                setBusy(true)
                const r = await obdReadDtc(false).catch(() => null)
                setBusy(false)
                if (r == null) Alert.alert('OBD', t('Erorile nu au putut fi citite. Încearcă din nou.'))
              }}
            />
            {[...st.dtcs, ...st.pendingDtcs].length > 0 && (
              <>
                <TextButton
                  title={t('Caută codurile')}
                  onPress={() => Linking.openURL(`https://www.google.com/search?q=${encodeURIComponent([...st.dtcs, ...st.pendingDtcs].join(' '))}`)}
                />
                <TextButton
                  title={t('Șterge erorile')}
                  danger
                  onPress={() =>
                    Alert.alert(
                      t('Ștergi erorile?'),
                      t('Stinge martorul Check Engine și resetează testele de emisii. Dacă defectul e real, codul revine. Operațiunea se face cu motorul oprit și contactul pus.'),
                      [
                        { text: t('Renunță'), style: 'cancel' },
                        {
                          text: t('Șterge'),
                          style: 'destructive',
                          onPress: async () => {
                            const ok = await obdClearDtc().catch(() => false)
                            Alert.alert('OBD', ok ? t('Erorile au fost șterse.') : t('Mașina a refuzat ștergerea codurilor.'))
                          },
                        },
                      ],
                    )
                  }
                />
              </>
            )}
          </View>
          <ToggleRow label={t('Reconectare automată')} hint={t('La pornirea aplicației și când revine adaptorul / mașina.')} value={o.autoConnect} onChange={(autoConnect) => set({ autoConnect })} />
          <ToggleRow label={t('Widgeturile OBD pe ecranul principal')} hint={t('Valorile, aspectul și poziția se aleg pe ecranul OBD (pioneza de pe fiecare grafic).')} value={o.showInHud} onChange={(showInHud) => set({ showInHud })} />
          <ToggleRow label={t('Verifică erorile motorului')} hint={t('La conectare și la 5 minute; erorile noi apar pe ecran, în Jurnal și pe Telegram.')} value={o.checkDtc} onChange={(checkDtc) => set({ checkDtc })} />
          <ToggleRow
            label={t('Probleme motor pe ecran')}
            hint={t('Pictograma motorului pe ecranul camerei cu codul și recomandarea (Oprește acum / Poți continua), din coduri, martorul Check Engine și temperaturi / tensiune anormale. La problemele grave: 5 bipuri lipite, la volum maxim, o singură dată; ecranul se aprinde.')}
            value={o.engineAlerts !== false}
            onChange={(engineAlerts) => set({ engineAlerts })}
          />
          <ToggleRow
            label={t('Bipurile grave și cu Alerte oprite')}
            hint={t('Cele 5 bipuri de la o problemă gravă (supraîncălzire, ulei, rateuri) se aud chiar dacă ai oprit alertele din butonul Alerte. Pe Android merg pe volumul de alarmă, pus la maxim cât țin, deci se aud și cu sunetul media pe zero.')}
            value={o.criticalBeepsOverMute !== false}
            onChange={(criticalBeepsOverMute) => set({ criticalBeepsOverMute })}
          />
          <ChoiceRow
            label={t('Alertă baterie mașină sub')}
            hint={t('Cu motorul oprit (parcare). Adaptorul și modulul de parcare trag din baterie; clonele ELM327 nu intră în repaus, așa că la staționări lungi se recomandă deconectarea lui.')}
            value={o.lowVoltage}
            options={[0, 11.6, 11.8, 11.9, 12.0, 12.2].map((v) => ({ value: v, label: v ? `${fmt(v, 1)} V` : t('Oprit') }))}
            onChange={(lowVoltage) => set({ lowVoltage })}
          />
        </>
      )}
    </Section>
  )
}

/** Setări → Motor și Parcare automată: semnalele de motor pornit/oprit și calibrarea vibrațiilor. */
export function EngineSection() {
  useLang()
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
    if (v == null) return Alert.alert(t('Calibrare'), t('Accelerometrul nu a dat valori.'))
    set(which === 'on' ? { vibOn: v } : { vibOff: v })
  }
  const stateText = info.state === 'running' ? t('pornit') : info.state === 'off' ? t('oprit') : t('nedeterminat')

  return (
    <Section title={t('Motor și Parcare automată')}>
      <Row
        label={t('Motor acum: {stateText}', { stateText })}
        hint={t('{0}Telefonul e mereu în priză (modulul de parcare), deci încărcarea nu indică starea motorului. Se folosesc, în ordine: OBD-II, Bluetooth-ul mașinii, mersul din GPS, vibrațiile motorului; fără ele, timpul stat pe loc.', { 0: info.why ? `De ce: ${info.why}. ` : '' })}
      />
      <ToggleRow
        label={t('Comutare automată Parcare / Condus')}
        hint={t('Motor oprit: modul Parcare (supraveghere, înregistrare doar la evenimente). La plecare: modul de condus anterior. Dacă Parcarea e aleasă manual, revenirea pe condus se face doar când mașina se deplasează.')}
        value={e.autoParking}
        onChange={(autoParking) => set({ autoParking })}
      />
      <ChoiceRow
        label={t('Fără alte semne, Parcare după')}
        hint={t('Timpul de staționare după care se trece pe Parcare, când nu există OBD, Bluetooth sau vibrații. Cu acestea, trecerea e mai rapidă (~1 min).')}
        value={e.parkAfterMin}
        options={[3, 5, 10, 15, 20, 30].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(parkAfterMin) => set({ parkAfterMin })}
      />
      <ToggleRow
        label={t('Bluetooth-ul mașinii')}
        hint={
          s.autoRecord.btDevice
            ? t('Folosesc „{btDevice}” (din Pornire automată): conectat = contact pus.', { btDevice: s.autoRecord.btDevice })
            : t('Alege mașina în Pornire automată → Mașina mea (fără această alegere nu se folosește, ca să nu fie confundate căștile cu mașina).')
        }
        value={e.useBluetooth}
        onChange={(useBluetooth) => set({ useBluetooth })}
      />
      <ToggleRow
        label={t('OBD-II')}
        hint={t('Turația, tensiunea bateriei (≥ 13,2 V = alternator / DC-DC pornit, funcționează și la electrice) și ECU-ul care nu mai răspunde la contact luat. Cel mai sigur semnal.')}
        value={e.useObd}
        onChange={(useObd) => set({ useObd })}
      />
      <ToggleRow
        label={t('Vibrațiile motorului (accelerometru)')}
        hint={t('Telefonul din suport simte ralantiul. Fiecare mașină vibrează altfel: calibrează o dată cu motorul pornit (pe loc) și o dată oprit. Nu funcționează la mașinile electrice.')}
        value={e.vibration}
        onChange={(vibration) => set({ vibration })}
      />
      {e.vibration && (
        <>
          <Row
            label={t('Vibrații acum: {0} mg', { 0: liveVibe != null ? fmt(liveVibe, 1) : '…' })}
            hint={[
              t('Pornit: {0} · Oprit: {1}', { 0: e.vibOn != null ? `${fmt(e.vibOn, 1)} mg` : t('necalibrat'), 1: e.vibOff != null ? `${fmt(e.vibOff, 1)} mg` : t('necalibrat') }),
              e.vibOn != null && e.vibOff != null
                ? thr != null
                  ? t('Prag: {0} mg. Merge.', { 0: fmt(thr, 1) })
                  : t('Diferența e prea mică ca să fie de încredere (suport moale, motor foarte silențios sau mașină electrică): vibrațiile nu se folosesc.')
                : t('Ține telefonul în suport, pe loc, 15 s pentru fiecare.'),
            ].join('\n')}
          />
          <View style={styles.actions}>
            <TextButton title={measuring === 'on' ? t('Se măsoară 15 s…') : t('Măsoară: motor pornit')} onPress={() => !measuring && void calibrate('on')} />
            <TextButton title={measuring === 'off' ? t('Se măsoară 15 s…') : t('Măsoară: motor oprit')} onPress={() => !measuring && void calibrate('off')} />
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
