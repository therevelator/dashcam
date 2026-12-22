/**
 * Relay Live IronGate Drive (Cloudflare Worker + Durable Object).
 *
 * Telefonul din mașină stă în spatele NAT-ului operatorului, deci serverul Live de pe el nu se vede
 * din internet. În loc de un tunel SSH gratuit (adresa se schimbă la fiecare reconectare), telefonul
 * deschide o conexiune WebSocket spre acest Worker, iar cine se uită deschide un link FIX:
 *
 *   https://<worker>.workers.dev/v/<id>/?k=<cheia Live>
 *
 * Worker-ul trimite fiecare cerere HTTP prin WebSocket la telefon; telefonul o face local, pe
 * serverul Live (127.0.0.1), și trimite înapoi răspunsul pe bucăți (inclusiv fluxul MJPEG, care
 * nu se termină). Cheia Live o verifică tot telefonul, ca până acum; relay-ul nu vede nimic în plus.
 *
 * Protocol (telefon <-> Durable Object):
 *   -> telefon, text:  {"t":"req","id":7,"m":"GET","p":"/state?x=1","h":{"cookie":"…"}}
 *                      {"t":"cancel","id":7}
 *   <- telefon, text:  {"t":"head","id":7,"s":200,"h":{"content-type":"…"}}
 *                      {"t":"end","id":7}
 *   <- telefon, binar: [id pe 4 octeți, big-endian][bucata din corp]
 *
 * Telefonul se înregistrează cu un secret (?s=…); prima conectare îl fixează pentru acel id (hash
 * SHA-256 salvat în Durable Object), așa că nimeni altcineva nu poate lua id-ul.
 */

const ID_RE = /^[a-z0-9]{8,40}$/
/** cât așteptăm antetul răspunsului de la telefon */
const HEAD_TIMEOUT_MS = 10_000
/** un vizitator lent: peste atâția octeți nelivrați, cererea se închide (pagina reia singură) */
const MAX_QUEUED = 4 * 1024 * 1024
/**
 * Limite pe fiecare telefon (fiecare instalare are id-ul și Durable Object-ul ei, izolate între ele):
 * câte cereri deodată (un flux video ține una deschisă) și câți octeți pe zi trec prin relay.
 * Protejează contul Cloudflare dacă un link ajunge unde nu trebuie sau aplicația are mulți utilizatori.
 */
const MAX_INFLIGHT = 8
const MAX_STREAMS = 3
const DAILY_BYTES = 20 * 1024 ** 3
/** antetele trimise mai departe la telefon */
const FWD_REQ = ['cookie', 'range', 'user-agent', 'accept', 'accept-language']
/** antetele răspunsului telefonului lăsate să treacă */
const FWD_RES = ['content-type', 'set-cookie', 'cache-control', 'content-range', 'accept-ranges']

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const parts = url.pathname.split('/')
    // /phone/<id>  (WebSocket al telefonului)
    if (parts[1] === 'phone' && ID_RE.test(parts[2] ?? '')) {
      return env.CAR.get(env.CAR.idFromName(parts[2])).fetch(req)
    }
    // /v/<id>/...  (cine se uită)
    if (parts[1] === 'v' && ID_RE.test(parts[2] ?? '')) {
      if (parts.length === 3) {
        // fără „/” la final, căile relative din pagină (state, stream) ar ieși greșit
        return Response.redirect(`${url.origin}/v/${parts[2]}/${url.search}`, 301)
      }
      return env.CAR.get(env.CAR.idFromName(parts[2])).fetch(req)
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('IronGate Drive Live relay OK\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } })
    }
    return new Response('404\n', { status: 404 })
  },
}

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const page = (status, ro, en) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IronGate Drive</title>` +
      `<body style="background:#24272c;color:#f2f4f7;font:16px system-ui,sans-serif;padding:32px;text-align:center">` +
      `<h2>IronGate Drive Live</h2><p>${ro}</p><p style="color:#9aa0a8">${en}</p>` +
      `<script>setTimeout(function(){location.reload()},4000)</script></body>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  )

