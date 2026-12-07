import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { gpsText, gRatio, type HudProps } from './types'

type Icon = ComponentProps<typeof Ionicons>['name']
const AMBER = '#ffb020'

/** Tema C, „HUD”: fără panouri, text direct pe imagine, accent chihlimbar. */
export function HudTheme(p: HudProps) {
  const { insets: i, portrait } = p
  const ratio = gRatio(p)
  const controls = [
    <Ring key="set" icon="settings-outline" onPress={p.onSettings} />,
    <Pressable key="save" onPress={p.onSave} style={s.save} hitSlop={6}>
      <Ionicons name="bookmark-outline" size={24} color="#111" />
    </Pressable>,
    <Pressable key="rec" onPress={p.onRecord} style={s.rec} hitSlop={6}>
      <View style={p.isRecording ? s.recStop : s.recDot} />
    </Pressable>,
    <Ring key="photo" icon="camera-outline" onPress={p.onPhoto} />,
    <Ring key="clips" icon="play-circle-outline" onPress={p.onClips} />,
  ]
  return (
    <>
      {!portrait && (
        <>
          <View pointerEvents="none" style={[s.corner, { top: i.top + 12, left: i.left + 12, borderTopWidth: 2, borderLeftWidth: 2 }]} />
          <View pointerEvents="none" style={[s.corner, { bottom: i.bottom + 12, left: i.left + 12, borderBottomWidth: 2, borderLeftWidth: 2 }]} />
        </>
      )}
      <View pointerEvents="box-none" style={[s.top, { top: i.top + 22, left: i.left + (portrait ? 20 : 36), right: i.right + 100 }]}>
        <View pointerEvents="box-none" style={s.row}>
          <Text style={[s.txt, { color: p.isRecording ? '#ff3b30' : '#aaa' }]}>● {p.isRecording ? `REC ${p.elapsed}` : 'OPRIT'}</Text>
          <Pressable onPress={p.onMode} hitSlop={8}>
            <Text style={[s.txt, { color: AMBER }]}>{p.modeName} ▾</Text>
          </Pressable>
          {!portrait && <CamRes {...p} />}
          {p.savingLeft != null && <Text style={[s.txt, { color: '#34c759' }]}>SALVEZ {p.savingLeft}s</Text>}
        </View>
        {portrait && (
          <View pointerEvents="box-none" style={[s.row, { marginTop: 4 }]}>
            <CamRes {...p} />
          </View>
        )}
        <Text style={[s.txt, s.dim, { marginTop: 4 }]}>
          {p.storageLabel} · TELEGRAM {p.telegramOn ? 'ON' : 'OFF'}
        </Text>
      </View>

      {p.pip && (
        <View pointerEvents="none" style={[s.pip, portrait ? { right: 16, top: i.top + 86, width: 96, height: 128 } : { right: i.right + 100, top: i.top + 22, width: 180, height: 101 }]}>
          {p.pip}
        </View>
      )}

      {p.speed != null && (
        <View
          pointerEvents="none"
          style={portrait ? [s.abs, { left: 20, bottom: i.bottom + 140 }] : [s.abs, { left: 0, right: 0, bottom: i.bottom + 18, alignItems: 'center' }]}
        >
          <Text style={[s.speed, portrait && { fontSize: 56 }]}>{p.speed}</Text>
          <Text style={[s.txt, { color: AMBER, fontSize: 11 }]}>{p.speedUnit}</Text>
        </View>
      )}

      {(p.gforce !== undefined || p.gps !== undefined) && (
        <Pressable
          onPress={p.onSensitivity}
          style={portrait ? [s.abs, { right: 20, bottom: i.bottom + 146, alignItems: 'flex-end' }] : [s.abs, { left: i.left + 36, bottom: i.bottom + 28 }]}
        >
          {p.gforce !== undefined && (
            <>
              <Text style={[s.txt, s.dim]}>G · max {(p.gforce?.peak ?? 0).toFixed(2)} · {p.sensitivityLabel}</Text>
              <Text style={s.gval}>
                {(p.gforce?.g ?? 0).toFixed(2)}
                <Text style={{ fontSize: 13 }}> g</Text>
              </Text>
              <View style={s.gbar}>
                <View style={[s.gfill, { width: `${ratio * 100}%` }]} />
              </View>
            </>
          )}
          {p.gps !== undefined && <Text style={[s.txt, { marginTop: 8, fontSize: 11 }]}>{gpsText(p.gps, ' · ')}</Text>}
        </Pressable>
      )}

      <View
        style={
          portrait
            ? [s.abs, s.rowH, { left: 0, right: 0, bottom: i.bottom + 24 }]
            : [s.abs, s.colV, { right: i.right + 24, top: 0, bottom: 0 }]
        }
      >
        {portrait ? [controls[4], controls[3], controls[2], controls[1], controls[0]] : controls}
      </View>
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
    </>
  )
}

function Ring({ icon, onPress }: { icon: Icon; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.ring} hitSlop={6}>
      <Ionicons name={icon} size={22} color="#fff" />
    </Pressable>
  )
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 6 }
const s = StyleSheet.create({
  abs: { position: 'absolute' },
  top: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  txt: { color: '#fff', fontSize: 12, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', fontVariant: ['tabular-nums'], ...shadow },
  dim: { opacity: 0.7, fontSize: 10 },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: 'rgba(255,176,32,0.8)' },
  pip: { position: 'absolute', borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: AMBER, backgroundColor: '#111' },
  speed: { color: '#fff', fontSize: 72, fontWeight: '700', letterSpacing: -2, lineHeight: 76, fontVariant: ['tabular-nums'], ...shadow },
  gval: { color: '#fff', fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], ...shadow },
  gbar: { width: 120, height: 3, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 6 },
  gfill: { height: 3, backgroundColor: AMBER },
  rowH: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' },
  colV: { justifyContent: 'center', alignItems: 'center', gap: 16 },
  ring: { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.15)' },
  save: { width: 58, height: 58, borderRadius: 29, backgroundColor: AMBER, alignItems: 'center', justifyContent: 'center' },
  rec: { width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: AMBER, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#ff3b30' },
  recStop: { width: 26, height: 26, borderRadius: 6, backgroundColor: '#ff3b30' },
})
