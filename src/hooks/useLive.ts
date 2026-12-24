import { useEffect, useRef, useState, type RefObject } from 'react'
import * as Location from 'expo-location'
import { Accelerometer } from 'expo-sensors'
import { Platform } from 'react-native'
import type { PreviewView } from 'react-native-vision-camera'
import { live, liveBlurConfig, type LiveBlurStatus } from '../../modules/dashcam-storage/src'
import { ensurePlatesModel } from '../lib/platesModel'
import { liveLocationStop, liveLocationUpdate } from '../lib/liveLocation'
import { obdLiveItems, obdRemoteViewers } from '../lib/obd/obd'
import { telegramReady } from '../lib/telegram'
import { alertAsync, telegramAllowed } from '../lib/telegramQueue'
import { getSettings, updateSettings } from '../lib/settings'
import { getLive } from '../lib/telemetry'
import { liveTrip } from '../lib/trip'
import { currentTilt } from '../lib/attitude'
import { tilt } from '../lib/attitudeCore'
import type { Vec } from '../lib/vehicleFrame'
import { buildLinks, shouldSend, WAIT_TUNNEL_MS, type PublicLink, type TunnelState } from '../lib/publicLinks'
import type { GpsFix } from './useLocation'
import { t as tr, lang } from '../i18n'

interface Options {
  /** serverul pornit (parcare, sau condus cu „Live și la condus”) */
  active: boolean
  /** se trimit și cadre video (doar cât se uită cineva) */
  video: boolean
  /** aplicația e pe ecran: doar atunci se pot face cadre video (preview-ul are nevoie de ecran) */
  foreground: boolean
  /** poziția live și pe Telegram */
  telegram: boolean
  /** telefon încins: video la 1 cadru/s, ca să nu împingă spre oprirea termică (4K) */
  slow?: boolean
  /** preview-ul camerei din față (interior), în Spate+Față; pentru tab-ul „Față” din pagină */
  frontView?: RefObject<PreviewView | null>
  dual?: boolean
  /** telefonul are și cameră frontală (deci pagina poate oferi comutarea față/spate) */
  hasFront?: boolean
  /** pagina a cerut altă cameră: pe telefon cu o singură cameră o schimbăm fizic */
  onWantCam?: (cam: 'back' | 'front') => void
  /** GoPro: null = nu e legat, ok = are imagine, wait = legat, dar fără imagine */
  gopro?: 'ok' | 'wait' | null
  /** cineva se uită la GoPro pe pagină: imaginea ei trebuie ținută pornită */
  onWatchGopro?: (on: boolean) => void
  previewView: RefObject<PreviewView | null>
  gps: GpsFix | null
  modeName: string
  recording: boolean
  parking: boolean
  /** intervalul de zoom al camerei (null cât nu rulează); pagina arată treptele până la max */
  zoomRange?: { min: number; max: number } | null
  /** aplică zoom-ul cerut din pagină pe cameră (fără reconfigurare, REC continuă) */
  setZoom?: (z: number) => void
  speedUnit?: 'kmh' | 'mph'
  /** restul overlay-ului (limită, semn, OBD, motor, baterie…), citit la fiecare secundă de pagină */
  extra?: () => object
}

export interface LiveStatus {
  running: boolean
  /** linkurile complete (cu cheia), cel din Wi-Fi / hotspot primul */
  urls: string[]
  viewers: number
  /** linkul de oriunde, cu cheia (tunelul) */
  links: PublicLink[]
  /** tunelul încă se ridică */
  pending: boolean
  linkError: string | null
}

/** cheia linkului: generată o dată (SecureRandom nativ), apoi păstrată în setări */
export function liveKey(): string | null {
  const cur = getSettings().live.key
  if (cur) return cur
  const k = live.newKey()
  if (!k) return null
  updateSettings((s) => ({ ...s, live: { ...s.live, key: k } }))
  return k
}

