import { Ionicons } from '@expo/vector-icons'
import type { Asset } from 'expo-media-library'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, Header } from '../components/ui'
import { notify } from '../lib/events'
import { deleteLoopClip, formatBytes, listGallery, listLoopClips, type LoopClip, saveToGallery } from '../lib/storage'

type Tab = 'loop' | 'saved'

interface SavedItem {
  asset: Asset
  name: string
  created: number
  isVideo: boolean
}

const fmtDate = (ms: number) => (ms ? new Date(ms).toLocaleString('ro-RO') : '')

export function ClipsScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<Tab>('saved')
  const [loop, setLoop] = useState<LoopClip[]>([])
  const [saved, setSaved] = useState<SavedItem[] | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoop(listLoopClips())
    try {
      const assets = await listGallery()
      const items = await Promise.all(
        assets.map(async (a) => {
          const info = await a.getInfo()
          return { asset: a, name: info.filename, created: info.creationTime ?? 0, isVideo: info.mediaType === 'video' }
        }),
      )
      setSaved(items.sort((x, y) => y.created - x.created))
    } catch {
      setSaved([])
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const playSaved = async (item: SavedItem) => {
    try {
      setPlaying(await item.asset.getUri())
    } catch (e) {
      notify(`Nu pot deschide: ${(e as Error).message}`, 'error')
    }
  }

  return (
    <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Header
        title="Clipuri"
        onBack={onBack}
        right={
          <View style={styles.tabs}>
            {(['saved', 'loop'] as Tab[]).map((t) => (
              <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabOn]}>
                <Text style={styles.tabText}>{t === 'saved' ? 'Salvate' : 'Buclă'}</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      {tab === 'loop' ? (
        <FlatList
          data={loop}
          keyExtractor={(c) => c.uri}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={<Text style={styles.empty}>Niciun clip în buclă.</Text>}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <Pressable style={styles.itemMain} onPress={() => setPlaying(item.uri)}>
                <Ionicons name="play-circle" size={30} color={colors.text} />
                <View>
                  <Text style={styles.itemTitle}>{fmtDate(item.modified)}</Text>
                  <Text style={styles.itemHint}>
                    {item.name} · {formatBytes(item.size)}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={async () => {
                  try {
                    await saveToGallery(item.uri)
                    notify('Clip salvat în galerie', 'save')
                    void refresh()
                  } catch (e) {
                    notify(`Eroare: ${(e as Error).message}`, 'error')
                  }
                }}
              >
                <Ionicons name="bookmark-outline" size={24} color={colors.text} />
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={() =>
                  Alert.alert('Ștergi clipul?', item.name, [
                    { text: 'Nu', style: 'cancel' },
                    {
                      text: 'Șterge',
                      style: 'destructive',
                      onPress: () => {
                        deleteLoopClip(item.uri)
                        void refresh()
                      },
                    },
                  ])
                }
              >
                <Ionicons name="trash-outline" size={24} color={colors.accent} />
              </Pressable>
            </View>
          )}
        />
      ) : saved == null ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
      ) : (
        <FlatList
          data={saved}
          keyExtractor={(c) => c.asset.id}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={<Text style={styles.empty}>Nimic salvat încă. Atinge ecranul în timpul înregistrării ca să salvezi un clip.</Text>}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <Pressable style={styles.itemMain} onPress={() => item.isVideo && playSaved(item)}>
                <Ionicons name={item.isVideo ? 'videocam' : 'image'} size={26} color={colors.text} />
                <View>
                  <Text style={styles.itemTitle}>{fmtDate(item.created)}</Text>
                  <Text style={styles.itemHint}>{item.name}</Text>
                </View>
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={() =>
                  Alert.alert('Ștergi din galerie?', item.name, [
                    { text: 'Nu', style: 'cancel' },
                    {
                      text: 'Șterge',
                      style: 'destructive',
                      onPress: async () => {
                        try {
                          await item.asset.delete()
                        } catch {}
                        void refresh()
                      },
                    },
                  ])
                }
              >
                <Ionicons name="trash-outline" size={24} color={colors.accent} />
              </Pressable>
            </View>
          )}
        />
      )}
      <Modal visible={playing != null} animationType="fade" supportedOrientations={['landscape']} onRequestClose={() => setPlaying(null)}>
        {playing && <Player uri={playing} onClose={() => setPlaying(null)} />}
      </Modal>
    </View>
  )
}

function Player({ uri, onClose }: { uri: string; onClose: () => void }) {
  const player = useVideoPlayer(uri, (p) => p.play())
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" />
      <Pressable onPress={onClose} style={styles.close} hitSlop={12}>
        <Ionicons name="close" size={28} color="#fff" />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 10, padding: 3 },
  tab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8 },
  tabOn: { backgroundColor: colors.accent },
  tabText: { color: colors.text, fontWeight: '600' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 40 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 18, backgroundColor: colors.card, borderRadius: 12, padding: 12, marginBottom: 8 },
  itemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  itemHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  close: { position: 'absolute', top: 20, right: 20, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, padding: 6 },
})
