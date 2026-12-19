/**
 * Secretele aplicației (token Telegram, tokenurile Google, secretul relay-ului Live, cheia Live)
 * stau în SecureStore (Keychain pe iPhone, Android Keystore pe Android), nu în settings.json.
 * settings.json e în Documents/, vizibil în aplicația Fișiere pe iPhone și inclus în backup-ul
 * automat pe Android (vezi docs/privacy-security.md, P1/P2).
 *
 * În memorie, AppSettings le ține în continuare la locul lor (telegram.token etc.), ca restul
 * codului să nu se schimbe; doar scrierea pe disc le separă. Funcțiile de aici sunt pure
 * (fără SecureStore), testate în tools/foundation/check_foundation.mts.
 */

/** câmpurile secrete: [secțiune, câmp] din AppSettings */
export const SECRET_FIELDS = [
  ['telegram', 'token'],
  ['drive', 'refreshToken'],
  ['drive', 'clientSecret'],
  ['live', 'relaySecret'],
  ['live', 'key'],
] as const

export type SecretMap = Record<string, string>

const keyOf = (sec: string, field: string) => `${sec}.${field}`

type Obj = Record<string, unknown>
const section = (s: Obj, sec: string): Obj | undefined => {
  const v = s[sec]
  return v && typeof v === 'object' ? (v as Obj) : undefined
}

/** secretele nevide din obiect (setări citite din fișier sau starea din memorie) */
export function extractSecrets(s: Obj): SecretMap {
  const out: SecretMap = {}
  for (const [sec, field] of SECRET_FIELDS) {
    const v = section(s, sec)?.[field]
    if (typeof v === 'string' && v) out[keyOf(sec, field)] = v
  }
  return out
}

/** copie fără secrete, pentru settings.json (câmpurile obligatorii rămân '', cele opționale dispar) */
export function stripSecrets<T extends Obj>(s: T): T {
  const out: Obj = { ...s }
  for (const [sec, field] of SECRET_FIELDS) {
    const v = section(out, sec)
    if (!v || !(field in v)) continue
    const copy = { ...v }
    if (field === 'relaySecret') delete copy[field]
    else copy[field] = ''
    out[sec] = copy
  }
  return out as T
}

/** pune secretele înapoi în setări (copie) */
export function injectSecrets<T extends Obj>(s: T, secrets: SecretMap): T {
  const out: Obj = { ...s }
  for (const [sec, field] of SECRET_FIELDS) {
    const v = secrets[keyOf(sec, field)]
    if (!v) continue
    out[sec] = { ...(section(out, sec) ?? {}), [field]: v }
  }
  return out as T
}

/**
 * Îmbină secretele din fișier (versiunile vechi le scriau acolo) cu cele din SecureStore.
 * O valoare nevidă din fișier câștigă: aplicația nouă nu mai scrie niciodată secrete în fișier,
 * deci dacă există una, e mai nouă (migrare sau o versiune veche instalată între timp).
 */
export function mergeSecrets(fromFile: SecretMap, fromStore: SecretMap): { merged: SecretMap; migrated: boolean } {
  const merged: SecretMap = { ...fromStore }
  let migrated = false
  for (const [k, v] of Object.entries(fromFile)) {
    if (!v) continue
    migrated = true
    merged[k] = v
  }
  return { merged, migrated }
}

export function sameSecrets(a: SecretMap, b: SecretMap): boolean {
  const ka = Object.keys(a).filter((k) => a[k])
  const kb = Object.keys(b).filter((k) => b[k])
  return ka.length === kb.length && ka.every((k) => a[k] === b[k])
}

// ---- SecureStore (nativ) ----

const STORE_KEY = 'dashcam.secrets.v1'

interface Store {
  getItem(key: string, opts?: object): string | null
  setItem(key: string, value: string, opts?: object): void
  deleteItemAsync(key: string, opts?: object): Promise<void>
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: unknown
}

let store: Store | null | undefined
function nativeStore(): Store | null {
  if (store !== undefined) return store
  try {
    // require: dacă modulul nativ lipsește (build vechi), setările merg mai departe ca înainte
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    store = require('expo-secure-store') as Store
    store.getItem('__probe__', opts())
  } catch {
    store = null
  }
  return store
}

// după primul deblocaj: alertele din Parcare pot pleca și cu ecranul blocat; fără copie în iCloud
const opts = () => (store ? { keychainAccessible: store.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY } : {})

export function secureStoreAvailable(): boolean {
  return nativeStore() !== null
}

export function readSecureSecrets(): SecretMap {
  const s = nativeStore()
  if (!s) return {}
  try {
    const raw = s.getItem(STORE_KEY, opts())
    if (!raw) return {}
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? (v as SecretMap) : {}
  } catch {
    return {}
  }
}

/** scrie secretele; true doar dacă s-au și recitit identic (abia atunci le scoatem din fișier) */
export function writeSecureSecrets(secrets: SecretMap): boolean {
  const s = nativeStore()
  if (!s) return false
  try {
    const clean: SecretMap = {}
    for (const [k, v] of Object.entries(secrets)) if (v) clean[k] = v
    if (Object.keys(clean).length === 0) {
      void s.deleteItemAsync(STORE_KEY, opts()).catch(() => {})
      return true
    }
    s.setItem(STORE_KEY, JSON.stringify(clean), opts())
    return sameSecrets(readSecureSecrets(), clean)
  } catch (e) {
    console.warn('SecureStore: secretele nu au putut fi salvate', e)
    return false
  }
}