export class Car {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    /** cererile în curs: id -> { resolve, writer, queued, timer, done } */
    this.pending = new Map()
    this.nextId = 1
    /** ultimul mesaj primit pe fiecare conexiune de telefon */
    this.heard = new WeakMap()
    /** octeții de azi (ziua UTC), salvați rar ca să nu consume scrieri */
    this.day = ''
    this.bytes = 0
    this.savedBytes = 0
    this.ctx.blockConcurrencyWhile(async () => {
      const u = await this.ctx.storage.get('usage')
      if (u) {
        this.day = u.day
        this.bytes = this.savedBytes = u.bytes
      }
    })
  }

  today() {
    return new Date().toISOString().slice(0, 10)
  }

  /** numără octeții trimiși; întoarce false peste limita zilnică */
  count(n) {
    const d = this.today()
    if (d !== this.day) {
      this.day = d
      this.bytes = this.savedBytes = 0
    }
    this.bytes += n
    if (this.bytes - this.savedBytes > 16 * 1024 * 1024) {
      this.savedBytes = this.bytes
      this.ctx.storage.put('usage', { day: this.day, bytes: this.bytes }).catch(() => {})
    }
    return this.bytes <= DAILY_BYTES
  }

  /**
   * Conexiunea cea mai nouă a telefonului. getWebSockets() le dă și pe cele vechi, rămase agățate după
   * o schimbare de rețea (închiderea lor nu se termină), iar ordinea nu e garantată.
   */
  phone() {
    const at = (w) => w.deserializeAttachment()?.at ?? 0
    const open = this.ctx.getWebSockets('phone').filter((w) => w.readyState === 1)
    return open.sort((a, b) => at(b) - at(a))[0] ?? null
  }

  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/phone/')) return this.connectPhone(req, url)
    return this.forward(req, url)
  }

  async connectPhone(req, url) {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 })
    const secret = url.searchParams.get('s') ?? ''
    if (secret.length < 16) return new Response('secret', { status: 403 })
    const h = await sha256(secret)
    const saved = await this.ctx.storage.get('secret')
    if (saved && saved !== h) return new Response('forbidden', { status: 403 })
    if (!saved) await this.ctx.storage.put('secret', h)
    // un singur telefon pe id: conexiunea veche (căzută, dar încă „deschisă”) se închide
    for (const old of this.ctx.getWebSockets('phone')) {
      try {
        old.close(4000, 'replaced')
      } catch {}
    }
    this.failAll()
    const pair = new WebSocketPair()
    // API-ul cu hibernare: cât nu se uită nimeni, conexiunea telefonului nu costă timp de rulare
    this.ctx.acceptWebSocket(pair[1], ['phone'])
    pair[1].serializeAttachment({ at: Date.now() })
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  async forward(req, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method', { status: 405 })
    const ws = this.phone()
    if (!ws) {
      return page(
        503,
        'Telefonul din mașină nu e conectat acum (aplicația închisă, fără internet sau Live oprit). Pagina se reîncarcă singură.',
        'The phone in the car is not connected right now (app closed, no internet or Live off). This page reloads by itself.',
      )
    }
    const rest = '/' + url.pathname.split('/').slice(3).join('/')
    // doar imaginea: harta, viteza și butoanele rămân (altfel pagina părea moartă până a doua zi)
    if ((rest === '/stream' || rest === '/snap.jpg') && this.today() === this.day && this.bytes > DAILY_BYTES) {
      return page(429, 'Limita zilnică de trafic pentru acest link a fost atinsă. Revine mâine (UTC).', 'The daily traffic limit for this link was reached. It resets tomorrow (UTC).')
    }
    const streams = [...this.pending.values()].filter((x) => x.stream).length
    if (this.pending.size >= MAX_INFLIGHT || (rest === '/stream' && streams >= MAX_STREAMS)) {
      return new Response('busy', { status: 429, headers: { 'retry-after': '5' } })
    }
    const id = this.nextId++
    if (this.nextId > 0x7fffffff) this.nextId = 1
    const h = {}
    for (const k of FWD_REQ) {
      const v = req.headers.get(k)
      if (v) h[k] = v
    }
    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const p = { ws, writer, queued: 0, done: false, resolve: null, timer: 0, stream: rest === '/stream', video: rest === '/stream' || rest === '/snap.jpg' }
    const head = new Promise((resolve) => {
      p.resolve = resolve
    })
    const asked = Date.now()
    p.timer = setTimeout(() => {
      this.finish(id, 504)
      // niciun semn de la telefon între timp: conexiunea e moartă; dacă trăiește, telefonul se reconectează
      if ((this.heard.get(ws) ?? 0) < asked) {
        try {
          ws.close(4001, 'silent')
        } catch {}
        this.failAll(ws)
      }
    }, HEAD_TIMEOUT_MS)
    this.pending.set(id, p)
    try {
      ws.send(JSON.stringify({ t: 'req', id, m: req.method, p: rest + url.search, h }))
    } catch {
      this.finish(id, 503)
    }
    // vizitatorul a închis pagina: anunțăm telefonul să oprească (fluxul MJPEG nu se termină singur)
    req.signal?.addEventListener?.('abort', () => this.cancel(id))
    const r = await head
    if (r.status >= 500 && r.local) {
      return page(r.status, 'Telefonul din mașină nu a răspuns la timp. Se reîncearcă.', 'The phone in the car did not answer in time. Retrying.')
    }
    const why = r.headers?.['x-dashcam-error']
    if (why) {
      const safe = String(why).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)
      return page(502, `Telefonul din mașină a răspuns cu o eroare: ${safe}. Se reîncearcă.`, `The phone in the car answered with an error: ${safe}. Retrying.`)
    }
    const headers = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    for (const [k, v] of Object.entries(r.headers ?? {})) if (FWD_RES.includes(k.toLowerCase())) headers.append(k, v)
    return new Response(req.method === 'HEAD' ? null : readable, { status: r.status, headers })
  }

  cancel(id) {
    if (!this.pending.has(id)) return
    const { ws } = this.pending.get(id)
    this.finish(id)
    try {
      ws.send(JSON.stringify({ t: 'cancel', id }))
    } catch {}
  }

  /** încheie cererea; cu `status`, răspunde cu o eroare dacă antetul n-a venit încă */
  finish(id, status) {
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    clearTimeout(p.timer)
    if (p.resolve) {
      p.resolve({ status: status ?? 502, headers: {}, local: true })
      p.resolve = null
    }
    p.writer.close().catch(() => {})
  }

  /** toate cererile, sau doar cele trimise pe o conexiune */
  failAll(ws) {
    for (const [id, p] of [...this.pending]) if (!ws || p.ws === ws) this.finish(id, 503)
  }

  async webSocketMessage(ws, msg) {
    this.heard.set(ws, Date.now())
    if (typeof msg === 'string') {
      let m
      try {
        m = JSON.parse(msg)
      } catch {
        return
      }
      if (m.t === 'ping') {
        ws.send('{"t":"pong"}')
        return
      }
      const p = this.pending.get(m.id)
      if (!p) {
        // cerere necunoscută (DO repornit, vizitator plecat): telefonul să nu mai trimită
        if (m.t === 'head') ws.send(JSON.stringify({ t: 'cancel', id: m.id }))
        return
      }
      if (m.t === 'head' && p.resolve) {
        clearTimeout(p.timer)
        p.resolve({ status: m.s | 0 || 200, headers: m.h ?? {} })
        p.resolve = null
      } else if (m.t === 'end') {
        this.finish(m.id)
      }
      return
    }
    // binar: [id][bucată]
    const buf = new Uint8Array(msg)
    if (buf.length < 4) return
    const id = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0
    const p = this.pending.get(id)
    if (!p) {
      ws.send(JSON.stringify({ t: 'cancel', id }))
      return
    }
    const chunk = buf.subarray(4)
    if (!this.count(chunk.length) && p.video) {
      this.cancel(id)
      return
    }
    p.queued += chunk.length
    if (p.queued > MAX_QUEUED) {
      this.cancel(id)
      return
    }
    p.writer
      .write(chunk)
      .then(() => {
        p.queued -= chunk.length
      })
      .catch(() => this.cancel(id))
  }

  async webSocketClose(ws) {
    this.failAll(ws)
    try {
      ws.close()
    } catch {}
  }

  async webSocketError(ws) {
    this.failAll(ws)
  }
}
