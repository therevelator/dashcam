import { Text } from 'react-native'
import { askFinish, setOffroad } from '../../lib/offroad'
import { type OffroadSettings, offroadTilt, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ChoiceRow, colors, Section, TextButton, ToggleRow } from '../ui'
import { DataConfig } from './DataConfig'
import { MapDownloads } from './MapDownloads'
import { ThemeChoice } from './MapScreen'

const degrees = (vs: number[]) => vs.map((value) => ({ value, label: `${value}°` }))

/** Setări → Condus → Offroad */
export function OffroadSection({ onOpen }: { onOpen?: () => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  return (
    <Section title={tr('Offroad')}>
      <ToggleRow
        label={tr('Mod Offroad')}
        hint={tr('Se pornește și din Acces rapid. E separat de condus: drumul normal intră în pauză, iar traseul se înregistrează aparte, fără semne și limite de viteză. Se termină cu Încheie. Aplicația trebuie să rămână deschisă pe ecran.')}
        value={o.enabled}
        onChange={(on) => {
          if (!on) return askFinish()
          setOffroad(true)
          onOpen?.()
        }}
      />
      {o.enabled && onOpen && <TextButton title={tr('Deschide ecranul Offroad')} onPress={onOpen} />}
      <OffroadOptions />
    </Section>
  )
}

/** Toate opțiunile Offroad, aceleași în Setări și pe ecranul Offroad: un singur loc de învățat. */
export function OffroadOptions({ onOpenObd }: { onOpenObd?: () => void }) {
  const s = useSettings()
  const o = s.offroad
  const mph = s.speedUnit === 'mph'
  const set = (patch: Partial<OffroadSettings>) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
  return (
    <>
      <Group title={tr('Harta')} />
      <MapDownloads />
      <ThemeChoice />
      <Group title={tr('Telefonul și avertizările')} />
      <ChoiceRow
        label={tr('Unde stă telefonul')}
        hint={tr('Ruliul, tangajul și busola telefonului sunt bune doar cu telefonul fix în suport. În buzunar, pe scaun sau în mână se opresc, cu tot cu avertizarea de răsturnare, iar direcția vine din GPS, cât te miști. Aplicația trebuie să rămână deschisă, cu ecranul aprins.')}
        value={o.phoneIn}
        options={[
          { value: 'mount' as const, label: tr('În suport') },
          { value: 'free' as const, label: tr('În buzunar sau altundeva') },
        ]}
        onChange={(phoneIn) => set({ phoneIn })}
      />
      <ToggleRow
        label={tr('Traseul pornește singur')}
        hint={tr('La deschiderea ecranului Offroad. Îl închei tu, din același ecran.')}
        value={o.autoTrack}
        onChange={(autoTrack) => set({ autoTrack })}
      />
      <ToggleRow
        label={tr('Anunță obstacolele marcate')}
        hint={tr('Bip și mesaj când te apropii de un obstacol din față, doar cât e pornit Offroad.')}
        value={o.obstacleAlerts}
        onChange={(obstacleAlerts) => set({ obstacleAlerts })}
      />
      {o.obstacleAlerts && (
        <ChoiceRow
          label={tr('De la ce distanță')}
          value={o.obstacleM}
          options={[50, 100, 200, 300].map((value) => ({ value, label: mph ? `${Math.round((value * 3.28084) / 10) * 10} ft` : `${value} m` }))}
          onChange={(obstacleM) => set({ obstacleM })}
        />
      )}
      {offroadTilt(o) && (
        <>
          <ToggleRow
            label={tr('Avertizare de răsturnare')}
            hint={tr('Merge cât înregistrezi un traseu sau ești pe ecranul Offroad, după ce pui înclinometrul la zero. Oprită: fără bip și fără mesaj, unghiurile rămân pe ecran.')}
            value={o.tiltAlerts}
            onChange={(tiltAlerts) => set({ tiltAlerts })}
          />
          <ChoiceRow
            label={tr('Înclinare laterală maximă')}
            hint={tr('Atenție de la 70% din valoare, alarmă de la valoarea întreagă. Limita reală depinde de mașină, încărcătură, teren și viteză: alege una sub cea din manual.')}
            value={o.rollLimit}
            options={degrees([20, 25, 30, 35, 40])}
            onChange={(rollLimit) => set({ rollLimit })}
          />
          <ChoiceRow label={tr('Urcare / coborâre maximă')} value={o.pitchLimit} options={degrees([25, 30, 35, 40, 45])} onChange={(pitchLimit) => set({ pitchLimit })} />
        </>
      )}
      <Group title={tr('Ce se vede pe ecran')} />
      <DataConfig onOpenObd={onOpenObd} />
    </>
  )
}

const Group = ({ title }: { title: string }) => <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 12 }}>{title}</Text>
