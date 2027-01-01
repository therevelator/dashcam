import * as Location from 'expo-location'
import { Paths } from 'expo-file-system'
import { useVideoPlayer, VideoView } from 'expo-video'
import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCameraDevices, VisionCamera } from 'react-native-vision-camera'
import { Ionicons, Text } from '../components/scaled'
import { ChoiceRow, colors, Row, TextButton, ToggleRow } from '../components/ui'
import { N_, t, useLang } from '../i18n'
import { sendDebugLog } from '../lib/debugLogSend'
import { PROBE_SEC, runProbe } from '../lib/probe'
import { applyRole, type Role, roleValues, undoRole } from '../lib/role'
import { getSettings, updateSettings, useSettings } from '../lib/settings'
import { galleryNeedsPermission, hasGalleryPermission, requestGalleryPermission, storageStatus } from '../lib/storage'
import { loopChoices } from '../lib/videoCodec'
import { checkSystem, type SystemCheck } from '../lib/systemStatus'
import { TelegramConnect } from './SettingsScreen'

/**
 * Configurarea de la prima pornire, după alegerea limbii. Drumul e altul pentru telefonul de zi cu zi și pentru
 * unul vechi lăsat în mașină. Pasul se ține minte: dacă omul iese la jumătate, revine unde a rămas.
 * Orice se alege aici se găsește și în Setări. Obligatorii sunt doar rolul și camera.
 */
type Step = 'role' | 'perms' | 'place' | 'system' | 'options' | 'telegram' | 'probe'
const STEPS: Record<Role, Step[]> = {
  main: ['role', 'perms', 'system', 'options', 'probe'],
  spare: ['role', 'perms', 'place', 'system', 'options', 'telegram', 'probe'],
}
const android = Platform.OS === 'android'
export const setupNeedsCamera = (step: string | undefined) => step === 'probe'

/** rolul și valorile lui, după cât loc e pe volumul pe care se filmează */
export const chooseRole = (role: Role) =>
  updateSettings((s) => applyRole(s, role, roleValues(role, { freeBytes: storageStatus().freeBytes, android })))

