import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { GoproPreview, type GoproPreviewState } from '../../modules/dashcam-storage/src/gopro'
import { usePipDrag } from '../hooks/usePipDrag'
import { t as tr, useLang } from '../i18n'
import { goproStreamStart, goproStreamStop, useGoproState } from '../lib/gopro/gopro'
import { getSettings, updateSettings, useSettings } from '../lib/settings'

const POS = {
  get: () => getSettings().gopro.pos,
  set: (k: 'portrait' | 'landscape', pos: { x: number; y: number }) =>
    updateSettings((s) => ({ ...s, gopro: { ...s.gopro, pos: { ...s.gopro.pos, [k]: pos } } })),
}

const BAR = 22

/**
 * Chenarul GoPro de pe ecranul camerei: imaginea live (dacă telefonul e pe Wi-Fi-ul camerei) și o
 * bandă cu starea: punct roșu = filmează, bateria, sau ce lipsește. Se mută cu degetul.
 */
export function GoproPip({ portrait, winW, winH, top, right, show }: { portrait: boolean; winW: number; winH: number; top: number; right: number; show: boolean }) {
  useLang()
  const g = useGoproState()
  const preview = useSettings().gopro.preview
  const live = show && preview && g.wifi === 'ready' && !!GoproPreview
  const [playing, setPlaying] = useState(false)
  const retry = useRef({ n: 0, next: 0 })

  useEffect(() => {
    if (!live) return
    retry.current = { n: 0, next: 0 }
    void goproStreamStart()
    return () => {
      setPlaying(false)
      void goproStreamStop()
    }
  }, [live])

  // camera oprește uneori fluxul (ex. când începe să filmeze): îl cerem din nou, tot mai rar
  const onState = useCallback((e: { nativeEvent: GoproPreviewState }) => {
    const ok = e.nativeEvent.state === 'playing'
    setPlaying(ok)
    if (ok) {
      retry.current = { n: 0, next: 0 }
      return
    }
    const r = retry.current
    if (Date.now() < r.next) return
    r.n++
    r.next = Date.now() + Math.min(30_000, 3000 * 2 ** r.n)
    void goproStreamStart()
  }, [])

  const width = portrait ? 150 : 170
  const height = BAR + (live ? Math.round((width * 9) / 16) : 0)
  const drag = usePipDrag({ right, top, width, height }, winW, winH, portrait, POS)
  if (!show || g.link === 'off') return null

  const cam = g.camera
  const text = !cam
    ? g.link === 'error'
      ? tr('negăsit')
      : tr('se conectează…')
    : [
        cam.recording ? 'REC' : tr('pregătit'),
        cam.battery != null ? `${cam.battery}%` : null,
        preview && g.wifi === 'join' ? 'Wi-Fi…' : preview && (g.wifi === 'manual' || g.wifi === 'failed') ? tr('fără imagine') : null,
      ]
        .filter(Boolean)
        .join(' · ')

  return (
    <Animated.View
      {...drag.panHandlers}
      style={[st.box, { left: winW - right - width, top, width, height }, { transform: drag.transform }]}
    >
      <View style={st.bar}>
        <View style={[st.dot, { backgroundColor: cam?.recording ? '#ff3b30' : cam ? '#34c759' : '#8e8e93' }]} />
        <Text style={st.text} numberOfLines={1}>
          GoPro {text}
        </Text>
      </View>
      {live && GoproPreview && (
        <View style={st.video}>
          <GoproPreview style={StyleSheet.absoluteFill} running onPreviewState={onState} />
          {!playing && (
            <View style={[StyleSheet.absoluteFill, st.wait]}>
              <Ionicons name="videocam-outline" size={20} color="#8e8e93" />
              <Text style={st.waitText}>{cam?.recording ? tr('Filmează; imaginea nu vine de la cameră') : tr('Aștept imaginea…')}</Text>
            </View>
          )}
        </View>
      )}
    </Animated.View>
  )
}

const st = StyleSheet.create({
  box: { position: 'absolute', overflow: 'hidden', borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', backgroundColor: 'rgba(0,0,0,0.6)' },
  bar: { height: BAR - 2, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: '#fff', fontSize: 11, fontWeight: '700', flexShrink: 1, fontVariant: ['tabular-nums'] },
  video: { flex: 1, backgroundColor: '#111' },
  wait: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, gap: 4, backgroundColor: '#111' },
  waitText: { color: '#8e8e93', fontSize: 10, textAlign: 'center' },
})
