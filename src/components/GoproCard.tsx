import { useState } from 'react'
import { Alert } from 'react-native'
import { t, useLang } from '../i18n'
import { type GoproClip, goproClips, goproCopy, goproCopyStop, goproDelete, useGoproState } from '../lib/gopro/gopro'
import { formatBytes } from '../lib/storage'
import { Row, TextButton } from './ui'

const PAGE = 20

/** Ora de pe ceasul camerei (e scrisă ca oră locală, fără fus). */
function when(at: number) {
  const d = new Date(at * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

/** Setări → GoPro: spațiul de pe cardul camerei și filmările de pe el, cu copiere și ștergere. */
export function GoproCard() {
  useLang()
  const st = useGoproState()
  const [list, setList] = useState<GoproClip[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
    } catch (e) {
      Alert.alert('GoPro', (e as Error)?.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }
  const load = async () => setList(await goproClips())
  const remove = (c: GoproClip) =>
    Alert.alert(t('Ștergi filmarea de pe GoPro?'), `${when(c.at)} · ${formatBytes(c.size)}\n${t('Nu se poate recupera.')}`, [
      { text: t('Renunță'), style: 'cancel' },
      {
        text: t('Șterge'),
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await goproDelete(c)
            await load()
          }),
      },
    ])

  const free = st.camera?.free
  return (
    <>
      <Row
        label={t('Spațiu pe cardul GoPro')}
        hint={
          free == null
            ? t('Apare când camera e conectată.')
            : [t('{0} liberi', { 0: formatBytes(free) }), st.camera?.minutesLeft != null ? t('{0} min de filmare', { 0: st.camera.minutesLeft }) : null].filter(Boolean).join(' · ')
        }
      />
      {st.copying ? (
        <Row label={t('Se copiază pe telefon: {0}%', { 0: Math.round(st.copying.done * 100) })}>
          <TextButton title={t('Oprește')} onPress={() => goproCopyStop()} />
        </Row>
      ) : st.waiting ? (
        <Row label={t('Așteaptă copierea: {0}', { 0: st.waiting })} hint={t('Pornește singură când camera e conectată prin Wi-Fi și nu filmează.')} />
      ) : null}
      <Row
        label={t('Filmările de pe card')}
        hint={t('Pe cardul microSD din cameră, în folderul DCIM. Aici le poți copia pe telefon sau șterge, cât camera nu filmează.')}
      >
        <TextButton title={busy ? t('Se încarcă…') : list ? t('Reîncarcă') : t('Arată')} onPress={() => void run(load)} />
      </Row>
      {list && !list.length ? <Row label={t('Nicio filmare pe card')} /> : null}
      {list?.slice(0, shown).map((c) => (
        <Row
          key={`${c.key}-${c.at}`}
          label={when(c.at)}
          hint={[formatBytes(c.size), c.keep ? t('impact / salvată') : null, c.copied ? t('copiată') : null, c.mine ? null : t('nu o șterge bucla')].filter(Boolean).join(' · ')}
        >
          {c.copied ? null : (
            <TextButton
              title={t('Copiază')}
              onPress={() =>
                void run(async () => {
                  await goproCopy(c)
                  await load()
                })
              }
            />
          )}
          <TextButton title={t('Șterge')} danger onPress={() => remove(c)} />
        </Row>
      ))}
      {list && list.length > shown ? <TextButton title={t('Arată mai multe')} onPress={() => setShown(shown + PAGE)} /> : null}
    </>
  )
}
