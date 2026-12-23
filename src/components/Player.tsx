import { useVideoPlayer, VideoView } from 'expo-video'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t as tr, useLang } from '../i18n'
import { Ionicons, Text } from './scaled'

/**
 * Bara de sus stă în afara video-ului: controalele native ale player-ului înghițeau atingerile
 * de pe butonul de închidere pus peste ele. Back-ul telefonului închide și el (onRequestClose).
 */
export function Player({ uri, onClose }: { uri: string; onClose: () => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const player = useVideoPlayer(uri, (p) => p.play())
  const name = decodeURIComponent(uri.split('/').pop() ?? '')
  return (
    <View style={{ flex: 1, backgroundColor: '#000', paddingLeft: insets.left, paddingRight: insets.right }}>
      <View style={[st.playerBar, { paddingTop: insets.top + 4 }]}>
        <Pressable onPressIn={onClose} style={st.playerBack} hitSlop={16}>
          <Ionicons name="chevron-back" size={28} color="#fff" />
          <Text style={st.playerBackText}>{tr('Înapoi')}</Text>
        </Pressable>
        <Text style={st.playerName} numberOfLines={1}>
          {name}
        </Text>
      </View>
      <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" />
    </View>
  )
}

const st = StyleSheet.create({
  playerBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 4, backgroundColor: '#000' },
  playerBack: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingRight: 12 },
  playerBackText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  playerName: { flex: 1, color: '#aaa', fontSize: 13 },
})
