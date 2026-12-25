import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { buttonLabel } from './labels'
import { gpsText, gRatio, gText, type HudProps } from './types'
import { t, useLang } from '../../i18n'
import { FitBox, useSlot } from './layout'
import { useObdLinked } from '../../lib/obd/obd'
import { MapChip } from './MapChip'

type Icon = ComponentProps<typeof Ionicons>['name']
const AMBER = '#ffb020'

/** Tema C, „HUD”: fără panouri, text direct pe imagine, accent chihlimbar. */
export function HudTheme(p: HudProps) {
  useLang()
  const { insets: i, portrait } = p
  const ratio = gRatio(p)
  const linked = useObdLinked()
  const topSlot = useSlot('top')
  const speedSlot = useSlot('bottom', p.speed != null)
  const gSlot = useSlot('bottom', p.gforce !== undefined || p.gps !== undefined)
  const barSlot = useSlot('bottom', portrait)
  const edge = portrait ? 6 : 12
  const frame = { top: i.top + edge, left: i.left + edge, right: i.right + (portrait ? edge : 92), bottom: i.bottom + (portrait ? 98 : edge) }
  const controls = [
    <Ring key="set" icon="menu" onPress={p.onSettings} />,
    <Ring key="quick" icon="options-outline" onPress={p.onQuick} />,
    ...(p.obdOn != null ? [<Ring key="obd" icon="hardware-chip-outline" color={p.obdOn && linked ? '#3ccf6e' : 'rgba(255,255,255,0.45)'} onPress={p.onObdToggle} />] : []),
    ...(p.obdOn != null && p.onObd ? [<Ring key="obdscreen" icon="stats-chart-outline" onPress={p.onObd} />] : []),
    <Pressable key="save" onPress={p.onSave} style={s.save} hitSlop={6} accessibilityLabel={t('Salvează clipul')}>
      <Ionicons name="bookmark-outline" size={24} color="#111" />
    </Pressable>,
    <RecordPark key="rec" p={p} row={portrait} size={44} gap={8} color="#fff" box={s.ring}>
      <Pressable onPress={p.onRecord} style={s.rec} hitSlop={6} accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}>
        <View style={p.isRecording ? s.recStop : s.recDot} />
      </Pressable>
    </RecordPark>,
    <Ring key="photo" icon="camera-outline" onPress={p.onPhoto} />,
    <Ring key="power" icon={p.cameraOff ? 'videocam-off' : 'videocam-outline'} color={p.cameraOff ? '#ff4a4a' : undefined} onPress={p.onCameraPower} />,
  ]
  return (
    <>
      {/* colțurile vizorului, în jurul imaginii rămase libere de bara cu butoane */}
      <View pointerEvents="none" style={[s.corner, { top: frame.top, left: frame.left, borderTopWidth: 2, borderLeftWidth: 2 }]} />
      <View pointerEvents="none" style={[s.corner, { top: frame.top, right: frame.right, borderTopWidth: 2, borderRightWidth: 2 }]} />
      <View pointerEvents="none" style={[s.corner, { bottom: frame.bottom, left: frame.left, borderBottomWidth: 2, borderLeftWidth: 2 }]} />
      <View pointerEvents="none" style={[s.corner, { bottom: frame.bottom, right: frame.right, borderBottomWidth: 2, borderRightWidth: 2 }]} />
      <View pointerEvents="box-none" onLayout={topSlot} style={[s.top, { top: frame.top + 8, left: frame.left + 8, right: frame.right + 8 }]}>
        <View pointerEvents="box-none" style={s.back}>
        <View pointerEvents="box-none" style={s.row}>
          <Text style={[s.txt, { color: p.isRecording ? '#ff3b30' : '#aaa' }]}>● {p.isRecording ? `REC ${p.elapsed}` : t('OPRIT')}</Text>
          <Pressable onPress={p.onMode} hitSlop={8}>
            <Text style={[s.txt, { color: AMBER }]}>{p.modeName} ▾</Text>
          </Pressable>
          {!portrait && <CamRes {...p} />}
          {p.savingLeft != null && <Text style={[s.txt, { color: '#34c759' }]}>{t('SALVEZ {n}s', { n: p.savingLeft })}</Text>}
        </View>
        {portrait && (
          <View pointerEvents="box-none" style={[s.row, { marginTop: 4 }]}>
            <CamRes {...p} />
          </View>
        )}
        <Text style={[s.txt, s.dim, { marginTop: 4, textTransform: 'uppercase' }]}>
          {`${p.storageLabel} · ${t('Telegram')} ${p.telegramOn ? t('pornit') : t('oprit')}`}
        </Text>
        </View>
      </View>


      {/* jos: viteza în stânga, forța g și locul în dreapta, la fel în ambele orientări */}
      {p.speed != null && (
        <View pointerEvents="none" onLayout={speedSlot} style={[s.abs, s.back, { left: frame.left + 8, bottom: frame.bottom + 8 }]}>
          <Text style={[s.speed, p.speedColor ? { color: p.speedColor } : null]}>{p.speed}</Text>
          <Text style={[s.txt, { color: AMBER, fontSize: 11 }]}>{p.speedUnit}</Text>
          {p.signs}
        </View>
      )}

      {(p.gforce !== undefined || p.gps !== undefined) && (
        <Pressable onPress={p.onSensitivity} onLayout={gSlot} style={[s.abs, s.back, { right: frame.right + 8, bottom: frame.bottom + 8, alignItems: 'flex-end' }]}>
          {p.gforce !== undefined && (
            <>
              <Text style={[s.txt, s.dim, { textAlign: 'right' }]}>
                {t('G · max')} {gText(p.gforce?.peak)}
                {'\n'}
                {p.sensitivityLabel}
              </Text>
              <Text style={s.gval}>
                {gText(p.gforce?.g)}
                <Text style={{ fontSize: 13 }}> g</Text>
              </Text>
              <View style={s.gbar}>
                <View style={[s.gfill, { width: `${ratio * 100}%` }]} />
              </View>
            </>
          )}
          {p.gps !== undefined && <Text style={[s.txt, { marginTop: 8, fontSize: 11 }]}>{gpsText(p.gps, ' · ', p.gpsStale)}</Text>}
        </Pressable>
      )}

      <FitBox
        horizontal={portrait}
        fill
        origin="center"
        style={
          portrait
            ? [s.abs, { left: 8, right: 8, bottom: i.bottom + 24, alignItems: 'center' }]
            : [s.abs, { right: i.right + 24, top: i.top + 10, bottom: i.bottom + 10, alignItems: 'center' }]
        }
        contentStyle={portrait ? s.rowH : s.colV}
      >
        {portrait ? [...controls].reverse() : controls}
      </FitBox>
      {portrait && <View pointerEvents="none" onLayout={barSlot} style={{ position: 'absolute', left: 0, right: 0, bottom: i.bottom + 24, height: 72 }} />}
    </>
  )
}

