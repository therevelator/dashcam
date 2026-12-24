import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'
import { Modal, Pressable, StyleSheet, Switch, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { notify } from '../lib/events'
import { errorText, shareFile } from '../lib/share'
import { lastBlurStats, muteAvailable } from '../../modules/dashcam-storage/src'
import { blurCopy, buildEvidence, canBlur, type ExportJob, shareableVideo, withoutSound } from '../lib/export'
import { hasBurnedOverlay, overlayAvailable, overlayCopy } from '../lib/stamp'
import { whenProcessed } from '../lib/storage'
import { readTrack } from '../lib/track'
import { getSettings, type OverlaySettings, type PhotoOverlaySettings, updateSettings, useSettings } from '../lib/settings'
import { PHOTO_PRESETS, photoOverlayLines, readPhotoMeta } from '../lib/photoMeta'
import { stampPhoto, stampPhotoAvailable } from '../../modules/dashcam-storage/src'
import { toPath } from '../lib/storage-paths'
import { Directory, File, Paths } from 'expo-file-system'
import { colors } from './ui'
import { t, useLang } from '../i18n'
import { ALL_ORIENTATIONS } from '../lib/orientations'
import { Ionicons, Text } from './scaled'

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
  await shareFile(uri, { mimeType, dialogTitle: t('Trimite') })
}

const isCancel = (e: unknown) => /anulat|cancel/i.test(String((e as Error)?.message ?? e))

/**
 * Meniul de la butonul de partajare: „Blur numere” / „Fără blur” / „Pachet probă (ZIP)”.
 * Blur-ul și arhiva rulează nativ, cu bară de progres și buton de anulare.
 * Blur pe clipuri doar pe Android 10+ (pe versiunile vechi opțiunea nu apare); pozele merg peste tot.
 */
