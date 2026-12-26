import { useState } from 'react'
import { Alert, Platform, View } from 'react-native'
import * as Location from 'expo-location'
import { askWhoSees } from '../lib/liveAsk'
import { telegramReady } from '../lib/telegram'
import { type SurveillanceSettings, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, Row, Section, TextButton, ToggleRow } from './ui'
import { t, useLang } from '../i18n'

/**
 * Setări → Live și Supraveghere: pentru când dai mașina altcuiva (care știe: pe ecran apare un semn discret).
 * Doar în acest mod pleacă pe Telegram alerte și la condus.
 */
export function SurveillanceSection() {
  useLang()
  const s = useSettings()
  const v = s.surveillance
  const set = (patch: Partial<SurveillanceSettings>) => updateSettings((x) => ({ ...x, surveillance: { ...x.surveillance, ...patch } }))
  const [busy, setBusy] = useState(false)
  const tgOk = telegramReady(s.telegram)
  const mph = s.speedUnit === 'mph'

  const turnOn = (on: boolean) => {
    if (!on) return set({ enabled: false })
    const msg = t('Cine conduce trebuie să știe: pe ecranul camerei apare semnul „Supraveghere”. Pe Telegram pleacă linkul Live, poziția pe hartă, alertele alese și raportul la final de drum.')
    Alert.alert(
      t('Pornești Supravegherea?'),
      tgOk ? msg : `${msg}\n\n${t('Atenție: Telegram nu e setat încă (Setări → Telegram), deci nu va pleca nimic până nu pui token-ul și Chat ID-ul.')}`,
      [
        { text: t('Anulează'), style: 'cancel' },
        { text: t('Pornește'), onPress: () => askWhoSees(() => set({ enabled: true })) },
      ],
    )
  }

  const setCenter = async () => {
    setBusy(true)
    try {
      const perm = await Location.requestForegroundPermissionsAsync()
      if (!perm.granted) throw new Error(t('fără permisiunea de locație'))
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      set({ zoneLat: +p.coords.latitude.toFixed(6), zoneLon: +p.coords.longitude.toFixed(6), zoneOn: true })
    } catch (e) {
      Alert.alert(t('Supraveghere'), t('Nu am putut citi poziția: {0}', { 0: (e as Error).message }))
    } finally {
      setBusy(false)
    }
  }

  const speedOpts = [0, 50, 70, 90, 100, 110, 120, 130, 140, 150, 160].map((k) => ({
    value: k,
    label: k === 0 ? t('Oprit') : mph ? `${Math.round(k / 1.609)} mph` : `${k} km/h`,
  }))

  return (
    <Section title={t('Supraveghere')}>
      <ToggleRow
        label={t('Mod Supraveghere')}
        hint={t('Pentru când dai mașina altcuiva. Cât e pornit: Live mereu activ (cu linkul public), poziția pe hartă în Telegram, alertele de mai jos și raportul la final de drum. Doar în acest mod pleacă pe Telegram mesaje și la condus. Pe ecranul camerei apare un semn discret „Supraveghere”, ca șoferul să știe.')}
        value={v.enabled}
        onChange={turnOn}
      />
      {s.telegram.enabled && !tgOk && <Row label={t('Telegram nesetat')} hint={t('Fără token și Chat ID nu pleacă nimic. Setări → Telegram.')} />}
      <ChoiceRow
        label={t('Alertă la viteză peste')}
        hint={t('Alerta pleacă după câteva secunde peste prag (nu la o depășire de o clipă); la final vine și viteza maximă a episodului, fără sunet.')}
        value={v.speedKmh}
        options={speedOpts}
        onChange={(speedKmh) => set({ speedKmh })}
      />
      {v.speedKmh > 0 && (
        <ChoiceRow
          label={t('Cât timp peste prag')}
          value={v.speedHoldSec}
          options={[5, 10, 20, 30].map((x) => ({ value: x, label: `${x} s` }))}
          onChange={(speedHoldSec) => set({ speedHoldSec })}
        />
      )}
      <ToggleRow
        label={t('Alertă la ieșirea din zonă')}
        hint={
          v.zoneLat != null && v.zoneLon != null
            ? t('Centrul: {0}, {1}. Alertă când mașina iese din cerc, mesaj fără sunet când revine.', { 0: v.zoneLat.toFixed(5), 1: v.zoneLon.toFixed(5) })
            : t('Setează întâi centrul zonei (butonul de mai jos, cu telefonul acolo).')
        }
        value={v.zoneOn && v.zoneLat != null}
        onChange={(zoneOn) => (zoneOn && v.zoneLat == null ? void setCenter() : set({ zoneOn }))}
      />
      <ChoiceRow
        label={t('Raza zonei')}
        value={v.zoneKm}
        options={[2, 5, 10, 20, 30, 50, 100, 200].map((x) => ({ value: x, label: mph ? `${Math.round(x / 1.609)} mi` : `${x} km` }))}
        onChange={(zoneKm) => set({ zoneKm })}
      />
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        <TextButton title={busy ? t('Se citește poziția…') : t('Centrul zonei = poziția de acum')} onPress={() => void setCenter()} />
      </View>
      <ToggleRow
        label={t('Frânări, accelerări și viraje bruște')}
        hint={t('Cel mult o alertă pe minut; cele din pauză intră în următoarea.')}
        value={v.harsh}
        onChange={(harsh) => set({ harsh })}
      />
      <ToggleRow
        label={t('Impact / posibil accident')}
        hint={t('Alertă imediată cu locul, linkul Live și clipul scurt. Un accident probabil trimite alerta și fără Supraveghere.')}
        value={v.impact}
        onChange={(impact) => set({ impact })}
      />
      <ToggleRow
        label={t('Raport la final de drum')}
        hint={t('Traseul (link Google Maps), scorul, viteza maximă și medie, opririle cu ora și locul, evenimentele, plus PDF-ul drumului.')}
        value={v.report}
        onChange={(report) => set({ report })}
      />
      <ToggleRow
        label={t('Poziție live pe hartă în Telegram')}
        hint={t('Harta din chat se mișcă singură, cu viteza pe butonul de sub ea.')}
        value={v.liveLocation}
        onChange={(liveLocation) => set({ liveLocation })}
      />
      <ToggleRow
        label={t('GPS pierdut / revenit')}
        hint={t('După 3 minute fără poziție.')}
        value={s.telegram.events.gpsLost !== false}
        onChange={(gpsLost) => updateSettings((x) => ({ ...x, telegram: { ...x.telegram, events: { ...x.telegram.events, gpsLost } } }))}
      />
      <Row
        label={t('De știut')}
        hint={
          Platform.OS === 'android'
            ? t('Cât filmezi sau ești în Parcare, merge și cu altă aplicație deschisă sau cu ecranul stins. Butonul „Alerte oprite” de pe ecran oprește doar bipurile, nu și mesajele Supravegherii. Video-ul la condus se pornește mai sus, la Live.')
            : t('Pe iPhone pagina Live nu există (camera nu merge în fundal); alertele, poziția pe hartă și raportul merg, în timpul drumului și cu altă aplicație deschisă.')
        }
      />
    </Section>
  )
}
