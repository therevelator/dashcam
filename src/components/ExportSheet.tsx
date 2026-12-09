import { Ionicons } from '@expo/vector-icons'
import * as Sharing from 'expo-sharing'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { notify } from '../lib/events'
import { blurCopy, buildEvidence, canBlur, type ExportJob } from '../lib/export'
import { whenProcessed } from '../lib/storage'
import { colors } from './ui'

export interface ExportTarget {
  uri: string
  isVideo: boolean
}

type IconName = ComponentProps<typeof Ionicons>['name']

interface Busy {
  title: string
  stage: string
  progress: number | null
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function share(uri: string, mimeType: string) {
  // pe iOS foaia de partajare nu se deschide cât timp modalul nostru încă se închide
  await wait(350)
  if (!(await Sharing.isAvailableAsync())) throw new Error('Partajarea nu e disponibilă pe telefon')
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: 'Trimite' })
}

const isCancel = (e: unknown) => /anulat|cancel/i.test(String((e as Error)?.message ?? e))

/**
 * Meniul de la butonul de partajare: „Blur numere” / „Lasă așa” / „Pachet probă (ZIP)”.
 * Blur-ul și arhiva rulează nativ, cu bară de progres și buton de anulare.
 * Blur pe clipuri doar pe Android 10+ (pe versiunile vechi opțiunea nu apare); pozele merg peste tot.
 */
export function ExportSheet({ target, onClose }: { target: ExportTarget | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState<Busy | null>(null)
  const job = useRef<ExportJob | null>(null)

  useEffect(() => () => job.current?.cancel(), [])

  if (!target && !busy) return null

  const run = async (kind: 'blur' | 'plain' | 'evidence') => {
    if (!target) return
    const { uri, isVideo } = target
    // un singur modal: întâi intră progresul, apoi dispare meniul (două modale deodată pe iOS nu merg)
    if (isVideo || kind !== 'plain') setBusy({ title: 'Pregătesc fișierul', stage: 'Un moment…', progress: null })
    onClose()
    try {
      // dacă ștampila încă se aplică, așteptăm clipul final
      if (isVideo) await whenProcessed(uri)
      if (kind === 'plain') {
        setBusy(null)
        await share(uri, isVideo ? 'video/mp4' : 'image/jpeg')
        return
      }
      if (kind === 'blur') {
        setBusy({
          title: 'Blur pe numere',
          stage: isVideo ? 'Caut numerele în cadre, apoi re-encodez clipul' : 'Caut numerele în poză',
          progress: isVideo ? 0 : null,
        })
        const { job: j, result } = blurCopy(uri, (p) =>
          setBusy((b) => (b ? { ...b, progress: p, stage: p < 0.5 ? 'Caut numerele în cadre' : 'Re-encodez clipul' } : b)),
        )
        job.current = j
        const r = await result
        job.current = null
        setBusy(null)
        notify(
          r.plates
            ? isVideo
              ? 'Gata, numerele găsite sunt pixelate'
              : `Gata, am pixelat ${r.plates} ${r.plates === 1 ? 'număr' : 'numere'}`
            : 'N-am găsit numere lizibile; trimit copia oricum',
          'save',
        )
        await share(r.uri, isVideo ? 'video/mp4' : 'image/jpeg')
        return
      }
      setBusy({ title: 'Pachet de probă', stage: 'Pregătesc datele', progress: 0 })
      const { job: j, result } = buildEvidence(uri, (p, stage) => setBusy((b) => (b ? { ...b, progress: p, stage } : b)))
      job.current = j
      const r = await result
      job.current = null
      setBusy(null)
      notify(r.withPair ? 'Pachet gata: spate + față, traseu, viteză și g' : 'Pachet gata (fără clipul pereche)', 'save')
      await share(r.uri, 'application/zip')
    } catch (e) {
      job.current = null
      setBusy(null)
      if (isCancel(e)) notify('Export anulat', 'info')
      else notify(`Exportul nu a mers: ${(e as Error).message}`, 'error')
    }
  }

  const options: { key: 'blur' | 'plain' | 'evidence'; icon: IconName; title: string; hint: string }[] = []
  if (target) {
    if (canBlur(target.isVideo)) {
      options.push({
        key: 'blur',
        icon: 'eye-off-outline',
        title: 'Blur numere',
        hint: target.isVideo
          ? 'Pixelez numerele de înmatriculare și trimit copia. Durează cam cât clipul.'
          : 'Pixelez numerele de înmatriculare și trimit copia.',
      })
    }
    options.push({ key: 'plain', icon: 'share-social-outline', title: 'Lasă așa', hint: 'Trimit fișierul original.' })
    if (target.isVideo) {
      options.push({
        key: 'evidence',
        icon: 'document-attach-outline',
        title: 'Pachet probă (ZIP)',
        hint: 'Clipul din spate + față, traseul GPS, viteza și forța g, cu raport. Bun pentru asigurare.',
      })
    }
  }

  return (
    <Modal
      visible={!!target || !!busy}
      transparent
      animationType="fade"
      supportedOrientations={['landscape', 'portrait']}
      onRequestClose={busy ? () => job.current?.cancel() : onClose}
    >
      {busy ? (
        <View style={styles.backdropCenter}>
          <View style={styles.progressCard}>
            <Text style={styles.title}>{busy.title}</Text>
            <Text style={styles.optionHint}>{busy.stage}</Text>
            <View style={styles.barBg}>
              <View
                style={[
                  styles.barFg,
                  busy.progress == null ? styles.barIndeterminate : { width: `${Math.round(busy.progress * 100)}%` },
                ]}
              />
            </View>
            <Text style={styles.percent}>{busy.progress == null ? '' : `${Math.round(busy.progress * 100)}%`}</Text>
            {job.current && (
              <Pressable style={styles.cancel} onPress={() => job.current?.cancel()}>
                <Text style={styles.cancelText}>Anulează</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : (
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
            <Text style={styles.title}>Trimite</Text>
            {options.map((o) => (
              <Pressable
                key={o.key}
                style={({ pressed }) => [styles.option, pressed && { opacity: 0.7 }]}
                onPress={() => void run(o.key)}
              >
                <Ionicons name={o.icon} size={24} color={colors.text} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionTitle}>{o.title}</Text>
                  <Text style={styles.optionHint}>{o.hint}</Text>
                </View>
              </Pressable>
            ))}
            <Pressable style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>Renunț</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      )}
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end', alignItems: 'center' },
  backdropCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: colors.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    gap: 6,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', marginBottom: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 10 },
  optionTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  optionHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  cancel: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 24, marginTop: 4 },
  cancelText: { color: colors.accent, fontWeight: '700', fontSize: 15 },
  progressCard: { width: '80%', maxWidth: 420, backgroundColor: colors.card, borderRadius: 16, padding: 20, gap: 8 },
  barBg: { height: 8, borderRadius: 4, backgroundColor: colors.chip, overflow: 'hidden', marginTop: 8 },
  barFg: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  barIndeterminate: { width: '30%', opacity: 0.6 },
  percent: { color: colors.muted, fontSize: 12, textAlign: 'right' },
})
