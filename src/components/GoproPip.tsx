import { Ionicons } from '@expo/vector-icons'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { GoproPreview, type GoproPreviewState } from '../../modules/dashcam-storage/src/gopro'
import { usePipDrag } from '../hooks/usePipDrag'
import { t as tr, useLang } from '../i18n'
import { goproImage, goproStreamStart, goproStreamStop, goproView, useGoproState } from '../lib/gopro/gopro'
import type { LensRect } from '../lib/lens'
import { getSettings, updateSettings, useSettings } from '../lib/settings'

const POS = {
  get: () => getSettings().gopro.pos,
  set: (k: 'portrait' | 'landscape', pos: { x: number; y: number }) =>
    updateSettings((s) => ({ ...s, gopro: { ...s.gopro, pos: { ...s.gopro.pos, [k]: pos } } })),
}

const BAR = 22

/**
 * Chenarul GoPro de pe ecranul camerei: imaginea live (dacă telefonul e pe Wi-Fi-ul camerei) și o
 * bandă cu starea: punct roșu = filmează, bateria, sau ce lipsește. Se mută cu degetul. `full` = aleasă
 * la schimbarea camerei, pe tot ecranul (același view: camera trimite un singur flux). `watched` =
 * cineva se uită la ea pe pagina Live, deci are nevoie de imagine și cu chenarul oprit.
 */
export function GoproPip({ portrait, winW, winH, top, right, show, full, watched, lens, k = 1 }: { portrait: boolean; winW: number; winH: number; top: number; right: number; show: boolean; full: boolean; watched: boolean; lens?: LensRect | null; /** mărirea pe tabletă */ k?: number }) {
  useLang()
  const g = useGoproState()
  const preview = useSettings().gopro.preview
  const wanted = preview || full || watched
  useEffect(() => {
    goproView(show && (full || watched))
    return () => goproView(false)
  }, [show, full, watched])
  const live = show && wanted && g.wifi === 'ready' && !!GoproPreview
  const [playing, setPlaying] = useState(false)
  const retry = useRef({ n: 0, next: 0 })

  useEffect(() => {
    if (!live) return
    retry.current = { n: 0, next: 0 }
    void goproStreamStart()
    return () => {
      setPlaying(false)
      goproImage(false)
      void goproStreamStop()
    }
  }, [live])

  // camera oprește uneori fluxul (ex. când începe să filmeze): îl cerem din nou, tot mai rar
  const onState = useCallback((e: { nativeEvent: GoproPreviewState }) => {
    const ok = e.nativeEvent.state === 'playing'
    setPlaying(ok)
    goproImage(ok)
    if (ok) {
      retry.current = { n: 0, next: 0 }
      return
    }
    const r = retry.current
    if (Date.now() < r.next) return
    r.n++
    r.next = Date.now() + Math.min(30_000, 3000 * 2 ** r.n)
    void goproStreamStart(r.n >= 3)
  }, [])

  const width = (portrait ? 150 : 170) * k
  const height = BAR + (live ? Math.round((width * 9) / 16) : 0)
  const drag = usePipDrag({ right, top, width, height }, winW, winH, portrait, POS)
  if (!show || (g.link === 'off' && !full)) return null

  const cam = g.camera
  const text = !cam
    ? g.link === 'error'
      ? tr('negăsit')
      : tr('se conectează…')
    : [
        cam.recording ? 'REC' : tr('pregătit'),
        cam.battery != null ? `${cam.battery}%` : null,
        wanted && g.wifi === 'join' ? 'Wi-Fi…' : wanted && (g.wifi === 'manual' || g.wifi === 'failed') ? tr('fără imagine') : null,
      ]
        .filter(Boolean)
        .join(' · ')

  // pe tot ecranul: cadrul 16:9 întreg, netăiat, ca imaginea telefonului
  // în busola Offroad: umple cercul, marginile cadrului ies din el
  const fw = lens ? Math.max(lens.size, ((lens.h ?? lens.size) * 16) / 9) : Math.min(winW, (winH * 16) / 9)
  const fh = (fw * 9) / 16
  const why = live
    ? cam?.recording
      ? tr('Filmează; imaginea nu vine de la cameră')
      : tr('Aștept imaginea…')
    : g.wifi === 'manual' || g.wifi === 'failed'
      ? tr('Leagă telefonul la Wi-Fi-ul camerei din Setări → GoPro.')
      : cam
        ? tr('Se leagă la Wi-Fi-ul camerei…')
        : tr('Camera GoPro nu e legată: {0}', { 0: text })

  return (
    <Animated.View
      {...(full ? {} : drag.panHandlers)}
      pointerEvents={full ? 'none' : 'auto'}
      style={full ? [st.full, lens && { left: lens.x, top: lens.y, right: undefined, bottom: undefined, width: lens.size, height: lens.h ?? lens.size, overflow: 'hidden' }] : [st.box, { left: winW - right - width, top, width, height }, { transform: drag.transform }]}
    >
      {!full && (
        <View style={st.bar}>
          <View style={[st.dot, { backgroundColor: cam?.recording ? '#ff3b30' : cam ? '#34c759' : '#8e8e93' }]} />
          <Text style={st.text} numberOfLines={1}>
            GoPro {text}
          </Text>
        </View>
      )}
      <View key="video" style={full ? { width: fw, height: fh } : live ? st.video : st.none}>
        {live && GoproPreview && <GoproPreview style={StyleSheet.absoluteFill} running onPreviewState={onState} />}
        {!playing && (live || full) && (
          <View style={[StyleSheet.absoluteFill, st.wait]}>
            <Ionicons name="videocam-outline" size={full ? 40 : 20} color="#8e8e93" />
            <Text style={[st.waitText, full && { fontSize: 15 }]}>{why}</Text>
          </View>
        )}
      </View>
    </Animated.View>
  )
}

const st = StyleSheet.create({
  box: { position: 'absolute', overflow: 'hidden', borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', backgroundColor: 'rgba(0,0,0,0.6)' },
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  none: { height: 0 },
  bar: { height: BAR - 2, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: '#fff', fontSize: 11, fontWeight: '700', flexShrink: 1, fontVariant: ['tabular-nums'] },
  video: { flex: 1, backgroundColor: '#111' },
  wait: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, gap: 4, backgroundColor: '#111' },
  waitText: { color: '#8e8e93', fontSize: 10, textAlign: 'center' },
})
