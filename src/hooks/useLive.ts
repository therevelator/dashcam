import { useEffect, useRef, useState, type RefObject } from 'react'
import * as Location from 'expo-location'
import { Accelerometer } from 'expo-sensors'
import { Platform } from 'react-native'
import type { PreviewView } from 'react-native-vision-camera'
import { live } from '../../modules/dashcam-storage/src'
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
import { updateCloudflareRelay } from '../lib/cloudflareDeploy'
import { allUp, buildLinks, shouldSend, WAIT_ALL_MS, type LinkSources, type PublicLink } from '../lib/publicLinks'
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
  /** linkurile de oriunde, cu cheia: Cloudflare (dacă e setat) și tunelul */
  links: PublicLink[]
  /** încă se ridică vreunul */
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

/**
 * Relay-ul compilat în aplicație (CI-ul publică Worker-ul din tools/live-relay și pune adresa aici),
 * ca nimeni să nu configureze nimic. Un câmp completat în Setări → Live are prioritate.
 */
export const BUILT_IN_RELAY = (process.env.EXPO_PUBLIC_LIVE_RELAY_URL ?? '').trim()

/** adresa relay-ului folosit acum (fără „/” la final), sau '' = fără relay (tunelurile SSH) */
export function relayBase(): string {
  return (getSettings().live.relayUrl?.trim() || BUILT_IN_RELAY).replace(/\/+$/, '')
}

/** id-ul și secretul telefonului pe relay: generate o dată (linkul rămâne același pentru totdeauna) */
export function relayIdentity(): { id: string; secret: string } | null {
  const l = getSettings().live
  if (l.relayId && l.relaySecret) return { id: l.relayId, secret: l.relaySecret }
  const a = live.newKey()
  const b = live.newKey()
  if (!a || !b) return null
  // id: doar litere mici + cifre (cum cere Worker-ul), 16 caractere
  const id = a.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16).padEnd(16, '0')
  updateSettings((s) => ({ ...s, live: { ...s.live, relayId: id, relaySecret: b } }))
  return { id, secret: b }
}

/** linkul fix prin relay (cu cheia), dacă relay-ul e setat */
export function relayLink(key: string): string | null {
  const l = getSettings().live
  const base = relayBase()
  if (!base || !l.relayId) return null
  return `${base}/v/${l.relayId}/?k=${key}`
}

/** de unde vin linkurile publice acum (cu cheia în ele) */
export function linkSources(key: string): LinkSources {
  const r = relayBase() ? live.relayInfo() : null
  const t = getSettings().live.tunnel ? live.tunnelInfo() : null
  return {
    relay: r && { url: r.connected ? relayLink(key) : null, error: r.connected ? null : (r.error ?? tr('relay-ul se conectează')) },
    tunnel: t && { url: t.url ? `${t.url}/k/${key}/` : null, error: t.url ? null : t.error },
  }
}

/** pentru ecrane și alerte: linkurile care merg și, dacă nu merge niciunul, de ce */
export function publicLinks(key: string): { enabled: boolean; links: PublicLink[]; pending: boolean; error: string | null } {
  const s = linkSources(key)
  const links = buildLinks(s)
  const errors = [s.relay?.error, s.tunnel?.error].filter(Boolean)
  return { enabled: !!(s.relay || s.tunnel), links, pending: !allUp(s), error: links.length || !errors.length ? null : errors.join(' · ') }
}

