import { Ionicons } from '@expo/vector-icons'
import { Children, type ReactNode, useEffect, useState } from 'react'
import { View } from 'react-native'
import { t, useLang } from '../../../i18n'
import { useObd } from '../../../lib/obd/obd'
import { useSettings } from '../../../lib/settings'
import { ExposurePill } from '../../ExposureControl'
import type { HudProps } from '../types'
import { Brackets, Dot, type Icon, Pill, T } from './parts'
import type { Skin } from './skins'

const BAD = '#ffb340'
const OPEN_MS = 7000

/**
 * Banda de sus. Collapsed: REC, camera (mod · obiectiv · rezoluție) și pictogramele de stare; ce nu e în
 * regulă apare singur, cu text. O atingere desface tot, 7 s. Permanent: toate butoanele, ca în schițe.
 */
export function TopBar({ p, skin, u, tail }: { p: HudProps; skin: Skin; u: number; /** la capătul rândului (bateria, în portret) */ tail?: ReactNode }) {
  useLang()
  const always = useSettings().topBar === 'permanent'
  const obd = useObd()
  const [openAt, setOpenAt] = useState(0)
  useEffect(() => {
    if (!openAt) return
    const id = setTimeout(() => setOpenAt(0), OPEN_MS)
    return () => clearTimeout(id)
  }, [openAt])
  const full = always || openAt > 0
  const d = p.deck
  const f = 13 * u
  // cât e desfăcută de mână, fiecare apăsare o mai ține deschisă
  const keep = (fn: () => void) => () => {
    if (openAt) setOpenAt(Date.now())
    fn()
  }
  // OBD apare doar cât mașina răspunde
  const obdLinked = p.obdOn != null && obd.status === 'ready'
  const obdColor = obd.dtcs.length ? BAD : skin.ok
  const obdText = obd.dtcs.length ? `OBD ⚠ ${obd.dtcs.length}` : 'OBD' // i18n-ignore
  const obdBad = obdLinked && obd.dtcs.length > 0
  const gpsBad = !p.gps && !!p.gpsStale
  const text = (s: string, color = skin.text) => (
    <T size={f} color={color} weight="700" style={skin.upper && { textTransform: 'uppercase', letterSpacing: 0.4 * u }}>
      {s}
    </T>
  )
  const icon = (name: Icon, color: string, size = 15) => <Ionicons name={name} size={size * u} color={color} />
  const chev = (name: Icon = 'chevron-down') => icon(name, skin.muted, 12)

  const rec = (
    <Pill key="rec" skin={skin} u={u} bg={p.isRecording ? skin.recBg : skin.stopBg} border={p.isRecording ? '#ff6b6b' : undefined}>
      <Dot size={8 * u} color={p.isRecording ? '#ffffff' : (skin.stopDot ?? '#9aa4ae')} />
      {text(p.isRecording ? `${p.noVideo ? t('DRUM') : 'REC'} ${p.elapsed}` : t('OPRIT'), p.isRecording ? '#ffffff' : skin.stopText)}
      {skin.brackets && <Brackets color={skin.brackets} u={u} />}
    </Pill>
  )
  // apar singure, în orice variantă: salvarea, parcarea, supravegherea și ce nu e în regulă
  const events = (
    <>
      {p.savingLeft != null && (
        <Pill skin={skin} u={u} bg="rgba(20,140,70,0.94)" border="#6ff0a4">
          {text(t('SALVEZ {n}s', { n: p.savingLeft }), '#fff')}
        </Pill>
      )}
      {p.parkingState != null && (
        <Pill skin={skin} u={u} bg="rgba(30,90,200,0.92)" border="#8db8ff">
          {icon('car', '#fff')}
          {text(p.parkingState, '#fff')}
        </Pill>
      )}
      {d?.parking && (
        <Pill skin={skin} u={u} bg="rgba(30,140,80,0.94)" border="#6ff0a4" onPress={d.onResume}>
          {icon('car-sport', '#fff')}
          {text(d.resumeLeftMin != null ? `${t('Reia condusul')} · ${d.resumeLeftMin} min` : t('Reia condusul'), '#fff')}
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
      {p.notes?.map((n) => (
        <Pill key={n.key} skin={skin} u={u} border={n.color} onPress={n.onPress}>
          <Dot size={8 * u} color={n.color} />
          <T size={f} color={skin.text} weight="700" numberOfLines={1} style={{ maxWidth: 260 * u }}>
            {n.text}
          </T>
        </Pill>
      ))}
    </>
  )
  // capsula comună (Glass): linii subțiri între grupuri
  const joined = (kids: ReactNode) =>
    skin.joined
      ? Children.toArray(kids).map((k, n) => (
          <View key={n} pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * u }}>
            {n > 0 && <View style={{ width: 1, height: 18 * u, backgroundColor: 'rgba(255,255,255,0.3)' }} />}
            {k}
          </View>
        ))
      : kids
  const row = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: (skin.joined ? 4 : 7) * u } as const

  // expunerea stă aici în ambele orientări, nu agățată lângă coloana de zoom
  const exposure = p.exposure ? <ExposurePill key="ev" {...p.exposure} row={{ skin, u }} /> : null

  const map = p.map && (
    <Pill key="map" skin={skin} u={u} onPress={p.map.onToggle} label={t('Harta mică')} border={p.map.on ? skin.accent : undefined}>
      {icon(p.map.on ? 'map' : 'map-outline', p.map.on ? skin.accent : skin.text)}
    </Pill>
  )

  if (!full)
    return (
      <View pointerEvents="box-none" style={row}>
        {joined([
          rec,
          <Pill key="cam" skin={skin} u={u} onPress={() => setOpenAt(Date.now())} label={t('Cameră')}>
            {text(`${p.modeName} · ${p.camLabel} · ${p.resLabel}`)}
            {chev()}
          </Pill>,
          map,
          exposure,
        ])}
        {obdBad && (
          <Pill skin={skin} u={u} border={BAD} onPress={p.onObd}>
            {icon('hardware-chip', BAD)}
            {text(obdText)}
          </Pill>
        )}
        {events}
        {tail}
      </View>
    )
  return (
    <View pointerEvents="box-none" style={row}>
      {joined([
        rec,
        <Pill key="mode" skin={skin} u={u} onPress={keep(p.onMode)}>
          {text(p.modeName)}
          {chev()}
        </Pill>,
        <Pill key="cam" skin={skin} u={u} onPress={keep(p.onCamera)}>
          {text(p.camLabel)}
          {chev('sync')}
        </Pill>,
        <Pill key="res" skin={skin} u={u} onPress={keep(p.onRes)}>
          {text(p.resLabel)}
          {chev()}
        </Pill>,
        map,
        exposure,
        !!d && (
          <Pill key="alerts" skin={skin} u={u} onPress={keep(d.onToggleAlerts)} border={d.muted ? BAD : undefined}>
            {icon(d.muted ? 'notifications-off' : 'notifications', d.muted ? BAD : skin.accent)}
            {text(d.muted ? t('Alerte oprite') : t('Alerte'))}
          </Pill>
        ),
        <Pill key="space" skin={skin} u={u}>
          {text(p.storageLabel)}
        </Pill>,
        <Pill key="tg" skin={skin} u={u}>
          {icon('paper-plane', p.telegramOn ? skin.accent : skin.off)}
          {text(t('Telegram'), p.telegramOn ? skin.text : skin.muted)}
        </Pill>,
        obdLinked && (
          <Pill key="obd" skin={skin} u={u} onPress={p.onObd ? keep(p.onObd) : undefined}>
            {icon('hardware-chip', obdColor)}
            {text(obdText)}
          </Pill>
        ),
      ])}
      {events}
      {!always && (
        <Pill skin={skin} u={u} onPress={() => setOpenAt(0)} label={t('Închide')}>
          {icon('chevron-up', skin.text)}
        </Pill>
      )}
      {tail}
    </View>
  )
}
