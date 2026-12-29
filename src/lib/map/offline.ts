import { type DownloadPauseState, DownloadTask, Directory, File, FileMode, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { useSyncExternalStore } from 'react'
import { t as tr } from '../../i18n'

/**
 * Harta României pe telefon: un singur fișier .pmtiles, citit direct de hartă, fără server și fără
 * internet. Îl face workflow-ul „Harta offroad” (tools/offroad-map). Harta veche rămâne bună până
 * vine toată cea nouă, iar descărcarea întreruptă continuă de unde a rămas.
 */
const RELEASES = 'https://github.com/therevelator/dashcam/releases/download'
/** cât loc trebuie să rămână pentru filmări, după descărcare */
const KEEP_FREE = 500e6
const RETRIES = 5

export interface MapVersion {
  version: string
  bytes: number
  /** la fișierul de rute: unde încep textele și cât țin, octeți */
  places?: [number, number]
  trails?: [number, number]
  /** numerele de casă; lipsesc într-un fișier mai vechi */
  houses?: [number, number]
}
interface Saved {
  /** harta bună de pe telefon */
  file?: MapVersion
  /** ce se descarcă */
  next?: MapVersion
  /** de unde continuă, cum o spune sistemul */
  resume?: DownloadPauseState
}
export interface OfflineMap {
  file: MapVersion | null
  /** descărcarea începută, chiar dacă acum stă */
  job: { running: boolean; got: number; total: number } | null
  /** versiunea publicată, după ce a fost întrebat serverul */
  latest: MapVersion | null
  error: string | null
}

const dir = new Directory(Paths.document, 'offroad-map')

/** Un fișier al hărții: descărcat, ținut pe telefon, actualizat și șters la fel, oricare ar fi. */
function offlineFile({ remote, local, state: stateName, missing, tag = 'offroad-map-ro-v1', ext = 'pmtiles', magic = 'PMTiles', onDrop }: { tag?: string; ext?: string; /** primii octeți ai unui fișier bun */ magic?: string; /** înainte ca un fișier bun să fie șters: cine îl ține deschis îl lasă */ onDrop?: () => void; /** numele din release, fără extensie */ remote: string; /** numele de pe telefon */ local: string; state: string; /** ce spunem dacă nu e publicat */ missing: () => string }) {
  const BASE = `${RELEASES}/${tag}`
  const DATA = `${remote}.${ext}`
  const META = `${remote}.json`
  const stateFile = new File(dir, stateName)
  const partFile = () => new File(dir, `${local}.part`)
  /** versiunea e în nume: motorul ține minte cuprinsul unui fișier după adresă */
  const dataFile = (v: MapVersion) => new File(dir, `${local}-${v.version}.${ext}`)

  let saved: Saved | null = null
  let state: OfflineMap = { file: null, job: null, latest: null, error: null }
  let task: DownloadTask | null = null
  /** a fost apăsat Pauză sau Șterge, deci oprirea nu e o eroare */
  let stopping: 'pause' | 'delete' | null = null
  /** eliberează descărcarea ștearsă: pe Android sistemul uită uneori să spună că s-a oprit */
  let letGo: (() => void) | null = null
  const listeners = new Set<() => void>()

  const set = (patch: Partial<OfflineMap>) => {
    state = { ...state, ...patch }
    listeners.forEach((l) => l())
  }
  const drop = (f: File) => {
    try {
      if (f.exists) f.delete()
    } catch {}
  }
  /** fișierul și, la rute, folderul cu plăcile scoase din el */
  const dropData = (v: MapVersion) => {
    drop(dataFile(v))
    try {
      const d = new Directory(dir, `${local}-${v.version}`)
      if (d.exists) d.delete()
    } catch {}
  }
  function save(next: Saved) {
    saved = next
    dir.create({ intermediates: true, idempotent: true })
    stateFile.writeSync(JSON.stringify(next))
  }

  function load(): Saved {
    if (saved) return saved
    let s: Saved = {}
    try {
      if (stateFile.exists) s = JSON.parse(stateFile.textSync()) as Saved
    } catch {}
    if (s.file && !dataFile(s.file).exists) delete s.file
    saved = s
    state = {
      ...state,
      file: s.file ?? null,
      job: s.next ? { running: false, got: gotSoFar(s), total: s.next.bytes } : null,
    }
    return s
  }

  /** Pe Android bucata descărcată e în fișier; pe iPhone o ține sistemul și știm doar că există. */
  function gotSoFar(s: Saved): number {
    const f = partFile()
    return Platform.OS === 'android' && s.next && f.exists ? Math.min(f.size, s.next.bytes) : 0
  }

  function use(): OfflineMap {
    return useSyncExternalStore(
      (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      () => {
        load()
        return state
      },
    )
  }

  /** Adresa hărții de pe telefon, pentru stil. */
  function url(m: OfflineMap): string | null {
    return m.file ? `pmtiles://${dataFile(m.file).uri}` : null
  }
  /** Aceeași adresă, pentru cine nu e ecran. */
  const savedUrl = () => (load(), url(state))

  async function fetchLatest(): Promise<MapVersion> {
    // în cache ar rămâne versiunea de luna trecută
    const r = await fetch(`${BASE}/${META}?t=${Date.now()}`)
    if (r.status === 404) throw new Error(missing())
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const v = (await r.json()) as MapVersion
    if (!/^[\w-]+$/.test(v.version) || !(v.bytes > 0)) throw new Error(META)
    set({ latest: v })
    return v
  }

  /** Întreabă ce versiune e publicată; fără internet nu spune nimic. */
  const check = () => fetchLatest().then(() => {}, () => {})

  const isMap = (f: File) => {
    const h = f.open(FileMode.ReadOnly)
    try {
      return String.fromCharCode(...h.readBytesSync(magic.length)) === magic
    } finally {
      h.close()
    }
  }

  /** Continuarea de unde a rămas, dacă se poate. */
  function resumeState(s: Saved, url: string): DownloadPauseState | null {
    // iPhone-ul mută folderul aplicației la fiecare actualizare, deci adresa se pune acum
    if (Platform.OS !== 'android') return s.resume ? { ...s.resume, fileUri: partFile().uri } : null
    const got = gotSoFar(s)
    // aplicația închisă în timpul descărcării nu apucă să spună unde a rămas: spune fișierul
    return got > 0 ? { url, fileUri: partFile().uri, isDirectory: false, resumeData: String(got) } : null
  }

  let busy: Promise<void> | null = null
  /** Pornește, continuă sau actualizează descărcarea. */
  async function download(): Promise<void> {
    load()
    if (state.job?.running) return
    // cea oprită adineauri își mai strânge datele
    if (busy) await busy
    if (busy) return
    busy = run()
    await busy
    busy = null
  }

  async function run(): Promise<void> {
    const s = load()
    stopping = null
    set({ error: null, job: { running: true, got: state.job?.got ?? 0, total: state.job?.total ?? 0 } })
    try {
      const v = await fetchLatest()
      if (stopping === 'delete') return
      if (s.next?.version !== v.version || s.next.bytes !== v.bytes) {
        drop(partFile())
        save({ file: s.file, next: v })
      }
      const total = v.bytes
      if (Paths.availableDiskSpace < total - gotSoFar(saved!) + KEEP_FREE) throw new Error(tr('Nu e destul loc pe telefon: harta are {0} MB, iar {1} MB trebuie să rămână liberi pentru filmări. Acum sunt liberi {2} MB.', { 0: Math.round(total / 1e6), 1: Math.round(KEEP_FREE / 1e6), 2: Math.round(Paths.availableDiskSpace / 1e6) }))
      const url = `${BASE}/${DATA}`
      let got = gotSoFar(saved!)
      set({ job: { running: true, got, total } })
      const onProgress = (p: { bytesWritten: number }) => {
        got = p.bytesWritten
        if (state.job?.running) set({ job: { running: true, got, total } })
      }
      for (let attempt = 0; ; attempt++) {
        // aplicația închisă între sfârșitul descărcării și verificare
        if (stopping || got === total) break
        const before = got
        const from = resumeState(saved!, url)
        try {
          // un fișier rămas fără urmă de continuare ar opri descărcarea nouă
          if (!from) drop(partFile())
          task = from ? DownloadTask.fromSavable(from, { onProgress }) : File.createDownloadTask(url, partFile(), { onProgress })
          const done = await Promise.race([from ? task.resumeAsync() : task.downloadAsync(), new Promise<null>((r) => (letGo = () => r(null)))])
          if (done || stopping === 'delete') break
          if (task.state === 'paused') save({ ...saved!, resume: task.savable() })
          break
        } catch (e) {
          if (stopping) break
          // semnal slab: cât timp mai vine ceva, nu renunțăm
          if (got > before) attempt = 0
          if (saved!.resume) save({ ...saved!, resume: undefined })
          if (attempt >= RETRIES) throw e
          await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)))
        } finally {
          task = null
          letGo = null
        }
      }
      if (stopping === 'delete') {
        drop(partFile())
        return
      }
      if (stopping === 'pause') {
        set({ job: { running: false, got, total } })
        return
      }
      const part = partFile()
      if (part.size !== total || !isMap(part)) {
        drop(part)
        save({ file: s.file })
        throw new Error(tr('Fișierul hărții a venit stricat. Încearcă din nou.'))
      }
      const old = s.file
      dropData(v)
      await part.move(dataFile(v))
      save({ file: v })
      set({ file: v, job: null })
      if (old && old.version !== v.version) {
        onDrop?.()
        dropData(old)
      }
    } catch (e) {
      const next = saved?.next
      set({ error: (e as Error).message || String(e), job: next ? { running: false, got: gotSoFar(saved!), total: next.bytes } : null })
    }
  }

  function pause() {
    if (!state.job?.running) return
    stopping = 'pause'
    try {
      task?.pause()
    } catch {}
    set({ job: { ...state.job, running: false } })
  }

  /** Șterge harta și orice descărcare începută. */
  function remove() {
    const s = load()
    stopping = 'delete'
    try {
      task?.cancel()
    } catch {}
    letGo?.()
    drop(partFile())
    if (s.file) {
      onDrop?.()
      dropData(s.file)
    }
    save({})
    set({ file: null, job: null, error: null })
  }

  /** Fișierul bun de pe telefon, pentru cine îl citește singur. */
  const savedFile = () => {
    const v = load().file
    return v ? { v, file: dataFile(v) } : null
  }

  return { use, url, savedUrl, savedFile, check, download, pause, remove }
}

