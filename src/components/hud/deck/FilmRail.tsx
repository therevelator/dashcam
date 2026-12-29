import { Ionicons } from '@expo/vector-icons'
import { type ReactNode, useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { fadersArt, toggleArt, warnArt } from '../dials/film'
import { Art } from '../dials/SvgArt'
import { FitBox } from '../layout'
import type { HudProps } from '../types'
import { T, Tape } from './parts'
import type { DeckSize } from './skins'

/** Parcare sau, cât e pornită, Reia condusul; null în Offroad, unde nu se intră în Parcare. */
export function parkOf(p: HudProps) {
  const d = p.deck
  const go = d?.parking ? d.onResume : d?.onPark
  return d && go ? { on: d.parking, go, label: d.parking ? t('Reia condusul') : t('Parcare') } : null
}

/** Time Machine: buton de tablă, glisoare, butonul roșu cu dungi, P luminat și comutatorul camerei. */
export function MachineRail({ p, z }: { p: HudProps; z: DeckSize }) {
  const { u, rail } = z
  const row = p.portrait
  const park = parkOf(p)
  const fader = { w: 46 * u, h: (row ? 44 : 58) * u }
  const plate = (row ? 58 : 63) * u
  const dome = plate - 14 * u
  const faders = useMemo(() => fadersArt(fader.w, fader.h, u), [fader.w, fader.h, u])
  const warn = useMemo(() => warnArt(plate, u), [plate, u])
  const toggle = useMemo(() => toggleArt(36 * u, !p.cameraOff), [u, p.cameraOff])
  const btn = (key: string, onPress: () => void, label: string, kid: ReactNode, tag?: string) => (
    <Pressable key={key} onPress={onPress} hitSlop={4} accessibilityLabel={label} accessibilityRole="button" style={({ pressed }) => ({ alignItems: 'center', gap: 2 * u, opacity: pressed ? 0.65 : 1 })}>
      {kid}
      {!!tag && <Tape text={tag} u={u} size={row ? 8.4 : 7} />}
    </Pressable>
  )
  const items = [
    btn(
      'set',
      p.onSettings,
      t('Setări'),
      <View style={{ width: 36 * u, height: 36 * u, borderRadius: 5 * u, borderWidth: 2.4 * u, borderColor: '#2f3231', backgroundColor: '#c3c6c4', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="menu" size={22 * u} color="#24282a" />
      </View>,
    ),
    btn('quick', p.onQuick, t('Acces rapid'), <Art w={fader.w} h={fader.h} art={faders} />),
    btn(
      'rec',
      p.onRecord,
      p.isRecording ? t('Oprește') : t('Pornește'),
      <View style={{ width: plate, height: plate, alignItems: 'center', justifyContent: 'center' }}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Art w={plate} h={plate} art={warn} />
        </View>
        <View style={{ width: dome, height: dome, borderRadius: dome / 2, borderWidth: 3 * u, borderColor: '#8f9291', backgroundColor: p.isRecording ? '#ff3b2c' : '#d9281e', flexDirection: 'row', gap: 3 * u, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 7 * u, height: 7 * u, borderRadius: (p.isRecording ? 1.5 : 3.5) * u, backgroundColor: '#ffffff' }} />
          <T size={(p.isRecording ? 10 : 11.5) * u} color="#ffffff" weight="800">
            {p.isRecording ? 'STOP' : 'REC'}
          </T>
        </View>
      </View>,
    ),
    park &&
      btn(
        'park',
        park.go,
        park.label,
        <View style={{ width: 34 * u, height: 34 * u, borderRadius: 4 * u, borderWidth: 2.4 * u, borderColor: '#5a4a2a', backgroundColor: park.on ? '#1e8c50' : '#ffd793', alignItems: 'center', justifyContent: 'center' }}>
          {park.on ? (
            <Ionicons name="car-sport" size={20 * u} color="#ffffff" />
          ) : (
            <T size={20 * u} color="#3a2a10" weight="800" style={{ lineHeight: 24 * u }}>
              P
            </T>
          )}
        </View>,
        park.on ? t('Drum') : t('Parcare'),
      ),
    btn(
      'photo',
      p.onPhoto,
      t('Fotografie'),
      <View style={{ height: 34 * u, justifyContent: 'center' }}>
        <Ionicons name="camera" size={30 * u} color="#f0f2f1" />
      </View>,
      t('Foto'),
    ),
    btn('power', p.onCameraPower, p.cameraOff ? t('Pornește camera') : t('Oprește camera'), <Art w={36 * u} h={36 * u} art={toggle} />, 'Video'),
  ].filter(Boolean)
  return (
    <View pointerEvents="box-none" style={row ? { height: rail } : { width: rail }}>
      <FitBox
        horizontal={row}
        fill
        origin="center"
        style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}
        contentStyle={{ flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly', gap: 4 * u, paddingHorizontal: (row ? 6 : 1) * u, paddingVertical: (row ? 1 : 4) * u }}
      >
        {row ? [...items].reverse() : items}
      </FitBox>
    </View>
  )
}
