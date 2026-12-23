import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, View } from 'react-native'
import { t } from '../../../i18n'
import { FitBox } from '../layout'
import { RecordPark } from '../ParkButton'
import type { HudProps } from '../types'
import { Frame } from './Frame'
import { type Icon, T } from './parts'
import { type DeckSize, isDialTheme, type Skin } from './skins'

/** Semnul cu limita de viteză. */
export function Limit({ value, over, u }: { value: number; over: boolean; u: number }) {
  const d = 46 * u
  return (
    <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 5.5 * u, borderColor: '#e3241b', backgroundColor: over ? '#e3241b' : '#fff', alignItems: 'center', justifyContent: 'center' }}>
      <T size={(value >= 100 ? 14 : 18) * u} color={over ? '#fff' : '#111'} weight="800">
        {value}
      </T>
    </View>
  )
}

/** Butonul de înregistrare: pătrat = filmează (atingerea oprește), cerc = oprit. */
export function RecordButton({ p, skin, u }: { p: HudProps; skin: Skin; u: number }) {
  return (
    <Pressable
      onPress={p.onRecord}
      hitSlop={5}
      accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}
      accessibilityRole="button"
      style={({ pressed }) => ({
        width: 56 * u,
        height: 56 * u,
        borderRadius: 28 * u,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 3 * u,
        borderColor: skin.id === 'frost' ? '#ffffff' : '#ff4a4a',
        backgroundColor: isDialTheme(skin.id) ? 'rgba(48,8,8,0.88)' : 'rgba(255,40,40,0.22)',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ width: (p.isRecording ? 23 : 42) * u, height: (p.isRecording ? 23 : 42) * u, borderRadius: (p.isRecording ? 6 : 21) * u, backgroundColor: '#ff3b3b' }} />
    </Pressable>
  )
}

/** Bara de comenzi. La temele cu ceasuri fundalul îl desenează consola, iar înregistrarea poate sta separat. */
export function Rail({ p, skin, z, noRecord, menuFirst }: { p: HudProps; skin: Skin; z: DeckSize; noRecord?: boolean; menuFirst?: boolean }) {
  const { u, rail } = z
  const dials = isDialTheme(skin.id)
  const btn = (key: string, icon: Icon, onPress: () => void, label: string, color = skin.icon) => (
    <Pressable
      key={key}
      onPress={onPress}
      hitSlop={5}
      accessibilityLabel={label}
      accessibilityRole="button"
      style={({ pressed }) => ({ width: 40 * u, height: 40 * u, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={24 * u} color={color} />
    </Pressable>
  )
  const items = [
    btn('set', 'menu', p.onSettings, t('Setări')),
    btn('quick', 'options-outline', p.onQuick, t('Acces rapid')),
    p.obdOn != null ? btn('obd', 'hardware-chip-outline', p.onObdToggle, t('Widgeturi OBD'), p.obdOn ? skin.ok : skin.off) : null,
    p.obdOn != null && p.onObd ? btn('stats', 'stats-chart', p.onObd, t('Ecranul OBD')) : null,
    dials ? (
      btn('save', 'bookmark-outline', p.onSave, t('Salvează clipul'))
    ) : (
      <Pressable
        key="save"
        onPress={p.onSave}
        hitSlop={5}
        accessibilityLabel={t('Salvează clipul')}
        accessibilityRole="button"
        style={({ pressed }) => ({
          width: 46 * u,
          height: 46 * u,
          borderRadius: 23 * u,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.14)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.32)',
        })}
      >
        <Ionicons name="bookmark-outline" size={23 * u} color={skin.icon} />
      </Pressable>
    ),
    noRecord ? null : (
      <RecordPark key="rec" p={p} size={56 * u} scale={p.portrait ? 0.82 : 1} w={48 * u} h={(p.portrait ? 27 : 32) * u}>
        <RecordButton p={p} skin={skin} u={u} />
      </RecordPark>
    ),
    btn('photo', 'camera-outline', p.onPhoto, t('Fotografie')),
    btn('power', p.cameraOff ? 'videocam-off' : 'videocam-outline', p.onCameraPower, p.cameraOff ? t('Pornește camera') : t('Oprește camera'), p.cameraOff ? '#ff4a4a' : skin.icon),
  ].filter(Boolean)
  return (
    <View pointerEvents="box-none" style={p.portrait ? { height: rail } : { width: rail }}>
      {!dials && <Frame skin={skin} kind="rail" u={u} />}
      <FitBox
        horizontal={p.portrait}
        fill
        origin="center"
        style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}
        contentStyle={{ flexDirection: p.portrait ? 'row' : 'column', alignItems: 'center', justifyContent: 'space-evenly', gap: 4 * u, paddingHorizontal: (p.portrait ? 6 : 3) * u, paddingVertical: (p.portrait ? 2 : 6) * u }}
      >
        {p.portrait && !menuFirst ? [...items].reverse() : items}
      </FitBox>
    </View>
  )
}