const map = offlineFile({ remote: 'romania', local: 'romania', state: 'state.json', missing: () => tr('Harta României nu e publicată încă.') })
export const useOfflineMap = map.use
export const offlineMapUrl = map.url
export const savedMapUrl = map.savedUrl
export const checkOfflineMap = map.check
export const downloadOfflineMap = map.download
export const pauseOfflineMap = map.pause
export const deleteOfflineMap = map.remove

/** Înălțimile terenului, pentru umbrele dealurilor de pe harta 3D (tools/offroad-map/relief.py). */
const relief = offlineFile({ remote: 'romania-relief', local: 'relief' /* i18n-ignore: nume de fișier */, state: 'relief.json', missing: () => tr('Relieful României nu e publicat încă.') })
export const useOfflineRelief = relief.use
export const offlineReliefUrl = relief.url
export const checkOfflineRelief = relief.check
export const downloadOfflineRelief = relief.download
export const pauseOfflineRelief = relief.pause
export const deleteOfflineRelief = relief.remove

/** cine citește fișierul de rute îl închide înainte să dispară (src/lib/nav/engine.ts) */
let releaseNav: (() => void) | null = null
export const onNavDrop = (f: () => void) => (releaseNav = f)
/** Rute, locuri de căutat și trasee marcate, fără internet (tools/nav). */
const nav = offlineFile({ remote: 'romania-nav', local: 'nav' /* i18n-ignore: nume de fișier */, state: 'nav.json', tag: 'nav-ro-v1', ext: 'tar', magic: 'places.tsv', onDrop: () => releaseNav?.(), missing: () => tr('Rutele României nu sunt publicate încă.') })
export const useOfflineNav = nav.use
export const savedNavFile = nav.savedFile
export const checkOfflineNav = nav.check
export const downloadOfflineNav = nav.download
export const pauseOfflineNav = nav.pause
export const deleteOfflineNav = nav.remove