function CamRes(p: HudProps) {
  return (
    <>
      <Pressable onPress={p.onCamera} hitSlop={8}>
        <Text style={s.txt}>{p.camLabel} ⟳</Text>
      </Pressable>
      <Pressable onPress={p.onRes} hitSlop={8}>
        <Text style={s.txt}>{p.resLabel} ▾</Text>
      </Pressable>
      <MapChip p={p} on={AMBER} />
    </>
  )
}

function Ring({ icon, onPress, color = '#fff' }: { icon: Icon; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={s.ring} hitSlop={6} accessibilityRole="button" accessibilityLabel={buttonLabel(icon)}>
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  )
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 3 }
const s = StyleSheet.create({
  abs: { position: 'absolute' },
  top: { position: 'absolute', alignItems: 'flex-start' },
  /** fundal discret: textul se citește și pe cer luminos */
  back: { backgroundColor: 'rgba(8,10,12,0.5)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  txt: { color: '#fff', fontSize: 12, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', fontVariant: ['tabular-nums'], ...shadow },
  dim: { opacity: 0.7, fontSize: 10 },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: 'rgba(255,176,32,0.8)' },
  speed: { color: '#fff', fontSize: 58, fontWeight: '700', letterSpacing: -2, lineHeight: 62, fontVariant: ['tabular-nums'], ...shadow },
  gval: { color: '#fff', fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], ...shadow },
  gbar: { width: 120, height: 3, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 6 },
  gfill: { height: 3, backgroundColor: AMBER },
  rowH: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', gap: 5, paddingHorizontal: 4 },
  colV: { justifyContent: 'space-evenly', alignItems: 'center', gap: 8 },
  ring: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  save: { width: 48, height: 48, borderRadius: 24, backgroundColor: AMBER, alignItems: 'center', justifyContent: 'center' },
  rec: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: AMBER, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#ff3b30' },
  recStop: { width: 26, height: 26, borderRadius: 6, backgroundColor: '#ff3b30' },
})