export function SetupScreen({ onDone }: { onDone: () => void }) {
  useLang()
  const s = useSettings()
  const insets = useSafeAreaInsets()
  const steps = STEPS[s.role ?? 'main']
  const at = Math.max(0, steps.indexOf((s.setupStep ?? 'role') as Step))
  const step = s.role ? steps[at] : 'role'
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const go = useCallback((by: 1 | -1) => {
    const x = getSettings()
    const list = STEPS[x.role ?? 'main']
    const i = Math.max(0, list.indexOf((x.setupStep ?? 'role') as Step)) + by
    if (i >= list.length) {
      // Stare sistem s-a arătat deja aici, pe pași
      updateSettings((y) => ({ ...y, setupDone: true, setupStep: undefined, permissionsAsked: true, systemStatusSeen: true }))
      return onDone()
    }
    if (i >= 0) updateSettings((y) => ({ ...y, setupStep: list[i] }))
    scroll.current?.scrollTo({ y: 0, animated: false })
  }, [onDone])
  const next = useCallback(() => go(1), [go])

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'role') return false
      go(-1)
      return true
    })
    return () => sub.remove()
  }, [step, go])

  const n = steps.indexOf(step)
  return (
    <View style={[st.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={st.bar}>
        {n > 0 ? (
          <Pressable onPress={() => go(-1)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Înapoi')} style={st.back}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
        ) : null}
        {s.role ? <Text style={st.count}>{t('Pasul {n} din {all}', { n: n + 1, all: steps.length })}</Text> : null}
      </View>
      <ScrollView ref={scroll} contentContainerStyle={[st.body, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
        {step === 'role' && <RoleStep next={next} />}
        {step === 'perms' && <PermsStep next={next} />}
        {step === 'place' && <PlaceStep next={next} />}
        {step === 'system' && <SystemStep next={next} />}
        {step === 'options' && <OptionsStep next={next} />}
        {step === 'telegram' && <TelegramStep next={next} />}
        {step === 'probe' && <ProbeStep next={next} />}
      </ScrollView>
    </View>
  )
}

function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <Text style={st.title}>{title}</Text>
      {children ? <Text style={st.sub}>{children}</Text> : null}
    </>
  )
}

const Btn = ({ title, onPress, quiet, disabled }: { title: string; onPress: () => void; quiet?: boolean; disabled?: boolean }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    style={({ pressed }) => [st.btn, quiet && st.btnQuiet, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
  >
    <Text style={[st.btnText, quiet && { color: colors.text }]}>{title}</Text>
  </Pressable>
)

const Point = ({ children }: { children: string }) => (
  <View style={st.point}>
    <Ionicons name="checkmark" size={18} color={colors.green} style={{ marginTop: 2 }} />
    <Text style={st.pointText}>{children}</Text>
  </View>
)

// ---- rolul ----

const ROLES: { id: Role; icon: 'phone-portrait-outline' | 'car-outline'; title: string; hint: string }[] = [
  {
    id: 'main',
    icon: 'phone-portrait-outline',
    title: N_('Telefonul meu de zi cu zi'),
    hint: N_('Îl pui în suport când pleci și îl iei cu tine. Bucla ocupă puțin loc, iar filmarea se oprește mai devreme, ca să-ți rămână baterie.'),
  },
  {
    id: 'spare',
    icon: 'car-outline',
    title: N_('Un telefon vechi, lăsat în mașină'),
    hint: N_('Stă mereu în suport, la încărcător. Bucla e mai lungă, păzește și în parcare, iar alertele îți vin pe telefonul tău.'),
  },
]

function RoleStep({ next }: { next: () => void }) {
  const role = useSettings().role
  return (
    <>
      <Head title={t('Ce telefon e ăsta?')}>{t('Pun setările potrivite pentru el. Le poți schimba pe toate din Setări, oricând.')}</Head>
      {ROLES.map((r) => (
        <Pressable
          key={r.id}
          onPress={() => {
            if (role !== r.id) chooseRole(r.id)
            next()
          }}
          accessibilityRole="button"
          style={({ pressed }) => [st.option, role === r.id && { borderColor: colors.accent }, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name={r.icon} size={30} color={colors.text} />
          <View style={{ flex: 1 }}>
            <Text style={st.optionTitle}>{t(r.title)}</Text>
            <Text style={st.optionHint}>{t(r.hint)}</Text>
          </View>
        </Pressable>
      ))}
    </>
  )
}

// ---- permisiunile ----

interface Perm {
  id: string
  title: string
  why: string
  granted: () => Promise<boolean>
  ask: () => Promise<unknown>
}

const galleryWanted = () => getSettings().copyToGallery
const PERMS: Perm[] = [
  {
    id: 'camera',
    title: N_('Cameră'),
    why: N_('Fără ea nu se poate filma. E singura obligatorie.'),
    granted: async () => VisionCamera.cameraPermissionStatus === 'authorized',
    ask: () => VisionCamera.requestCameraPermission(),
  },
  {
    id: 'location',
    title: N_('Locație'),
    why: N_('Viteza, traseul și pornirea singură la plecare. Alege „precisă”.'),
    granted: async () => (await Location.getForegroundPermissionsAsync()).granted,
    ask: () => Location.requestForegroundPermissionsAsync(),
  },
  {
    id: 'mic',
    title: N_('Microfon'),
    why: N_('Doar dacă vrei sunet în clipuri. Te întreb imediat.'),
    granted: async () => VisionCamera.microphonePermissionStatus === 'authorized',
    ask: () => VisionCamera.requestMicrophonePermission(),
  },
  // iPhone: accesul la Poze se cere abia când pornești copia; de la Android 11 nu e nevoie de niciunul
  ...(android && galleryNeedsPermission
    ? [
        {
          id: 'gallery',
          title: N_('Poze și clipuri'),
          why: N_('Clipurile salvate de tine apar și în galeria telefonului.'),
          granted: async () => !galleryWanted() || (await hasGalleryPermission()),
          ask: requestGalleryPermission,
        },
      ]
    : []),
  ...(android && Number(Platform.Version) >= 33
    ? [
        {
          id: 'notifications',
          title: N_('Notificări'),
          why: N_('Arată că se filmează cât folosești altă aplicație, cu butonul de oprire.'),
          granted: () => PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS),
          ask: () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS),
        },
      ]
    : []),
]

function PermsStep({ next }: { next: () => void }) {
  const list = PERMS.filter((p) => p.id !== 'gallery' || galleryWanted())
  const [ok, setOk] = useState<Record<string, boolean>>({})
  const [asked, setAsked] = useState(getSettings().permissionsAsked)
  const [busy, setBusy] = useState(false)
  const read = useCallback(async () => {
    const r: Record<string, boolean> = {}
    for (const p of PERMS) r[p.id] = await p.granted().catch(() => false)
    setOk(r)
    return r
  }, [])
  useEffect(() => {
    void read()
    const sub = AppState.addEventListener('change', (x) => x === 'active' && void read())
    return () => sub.remove()
  }, [read])
  const ask = async () => {
    setBusy(true)
    // una după alta: pe Android ferestrele suprapuse se pot pierde
    for (const p of list) if (!(await p.granted().catch(() => false))) await p.ask().catch(() => null)
    updateSettings((x) => ({ ...x, permissionsAsked: true }))
    setAsked(true)
    setBusy(false)
    const r = await read()
    if (list.every((p) => r[p.id])) next()
  }
  const all = list.every((p) => ok[p.id])
  return (
    <>
      <Head title={t('Permisiuni')}>{t('Telefonul te întreabă pentru fiecare. Uite la ce folosesc:')}</Head>
      <View style={st.card}>
        {list.map((p) => (
          <View key={p.id} style={st.row}>
            <Ionicons
              name={ok[p.id] ? 'checkmark-circle' : asked ? 'close-circle' : 'ellipse-outline'}
              size={24}
              color={ok[p.id] ? colors.green : asked ? (p.id === 'camera' ? colors.red : colors.orange) : colors.muted}
            />
            <View style={{ flex: 1 }}>
              <Text style={st.rowTitle}>{t(p.title)}</Text>
              <Text style={st.rowHint}>{t(p.why)}</Text>
            </View>
          </View>
        ))}
      </View>
      {all ? (
        <Btn title={t('Mai departe')} onPress={next} />
      ) : !asked ? (
        <Btn title={t('Permite')} onPress={() => void ask()} disabled={busy} />
      ) : (
        <>
          {!ok.camera && <Text style={st.warn}>{t('Fără cameră nu pot filma. Deschide setările telefonului: Permisiuni, apoi Cameră.')}</Text>}
          <Btn title={t('Deschide setările')} onPress={() => void Linking.openSettings()} quiet={ok.camera} />
          {ok.camera && <Btn title={t('Mai departe fără ele')} onPress={next} />}
        </>
      )}
    </>
  )
}

// ---- locul în mașină (telefonul rămas în mașină) ----

function PlaceStep({ next }: { next: () => void }) {
  return (
    <>
      <Head title={t('Unde îl pui')}>{t('Îl așezi o dată și rămâne acolo.')}</Head>
      <Point>{t('Sus pe parbriz, lângă oglindă, culcat pe lat. Camera din spate să vadă drumul, fără bord și fără ștergătoare.')}</Point>
      <Point>{t('La un încărcător care rămâne în priză. Dacă priza mașinii se oprește cu contactul, pentru parcare îți trebuie o baterie externă.')}</Point>
      <Point>{t('Ferit de soare cât se poate. Încins, telefonul coboară calitatea, apoi oprește filmarea până se răcește.')}</Point>
      <Point>{t('Cu internet, dacă vrei alerte: o cartelă de date sau hotspot.')}</Point>
      {android && <Point>{t('Fără cod la ecran: Setările telefonului, Ecran de blocare, Niciunul. Altfel aplicația se deschide în spatele ecranului blocat.')}</Point>}
      {!android && <Point>{t('Cu aplicația deschisă pe ecran: iPhone-ul nu dă camera unei aplicații din fundal și nu o lasă să se deschidă singură.')}</Point>}
      <Btn title={t('Mai departe')} onPress={next} />
    </>
  )
}

// ---- setările telefonului care pot opri filmarea ----

function SystemStep({ next }: { next: () => void }) {
  const spare = useSettings().role === 'spare'
  const [checks, setChecks] = useState<SystemCheck[] | null>(null)
  const read = useCallback(async () => {
    const all = await checkSystem().catch(() => [] as SystemCheck[])
    // permisiunile au avut pasul lor; Telegram are și el unul
    const mine = ['gps', 'battery', 'powerSave', 'space', 'sd', 'location', ...(spare ? ['overlay'] : [])]
    setChecks(all.filter((c) => mine.includes(c.id) && (c.level === 'bad' || c.level === 'warn')))
  }, [spare])
  useEffect(() => {
    void read()
    const sub = AppState.addEventListener('change', (x) => x === 'active' && void read())
    return () => sub.remove()
  }, [read])
  return (
    <>
      <Head title={t('Ce poate opri filmarea')}>
        {checks?.length ? t('Telefonul are câteva setări care pot închide aplicația fără să spună. Apasă Rezolvă, apoi revino aici.') : undefined}
      </Head>
      {!checks ? (
        <ActivityIndicator color={colors.muted} />
      ) : checks.length === 0 ? (
        <Point>{t('Totul este în regulă')}</Point>
      ) : (
        <View style={st.card}>
          {checks.map((c) => (
            <View key={c.id} style={st.row}>
              <Ionicons name="alert-circle" size={24} color={c.level === 'bad' ? colors.red : colors.orange} />
              <View style={{ flex: 1 }}>
                <Text style={st.rowTitle}>{c.title}</Text>
                <Text style={st.rowHint}>{c.id === 'overlay' ? t('Ca aplicația să se deschidă singură când pornești mașina și telefonul primește curent.') : c.why}</Text>
                <Text style={st.rowHint}>{c.hint ?? c.status}</Text>
              </View>
              {c.fix ? <TextButton title={t('Rezolvă')} onPress={() => void Promise.resolve(c.fix!()).then(() => read())} /> : null}
            </View>
          ))}
        </View>
      )}
      <Btn title={checks?.length ? t('Mai departe oricum') : t('Mai departe')} onPress={next} quiet={!!checks?.length} />
    </>
  )
}

// ---- cele trei alegeri care chiar țin de om ----

function OptionsStep({ next }: { next: () => void }) {
  const s = useSettings()
  const sound = s.modes.some((m) => !m.isParking && m.recordAudio)
  // la prima trecere sunetul pornește oprit: se filmează și ce vorbesc oamenii din mașină
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || s.setupSound) return
    asked.current = true
    setSound(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const setSound = (recordAudio: boolean) => updateSettings((x) => ({ ...x, setupSound: true, modes: x.modes.map((m) => ({ ...m, recordAudio })) }))
  const loops = loopChoices([8, 16, 32, 64, 128], Paths.totalDiskSpace, s.loopGb4k)
  return (
    <>
      <Head title={t('Cum vrei să filmeze')}>{t('Filmarea pornește singură când pleci. Restul e deja pus, potrivit pentru telefonul ales.')}</Head>
      <View style={st.card}>
        <ToggleRow
          label={t('Sunet în clipuri')}
          hint={t('Se aude și ce se vorbește în mașină. Dacă ai pasageri, spune-le.')}
          value={sound}
          onChange={setSound}
        />
        <ChoiceRow
          label={t('Trece singură pe Parcare')}
          hint={t('După cât timp pe loc. În Parcare filmează doar când cineva se apropie sau lovește mașina.')}
          value={s.parking.autoMin}
          options={([0, 5, 10, 15] as const).map((v) => ({ value: v, label: v ? t('{v} min', { v }) : t('Oprită') }))}
          onChange={(autoMin) => updateSettings((x) => ({ ...x, parking: { ...x.parking, autoMin } }))}
        />
        <ChoiceRow
          label={t('Cât loc ocupă filmările')}
          hint={t('Cele mai vechi se șterg singure. Cele salvate și cele cu impact rămân.')}
          value={s.loopGb4k}
          options={loops.map((v) => ({ value: v, label: `${v} GB` }))}
          onChange={(v) => updateSettings((x) => ({ ...x, loopGb4k: v, loopGb1080: v }))}
        />
      </View>
      <Btn title={t('Mai departe')} onPress={next} />
    </>
  )
}

// ---- alertele pe telefonul personal ----

function TelegramStep({ next }: { next: () => void }) {
  const tg = useSettings().telegram
  const on = !!tg.token && !!tg.chatId
  return (
    <>
      <Head title={t('Alerte pe telefonul tău')}>
        {t('Dacă cineva lovește mașina parcată, primești un mesaj pe Telegram, cu locul și clipul. Durează cam două minute și poți s-o faci și mai târziu, din Setări, Telegram.')}
      </Head>
      <TelegramConnect />
      <Btn title={on ? t('Mai departe') : t('Sari peste')} onPress={next} quiet={!on} />
    </>
  )
}

// ---- proba ----

function ProbeStep({ next }: { next: () => void }) {
  const [left, setLeft] = useState<number | null>(null)
  const [clip, setClip] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // stă montată sub ecranul ăsta; prima deschidere a camerei durează o clipă
  const devices = useCameraDevices()
  const start = async () => {
    setClip(null)
    setError(null)
    setLeft(PROBE_SEC)
    try {
      setClip(await runProbe(setLeft))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLeft(null)
    }
  }
  return (
    <>
      <Head title={t('Proba de filmare')}>
        {clip ? t('Asta a filmat acum. Se vede bine drumul?') : t('Filmez {0} secunde și vezi clipul pe loc. Pune telefonul în suport, ca la drum.', { 0: PROBE_SEC })}
      </Head>
      {left != null && (
        <View style={st.count10}>
          <ActivityIndicator color={colors.accent} />
          <Text style={st.countText}>{t('Se filmează… {left}', { left })}</Text>
        </View>
      )}
      {clip && <Clip uri={clip} />}
      {error && (
        <>
          <Text style={st.warn}>{error}</Text>
          {!devices.length && <Text style={st.warn}>{t('Telefonul nu arată nicio cameră.')}</Text>}
          <TextButton title={t('Trimite logul')} onPress={() => void sendDebugLog()} />
        </>
      )}
      {clip ? (
        <>
          <Btn title={t('Se vede bine, gata')} onPress={next} />
          <Btn title={t('Mai filmez o dată')} onPress={() => void start()} quiet />
        </>
      ) : (
        <>
          <Btn title={error ? t('Încearcă din nou') : t('Filmează proba')} onPress={() => void start()} disabled={left != null} />
          <Btn title={t('Termină fără probă')} onPress={next} quiet disabled={left != null} />
        </>
      )}
    </>
  )
}

function Clip({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true
    p.play()
  })
  return <VideoView player={player} style={st.video} nativeControls contentFit="contain" />
}

/** Setări → Sistem: rolul, întoarcerea la setările dinainte și reluarea configurării */
export function RoleRows() {
  useLang()
  const s = useSettings()
  return (
    <>
      <ChoiceRow
        label={t('Rolul telefonului')}
        hint={t('Pune deodată calitatea, durata clipului, limita de stocare, bateria minimă și copia în galerie, potrivite pentru el. Fiecare se poate schimba după aceea.')}
        value={s.role ?? null}
        vertical
        options={ROLES.map((r) => ({ value: r.id as Role | null, label: t(r.title) }))}
        onChange={(r) => r && r !== s.role && chooseRole(r)}
      />
      {s.roleBefore && <RoleUndo />}
      {android && (
        <ToggleRow
          label={t('Se deschide singură la încărcător')}
          hint={t('Pentru telefonul lăsat în mașină: la încărcător sau după repornirea telefonului, aplicația se deschide, iar filmarea pornește la plecare. Cere „Afișare peste alte aplicații” (Stare sistem) și telefon fără cod la ecran. Dacă o închizi tu din recente, stă închisă două ore.')}
          value={!!s.autoOpen}
          onChange={(autoOpen) => updateSettings((x) => ({ ...x, autoOpen }))}
        />
      )}
      <TextButton title={t('Reia configurarea de la început')} onPress={() => updateSettings((x) => ({ ...x, setupDone: false, setupStep: 'role' }))} />
    </>
  )
}

function RoleUndo() {
  const b = useSettings().roleBefore!
  const v = b.values
  return (
    <>
      <Row
        label={t('Înainte de ultima schimbare')}
        hint={t('{0}, clipuri de {1} min, buclă de {2} GB, baterie minimă {3}%', { 0: v.videoResolution === 'max' ? t('Maximă nativă') : v.videoResolution, 1: Math.round(v.segmentSec / 60), 2: v.loopGb, 3: v.minBatteryPct })}
      />
      <TextButton title={t('Revino la setările dinainte')} onPress={() => updateSettings(undoRole)} />
    </>
  )
}

const st = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg },
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 },
  back: { width: 44, height: 44, justifyContent: 'center' },
  count: { color: colors.muted, fontSize: 14 },
  /** pe tabletă rămâne o coloană în mijloc */
  body: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 8, gap: 14 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 16, lineHeight: 22, marginBottom: 4 },
  option: { flexDirection: 'row', gap: 14, padding: 18, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  optionTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  optionHint: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  rowHint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  point: { flexDirection: 'row', gap: 10 },
  pointText: { flex: 1, color: colors.text, fontSize: 16, lineHeight: 23 },
  warn: { color: colors.orange, fontSize: 15, lineHeight: 21 },
  btn: { marginTop: 6, minHeight: 50, backgroundColor: colors.accent, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnQuiet: { backgroundColor: colors.chip },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 17 },
  count10: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 20 },
  countText: { color: colors.text, fontSize: 20, fontWeight: '700' },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 12 },
})
