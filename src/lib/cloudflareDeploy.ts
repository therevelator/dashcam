import { deleteSecureValue, getSecureValue, setSecureValue } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { WORKER_JS, WORKER_VERSION } from './relayWorker'
import { getSettings, updateSettings } from './settings'

const CF_TOKEN_KEY = 'cloudflare_api_token'
const CF_API = 'https://api.cloudflare.com/client/v4'
const WORKER_NAME = 'dashcam-live'

async function cfFetch(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  })
  const json = (await res.json().catch(() => null)) as {
    success?: boolean
    errors?: { message?: string }[]
    result?: unknown
  } | null
  if (!res.ok || !json?.success) {
    const msg = json?.errors?.[0]?.message ?? `HTTP ${res.status}`
    throw new Error(msg)
  }
  return json.result
}

export function getSavedCloudflareToken(): string {
  return getSecureValue(CF_TOKEN_KEY) ?? ''
}

export function clearCloudflareRelay() {
  deleteSecureValue(CF_TOKEN_KEY)
  updateSettings((s) => ({ ...s, live: { ...s.live, relayUrl: '' } }))
}

/**
 * Configurează automat Cloudflare Workers Live Relay din aplicație (1 click):
 * - salvează token-ul securizat în Keystore/Keychain;
 * - află Account ID;
 * - dacă nu există subdomeniu `workers.dev`, îl creează automat (`dashcam-xxxxxx`);
 * - publică Worker-ul + Durable Object `Car` și activează ruta `workers.dev`;
 * - salvează `live.relayUrl`.
 */
export async function deployCloudflareRelay(apiToken: string): Promise<string> {
  // opțional, lângă token: Account ID (32 de caractere hex), pentru un token care nu poate lista conturile
  const parts = apiToken.trim().split(/[\s,;]+/)
  const givenId = parts.find((p) => /^[0-9a-f]{32}$/i.test(p))
  const token = parts.find((p) => p && p !== givenId) ?? ''
  if (!token) throw new Error(t('Token lipsă'))
  // cu tot cu Account ID, dacă a fost dat: e nevoie de el și la republicare
  setSecureValue(CF_TOKEN_KEY, givenId ? `${token} ${givenId}` : token)

  let accountId = givenId
  if (!accountId) accountId = ((await cfFetch(token, '/accounts?per_page=5')) as { id: string }[] | null)?.[0]?.id
  if (!accountId) {
    // listă goală = token valid, dar fără cont ales la „Account Resources” (sau fără Account Settings: Read)
    const mem = (await cfFetch(token, '/memberships?per_page=5').catch(() => null)) as { account?: { id?: string } }[] | null
    accountId = mem?.[0]?.account?.id
  }
  // token de cont (cfat_): aparține unui singur cont, dar nu poate spune care
  if (!accountId && token.startsWith('cfat_')) {
    throw new Error(
      t('Acesta e un token de cont (cfat_), care nu poate arăta contul. Lipește după el, cu un spațiu, Account ID-ul (32 de caractere, din adresa dash.cloudflare.com). Sau fă un token din profilul tău: My Profile → API Tokens.'),
    )
  }
  if (!accountId) {
    throw new Error(
      t('Tokenul e valid, dar nu vede contul. Fă altul din șablonul „Edit Cloudflare Workers” și alege contul tău la „Account Resources”. Sau lipește după token, cu un spațiu, și Account ID-ul (32 de caractere).'),
    )
  }

  let subdomain = ''
  try {
    const subRes = (await cfFetch(token, `/accounts/${accountId}/workers/subdomain`)) as { subdomain?: string }
    subdomain = subRes?.subdomain ?? ''
  } catch {
    subdomain = ''
  }

  if (!subdomain) {
    const rand = Math.random().toString(36).slice(2, 8)
    const created = (await cfFetch(token, `/accounts/${accountId}/workers/subdomain`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subdomain: `dashcam-${rand}` }),
    })) as { subdomain?: string }
    subdomain = created?.subdomain ?? `dashcam-${rand}`
  }

  // la o a doua configurare clasa există deja: aceeași migrare trimisă din nou ar fi refuzată
  const scripts = (await cfFetch(token, `/accounts/${accountId}/workers/scripts`).catch(() => null)) as { id?: string; migration_tag?: string }[] | null
  const migrated = scripts?.some((x) => x.id === WORKER_NAME && x.migration_tag === 'v1') ?? false

  const boundary = `----DashCamCF${Date.now().toString(36)}`
  const metadata = JSON.stringify({
    main_module: 'index.js',
    compatibility_date: '2025-06-01',
    bindings: [{ type: 'durable_object_namespace', name: 'CAR', class_name: 'Car' }],
    ...(migrated ? {} : { migrations: { new_tag: 'v1', new_sqlite_classes: ['Car'] } }),
  })
  const body =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="metadata"\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="index.js"; filename="index.js"\r\n` +
    `Content-Type: application/javascript+module\r\n\r\n` +
    `${WORKER_JS}\r\n` +
    `--${boundary}--\r\n`

  await cfFetch(token, `/accounts/${accountId}/workers/scripts/${WORKER_NAME}`, {
    method: 'PUT',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  })

  await cfFetch(token, `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/subdomain`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true }),
  })

  const relayUrl = `https://${WORKER_NAME}.${subdomain}.workers.dev`
  updateSettings((s) => ({ ...s, live: { ...s.live, relayUrl, relayVersion: WORKER_VERSION } }))
  return relayUrl
}

let updateTried = false

/**
 * Relay-ul configurat din aplicație rămâne la versiunea aplicației: dacă Worker-ul s-a schimbat, îl
 * republică singur, cu tokenul salvat (o dată pe pornire). Adresa și linkul nu se schimbă.
 */
export async function updateCloudflareRelay(): Promise<void> {
  const l = getSettings().live
  const token = getSavedCloudflareToken()
  if (updateTried || !token || !l.relayUrl.includes(`//${WORKER_NAME}.`) || l.relayVersion === WORKER_VERSION) return
  updateTried = true
  // la pornirea mașinii rețeaua poate lipsi câteva zeci de secunde
  for (let i = 0; i < 3; i++) {
    try {
      await deployCloudflareRelay(token)
      return
    } catch (e) {
      console.warn('Live: Worker-ul nu a putut fi actualizat', (e as Error)?.message)
      await new Promise((r) => setTimeout(r, 45_000))
    }
  }
}
