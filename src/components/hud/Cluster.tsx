import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { RecordPark } from './ParkButton'
import { buttonLabel } from './labels'
import { gpsText, gText as fmtG, type HudProps } from './types'
import { t, useLang } from '../../i18n'
import { FitBox, useSlot } from './layout'

type Icon = ComponentProps<typeof Ionicons>['name']

/** Tema B, „Cluster”: bandă luminoasă jos, ca un bord; imaginea rămâne liberă. */
export function ClusterHud(p: HudProps) {
  useLang()
  const { insets: i, portrait } = p
  const { width: winW } = useWindowDimensions()
  // ecrane landscape înguste (ex. Note 8, ~850 dp): GPS-ul nu mai încape lângă butoane; butoanele au prioritate
  const narrow = winW - i.left - i.right < 940
  // foarte înguste (ex. iPhone SE): și forța g iese din bandă, ca butoanele să rămână mari
  const tiny = winW - i.left - i.right < 680
  const gps = p.gps !== undefined ? gpsText(p.gps, ', ', p.gpsStale).replace(/° [NE]/g, '') : null
  const gText = p.gforce !== undefined ? (p.gforce ? `${fmtG(p.gforce.g)} g` : fmtG(null)) : null
  const topSlot = useSlot('top')
  const barSlot = useSlot('bottom')
  const buttons = (
    <>
      {p.obdOn != null ? <IB icon="hardware-chip-outline" color={p.obdOn ? '#1e8c50' : '#9aa0a8'} onPress={p.onObdToggle} /> : null}
      {p.obdOn != null && p.onObd ? <IB icon="stats-chart-outline" onPress={p.onObd} /> : null}
      <IB icon={p.cameraOff ? 'videocam-off' : 'videocam-outline'} color={p.cameraOff ? '#d8261c' : undefined} onPress={p.onCameraPower} />
      <IB icon="camera-outline" onPress={p.onPhoto} />
      {portrait ? <RecBtn {...p} /> : null}
      <Pressable onPress={p.onSave} style={s.saveBtn} hitSlop={6} accessibilityLabel={t('Salvează clipul')}>
        <Ionicons name="bookmark-outline" size={18} color="#fff" />
        {!portrait && !narrow && <Text style={s.saveText}>{t('Salvează')}</Text>}
      </Pressable>
      {!portrait ? <RecBtn {...p} /> : null}
      <IB icon="options-outline" onPress={p.onQuick} />
      <IB icon="menu" onPress={p.onSettings} />
    </>
  )
  return (
    <>
      <View pointerEvents="box-none" onLayout={topSlot} style={[s.top, { top: i.top + 14, left: i.left + 14, right: i.right + 14 }]}>
        <View style={[s.chip, p.isRecording ? s.rec : s.light]}>
          <View style={[s.dot, { backgroundColor: p.isRecording ? '#fff' : '#888' }]} />
          <Text style={[s.chipText, p.isRecording && { color: '#fff' }]}>{p.isRecording ? p.elapsed : t('OPRIT')}</Text>
        </View>
        <Chip text={p.modeName} mark="▾" onPress={p.onMode} />
        <Chip text={p.camLabel} mark="⟳" onPress={p.onCamera} />
        <Chip text={p.resLabel} mark="▾" onPress={p.onRes} />
        {p.savingLeft != null && (
          <View style={[s.chip, { backgroundColor: '#1a9b46' }]}>
            <Text style={[s.chipText, { color: '#fff' }]}>{t('SALVEZ {n}s', { n: p.savingLeft })}</Text>
          </View>
        )}
        {!portrait && <View style={{ flex: 1 }} />}
        {!portrait && (
          <View style={[s.chip, s.light, { gap: 10 }]}>
            <Text style={[s.chipText, { color: '#1a9b46' }]}>● {p.storageLabel}</Text>
            <Text style={[s.chipText, { color: p.telegramOn ? '#1a7fd4' : '#888' }]}>{t('● Telegram')}</Text>
          </View>
        )}
      </View>


      {portrait ? (
        <View onLayout={barSlot} style={[s.light, s.card, { left: 12, right: 12, bottom: i.bottom + 12 }]}>
          <View style={s.between}>
            {p.speed != null ? (
              <View style={s.baseline}>
                <Text style={[s.big, { fontSize: 38 }, p.speedColor ? { color: p.speedColor } : null]}>{p.speed}</Text>
                <Text style={s.mini}>{p.speedUnit}</Text>
                {p.signs}
              </View>
            ) : (
              <View />
            )}
            <Pressable onPress={p.onSensitivity} style={{ alignItems: 'flex-end' }}>
              {gText && <Text style={s.val}>{gText}</Text>}
              {gps && <Text style={[s.mini, { letterSpacing: 0 }]}>{gps}</Text>}
            </Pressable>
          </View>
          <FitBox horizontal fill origin="left" style={{ marginTop: 12 }} contentStyle={[s.between, { gap: 6 }]}>
            {buttons}
          </FitBox>
        </View>
      ) : (
        <View onLayout={barSlot} style={[s.light, s.strip, { left: i.left + 14, right: i.right + 14, bottom: i.bottom + 14 }]}>
          {p.speed != null && (
            <>
              <View style={s.baseline}>
                <Text style={[s.big, p.speedColor ? { color: p.speedColor } : null]}>{p.speed}</Text>
                <Text style={s.mini}>{p.speedUnit}</Text>
                {p.signs}
              </View>
              <View style={s.vs} />
            </>
          )}
          {gText && !tiny && (
            <>
              <Pressable onPress={p.onSensitivity}>
                <Text style={s.mini}>{p.sensitivityLabel}</Text>
                <Text style={s.val}>
                  {gText} <Text style={{ opacity: 0.5 }}>{t('· max')}{' '}{fmtG(p.gforce?.peak)}</Text>
                </Text>
              </Pressable>
              <View style={s.vs} />
            </>
          )}
          {gps && !narrow && (
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={s.mini}>GPS</Text>
              <Text style={s.val} numberOfLines={1}>
                {gps}
              </Text>
            </View>
          )}
          {/* butoanele iau locul rămas; dacă nu încap, se micșorează (nu ies din bandă) */}
          <FitBox horizontal origin="right" style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end' }} contentStyle={s.btnRow}>
            {buttons}
          </FitBox>
        </View>
      )}
    </>
  )
}