export function ExportSheet({ target, onClose }: { target: ExportTarget | null; onClose: () => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState<Busy | null>(null)
  const job = useRef<ExportJob | null>(null)
  // overlay-ul (viteză, poziție, semne…) se alege la fiecare export; implicit pornit
  const [withOverlay, setWithOverlayState] = useState(() => getSettings().exportOverlay ?? true)
  const setWithOverlay = (v: boolean) => {
    setWithOverlayState(v)
    if (v) setElsOpen(true)
    updateSettings((x) => ({ ...x, exportOverlay: v }))
  }
  const canMute = !!target?.isVideo && muteAvailable()
  const mute = useSettings().privacy.muteExports
  const setMute = (muteExports: boolean) => updateSettings((x) => ({ ...x, privacy: { ...x.privacy, muteExports } }))
  const overlayState = (() => {
    if (!target?.isVideo || !overlayAvailable()) return 'none' as const
    if (hasBurnedOverlay(target.uri)) return 'burned' as const
    return readTrack(target.uri) ? ('ok' as const) : ('none' as const)
  })()
  const addOverlay = overlayState === 'ok' && withOverlay
  // elementele overlay-ului: pornesc de la Setări → Overlay, iar alegerea de aici rămâne salvată
  const [els, setElsState] = useState<OverlaySettings>(() => getSettings().overlay)
  const setEls = (fn: (x: OverlaySettings) => OverlaySettings) =>
    setElsState((x) => {
      const n = fn(x)
      updateSettings((st) => ({ ...st, overlay: { ...st.overlay, ...n } }))
      return n
    })
  // pozele: simplu / cu locație / overlay complet / cu OBD, din datele salvate în clipa pozei
  const photoMeta = useMemo(
    () => (target && !target.isVideo && stampPhotoAvailable() ? readPhotoMeta(target.uri) : null),
    [target?.uri, target?.isVideo],
  )
  const [pEls, setPElsState] = useState<PhotoOverlaySettings>(() => getSettings().photoOverlay)
  const setPEls = (n: PhotoOverlaySettings) => {
    setPElsState(n)
    updateSettings((st) => ({ ...st, photoOverlay: n }))
  }
  const photoOverlay = !!photoMeta && pEls.enabled
  const [elsOpen, setElsOpen] = useState(true)
  useEffect(() => {
    if (target) {
      setElsState(getSettings().overlay)
      setPElsState(getSettings().photoOverlay)
      const ov = getSettings().exportOverlay ?? true
      setWithOverlayState(ov)
      setElsOpen(ov)
    }
  }, [target?.uri])
  const hasObd = !!(target?.isVideo && readTrack(target.uri)?.obd)
  const ELEMENTS: [keyof OverlaySettings, string][] = [
    ['speed', t('Viteza')],
    ['speedLimit', t('Limita')],
    ['signs', t('Semne')],
    ['position', t('Coordonate')],
    ['street', t('Adresa / Strada')],
    ['altitude', t('Altitudine')],
    ['grade', t('Pantă')],
    ['heading', t('Direcție')],
    ['gforce', t('Forța g')],
    ['obd', hasObd ? 'OBD-II' : t('OBD-II (fără date)')],
  ]

  useEffect(() => () => job.current?.cancel(), [])

  if (!target && !busy) return null

  const run = async (kind: 'blur' | 'plain' | 'evidence') => {
    if (!target) return
    const { uri, isVideo } = target
    // un singur modal: întâi intră progresul, apoi dispare meniul (două modale deodată pe iOS nu merg)
    const overlay = addOverlay && kind !== 'evidence'
    const photoStep = async (src: string) => {
      setBusy({ title: t('Overlay'), stage: t('Se adaugă datele pe poză'), progress: null })
      const { lines, limit } = await photoOverlayLines(photoMeta!, pEls)
      const dir = new Directory(Paths.cache, 'export')
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
      const name = decodeURIComponent(src.split('/').pop() ?? 'poza.jpg').replace(/\.(jpe?g|png|heic)$/i, '')
      const out = new File(dir, `${name}_overlay.jpg`)
      if (out.exists) out.delete()
      await stampPhoto(toPath(src), toPath(out.uri), lines, limit)
      return out.uri
    }
    const overlayStep = async (src: string) => {
      setBusy({ title: t('Overlay'), stage: t('Se adaugă datele în clip (viteză, poziție, semne…)'), progress: null })
      return overlayCopy(src, '_overlay', uri, els)
    }
    const soundStep = async (src: string) => {
      if (mute) setBusy({ title: t('Fără sunet'), stage: t('Se scoate sunetul; imaginea rămâne neatinsă'), progress: null })
      return withoutSound(src)
    }
    if (isVideo || kind !== 'plain') setBusy({ title: t('Se pregătește fișierul'), stage: t('Un moment…'), progress: null })
    onClose()
    try {
      // dacă ștampila încă se aplică, așteptăm clipul final
      if (isVideo) await whenProcessed(uri)
      if (kind === 'plain') {
        let out = uri
        if (overlay) out = await overlayStep(uri)
        else if (!isVideo && photoOverlay) out = await photoStep(uri)
        else if (isVideo) {
          setBusy({ title: t('Se pregătește clipul'), stage: t('Conversie în H.264, compatibil cu orice aplicație'), progress: null })
          out = await shareableVideo(uri)
        }
        if (isVideo) out = await soundStep(out)
        setBusy(null)
        await share(out, isVideo ? 'video/mp4' : 'image/jpeg')
        return
      }
      if (kind === 'blur') {
        setBusy({
          title: t('Blur pe numere'),
          stage: isVideo ? t('Se caută numerele în cadre, apoi clipul se re-encodează') : t('Se caută numerele în fotografie'),
          progress: isVideo ? 0 : null,
        })
        const { job: j, result } = blurCopy(uri, (p) =>
          setBusy((b) => (b ? { ...b, progress: p, stage: p < 0.5 ? t('Se caută numerele în cadre') : t('Clipul se re-encodează') } : b)),
        )
        job.current = j
        const r = await result
        job.current = null
        let finalUri = overlay ? await overlayStep(r.uri) : !isVideo && photoOverlay ? await photoStep(r.uri) : r.uri
        if (isVideo) finalUri = await soundStep(finalUri)
        setBusy(null)
        const took = isVideo ? lastBlurStats() : ''
        notify(
          r.plates
            ? isVideo
              ? t('Finalizat: numerele găsite au fost pixelate{0}', { 0: took ? ` (${took})` : '' })
              : t('Finalizat: au fost pixelate {plates} {0}', { plates: r.plates, 0: r.plates === 1 ? t('număr') : t('numere') })
            : t('Nu s-au găsit numere lizibile; copia se trimite fără modificări. Verifică clipul înainte să-l publici.'),
          'save',
        )
        await share(finalUri, isVideo ? 'video/mp4' : 'image/jpeg')
        return
      }
      setBusy({ title: t('Pachet de probă'), stage: t('Se pregătesc datele'), progress: 0 })
      const { job: j, result } = buildEvidence(uri, (p, stage) => setBusy((b) => (b ? { ...b, progress: p, stage } : b)))
      job.current = j
      const r = await result
      job.current = null
      setBusy(null)
      notify(r.withPair ? t('Pachet pregătit: spate + față, traseu, viteză și forța g') : t('Pachet pregătit (fără clipul pereche)'), 'save')
      await share(r.uri, 'application/zip')
    } catch (e) {
      job.current = null
      setBusy(null)
      if (isCancel(e)) notify(t('Export anulat'), 'info')
      else notify(t('Exportul nu a mers: {message}', { message: errorText(e) }), 'error')
    }
  }

  const options: { key: 'blur' | 'plain' | 'evidence'; icon: IconName; title: string; hint: string }[] = []
  if (target) {
    if (canBlur(target.isVideo)) {
      options.push({
        key: 'blur',
        icon: 'eye-off-outline',
        title: t('Blur numere'),
        hint: target.isVideo
          ? t('Numerele de înmatriculare se pixelează într-o copie la 1080p, care apoi se trimite. Durează aproximativ cât clipul.')
          : t('Numerele de înmatriculare se pixelează într-o copie, care apoi se trimite.'),
      })
    }
    options.push({
      key: 'plain',
      icon: 'share-social-outline',
      title: t('Fără blur'),
      hint: addOverlay ? t('Clipul se trimite la rezoluția originală, cu overlay-ul ales mai sus.') : t('Se trimite fișierul original, la rezoluția originală.'),
    })
    if (target.isVideo) {
      options.push({
        key: 'evidence',
        icon: 'document-attach-outline',
        title: t('Pachet probă (ZIP)'),
        hint: t('Clipul din spate + față, traseul GPS, viteza și forța g, cu raport PDF. Util pentru asigurator sau poliție.'),
      })
    }
  }

  return (
    <Modal
      visible={!!target || !!busy}
      transparent
      animationType="fade"
      supportedOrientations={ALL_ORIENTATIONS}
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
                <Text style={styles.cancelText}>{t('Anulează')}</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : (
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
            <Text style={styles.title}>{t('Trimite')}</Text>
            {overlayState !== 'none' && (
              <Pressable style={styles.overlayRow} onPress={() => overlayState === 'ok' && setWithOverlay(!withOverlay)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionTitle}>{t('Cu overlay')}</Text>
                  <Text style={styles.optionHint}>
                    {overlayState === 'burned'
                      ? t('Clipul are deja overlay-ul arș (ștampila la salvare era pornită).')
                      : t('Data și ora, plus elementele bifate mai jos. Se aplică la ambele variante de export.')}
                  </Text>
                </View>
                {overlayState === 'ok' && <Switch value={withOverlay} onValueChange={setWithOverlay} />}
              </Pressable>
            )}
            {canMute && (
              <Pressable style={styles.overlayRow} onPress={() => setMute(!mute)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionTitle}>{t('Fără sunet')}</Text>
                  <Text style={styles.optionHint}>{t('Copia trimisă nu are sunet (voci, muzică). Pachetul de probă păstrează clipul original, cu sunet.')}</Text>
                </View>
                <Switch value={mute} onValueChange={setMute} />
              </Pressable>
            )}
            {addOverlay && (
              <>
                <Pressable onPress={() => setElsOpen((x) => !x)} style={styles.elsHead} hitSlop={6}>
                  <Text style={styles.optionHint} numberOfLines={elsOpen ? undefined : 1}>
                    {elsOpen
                      ? t('Ce apare în clip (alegerea rămâne salvată):')
                      : ELEMENTS.filter(([k]) => els[k] !== false).map(([, l]) => l).join(' · ') || t('Doar data și ora')}
                  </Text>
                  <Ionicons name={elsOpen ? 'chevron-up' : 'options-outline'} size={16} color={colors.muted} />
                </Pressable>
                {elsOpen && (
                  <View style={styles.chips}>
                    {ELEMENTS.map(([k, l]) => {
                      const on = els[k] !== false
                      return (
                        <Pressable key={k} onPress={() => setEls((x) => ({ ...x, [k]: !on }))} style={[styles.chip, on && styles.chipOn]}>
                          <Text style={[styles.chipText, on && { color: colors.text }]}>{on ? '✓ ' : ''}{l}</Text>
                        </Pressable>
                      )
                    })}
                  </View>
                )}
              </>
            )}
            {!!photoMeta && (
              <>
                <Text style={styles.optionTitle}>{t('Poza')}</Text>
                <View style={styles.chips}>
                  {(
                    [
                      ['simple', t('Simplă')],
                      ['location', t('Cu locație')],
                      ['full', t('Overlay complet')],
                      ['obd', t('Cu date OBD')],
                    ] as const
                  ).map(([k, l]) => {
                    const p = PHOTO_PRESETS[k]
                    const on = (Object.keys(p) as (keyof PhotoOverlaySettings)[]).every((x) => p[x] === pEls[x])
                    return (
                      <Pressable key={k} onPress={() => setPEls(p)} style={[styles.chip, on && styles.chipOn]}>
                        <Text style={[styles.chipText, on && { color: colors.text }]}>{l}</Text>
                      </Pressable>
                    )
                  })}
                </View>
                {pEls.enabled && (
                  <View style={styles.chips}>
                    {(
                      [
                        ['speed', t('Viteza')],
                        ['location', t('Coordonate')],
                        ['details', t('Altitudine, direcție')],
                        ['street', t('Strada')],
                        ['signs', t('Semne')],
                        ...(photoMeta.obd?.length ? ([['obd', 'OBD-II']] as const) : []),
                      ] as [keyof PhotoOverlaySettings, string][]
                    ).map(([k, l]) => {
                      const on = !!pEls[k]
                      return (
                        <Pressable key={k} onPress={() => setPEls({ ...pEls, [k]: !on })} style={[styles.chip, on && styles.chipOn]}>
                          <Text style={[styles.chipText, on && { color: colors.text }]}>
                            {on ? '✓ ' : ''}
                            {l}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                )}
                <Text style={[styles.optionHint, { paddingHorizontal: 6, marginBottom: 4 }]}>
                  {pEls.enabled
                    ? t('Data și ora apar mereu. Datele sunt cele din clipa pozei; poza originală rămâne neschimbată. Alegerea rămâne salvată.')
                    : t('Poza se trimite așa cum a fost făcută, fără nimic scris pe ea.')}
                </Text>
              </>
            )}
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
            {options.some((o) => o.key === 'blur') && (
              <View style={styles.warn}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.muted} />
                <Text style={[styles.optionHint, { flex: 1, marginTop: 0 }]}>
                  {t('Blur-ul automat poate rata numere (mici, din unghi, murdare, noaptea, acoperite parțial) și nu ascunde fețele, sunetul, mașina, străzile sau numerele de casă. Dacă publici clipul, răspunderea (GDPR) e a ta: uită-te prin el înainte.')}
                </Text>
              </View>
            )}
            <Pressable style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>{t('Renunț')}</Text>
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
  overlayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    marginBottom: 4,
    borderRadius: 10,
    backgroundColor: colors.chip,
  },
  elsHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingBottom: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 6, paddingBottom: 6 },
  chip: { borderWidth: 1, borderColor: '#4b5059', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  chipOn: { borderColor: colors.green, backgroundColor: 'rgba(60,207,110,0.12)' },
  chipText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 10 },
  optionTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  optionHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingHorizontal: 6, paddingTop: 4 },
  cancel: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 24, marginTop: 4 },
  cancelText: { color: colors.accent, fontWeight: '700', fontSize: 15 },
  progressCard: { width: '80%', maxWidth: 420, backgroundColor: colors.card, borderRadius: 16, padding: 20, gap: 8 },
  barBg: { height: 8, borderRadius: 4, backgroundColor: colors.chip, overflow: 'hidden', marginTop: 8 },
  barFg: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  barIndeterminate: { width: '30%', opacity: 0.6 },
  percent: { color: colors.muted, fontSize: 12, textAlign: 'right' },
})
