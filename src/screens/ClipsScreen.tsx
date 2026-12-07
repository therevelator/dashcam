import { Ionicons } from '@expo/vector-icons'
import * as Sharing from 'expo-sharing'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, Header } from '../components/ui'
import { notify } from '../lib/events'
import {
  clearLoopClips,
  clipDurationSec,
  formatDuration,
  deleteLoopClip,
  formatBytes,
  keepFile,
  listLoopClips,
  listSavedClips,
  type LoopClip,
  type SavedClip,
} from '../lib/storage'

type Tab = 'loop' | 'saved'

/** „02:45 · 312 MB · LOOP_….mp4” pentru clipuri, „4.2 MB · poza.jpg” pentru poze */
function metaLine(name: string, size: number, modified: number, isVideo: boolean) {
  const d = isVideo ? clipDurationSec(name, modified) : null
  return [d != null ? formatDuration(d) : null, formatBytes(size), name].filter(Boolean).join(' · ')
}

const fmtDate = (ms: number) => (ms ? new Date(ms).toLocaleString('ro-RO') : '')

export function ClipsScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<Tab>('saved')
  const [loop, setLoop] = useState<LoopClip[]>([])
  const [saved, setSaved] = useState<SavedClip[] | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoop(listLoopClips())
    setSaved(listSavedClips())
  }, [])
  const loopBytes = loop.reduce((a, c) => a + c.size, 0)

  const clearAll = () =>
    Alert.alert(
      'Ștergi toată bucla?',
      `${loop.length} clipuri, ${formatBytes(loopBytes)}. Clipurile salvate nu se ating, nici cel care se înregistrează acum.`,
      [
        { text: 'Nu', style: 'cancel' },
        {
          text: 'Șterge tot',
          style: 'destructive',
          onPress: () => {
            const r = clearLoopClips()
            notify(`Am șters ${r.deleted} clipuri (${formatBytes(r.bytes)})`, 'save')
            void refresh()
          },
        },
      ],
    )

  useEffect(() => {
    void refresh()
  }, [refresh])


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
          ListHeaderComponent={
            loop.length ? (
              <View style={styles.listHeader}>
                <Text style={styles.itemHint}>
                  {loop.length} clipuri · {formatBytes(loopBytes)}
                </Text>
                <Pressable onPress={clearAll} style={styles.clearBtn} hitSlop={6}>
                  <Ionicons name="trash" size={16} color="#fff" />
                  <Text style={styles.clearText}>Șterge tot</Text>
                </Pressable>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <View style={styles.item}>
              <Pressable style={styles.itemMain} onPress={() => setPlaying(item.uri)}>
                <Ionicons name="play-circle" size={30} color={colors.text} />
                <View>
                  <Text style={styles.itemTitle}>{fmtDate(item.modified)}</Text>
                  <Text style={styles.itemHint}>{metaLine(item.name, item.size, item.modified, 'isVideo' in item ? Boolean(item.isVideo) : true)}</Text>
                </View>
              </Pressable>
              <Pressable
                hitSlop={8}
                onPress={async () => {
                  try {
                    const kept = await keepFile(item.uri)
                    notify(kept.inGallery ? 'Clip salvat (și în galerie)' : 'Clip salvat', 'save')
                    void refresh()
                  } catch (e) {
                    notify(`Eroare: ${(e as Error).message}`, 'error')
                  }
                }}
              >
                <Ionicons name="bookmark-outline" size={24} color={colors.text} />
              </Pressable>
              <ShareButton uri={item.uri} isVideo />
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
          keyExtractor={(c) => c.uri}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={<Text style={styles.empty}>Nimic salvat încă. Atinge ecranul în timpul înregistrării ca să salvezi un clip.</Text>}
          renderItem={({ item }) => (
            <View style={styles.item}>
              <Pressable style={styles.itemMain} onPress={() => item.isVideo && setPlaying(item.uri)}>
                <Ionicons name={item.isVideo ? 'videocam' : 'image'} size={26} color={colors.text} />
                <View>
                  <Text style={styles.itemTitle}>{fmtDate(item.modified)}</Text>
                  <Text style={styles.itemHint}>{metaLine(item.name, item.size, item.modified, 'isVideo' in item ? Boolean(item.isVideo) : true)}</Text>
                </View>
              </Pressable>
              <ShareButton uri={item.uri} isVideo={item.isVideo} />
              <Pressable
                hitSlop={8}
                onPress={() =>
                  Alert.alert('Ștergi clipul salvat?', `${item.name}\nCopia din galeria telefonului, dacă există, rămâne.`, [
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
      )}
      <Modal visible={playing != null} animationType="fade" supportedOrientations={['landscape']} onRequestClose={() => setPlaying(null)}>
        {playing && <Player uri={playing} onClose={() => setPlaying(null)} />}
      </Modal>
    </View>
  )
}

function ShareButton({ uri, isVideo }: { uri: string; isVideo: boolean }) {
  return (
    <Pressable
      hitSlop={8}
      onPress={async () => {
        try {
          if (!(await Sharing.isAvailableAsync())) throw new Error('Partajarea nu e disponibilă pe telefon')
          await Sharing.shareAsync(uri, {
            mimeType: isVideo ? 'video/mp4' : 'image/jpeg',
            dialogTitle: 'Trimite',
          })
        } catch (e) {
          notify(`Nu pot partaja: ${(e as Error).message}`, 'error')
        }
      }}
    >
      <Ionicons name="share-social-outline" size={24} color={colors.text} />
    </Pressable>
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
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  clearText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  close: { position: 'absolute', top: 20, right: 20, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, padding: 6 },
})