/** linkul public al tunelului (cu cheia în el); null = tunelul e oprit din Setări */
function tunnelState(key: string): TunnelState {
  if (!getSettings().live.tunnel) return null
  const { url, error } = live.tunnelInfo()
  return url ? { url: `${url}/k/${key}/`, error: null } : { url: null, error }
}

/** pentru ecrane și alerte: linkul public care merge și, dacă nu merge, de ce */
export function publicLinks(key: string): { enabled: boolean; links: PublicLink[]; pending: boolean; error: string | null } {
  const t = tunnelState(key)
  return { enabled: !!t, links: buildLinks(t), pending: !!t && !t.url, error: t?.error ?? null }
}

/** un rând pentru fiecare link, cu numele serviciului */
export function linkLines(links: PublicLink[]): string[] {
  return links.map((l) => (l.kind === 'serveo' ? tr('🌍 Serveo: {0}', { 0: l.url }) : tr('🌍 Tunel de rezervă: {0}', { 0: l.url })))
}

/** subdomeniul cerut la tunel: al acestui telefon, aleator, ca să nu se ciocnească cu al altcuiva */
function tunnelName(): string | null {
  const cur = getSettings().live.tunnelName
  if (cur) return cur
  const id = live.newKey()?.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14)
  if (!id || id.length < 10) return null
  const name = `ig${id}`
  updateSettings((s) => ({ ...s, live: { ...s.live, tunnelName: name } }))
  return name
}

/** cheie nouă: linkurile vechi nu mai merg */
export function resetLiveKey() {
  const k = live.newKey()
  if (k) updateSettings((s) => ({ ...s, live: { ...s.live, key: k } }))
}

export const liveUrls = (port: number, key: string, addresses: string[]) => addresses.map((a) => `http://${a}:${port}/?k=${key}`)

/**
 * Rezoluția cadrelor live, aleasă din pagină (/quality): lățimea țintă a imaginii trimise (preview-ul
 * redus) + compresia JPEG. 720 e implicit; 360 pentru bandă mică, 1080 pentru imagine clară (mai
 * multă bandă și căldură). La telefon încins (slow) rămânem oricum la 1 cadru/s.
 */
const QUALITY: Record<string, { width: number; jpeg: number }> = {
  '360': { width: 640, jpeg: 60 },
  '480': { width: 854, jpeg: 66 },
  '720': { width: 1280, jpeg: 72 },
  '1080': { width: 1920, jpeg: 78 },
}
/** cadre/s la „Auto” dacă serverul nativ nu spune el cât duce rețeaua */
const AUTO_FPS_CAP = 15

/**
 * Serverul Live (Android): pagină cu video MJPEG din preview-ul camerei din spate, hartă și viteză.
 * Cadrele se fac doar cât se uită cineva; poziția se actualizează la 1 s. Opțional, poziția merge și
 * ca locație live pe Telegram (de oriunde, fără server).
 */
