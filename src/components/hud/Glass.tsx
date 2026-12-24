import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { buttonLabel } from './labels'
import { gColor, gpsText, gRatio, gText, type HudProps } from './types'
import { t, useLang } from '../../i18n'
import { FitBox, useSlot } from './layout'

type Icon = ComponentProps<typeof Ionicons>['name']

/** Tema A, „Glass”: pastile translucide, bară de comenzi pe margine. */
export function GlassHud(p: HudProps) {
  useLang()
  const { insets: i, portrait } = p
  const ratio = gRatio(p)
  const topSlot = useSlot('top')
  const speedSlot = useSlot('top', p.speed != null)
  // în landscape viteza stă sus în dreapta: rândul de sus se oprește înaintea ei
  const [speedW, setSpeedW] = useState(110)
  const teleSlot = useSlot('bottom', p.gforce !== undefined || p.gps !== undefined)
  const barSlot = useSlot('bottom', portrait)
  const controls = [
    <Btn key="set" icon="menu" onPress={p.onSettings} />,
    <Btn key="quick" icon="options-outline" onPress={p.onQuick} />,
    ...(p.obdOn != null ? [<Btn key="obd" icon="hardware-chip-outline" color={p.obdOn ? '#3ccf6e' : 'rgba(255,255,255,0.45)'} onPress={p.onObdToggle} />] : []),
    ...(p.obdOn != null && p.onObd ? [<Btn key="obdscreen" icon="stats-chart-outline" onPress={p.onObd} />] : []),
    <View key="save" style={{ alignItems: 'center' }}>
      <Pressable onPress={p.onSave} style={[s.btn, s.save]} hitSlop={6} accessibilityLabel={t('Salvează clipul')}>
        <Ionicons name="bookmark-outline" size={26} color="#111" />
      </Pressable>
    </View>,
    <RecordPark key="rec" p={p} row={portrait} size={44} color="#fff">
      <Pressable onPress={p.onRecord} style={s.rec} hitSlop={6} accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}>
        <View style={p.isRecording ? s.recStop : s.recDot} />
      </Pressable>
    </RecordPark>,
    <Btn key="photo" icon="camera-outline" onPress={p.onPhoto} />,
    <Btn key="power" icon={p.cameraOff ? 'videocam-off' : 'videocam-outline'} color={p.cameraOff ? '#ff4a4a' : undefined} onPress={p.onCameraPower} />,
  ]
  return (
    <>
      <View
        pointerEvents="box-none"
        onLayout={topSlot}
        style={[s.top, { top: i.top + 14, left: i.left + 16, right: i.right + (portrait ? 16 : p.speed != null ? 136 + speedW + 12 : 130) }]}
      >
        {portrait ? (
          <>
            <View pointerEvents="box-none" style={[s.row, { flexWrap: 'wrap', rowGap: 8 }]}>
              <RecPill {...p} />
              <View style={{ flex: 1 }} />
              <Status {...p} />
            </View>
            <View pointerEvents="box-none" style={[s.row, { marginTop: 8, flexWrap: 'wrap', rowGap: 8 }]}>
              <Chips {...p} />
            </View>
          </>
        ) : (
          // landscape: totul într-un singur rând care se rupe doar când nu mai are loc (ecranul e jos)
          <View pointerEvents="box-none" style={[s.row, { flexWrap: 'wrap', rowGap: 8 }]}>
            <RecPill {...p} />
            <Chips {...p} />
            <Status {...p} />
          </View>
        )}
      </View>

      {p.speed != null && (
        <View
          pointerEvents="none"
          onLayout={(e) => {
            speedSlot(e)
            setSpeedW(Math.round(e.nativeEvent.layout.width))
          }}
          style={[s.speedBox, { top: i.top + (portrait ? 110 : 14), right: i.right + (portrait ? 18 : 136), flexDirection: 'row', alignItems: 'center', gap: 10 }]}
        >
          {/* semnele stau în stânga vitezei, ca să nu intre peste PiP-ul din dreapta */}
          {p.signs}
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[s.speed, portrait && { fontSize: 52 }, p.speedColor ? { color: p.speedColor } : null]}>{p.speed}</Text>
            <Text style={s.unit}>{p.speedUnit}</Text>
          </View>
        </View>
      )}


      {(p.gforce !== undefined || p.gps !== undefined) && (
        <View
          pointerEvents="box-none"
          onLayout={teleSlot}
          style={[s.tele, portrait ? { left: 16, right: 16, bottom: i.bottom + 112 } : { left: i.left + 16, bottom: i.bottom + 16 }]}
        >
          {p.gforce !== undefined && (
            <Pressable onPress={p.onSensitivity}>
              <Text style={s.k}>{t('Forță g')}</Text>
              <Text style={s.v}>
                {gText(p.gforce?.g)}
                <Text style={s.small}>{' '}{t('g · max')}{' '}{gText(p.gforce?.peak)}</Text>
              </Text>
              <View style={s.bar}>
                <View style={[s.barFill, { width: `${ratio * 100}%`, backgroundColor: gColor(ratio) }]} />
              </View>
              <Text style={s.small}>{p.sensitivityLabel}</Text>
            </Pressable>
          )}
          {p.gforce !== undefined && p.gps !== undefined && <View style={s.sep} />}
          {p.gps !== undefined && (
            <View>
              <Text style={s.k}>GPS{p.gps?.accuracy != null ? ` ±${Math.round(p.gps.accuracy)} m` : ''}</Text>
              <Text style={s.coords}>{gpsText(p.gps, '\n', p.gpsStale)}</Text>
            </View>
          )}
        </View>
      )}

      <FitBox
        horizontal={portrait}
        fill
        origin="center"
        style={[
          s.glass,
          portrait
            ? [s.barH, { left: 14, right: 14, bottom: i.bottom + 16 }]
            : [s.barV, { right: i.right + 16, top: i.top + 14, bottom: i.bottom + 14 }],
        ]}
        contentStyle={portrait ? s.barHIn : s.barVIn}
      >
        {portrait ? [...controls].reverse() : controls}
      </FitBox>
      {portrait && <View pointerEvents="none" onLayout={barSlot} style={{ position: 'absolute', left: 0, right: 0, bottom: i.bottom + 16, height: 84 }} />}
    </>
  )
}