/** un rând pentru fiecare link, cu numele serviciului */
export function linkLines(links: PublicLink[]): string[] {
  return links.map((l) =>
    l.kind === 'cloudflare' ? tr('☁️ Cloudflare (link fix): {0}', { 0: l.url }) : l.kind === 'serveo' ? tr('🌍 Serveo: {0}', { 0: l.url }) : tr('🌍 Tunel de rezervă: {0}', { 0: l.url }),
  )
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

  // linkurile de oriunde, cât e pornit serverul: relay-ul Cloudflare dacă e setat ȘI tunelul SSH
  // (serveo întâi, vezi LiveTunnel.PROVIDERS); fără Cloudflare, doar tunelul
  const { tunnel } = getSettings().live
  const relayUrl = relayBase()
  const relayOn = !!relayUrl
  useEffect(() => {
    if (!supported || !o.active || !relayOn) return
    const ident = relayIdentity()
    if (!ident) return
    void updateCloudflareRelay()
    const t = setTimeout(() => {
      const p = live.info()?.port
      if (p) live.relayStart(relayUrl, ident.id, ident.secret, p)
    }, 500)
    return () => {
      clearTimeout(t)
      live.relayStop()
    }
  }, [supported, o.active, relayOn, relayUrl, port, savedKey])
  useEffect(() => {
    if (!supported || !o.active || !tunnel) return
    // portul real (dacă cel din setări era ocupat, serverul a luat altul)
    const t = setTimeout(() => {
      const p = live.info()?.port
      if (p) live.tunnelStart(p)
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
    /** cadre native ratate la rând (preview negăsit) */
    let missed = 0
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
          // Android: cadrul se face nativ, mic (takeSnapshot citea tot ecranul pe firul UI de câteva
          // ori pe secundă și scăpa cadre din înregistrare cât se uita cineva)
          const q = QUALITY[live.info()?.quality ?? '720'] ?? QUALITY['720']
          // rezoluția cerută e maximul: pe rețea slabă serverul o coboară, ca imaginea să curgă
          const scale = live.info()?.scale ?? 1
          const width = Math.max(320, Math.round(q.width * scale))
          const jpeg = Math.round(q.jpeg - (1 - scale) * 20)
          // GoPro fără imagine: nu trimitem altă cameră în locul ei, pagina spune ce lipsește
          const gopro = want === 'gopro' && !!ref.current.gopro
          if (gopro) await live.pushGopro(width, jpeg)
          const pushed = gopro ? true : Platform.OS === 'android' ? await live.pushPreview(width, jpeg, front) : null
          missed = pushed === false ? missed + 1 : 0
          // rezervă: calea nativă nu există sau nu găsește preview-ul de câteva ori la rând
          if (pushed == null || missed >= 5) await grab(src, live.frame)
        } catch (e) {
          // preview oprit / în reconfigurare: încercăm la următorul pas
          console.warn('Live: cadru', (e as Error)?.message)
        }
        // fps cerut din pagină (0 = Auto -> cât poate telefonul); încins = 1/s. Pașii mici sunt
        // oricum limitați de timpul de snapshot+encodare, iar pagina coboară singură pe Auto dacă
        // rețeaua nu ține (vezi LivePage). req schimbat din pagină se aplică imediat (citit în buclă).
        const req = live.info()?.fps ?? 0
        const want = ref.current.slow ? 1 : req > 0 ? req : live.info()?.autoFps ?? AUTO_FPS_CAP
        // takeSnapshot citește tot ecranul pe firul UI: pe Android rar, să nu piardă cadre înregistrarea
        const fps = missed >= 5 ? Math.min(want, 2) : want
        await new Promise((r) => setTimeout(r, Math.max(10, 1000 / fps - (Date.now() - t0))))
      }
    })()
    return () => {
      stop = true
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

let sentAt = 0

/** Linkurile au plecat deja (ex. în mesajul de intrare în Parcare): nu le mai trimitem încă o dată separat. */
export function markLiveLinkSent(links: PublicLink[]) {
  if (!links.length) return
  const url = links.map((l) => l.url).join('\n')
  sentAt = Date.now()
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
      const src = linkSources(key)
      const links = buildLinks(src)
      const waitedMs = Date.now() - startedAt
      const lines = [tr('📺 Link Live IronGate Drive')]
      if ((src.relay || src.tunnel) && !links.length) {
        // linkurile publice sunt cele care contează: le așteptăm până la 1 min, apoi spunem de ce nu merg
        if (waitedMs < WAIT_ALL_MS) return
        const why = publicLinks(key).error ?? tr('nu a răspuns în 60 s')
        if (failNotified === why) return
        failNotified = why
        lines.push(tr('⚠️ Linkul public (de oriunde) nu s-a putut deschide: {why}. Se reîncearcă singur; linkul vine imediat ce merge.', { why }))
        if (urls.length) lines.push(tr('🏠 Doar din aceeași rețea Wi-Fi / hotspot: {0}', { 0: urls[0] }))
        alertAsync(lines.join('\n'), undefined, { plain: true, silent: true })
        return
      }
      const sent = (st.live.sentUrl ?? '').split('\n')
      if (links.length) {
        if (!shouldSend({ links, sent, allUp: allUp(src), waitedMs, sinceSentMs: Date.now() - sentAt })) return
        markLiveLinkSent(links)
      } else {
        if (!urls[0] || sent.includes(urls[0])) return
        updateSettings((s) => ({ ...s, live: { ...s.live, sentUrl: urls[0] } }))
      }
      failNotified = null
      lines.push(...linkLines(links))
      if (src.relay && !src.relay.url) lines.push(tr('⚠️ Cloudflare nu răspunde acum: {why}. Se reîncearcă singur.', { why: src.relay.error ?? '' }))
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