export function useLive(o: Options): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>({ running: false, urls: [], viewers: 0, links: [], pending: false, linkError: null })
  const ref = useRef(o)
  ref.current = o
  const supported = Platform.OS === 'android' && live.available()
  // citite la fiecare randare (ecranul camerei se redesenează la orice schimbare de setări)
  const { port, key: savedKey } = getSettings().live
  // înclinarea (orizont) din accelerometru și ultimul zoom cerut din pagină
  const tiltRef = useRef<{ roll: number | null; pitch: number } | null>(null)
  const lastZoom = useRef(0)
  /** ultima dată când cineva se uita (pagina cere /state la 1 s; „viewers” numără doar fluxul video) */
  const lastViewAt = useRef(0)

  // blur pe numere în cadrele Live (detector pe telefon, 5–10/s, nativ); starea apare și pe pagină
  const blurOn = getSettings().plates.blurOutgoing !== false
  const blurStatus = useRef<LiveBlurStatus>('off')
  useEffect(() => {
    if (!supported || !o.active) return
    let stop = false
    if (!blurOn) {
      blurStatus.current = liveBlurConfig(false, null)
      return
    }
    // până se descarcă modelul (prima dată), pagina arată că numerele nu sunt ascunse
    blurStatus.current = liveBlurConfig(true, null)
    void ensurePlatesModel().then((path) => {
      if (!stop) blurStatus.current = liveBlurConfig(true, path)
    })
    return () => {
      stop = true
      blurStatus.current = liveBlurConfig(false, null)
    }
  }, [supported, o.active, blurOn])

  // orizont: citim accelerometrul cât e serverul pornit (ieftin, o singură abonare)
  useEffect(() => {
    if (!supported || !o.active) return
    const sign = Platform.OS === 'ios' ? -1 : 1
    let s: Vec | null = null
    Accelerometer.setUpdateInterval(100)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const a: Vec = [x * sign, y * sign, z * sign]
      if (!s) s = a
      // netezit (vibrațiile motorului)
      s = [s[0] + (a[0] - s[0]) * 0.15, s[1] + (a[1] - s[1]) * 0.15, s[2] + (a[2] - s[2]) * 0.15]
      tiltRef.current = tilt(s)
    })
    return () => {
      sub.remove()
      tiltRef.current = null
    }
  }, [supported, o.active])

  // pornire / oprire server
  useEffect(() => {
    if (!supported || !o.active) {
      setStatus({ running: false, urls: [], viewers: 0, links: [], pending: false, linkError: null })
      return
    }
    const key = liveKey()
    if (!key) return
    const real = live.start(port, key, {
      lang: lang(),
      title: tr('IronGate Drive – Live activ'),
      text: tr('Poziția și linkul rămân active cât aplicația e deschisă în fundal.'),
    })
    if (real == null) return
    const tick = () => {
      const info = live.info()
      const g = ref.current.gps
      const mph = getSettings().speedUnit === 'mph'
      const tele = getLive()
      const trip = liveTrip()
      // aceeași valoare ca pe ecran; doar accelerometrul când restul senzorilor nu merg
      const tl = currentTilt() ?? tiltRef.current
      const r2 = (x: number) => Math.round(x * 100) / 100
      const zr = ref.current.zoomRange
      const priv = getSettings().privacy
      live.state({
        lat: g?.latitude ?? null,
        lon: g?.longitude ?? null,
        speed: g?.speed != null ? (g.speed * 3.6) / (mph ? 1.609 : 1) : null,
        unit: mph ? 'mph' : 'km/h',
        heading: g?.heading ?? null,
        fixAt: g ? Date.now() : null,
        mode: ref.current.modeName,
        rec: ref.current.recording,
        parking: ref.current.parking,
        // telefon încins: pagina spune de ce merge cu 1 cadru/s
        slow: ref.current.slow ?? false,
        video: ref.current.video && ref.current.foreground,
        dual: ref.current.dual ?? false,
        // pagina arată butoanele Spate/Față dacă telefonul are cameră frontală (dual = instant,
        // o singură cameră = schimbă fizic camera)
        hasFront: ref.current.hasFront ?? false,
        gopro: ref.current.gopro ?? null,
        cam: info?.wantedCam === 'gopro' && !ref.current.gopro ? 'back' : (info?.wantedCam ?? 'back'),
        // telemetrie: forța g (pe axe, dacă axa e învățată) + înclinarea (orizont)
        g: tele ? { lon: r2(tele.lon), lat: r2(tele.lat), horiz: r2(tele.horiz), learned: tele.learned } : null,
        tilt: tl?.roll != null ? { roll: tl.roll, pitch: tl.pitch } : null,
        // călătoria curentă (km + viteză medie), pentru cardul de jos ca în app
        trip: trip ? { km: r2(trip.distance / 1000), avg: Math.round((trip.avgSpeed * 3.6) / (mph ? 1.609 : 1)), max: Math.round((trip.maxSpeed * 3.6) / (mph ? 1.609 : 1)), min: Math.floor((Date.now() - trip.start) / 60000) } : null,
        // zoom: treapta maximă a camerei (pagina arată butoanele până acolo)
        zoomMax: zr ? Math.round(zr.max * 10) / 10 : 1,
        // câte cadre au plecat efectiv pe rețea (pagina calculează rata reală pentru „Auto”)
        sent: info?.framesSent ?? 0,
        // overlay complet: toate valorile OBD citite acum (cu pagina deschisă se citește tot)
        obd: obdLiveItems(),
        alt: g?.altitude ?? null,
        // nativul spune și dacă detectorul a cedat între timp
        blur: live.info()?.blur ?? blurStatus.current,
        ...(ref.current.extra?.() ?? {}),
        // minimizare (Setări → Confidențialitate): cine are linkul vede doar ce ai lăsat
        ...(priv?.liveObd === false ? { obd: [], engine: null } : {}),
        ...(priv?.liveTelemetry === false ? { g: null, tilt: null, trip: null } : {}),
      })
      // cineva se uită: OBD-ul citește toate valorile mașinii (ca pe ecranul OBD)
      obdRemoteViewers(priv?.liveObd !== false && ((info?.viewers ?? 0) > 0 || Date.now() - lastViewAt.current < 15_000))
      if ((info?.viewers ?? 0) > 0) lastViewAt.current = Date.now()
      // comanda de cameră de pe pagină: pe telefon cu o singură cameră, schimbă camera activă
      const want = info?.wantedCam
      if (want && want !== 'gopro' && !ref.current.dual) ref.current.onWantCam?.(want)
      ref.current.onWatchGopro?.(want === 'gopro' && (info?.viewers ?? 0) > 0)
      // zoom cerut din pagină: aplicat pe cameră (fără reconfigurare), o singură dată pe schimbare
      const z = info?.zoom ?? 0
      if (z > 0 && zr && ref.current.setZoom && z !== lastZoom.current) {
        lastZoom.current = z
        ref.current.setZoom(Math.max(zr.min, Math.min(zr.max, z)))
      }
      if (info) {
        const pub = publicLinks(key)
        const sig = pub.links.map((l) => l.url).join()
        setStatus((s) => {
          const urls = liveUrls(info.port, key, info.addresses)
          return s.running && s.viewers === info.viewers && s.urls.join() === urls.join() && s.links.map((l) => l.url).join() === sig && s.pending === pub.pending && s.linkError === pub.error
            ? s
            : { running: info.running, urls, viewers: info.viewers, links: pub.links, pending: pub.pending, linkError: pub.error }
        })
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => {
      clearInterval(id)
      ref.current.onWatchGopro?.(false)
      obdRemoteViewers(false)
      live.stop()
    }
    // savedKey: „Cheie nouă” repornește serverul, linkurile vechi nu mai merg
  }, [supported, o.active, port, savedKey])

  // linkul de oriunde, cât e pornit serverul: tunelul SSH (serveo întâi, vezi LiveTunnel.PROVIDERS)
  const { tunnel } = getSettings().live
  useEffect(() => {
    if (!supported || !o.active || !tunnel) return
    // portul real (dacă cel din setări era ocupat, serverul a luat altul)
    const t = setTimeout(() => {
      const p = live.info()?.port
      if (p) live.tunnelStart(p, tunnelName())
    }, 500)
    return () => {
      clearTimeout(t)
      live.tunnelStop()
    }
  }, [supported, o.active, tunnel, port, savedKey])

  // cadre video, doar cât se uită cineva
  const watching = status.viewers > 0
  useEffect(() => {
    // video doar cu aplicația pe ecran: în fundal preview-ul nu mai produce cadre
    if (!supported || !o.active || !o.video || !watching || !o.foreground) return
    let stop = false
    /** 5 = calea nativă nu găsește preview-ul, mergem pe rezervă */
    let missed = 0
    /** cerut din pagină (0 = Auto, cât duc telefonul și rețeaua); telefon încins = 1/s */
    const wantedFps = () => {
      if (ref.current.slow) return 1
      const i = live.info()
      return i?.fps || (i?.autoFps ?? AUTO_FPS_CAP)
    }
    const grab = async (view: PreviewView | null, push: (b: Uint8Array) => void) => {
      if (!view) return
      const q = QUALITY[live.info()?.quality ?? '720'] ?? QUALITY['720']
      const img = await view.takeSnapshot()
      const w = img.width
      const small = w > q.width ? await img.resizeAsync(q.width, Math.round((img.height * q.width) / w)) : img
      const enc = await small.toEncodedImageDataAsync('jpg', q.jpeg)
      if (!stop) push(new Uint8Array(enc.buffer))
    }
    ;(async () => {
      while (!stop) {
        const t0 = Date.now()
        try {
          // dual: trimitem camera cerută de pagină (ambele filmează); o singură cameră: cea activă
          // (comutată fizic de onWantCam). Fără preview pentru față, cădem pe spate.
          const want = live.info()?.wantedCam ?? 'back'
          const fv = ref.current.frontView?.current
          const front = !!ref.current.dual && want === 'front' && !!fv
          const src = front ? fv : ref.current.previewView.current
          const q = QUALITY[live.info()?.quality ?? '720'] ?? QUALITY['720']
          // rezoluția cerută e maximul: pe rețea slabă serverul o coboară, ca imaginea să curgă
          const scale = live.info()?.scale ?? 1
          const width = Math.max(320, Math.round(q.width * scale))
          const jpeg = Math.round(q.jpeg - (1 - scale) * 20)
          // GoPro fără imagine: nu trimitem altă cameră în locul ei, pagina spune ce lipsește
          const gopro = want === 'gopro' && !!ref.current.gopro
          if (gopro) {
            live.previewStop()
            await live.pushGopro(width, jpeg)
          } else {
            // Android: ritmul îl ține partea nativă; aici doar îi spunem ce vrea pagina acum
            const ran = Platform.OS === 'android' ? live.previewRun(width, jpeg, front, wantedFps()) : null
            if (ran === true) {
              missed = 0
              await new Promise((r) => setTimeout(r, 300))
              continue
            }
            // rezervă: calea nativă nu există sau nu găsește preview-ul
            missed = ran === false ? 5 : 0
            await grab(src, live.frame)
          }
        } catch (e) {
          // preview oprit / în reconfigurare: încercăm la următorul pas
          console.warn('Live: cadru', (e as Error)?.message)
        }
        // takeSnapshot citește tot ecranul pe firul UI: pe Android rar, să nu piardă cadre înregistrarea
        const fps = missed >= 5 ? Math.min(wantedFps(), 2) : wantedFps()
        await new Promise((r) => setTimeout(r, Math.max(10, 1000 / fps - (Date.now() - t0))))
      }
    })()
    return () => {
      stop = true
      live.previewStop()
    }
  }, [supported, o.active, o.video, watching, o.slow, o.foreground])

  // poziția live pe Telegram
  const tgOn = o.active && o.telegram
  useEffect(() => {
    if (!tgOn) return
    return () => {
      void liveLocationStop()
    }
  }, [tgOn])
  useEffect(() => {
    if (!tgOn || !o.gps) return
    const g = o.gps
    void liveLocationUpdate({
      latitude: g.latitude,
      longitude: g.longitude,
      speedKmh: g.speed != null ? g.speed * 3.6 : null,
      heading: g.heading,
      accuracy: g.accuracy,
      label: [o.parking ? tr('🅿️ parcare') : o.modeName, o.recording ? tr('⏺ REC') : ''].filter(Boolean).join(' · '),
    })
  }, [tgOn, o.gps, o.parking, o.modeName, o.recording])

  return status
}

/** Linkurile au plecat deja (ex. în mesajul de intrare în Parcare): nu le mai trimitem încă o dată separat. */
export function markLiveLinkSent(links: PublicLink[]) {
  if (!links.length) return
  const url = links.map((l) => l.url).join('\n')
  if (getSettings().live.sentUrl !== url) updateSettings((s) => ({ ...s, live: { ...s.live, sentUrl: url } }))
}

/**
 * Linkul Live pe Telegram: la pornirea aplicației și apoi ori de câte ori se schimbă (altă rețea /
 * IP, tunel nou, alt port, cheie nouă). Fără token nu trimite nimic. Verifică la 30 s cât e deschisă aplicația.
 */
export function useLiveLinkNotice(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android' || !live.available()) return
    const startedAt = Date.now()
    let failNotified: string | null = null
    const check = () => {
      const st = getSettings()
      // la condus nu pleacă nimic pe Telegram (nici linkul): îl trimite intrarea în Parcare
      if (!telegramReady(st.telegram) || !telegramAllowed('alert')) return
      const key = liveKey()
      const info = live.info()
      if (!key || !info?.running) return
      // doar adrese din rețele locale (Wi-Fi / hotspot): IP-ul de date mobile (CGNAT) nu e accesibil
      // din afară, n-are rost să-l trimitem
      const local = info.addresses.filter((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a))
      const urls = liveUrls(info.port, key, local)
      const pub = publicLinks(key)
      const links = pub.links
      const waitedMs = Date.now() - startedAt
      const lines = [tr('📺 Link Live IronGate Drive')]
      if (pub.enabled && !links.length) {
        // linkul public e cel care contează: îl așteptăm până la 1 min, apoi spunem de ce nu merge
        if (waitedMs < WAIT_TUNNEL_MS) return
        const why = pub.error ?? tr('nu a răspuns în 60 s')
        if (failNotified === why) return
        failNotified = why
        lines.push(tr('⚠️ Linkul public (de oriunde) nu s-a putut deschide: {why}. Se reîncearcă singur; linkul vine imediat ce merge.', { why }))
        if (urls.length) lines.push(tr('🏠 Doar din aceeași rețea Wi-Fi / hotspot: {0}', { 0: urls[0] }))
        alertAsync(lines.join('\n'), undefined, { plain: true, silent: true })
        return
      }
      const sent = (st.live.sentUrl ?? '').split('\n')
      if (links.length) {
        if (!shouldSend(links, sent)) return
        markLiveLinkSent(links)
      } else {
        if (!urls[0] || sent.includes(urls[0])) return
        updateSettings((s) => ({ ...s, live: { ...s.live, sentUrl: urls[0] } }))
      }
      failNotified = null
      lines.push(...linkLines(links))
      if (urls.length) lines.push(tr('🏠 Din aceeași rețea Wi-Fi / hotspot (mai rapid): {0}', { 0: urls[0] }))
      lines.push(tr('Hartă și viteză cât e aplicația deschisă; video în Parcare{0}. Nu da linkul mai departe.', { 0: st.live.videoWhileDriving ? tr(' și la condus') : '' }))
      // locația exactă a mașinii în același mesaj (adresă / coordonate + butoane Google Maps, Waze)
      void Location.getLastKnownPositionAsync()
        .catch(() => null)
        .then((p) => {
          const g = p ? { latitude: p.coords.latitude, longitude: p.coords.longitude } : null
          if (g) lines.splice(lines.length - 1, 0, tr('📍 {0}, {1} · https://maps.google.com/?q={2},{3}', { 0: g.latitude.toFixed(6), 1: g.longitude.toFixed(6), 2: g.latitude.toFixed(6), 3: g.longitude.toFixed(6) }))
          alertAsync(lines.join('\n'), undefined, { plain: true, silent: true, location: g })
        })
    }
    // primul minut des (tunelul se deschide în câteva secunde), apoi la 30 s
    const fast = setInterval(check, 5000)
    const stopFast = setTimeout(() => clearInterval(fast), 70_000)
    const id = setInterval(check, 30_000)
    return () => {
      clearInterval(fast)
      clearTimeout(stopFast)
      clearInterval(id)
    }
  }, [enabled])
}
