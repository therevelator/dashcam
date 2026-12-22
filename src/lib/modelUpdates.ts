/**
 * Verificarea de model nou la pornire. Modelele stau în release-uri numerotate la rând
 * (`signs-model-v4`, `signs-model-v5`…), deci întrebăm direct dacă există numărul următor: o cerere
 * mică, fără API-ul GitHub (care are limită de cereri) și fără o versiune nouă de aplicație.
 */

/**
 * Formatul de model pe care îl știe aplicația asta. Un model care cere alt cod (alte intrări, altă
 * ordine a claselor) se publică cu `"format": 2` în fișierul .json, iar aplicațiile vechi îl sar.
 */
const MODEL_FORMAT = 1
/** câte versiuni căutăm cel mult peste cea cunoscută */
const MAX_AHEAD = 20
const TIMEOUT_MS = 15_000

/** Descrierea unui release: null = nu există. Aruncă eroare dacă nu putem afla (fără internet). */
async function describe(url: string): Promise<{ version?: number; format?: number } | null> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' })
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return (await r.json()) as { version?: number; format?: number }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Cea mai nouă versiune publicată pe care aplicația o poate folosi, pornind de la `have`
 * (întoarce `have` dacă nu e nimic mai nou). `jsonUrl` dă adresa fișierului .json al unei versiuni.
 */
export async function newestModelVersion(have: number, jsonUrl: (v: number) => string): Promise<number> {
  let best = have
  for (let v = have + 1; v <= have + MAX_AHEAD; v++) {
    const d = await describe(jsonUrl(v))
    if (!d) break
    // numărul din fișier trebuie să fie cel din adresă, altfel l-am descărca la fiecare pornire
    if (Number(d.version) === v && (d.format ?? 1) <= MODEL_FORMAT) best = v
  }
  return best
}

/** după o verificare reușită / după una eșuată (fără internet), cât așteptăm până la următoarea */
const CHECK_EVERY_MS = 12 * 3600_000
const RETRY_MS = 10 * 60_000

/**
 * O verificare care se poate chema oricât de des: rulează la fiecare pornire a aplicației, apoi (dacă
 * aplicația rămâne deschisă) cel mult o dată la 12 ore, sau după 10 minute dacă n-a fost internet.
 */
export function modelCheck(run: () => Promise<void>): () => void {
  let nextAt = 0
  let busy = false
  return () => {
    if (busy || Date.now() < nextAt) return
    busy = true
    run()
      .then(() => {
        nextAt = Date.now() + CHECK_EVERY_MS
      })
      .catch(() => {
        nextAt = Date.now() + RETRY_MS
      })
      .finally(() => {
        busy = false
      })
  }
}
