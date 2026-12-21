import { useState } from 'react'
import { Alert, Linking, Platform } from 'react-native'
import type { GoproFound } from '../../modules/dashcam-storage/src/gopro'
import { t, useLang } from '../i18n'
import { goproAvailable, goproForget, goproPair, goproRetry, goproScan, goproTest, goproVideoChanged, useGoproState } from '../lib/gopro/gopro'
import { obdEnsurePermission } from '../lib/obd/obd'
import { updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, Row, Section, TextButton, ToggleRow } from './ui'

/** Setări → GoPro: împerecherea, starea camerei, imaginea live, internetul. */
export function GoproSection() {
  useLang()
  const g = useSettings().gopro
  const st = useGoproState()
  const [found, setFound] = useState<GoproFound[]>([])
  const [busy, setBusy] = useState<'scan' | 'pair' | 'test' | null>(null)
  const ios = Platform.OS === 'ios'
  const set = (patch: Partial<typeof g>) => updateSettings((x) => ({ ...x, gopro: { ...x.gopro, ...patch } }))

  if (!goproAvailable())
    return (
      <Section title={t('GoPro (camera din spate)')}>
        <Row label={t('Indisponibil în această versiune')} hint={t('Partea pentru GoPro lipsește din build. Instalează versiunea nouă a aplicației.')} />
      </Section>
    )

  const scan = async () => {
    // aceeași permisiune ca la adaptorul OBD: Dispozitive din apropiere
    if (!(await obdEnsurePermission(true))) {
      Alert.alert('GoPro', t('Fără permisiunea „Dispozitive din apropiere” camera nu poate fi găsită.'))
      return
    }
    setBusy('scan')
    try {
      const list = await goproScan()
      setFound(list)
      if (!list.length)
        Alert.alert('GoPro', t('Nicio cameră găsită. Pe GoPro deschide Connections → Connect New Device → GoPro App și închide aplicația GoPro de pe telefon.'))
    } catch (e) {
      Alert.alert('GoPro', (e as Error)?.message ?? String(e))
    } finally {
      setBusy(null)
    }
  }

  const pair = async (d: GoproFound) => {
    setBusy('pair')
    try {
      await goproPair(d.address)
      setFound([])
    } catch (e) {
      Alert.alert('GoPro', (e as Error)?.message ?? String(e))
    } finally {
      setBusy(null)
    }
  }

  const test = async () => {
    setBusy('test')
    try {
      await goproTest()
      Alert.alert('GoPro', t('Totul merge: camera a filmat și a marcat un moment. Clipul de probă e pe cardul ei.'))
    } catch (e) {
      Alert.alert('GoPro', (e as Error)?.message ?? String(e))
    } finally {
      setBusy(null)
    }
  }

  const setVideo = (patch: Partial<Pick<typeof g, 'res' | 'fps' | 'loop'>>) => {
    set(patch)
    goproVideoChanged()
  }

  const cam = st.camera
  const camText = cam
    ? [
        cam.recording ? t('filmează') : t('pregătit'),
        st.video,
        cam.looping ? t('buclă') : null,
        cam.battery != null ? t('baterie {0}%', { 0: cam.battery }) : null,
        cam.minutesLeft != null ? t('{0} min libere pe card', { 0: cam.minutesLeft }) : null,
        st.via === 'ble' ? 'Bluetooth' : 'Wi-Fi',
      ]
        .filter(Boolean)
        .join(' · ')
    : null
  const wifiText = {
    off: t('Oprit'),
    join: t('Se leagă… Acceptă fereastra telefonului, dacă apare.'),
    ready: t('Conectat'),
    manual: t('Alege rețeaua camerei din Setările telefonului → Wi-Fi'),
    failed: t('Nu s-a putut lega. Apasă „Reîncearcă”.'),
  }[st.wifi]

  return (
    <>
      <Section title={t('GoPro (camera din spate)')}>
        <ToggleRow
          label={t('Filmează și cu GoPro')}
          hint={t('GoPro pornește și se oprește odată cu telefonul. La impact, frână bruscă sau salvare, momentul e marcat în filmare (HiLight). Filmarea rămâne pe cardul camerei. În Parcare GoPro nu filmează.')}
          value={g.enabled}
          onChange={(enabled) => {
            if (enabled && !g.address) void scan()
            else set({ enabled })
          }}
        />
        {g.address ? (
          <>
            <Row
              label={g.name || 'GoPro'}
              hint={
                !g.enabled
                  ? t('Împerecheată, oprită din comutatorul de sus')
                  : (camText ?? st.error ?? (st.link === 'off' ? t('Se conectează pe ecranul camerei, în modurile de condus') : t('se conectează…')))
              }
            />
            {g.enabled && st.link === 'ready' ? (
              <Row label={t('Probă')} hint={t('Filmează 5 secunde pe GoPro, marchează un moment și se oprește.')}>
                <TextButton title={busy === 'test' ? t('Se testează…') : t('Testează')} onPress={() => !busy && void test()} />
              </Row>
            ) : null}
            <ToggleRow
              label={t('Imaginea live de la GoPro')}
              hint={
                ios
                  ? t('Cere Wi-Fi-ul camerei. Fără el, pornirea și marcajele merg prin Bluetooth, iar internetul telefonului nu e atins.')
                  : t('Telefonul se leagă la Wi-Fi-ul camerei doar pentru imagine. Fără ea, totul merge prin Bluetooth.')
              }
              value={g.preview}
              onChange={(preview) => {
                set({ preview })
                goproRetry()
              }}
            />
            {g.enabled && g.preview ? (
              <Row label={t('Wi-Fi-ul camerei')} hint={wifiText}>
                <TextButton title={t('Reîncearcă')} onPress={goproRetry} />
              </Row>
            ) : null}
            {g.preview && g.ssid && st.wifi !== 'ready' && (ios || st.wifi === 'manual' || st.wifi === 'failed') ? (
              <>
                <Row label={t('Rețea: {0}', { 0: g.ssid })} hint={t('Parola: {0}', { 0: g.password || '?' })} />
                <TextButton title={t('Deschide setările telefonului')} onPress={() => (ios ? Linking.openSettings() : Linking.sendIntent('android.settings.WIFI_SETTINGS')).catch(() => {})} />
              </>
            ) : null}
            <ChoiceRow
              label={t('Rezoluție GoPro')}
              hint={t('Se aplică pe cameră înainte să pornească filmarea; dacă filmează deja, la următoarea pornire.')}
              value={g.res}
              options={[
                { value: 'camera' as const, label: t('Ca pe cameră') },
                { value: '4k' as const, label: '4K' },
                { value: '2.7k' as const, label: '2.7K' },
                { value: '1440' as const, label: '1440p' },
                { value: '1080' as const, label: '1080p' },
              ]}
              onChange={(res) => setVideo({ res })}
            />
            <ChoiceRow
              label={t('Cadre pe secundă GoPro')}
              hint={t('Pe o cameră setată PAL, 30 și 60 devin 25 și 50. La 4K cu 60 de cadre imaginea live poate lipsi cât filmează.')}
              value={g.fps}
              options={[
                { value: 'camera' as const, label: t('Ca pe cameră') },
                { value: 30 as const, label: '30' },
                { value: 60 as const, label: '60' },
              ]}
              onChange={(fps) => setVideo({ fps })}
            />
            <ChoiceRow
              label={t('Buclă pe cardul GoPro')}
              hint={t('Camera păstrează ultimele minute alese și scrie peste cele mai vechi. La impact sau salvare, aplicația închide bucla după 20 s, ca să rămână pe card, și pornește alta. La fel, ultima buclă rămâne la fiecare oprire. „Tot cardul” scrie peste vechi abia când cardul e plin, dar acolo impactul doar se marchează. „Fără” filmează normal, până se umple cardul. Pe buclă camera nu stabilizează imaginea.')}
              value={g.loop}
              options={[
                { value: 'camera' as const, label: t('Ca pe cameră') },
                { value: 'off' as const, label: t('Fără') },
                { value: 5 as const, label: '5 min' },
                { value: 20 as const, label: '20 min' },
                { value: 60 as const, label: '60 min' },
                { value: 120 as const, label: '120 min' },
                { value: 'max' as const, label: t('Tot cardul') },
              ]}
              onChange={(loop) => setVideo({ loop })}
            />
            <Row
              label={t('Unde sunt filmările GoPro')}
              hint={t('Pe cardul microSD din cameră, în folderul DCIM/100GOPRO (sau 101GOPRO…). Nu ocupă loc pe telefon și nu apar în Clipuri. Le copiezi cu un cititor de carduri, prin cablu USB sau cu aplicația GoPro. Filmările telefonului rămân separat, în Clipuri.')}
            />
            <TextButton title={t('Uită camera')} danger onPress={goproForget} />
          </>
        ) : (
          <TextButton title={busy === 'scan' ? t('Se caută…') : t('Caută camera')} onPress={() => !busy && void scan()} />
        )}
        {found.map((d) => (
          <Row key={d.address} label={d.name} hint={busy === 'pair' ? t('Se împerechează… Acceptă cererea de pe telefon.') : undefined}>
            <TextButton title={t('Conectează')} onPress={() => !busy && void pair(d)} />
          </Row>
        ))}
      </Section>
      <Section title={t('Cum conectezi camera')}>
        <Row
          label={t('1. Pregătește camera')}
          hint={t('Pe GoPro glisează în jos și alege Connections → Connect New Device → GoPro App. Închide aplicația GoPro de pe telefon.')}
        />
        <Row label={t('2. Împerechează')} hint={t('Apasă „Caută camera”, apoi „Conectează” și acceptă cererea Bluetooth a telefonului. Se face o singură dată.')} />
        <Row
          label={t('3. Imaginea live')}
          hint={
            ios
              ? t('După împerechere, alege rețeaua camerei în Setări → Wi-Fi, cu parola afișată mai sus. iPhone-ul o ține minte.')
              : t('Android întreabă o dată dacă se poate lega la Wi-Fi-ul camerei. Acceptă. Pe Android 9 și mai vechi, alege rețeaua de mână din Setări → Wi-Fi.')
          }
        />
        <Row
          label={t('Internetul telefonului')}
          hint={
            ios
              ? t('Cu iPhone-ul pe Wi-Fi-ul camerei, Live, Telegram și harta au nevoie de date mobile. Dacă internetul cade: Setări → Wi-Fi → (i) lângă rețeaua camerei → Configurare IP → Manual, IP 10.5.5.100, mască 255.255.255.0, Router gol.')
              : t('Android folosește Wi-Fi-ul camerei doar pentru GoPro; Live, Telegram și celelalte aplicații merg pe date mobile. Alt Wi-Fi (acasă, hotspotul mașinii, Android Auto fără fir) se poate întrerupe cât e pornită imaginea.')
          }
        />
        <Row
          label={t('Alimentare și card')}
          hint={t('Ține camera pe un încărcător USB de mașină. Când cardul se umple, filmarea se oprește; pentru filmare fără sfârșit alege mai sus o buclă.')}
        />
      </Section>
    </>
  )
}