function RecBtn(p: HudProps) {
  return (
    <RecordPark p={p} row size={44} color="#111" box={s.ib}>
      <Pressable onPress={p.onRecord} style={s.recBtn} hitSlop={6} accessibilityLabel={p.isRecording ? t('Oprește') : t('Pornește')}>
        <View style={p.isRecording ? s.recStop : s.recDot} />
      </Pressable>
    </RecordPark>
  )
}

function Chip({ text, mark, onPress }: { text: string; mark: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, s.light]} hitSlop={4}>
      <Text style={s.chipText}>{text}</Text>
      <Text style={s.mark}>{mark}</Text>
    </Pressable>
  )
}

function IB({ icon, onPress, color = '#111' }: { icon: Icon; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={s.ib} hitSlop={6} accessibilityRole="button" accessibilityLabel={buttonLabel(icon)}>
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  )
}

const s = StyleSheet.create({
  top: { position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  light: { backgroundColor: 'rgba(245,247,250,0.88)' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 10 },
  rec: { backgroundColor: '#ff3b30' },
  chipText: { color: '#111', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  mark: { color: 'rgba(0,0,0,0.45)', fontSize: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  strip: { position: 'absolute', height: 76, borderRadius: 22, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, gap: 16 },
  card: { position: 'absolute', borderRadius: 24, padding: 14 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  baseline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  big: { color: '#111', fontSize: 44, fontWeight: '800', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  mini: { color: 'rgba(0,0,0,0.5)', fontSize: 10, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  val: { color: '#111', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 },
  vs: { width: 1, height: 38, backgroundColor: 'rgba(0,0,0,0.12)' },
  ib: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.06)' },
  saveBtn: { height: 44, minWidth: 44, paddingHorizontal: 14, borderRadius: 14, backgroundColor: '#111', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  saveText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  recBtn: { width: 58, height: 58, borderRadius: 18, backgroundColor: '#ff3b30', alignItems: 'center', justifyContent: 'center' },
  recStop: { width: 20, height: 20, borderRadius: 5, backgroundColor: '#fff' },
  recDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
})
