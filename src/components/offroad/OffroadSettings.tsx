import { stopBacktrack, stopTrail } from '../../lib/offroad'
import { type OffroadSettings, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ChoiceRow, Section, TextButton, ToggleRow } from '../ui'

const degrees = (vs: number[]) => vs.map((value) => ({ value, label: `${value}°` }))

/** Setări → Condus → Offroad */
export function OffroadSection({ onOpen }: { onOpen?: () => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  const mph = s.speedUnit === 'mph'
  const set = (patch: Partial<OffroadSettings>) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
  return (
    <Section title={tr('Offroad')}>
      <ToggleRow
        label={tr('Mod Offroad')}
        hint={tr('Ecranul Offroad apare în Acces rapid și în bara de jos a panoului de bord. Camera înregistrează în continuare. Aplicația trebuie să rămână deschisă pe ecran.')}
        value={o.enabled}
        onChange={(enabled) => {
          // traseul în curs se salvează, nu rămâne agățat
          if (!enabled) {
            stopBacktrack()
            stopTrail()
          }
          set({ enabled })
        }}
      />
      {o.enabled && (
        <>
          {onOpen && <TextButton title={tr('Deschide ecranul Offroad')} onPress={onOpen} />}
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
    </Section>
  )
}
