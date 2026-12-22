import { setOffroad } from '../../lib/offroad'
import { type OffroadSettings, offroadTilt, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ChoiceRow, Section, TextButton, ToggleRow } from '../ui'
import { MapDownloads } from './MapDownloads'
import { ThemeChoice } from './MapScreen'

const degrees = (vs: number[]) => vs.map((value) => ({ value, label: `${value}°` }))

/** Setări → Condus → Offroad */
export function OffroadSection({ onOpen }: { onOpen?: () => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  const mph = s.speedUnit === 'mph'
  const set = (patch: Partial<OffroadSettings>) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
  const show = (patch: Partial<OffroadSettings['show']>) => set({ show: { ...o.show, ...patch } })
  const mount = o.phoneIn === 'mount'
  return (
    <Section title={tr('Offroad')}>
      <ToggleRow
        label={tr('Mod Offroad')}
        hint={tr('Se pornește și din Acces rapid. Ecranul Offroad apare și în bara de jos a panoului de bord. Camera înregistrează în continuare. Aplicația trebuie să rămână deschisă pe ecran.')}
        value={o.enabled}
        onChange={(on) => {
          setOffroad(on)
          if (on) onOpen?.()
        }}
      />
      {o.enabled && (
        <>
          {onOpen && <TextButton title={tr('Deschide ecranul Offroad')} onPress={onOpen} />}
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
          <MapDownloads />
          <ThemeChoice />
          {mount && <ToggleRow label={tr('Ruliu și tangaj')} hint={tr('Oprit: dispar de pe ecran, iar avertizarea de răsturnare nu mai merge.')} value={o.show.tilt} onChange={(tilt) => show({ tilt })} />}
          <ToggleRow label={tr('Altitudine')} value={o.show.altitude} onChange={(altitude) => show({ altitude })} />
          <ToggleRow label={tr('Viteză')} value={o.show.speed} onChange={(speed) => show({ speed })} />
          <ToggleRow label={tr('Lungimea traseului')} value={o.show.distance} onChange={(distance) => show({ distance })} />
          <ToggleRow label={tr('Cât ai urcat')} value={o.show.climb} onChange={(climb) => show({ climb })} />
          <ToggleRow
            label={tr('Date OBD')}
            hint={s.obd.enabled ? tr('Valorile alese pe ecranul OBD și problemele motorului. Merg și cu telefonul în buzunar.') : tr('Pornește întâi OBD-II din Setări → OBD-II.')}
            value={o.show.obd}
            onChange={(obd) => show({ obd })}
          />
          <ToggleRow
            label={tr('Traseul pornește singur')}
            hint={tr('La deschiderea ecranului Offroad. Îl închei tu, din același ecran.')}
            value={o.autoTrack}
            onChange={(autoTrack) => set({ autoTrack })}
          />
          <ToggleRow
            label={tr('Anunță obstacolele marcate')}
            hint={tr('Bip și mesaj când te apropii de un obstacol din față, pe orice ecran al aplicației.')}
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
                hint={tr('Merge cât înregistrezi un traseu sau ești pe ecranul Offroad, după ce pui înclinometrul la zero.')}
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
        </>
      )}
    </Section>
  )
}