function RecPill(p: HudProps) {
  return (
    <View style={[s.pill, p.isRecording ? s.recPill : s.glass]}>
      <View style={[s.dot, { backgroundColor: p.isRecording ? '#fff' : '#888' }]} />
      <Text style={s.pillText}>{p.isRecording ? `REC ${p.elapsed}` : t('OPRIT')}</Text>
    </View>
  )
}

function Chips(p: HudProps) {
  return (
    <>
      <Chip text={p.modeName} mark="▾" onPress={p.onMode} />
      <Chip text={p.camLabel} mark="⟳" onPress={p.onCamera} />
      <Chip text={p.resLabel} mark="▾" onPress={p.onRes} />
      {p.savingLeft != null && (
        <View style={[s.pill, { backgroundColor: 'rgba(20,140,70,0.92)' }]}>
          <Text style={s.pillText}>{t('SALVEZ {n}s', { n: p.savingLeft })}</Text>
        </View>
      )}
    </>
  )
}

function Status(p: HudProps) {
  useLang()
  return (
    <View style={[s.row, s.glass, s.statusBox]}>
      <View style={s.row}>
        <View style={[s.sdot, { backgroundColor: '#34c759' }]} />
        <Text style={s.status}>{p.storageLabel}</Text>
      </View>
      <View style={[s.row, { marginLeft: 10 }]}>
        <View style={[s.sdot, { backgroundColor: p.telegramOn ? '#34c759' : '#777' }]} />
        <Text style={s.status}>{t('Telegram')}</Text>
      </View>
    </View>
  )
}

function Chip({ text, mark, onPress }: { text: string; mark: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.pill, s.glass]} hitSlop={4}>
      <Text style={s.pillText}>{text}</Text>
      <Text style={s.chev}>{mark}</Text>
    </Pressable>
  )
}

function Btn({ icon, onPress, color = '#fff'}: { icon: Icon; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={s.btn} hitSlop={6} accessibilityRole="button" accessibilityLabel={buttonLabel(icon)}>
      <Ionicons name={icon} size={24} color={color} />
    </Pressable>
  )
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }
const s = StyleSheet.create({
  top: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  glass: { backgroundColor: 'rgba(12,14,18,0.78)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 14, borderRadius: 17 },
  recPill: { backgroundColor: 'rgba(255,59,48,0.92)' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chev: { color: 'rgba(255,255,255,0.55)', fontSize: 11 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sdot: { width: 6, height: 6, borderRadius: 3, marginRight: 5 },
  status: { color: '#fff', fontSize: 13, fontWeight: '700', ...shadow },
  statusBox: { alignSelf: 'flex-start', borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5 },
  speedBox: { position: 'absolute', alignItems: 'flex-end' },
  speed: { color: '#fff', fontSize: 64, fontWeight: '700', letterSpacing: -2, fontVariant: ['tabular-nums'], ...shadow },
  unit: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', marginTop: -4 },
  tele: { position: 'absolute', flexDirection: 'row', gap: 16, alignItems: 'center', backgroundColor: 'rgba(12,14,18,0.78)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'space-between' },
  k: { color: 'rgba(255,255,255,0.6)', fontSize: 10, letterSpacing: 1, textTransform: 'uppercase' },
  v: { color: '#fff', fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  small: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '500' },
  coords: { color: '#fff', fontSize: 14, fontWeight: '600', lineHeight: 19, fontVariant: ['tabular-nums'] },
  bar: { width: 90, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 5, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  sep: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.15)' },
  barV: { position: 'absolute', width: 92, borderRadius: 30, alignItems: 'center' },
  barVIn: { alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, gap: 4 },
  barH: { position: 'absolute', height: 84, borderRadius: 32, alignItems: 'center' },
  barHIn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 6, gap: 4 },
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  save: { backgroundColor: '#fff', width: 50, height: 50, borderRadius: 25 },
  rec: { width: 64, height: 64, borderRadius: 32, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  recStop: { width: 26, height: 26, borderRadius: 7, backgroundColor: '#ff3b30' },
  recDot: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#ff3b30' },
})
