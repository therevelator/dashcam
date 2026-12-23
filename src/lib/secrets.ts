/**
 * Secretele din setări (token Telegram, tokenurile Google, cheia Live) stau în stocarea
 * securizată a telefonului (iOS Keychain / Android Keystore), nu în settings.json: pe iPhone fișierul
 * e în Documents/, vizibil în aplicația Fișiere.
 *
 * În memorie rămân la locul lor în AppSettings (telegram.token etc.); doar scrierea pe disc le separă.
 * Fără importuri native, ca să poată fi testat cu Node (tools/secrets/check_secrets.mts).
 */

/** [secțiune, câmp, cheia din stocarea securizată] */
export const SECRET_FIELDS = [
  ['telegram', 'token', 'telegram_bot_token'],
  ['drive', 'refreshToken', 'drive_refresh_token'],
  ['drive', 'clientSecret', 'drive_client_secret'],
  ['live', 'key', 'live_key'],
  // ultimul link trimis: conține cheia Live
  ['live', 'sentUrl', 'live_sent_url'],
  ['gopro', 'password', 'gopro_wifi_password'],
] as const

/** chei ale unor funcții scoase (linkul Live prin Cloudflare): se șterg de pe telefon la pornire */
const RETIRED_KEYS = ['cloudflare_api_token', 'live_relay_secret']

export interface SecretStore {
  get(key: string): string | null
  set(key: string, value: string): boolean
  remove(key: string): boolean
}

type Obj = Record<string, unknown>

function read(s: object, section: string, field: string): string {
  const sec = (s as Obj)[section]
  const v = sec && typeof sec === 'object' ? (sec as Obj)[field] : undefined
  return typeof v === 'string' ? v : ''
}

const put = <T extends object>(s: T, section: string, field: string, value: string): T =>
  ({ ...s, [section]: { ...((s as Obj)[section] as Obj | undefined), [field]: value } }) as T

export const hasSecrets = (s: object): boolean => SECRET_FIELDS.some(([sec, field]) => read(s, sec, field) !== '')

export function createVault(store: SecretStore) {
  /** ce știm sigur că e în stocarea securizată (scris și recitit identic) */
  const saved = new Map<string, string>()

  const write = (key: string, value: string) => {
    if (store.set(key, value) && store.get(key) === value) saved.set(key, value)
    else saved.delete(key)
  }

  /** Copie pentru disc: scoate doar secretele confirmate în stocare. Restul rămân în fișier, să nu se piardă. */
  const strip = <T extends object>(s: T): T => {
    let out = s
    for (const [sec, field, key] of SECRET_FIELDS) {
      const v = read(s, sec, field)
      if (v && saved.get(key) === v) out = put(out, sec, field, '')
    }
    return out
  }

  return {
    strip,

    /**
     * La pornire: pune secretele la locul lor în setări. O valoare găsită în fișier (versiune veche sau
     * scriere securizată eșuată) e cea mai nouă, deci câștigă și se mută în stocare.
     */
    load<T extends object>(s: T): T {
      for (const key of RETIRED_KEYS) if (store.get(key) != null) store.remove(key)
      let out = s
      for (const [sec, field, key] of SECRET_FIELDS) {
        const fromFile = read(s, sec, field)
        const stored = store.get(key) ?? ''
        if (stored) saved.set(key, stored)
        if (!fromFile) {
          if (stored) out = put(out, sec, field, stored)
        } else if (fromFile !== stored) write(key, fromFile)
      }
      return out
    },

    /** La fiecare salvare: actualizează stocarea (doar ce s-a schimbat) și dă copia pentru disc. */
    save<T extends object>(s: T): T {
      for (const [sec, field, key] of SECRET_FIELDS) {
        const v = read(s, sec, field)
        if (v === (saved.get(key) ?? '')) continue
        if (v) write(key, v)
        else if (store.remove(key)) saved.delete(key) // eșuat: rămâne în `saved`, reîncercăm la următoarea salvare
      }
      return strip(s)
    },

    /** Instalare nouă: pe iPhone, Keychain-ul supraviețuiește dezinstalării. */
    clear() {
      for (const [, , key] of SECRET_FIELDS) store.remove(key)
      for (const key of RETIRED_KEYS) store.remove(key)
      saved.clear()
    },
  }
}
