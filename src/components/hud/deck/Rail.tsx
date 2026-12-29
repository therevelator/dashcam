import { Ionicons } from '@expo/vector-icons'
import { useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { FitBox } from '../layout'
import { RecordPark } from '../ParkButton'
import type { HudProps } from '../types'
import { hazardArt } from '../dials/art'
import { Art } from '../dials/SvgArt'
import { Brackets, type Icon, T } from './parts'
import { MachineRail } from './FilmRail'
import type { DeckSize, Skin } from './skins'

/** Semnul cu limita de viteză. */
export function Limit({ value, over, u, dark, face }: { value: number; over: boolean; u: number; dark?: boolean; /** fundalul semnului, când tema are altul */ face?: string }) {
  const d = 46 * u
  return (
    <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 5.5 * u, borderColor: '#e3241b', backgroundColor: over ? '#e3241b' : (face ?? (dark ? '#0b202c' : '#fff')), alignItems: 'center', justifyContent: 'center' }}>
      <T size={(value >= 100 ? 14 : 18) * u} color={over || (dark && !face) ? '#fff' : '#111'} weight="800">
        {value}
      </T>
    </View>
  )
}

/** Classic: clapeta butonului, cu jumătatea de sus mai luminată. */
export function Rocker({ u }: { u: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: -1 }]}>
      <View style={{ flex: 1, margin: 2 * u, borderRadius: 4 * u, backgroundColor: '#3a3d41', borderTopWidth: 1, borderColor: '#73777c' }} />
      <View style={{ flex: 1.1, margin: 2 * u, marginTop: -u, borderRadius: 4 * u, backgroundColor: '#2a2c2f' }} />
    </View>
  )
}

/** Butonul de înregistrare: pătrat = filmează (atingerea oprește), cerc = oprit. */
function RecordButton({ p, skin, u }: { p: HudProps; skin: Skin; u: number }) {
  const on = p.isRecording
  const { id } = skin
  // discul plin cu scris pe el: „REC” cu semnul lângă, sau (Retro) doar cuvântul
  const disc = id === 'carbon' || id === 'neon' ? '#f2304a' : id === 'retro' ? '#a3201f' : id === 'military' ? '#d3281f' : id === 'classic' ? '#b8261d' : null
  const red = id === 'carbon' ? '#f2302f' : disc
  const size = disc ? 7 * u : (on ? 23 : 46) * u
  const plate = p.portrait ? { w: 74 * u, h: 62 * u } : { w: 62 * u, h: 78 * u }
  const hazard = useMemo(() => (id === 'military' ? hazardArt(plate.w, plate.h, u, p.portrait) : null), [id, u, p.portrait, plate.w, plate.h])
  const cross = id === 'neon' && [{ left: -5, right: -5, top: '50%', height: 1.5 }, { top: -5, bottom: -5, left: '50%', width: 1.5 }]
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      {hazard && (
        <View pointerEvents="none" style={{ position: 'absolute' }}>
          <Art w={plate.w} h={plate.h} art={hazard} />
        </View>
      )}
      {/* lumina din jurul butonului */}
      {id !== 'military' && id !== 'retro' && id !== 'classic' && (
        <View pointerEvents="none" style={{ position: 'absolute', width: 63 * u, height: 63 * u, borderRadius: 32 * u, backgroundColor: 'rgba(255,59,59,0.22)' }} />
      )}
      {cross && cross.map((c, k) => <View key={k} pointerEvents="none" style={[{ position: 'absolute', backgroundColor: '#ff5468' }, c as object]} />)}
      <Pressable
        onPress={p.onRecord}
        hitSlop={5}
        accessibilityLabel={on ? t('Oprește') : t('Pornește')}
        accessibilityRole="button"
        style={({ pressed }) => ({
          width: 56 * u,
          height: 56 * u,
          borderRadius: 28 * u,
          flexDirection: 'row',
          gap: 4 * u,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: (id === 'retro' || id === 'military' || id === 'classic' ? 4 : 2.4) * u,
          borderColor: id === 'retro' ? '#c9ae74' : id === 'military' ? '#23261c' : id === 'classic' ? '#c4c3bd' : '#ff4a4a',
          backgroundColor: id === 'retro' || id === 'military' || id === 'classic' ? '#4a1512' : disc ? '#14181b' : 'rgba(40,14,16,0.85)',
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {red && <View style={{ position: 'absolute', width: 46 * u, height: 46 * u, borderRadius: 23 * u, backgroundColor: red }} />}
        {id !== 'retro' && <View style={{ width: size, height: size, borderRadius: on ? size * 0.24 : size / 2, backgroundColor: disc ? '#ffffff' : '#ff3b3b' }} />}
        {disc && (
          <T size={(id === 'retro' ? (on ? 12 : 9) : 11.5) * u} color={id === 'retro' ? '#f6edd4' : '#ffffff'} weight="800">
            {id !== 'retro' ? 'REC' : on ? 'STOP' : 'RECORD'}
          </T>
        )}
      </Pressable>
    </View>
  )
}

/** Bara de comenzi; fundalul îl desenează tema (railArt). */
export function Rail(a: { p: HudProps; skin: Skin; z: DeckSize }) {
  if (a.skin.id === 'timemachine') return <MachineRail {...a} />
  return <PlainRail {...a} />
}

function PlainRail({ p, skin, z }: { p: HudProps; skin: Skin; z: DeckSize }) {
  const { u, rail } = z
  const box = skin.box && { ...skin.box, borderWidth: 1.4 * u, borderRadius: 7 * u }
  const deco = skin.id === 'classic' ? <Rocker u={u} /> : box && <Brackets color={skin.muted} u={u * 0.8} out={-4} />
  const btn = (key: string, icon: Icon, onPress: () => void, label: string, color = skin.icon) => (
    <Pressable
      key={key}
      onPress={onPress}
      hitSlop={p.portrait ? 8 : 5}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={({ pressed }) => [{ width: 40 * u, height: 40 * u, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 }, box]}
    >
      <Ionicons name={icon} size={(p.portrait ? 27 : 24) * u} color={color} />
      {deco}
      {key === 'set' && skin.brackets && <Brackets color={skin.pillBorder} u={u} out={-2} />}
    </Pressable>
  )
  const items = [
    btn('set', 'menu', p.onSettings, t('Setări')),
    btn('quick', 'options-outline', p.onQuick, t('Acces rapid')),
    <RecordPark key="rec" p={p} row={p.portrait} size={40 * u} color={skin.icon} box={box} deco={deco} gap={(box ? (p.portrait ? 0 : 15) : 6) * u}>
      <RecordButton p={p} skin={skin} u={u} />
    </RecordPark>,
    btn('photo', 'camera-outline', p.onPhoto, t('Fotografie')),
    btn('power', p.cameraOff ? 'videocam-off' : 'videocam-outline', p.onCameraPower, p.cameraOff ? t('Pornește camera') : t('Oprește camera'), p.cameraOff ? '#ff4a4a' : skin.icon),
  ]
  return (
    <View pointerEvents="box-none" style={p.portrait ? { height: rail } : { width: rail }}>
      <FitBox
        horizontal={p.portrait}
        fill
        origin="center"
        style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}
        contentStyle={{ flexDirection: p.portrait ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly', gap: 4 * u, paddingHorizontal: (p.portrait ? 6 : 3) * u, paddingVertical: (p.portrait ? 2 : 6) * u }}
      >
        {p.portrait ? [...items].reverse() : items}
      </FitBox>
    </View>
  )
}
