import { Ionicons } from '@expo/vector-icons'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { t, useLang } from '../../../i18n'
import { useObd } from '../../../lib/obd/obd'
import { useSettings } from '../../../lib/settings'
import type { HudProps } from '../types'
import { Dot, type Icon, Pill, T } from './parts'
import type { Skin } from './skins'

const BAD = '#ffb340'
const OPEN_MS = 7000

/** în mers = peste 8 km/h; pe loc = sub 3 km/h timp de 5 s (semaforul scurt nu desface bara) */
function useMoving(kmh: number | null) {
  const [moving, setMoving] = useState(false)
  const fast = kmh != null && kmh >= 8
  const slow = kmh == null || kmh < 3
  useEffect(() => {
    if (fast) setMoving(true)
    if (!slow) return
    const id = setTimeout(() => setMoving(false), 5000)
    return () => clearTimeout(id)
  }, [fast, slow])
  return moving
}

/**
 * Banda de sus. Compact: REC, camera (mod · obiectiv · rezoluție) și pictogramele de stare; ce nu e în
 * regulă apare singur, cu text. O atingere desface tot, 7 s. Complet: toate butoanele, ca în schițe.
 */
export function TopBar({ p, skin, u, kmh }: { p: HudProps; skin: Skin; u: number; kmh: number | null }) {
  useLang()
  const mode = useSettings().topBar
  const obd = useObd()
  const moving = useMoving(kmh)
  const [openAt, setOpenAt] = useState(0)
  useEffect(() => {
    if (!openAt) return
    const id = setTimeout(() => setOpenAt(0), OPEN_MS)
    return () => clearTimeout(id)
  }, [openAt])
  const always = mode === 'full' || (mode === 'auto' && !moving)
  const full = always || openAt > 0
  const d = p.deck
  const f = 13 * u
  // cât e desfăcută de mână, fiecare apăsare o mai ține deschisă
  const keep = (fn: () => void) => () => {
    if (openAt) setOpenAt(Date.now())
    fn()
  }
  const obdColor = obd.status === 'ready' ? (obd.dtcs.length ? BAD : skin.ok) : obd.status === 'error' || obd.status === 'off' ? '#ff6a5e' : BAD
  const obdText = obd.dtcs.length ? `OBD ⚠ ${obd.dtcs.length}` : 'OBD' // i18n-ignore
  const obdBad = p.obdOn != null && (obd.dtcs.length > 0 || obd.status === 'error')
  const gpsBad = !p.gps && !!p.gpsStale
  const text = (s: string, color = skin.text) => (
    <T size={f} color={color} weight="700">
      {s}
    </T>
  )
  const icon = (name: Icon, color: string, size = 15) => <Ionicons name={name} size={size * u} color={color} />
  const chev = (name: Icon = 'chevron-down') => icon(name, skin.muted, 12)

  const rec = (
    <Pill skin={skin} u={u} bg={p.isRecording ? skin.recBg : undefined} border={p.isRecording ? '#ff6b6b' : undefined}>
      <Dot size={8 * u} color={p.isRecording ? '#ffffff' : '#9aa4ae'} />
      {text(p.isRecording ? `REC ${p.elapsed}` : t('OPRIT'))}
    </Pill>
  )
  // apar singure, în orice variantă: salvarea, parcarea, supravegherea și ce nu e în regulă
  const events = (
    <>
      {p.savingLeft != null && (
        <Pill skin={skin} u={u} bg="rgba(20,140,70,0.94)" border="#6ff0a4">
          {text(t('SALVEZ {n}s', { n: p.savingLeft }))}
        </Pill>
      )}
      {p.parkingState != null && (
        <Pill skin={skin} u={u} bg="rgba(30,90,200,0.92)" border="#8db8ff">
          {icon('car', '#fff')}
          {text(p.parkingState)}
        </Pill>
      )}
      {d?.parking && (
        <Pill skin={skin} u={u} bg="rgba(30,140,80,0.94)" border="#6ff0a4" onPress={d.onResume}>
          {icon('car-sport', '#fff')}
          {text(d.resumeLeftMin != null ? `${t('Reia condusul')} · ${d.resumeLeftMin} min` : t('Reia condusul'))}
        </Pill>
      )}
      {d?.surveillance && (
        <Pill skin={skin} u={u}>
          {icon('eye', '#9fd0ff')}
          {full && text(t('Supraveghere'))}
        </Pill>
      )}
      {d?.agitated && !d.parking && (
        <Pill skin={skin} u={u}>
          <Dot size={7 * u} color={BAD} />
          {text(t('condus mai agitat'))}
        </Pill>
      )}
      {gpsBad && (
        <Pill skin={skin} u={u} border={BAD}>
          {icon('navigate', BAD)}
          {text(t('Fără GPS'))}
        </Pill>
      )}
    </>
  )
  const row = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 * u } as const

  if (!full)
    return (
      <View pointerEvents="box-none" style={row}>
        {rec}
        <Pill skin={skin} u={u} onPress={() => setOpenAt(Date.now())} label={t('Cameră')}>
          {text(`${p.modeName} · ${p.camLabel} · ${p.resLabel}`)}
          {chev()}
        </Pill>
        <Pill skin={skin} u={u} onPress={() => setOpenAt(Date.now())} label={t('Stare')}>
          {icon('save', skin.ok)}
          {icon('paper-plane', p.telegramOn ? skin.accent : 'rgba(255,255,255,0.4)')}
          {!!d && icon(d.muted ? 'notifications-off' : 'notifications', d.muted ? BAD : skin.accent)}
          {p.obdOn != null && icon('hardware-chip', obdColor)}
          {obdBad && text(obdText, BAD)}
        </Pill>
        {events}
      </View>
    )
  return (
    <View pointerEvents="box-none" style={row}>
      {rec}
      <Pill skin={skin} u={u} onPress={keep(p.onMode)}>
        {text(p.modeName)}
        {chev()}
      </Pill>
      <Pill skin={skin} u={u} onPress={keep(p.onCamera)}>
        {text(p.camLabel)}
        {chev('sync')}
      </Pill>
      <Pill skin={skin} u={u} onPress={keep(p.onRes)}>
        {text(p.resLabel)}
        {chev()}
      </Pill>
      {!!d && !d.parking && (
        <Pill skin={skin} u={u} onPress={keep(d.onPark)}>
          {icon('pause-circle', skin.accent)}
          {text(t('Parcare'))}
        </Pill>
      )}
      {!!d && (
        <Pill skin={skin} u={u} onPress={keep(d.onToggleAlerts)} border={d.muted ? BAD : undefined}>
          {icon(d.muted ? 'notifications-off' : 'notifications', d.muted ? BAD : skin.accent)}
          {text(d.muted ? t('Alerte oprite') : t('Alerte'))}
        </Pill>
      )}
      <Pill skin={skin} u={u}>
        {icon('save', skin.ok)}
        {text(p.storageLabel)}
      </Pill>
      <Pill skin={skin} u={u}>
        {icon('paper-plane', p.telegramOn ? skin.accent : 'rgba(255,255,255,0.4)')}
        {text(t('Telegram'), p.telegramOn ? skin.text : skin.muted)}
      </Pill>
      {p.obdOn != null && (
        <Pill skin={skin} u={u} onPress={p.onObd ? keep(p.onObd) : undefined}>
          {icon('hardware-chip', obdColor)}
          {text(obdText)}
        </Pill>
      )}
      {events}
      {!always && (
        <Pill skin={skin} u={u} onPress={() => setOpenAt(0)} label={t('Închide')}>
          {icon('chevron-up', skin.text)}
        </Pill>
      )}
    </View>
  )
}
