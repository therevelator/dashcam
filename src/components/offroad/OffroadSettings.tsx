import { Text } from 'react-native'
import { askFinish, setOffroad } from '../../lib/offroad'
import { driveOf, gripLimit } from '../../lib/offroad4x4'
import { useOfflineNav } from '../../lib/map/offline'
import { navSupported } from '../../lib/nav/engine'
import { type OffroadSettings, offroadTilt, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ChoiceRow, colors, Section, TextButton, ToggleRow } from '../ui'
import { CarChoice } from './CarChoice'
import { DataConfig } from './DataConfig'
import { MapDownloads, NavDownload } from './MapDownloads'
import { ThemeChoice } from './MapScreen'

const ANGLES = [15, 20, 25, 30, 35, 40, 45].map((value) => ({ value, label: `${value}°` }))

/** Setări → La volan → Offroad */
export function OffroadSection({ onOpen, onDownloads }: { onOpen?: () => void; /** în Setări hărțile se descarcă din pagina Sistem */ onDownloads?: () => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  return (
    <Section title={tr('Offroad')}>
      <ToggleRow
        label={tr('Mod Offroad')}
        hint={tr('Se pornește și din Acces rapid. E separat de condus: drumul normal intră în pauză, iar traseul se înregistrează aparte, fără semne și limite de viteză. Se termină cu Stop. Merge și cu altă aplicație deschisă sau cu ecranul stins; pe iPhone fără filmare.')}
        value={o.enabled}
        onChange={(on) => {
          if (!on) return askFinish()
          setOffroad(true)
          onOpen?.()
        }}
      />
      {o.enabled && onOpen && <TextButton title={tr('Deschide ecranul Offroad')} onPress={onOpen} />}
      <OffroadOptions onDownloads={onDownloads} />
    </Section>
  )
}

/** Toate opțiunile Offroad, aceleași în Setări și pe ecranul Offroad: un singur loc de învățat. */
export function OffroadOptions({ onOpenObd, onDownloads }: { onOpenObd?: () => void; onDownloads?: () => void }) {
  const s = useSettings()
  const o = s.offroad
  const mph = s.speedUnit === 'mph'
  const drive = driveOf(o)
  const navFile = useOfflineNav().file
  const set = (patch: Partial<OffroadSettings>) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
  return (
    <>
      <Group title={tr('Mașina ta')} />
      <CarChoice />
      <Group title={tr('Harta')} />
      {onDownloads ? <TextButton title={tr('Descarcă harta României')} onPress={onDownloads} /> : <MapDownloads />}
      <ThemeChoice />
      <Group title={tr('Telefonul și avertizările')} />
      <ChoiceRow
        label={tr('Unde stă telefonul')}
        hint={tr('Ruliul, tangajul și busola telefonului sunt bune doar cu telefonul fix în suport. În buzunar, pe scaun sau în mână se opresc, cu tot cu avertizarea de răsturnare, iar direcția vine din GPS, cât te miști. La fiecare intrare în Offroad se pune singur pe În suport, iar ecranul nu se mai rotește cât merge traseul.')}
        value={o.phoneIn}
        options={[
          { value: 'mount' as const, label: tr('În suport') },
          { value: 'free' as const, label: tr('În buzunar sau altundeva') },
        ]}
        onChange={(phoneIn) => set({ phoneIn, held: null })}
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
      <ToggleRow
        label={tr('Anunță când e recomandat 4x4')}
        hint={tr('Mesaj și bip când panta măsurată pe ultimii 40 m trece de cât poate urca o mașină cu o singură punte motoare. Pragul depinde de drum, din harta României descărcată: {0}% pe drum tare, {1}% pe pietriș, {2}% pe drum neasfaltat amestecat, {3}% pe pământ, {4}% pe pământ moale. Fără hartă, {1}%. Sunt valori calculate pentru drum ud și anvelope obișnuite; noroiul și zăpada cer 4x4 și mai devreme. Are nevoie de barometru sau de înclinometrul pus la zero.', { 0: gripLimit('paved', drive), 1: gripLimit('gravel', drive), 2: gripLimit('mixed', drive), 3: gripLimit('earth', drive), 4: gripLimit('soft', drive) })}
        value={o.fourByFour}
        onChange={(fourByFour) => set({ fourByFour })}
      />
      {offroadTilt(o) && (
        <>
          <ToggleRow
            label={tr('Ecran roșu la înclinare')}
            hint={tr('Tot ecranul pulsează roșu, dar vezi prin el, de la unghiul ales mai jos. Merge cât înregistrezi un traseu sau ești pe ecranul Offroad, după ce pui înclinometrul la zero.')}
            value={o.tiltAlerts}
            onChange={(tiltAlerts) => set({ tiltAlerts })}
          />
          <ToggleRow
            label={tr('Alarmă cu sunet la înclinare')}
            hint={tr('Bip tare de la același unghi. Se pornește și de pe ecranul Offroad, din butonul de sub ruliu și tangaj.')}
            value={o.tiltSound}
            onChange={(tiltSound) => set({ tiltSound })}
          />
          <ChoiceRow
            label={tr('Unghi de alertă în lateral (ruliu)')}
            hint={tr('De aici pornesc ecranul roșu și alarma. Limita reală depinde de mașină, încărcătură, teren și viteză: alege una sub cea din manual.')}
            value={o.rollLimit}
            options={ANGLES}
            onChange={(rollLimit) => set({ rollLimit })}
          />
          <ChoiceRow label={tr('Unghi de alertă la urcare și coborâre (tangaj)')} value={o.pitchLimit} options={ANGLES} onChange={(pitchLimit) => set({ pitchLimit })} />
        </>
      )}
      <Group title={tr('Ce se vede pe ecran')} />
      <ToggleRow
        label={tr('Vârfuri peste imaginea camerei și pe harta 3D')}
        hint={tr('Vârfuri, dealuri, lacuri, refugii și altele, în direcția lor. Aplicația nu știe ce e ascuns după un deal: un loc arătat poate să nu se vadă.')}
        value={s.nav.sights}
        onChange={(sights) => updateSettings((x) => ({ ...x, nav: { ...x.nav, sights } }))}
      />
      {s.nav.sights && !navFile && (
        <>
          <Text style={{ color: colors.orange, fontSize: 13, fontWeight: '600' }}>{navSupported() ? tr('Încă nu apar: numele și înălțimile vârfurilor stau în fișierul de navigație, separat de harta României.') : tr('Versiunea asta a aplicației nu poate arăta vârfurile.')}</Text>
          {navSupported() && <NavDownload />}
        </>
      )}
      <DataConfig onOpenObd={onOpenObd} />
    </>
  )
}

const Group = ({ title }: { title: string }) => <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 12 }}>{title}</Text>
