import { File, Paths } from 'expo-file-system'
import * as MailComposer from 'expo-mail-composer'
import { nativeDebugLog, nativeExitReasons } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { APP_VERSION } from './appVersion'
import { closedUncleanly, debugLog, debugLogFiles, flushDebugLog, redact } from './debugLog'
import { notify } from './events'
import { errorText, shareFile } from './share'
import { APP_NAME } from './variant'

export const LOG_MAIL = 'contact@irongate.ie'
const FILE_NAME = 'debug-log.txt'

/** După o închidere bruscă: ce a scris sistemul despre ea, cât încă mai e în memoria lui. */
export async function logPreviousExit() {
  for (const r of nativeExitReasons()) debugLog('I', 'închideri', r)
  if (!closedUncleanly()) return
  const tail = await nativeDebugLog(600, 'W')
  if (!tail) return
  // pe rând, ca limita de lungime a unui rând să nu taie urma erorii
  for (const l of tail.split('\n')) if (l.trim()) debugLog('W', 'sistem', l)
}

async function build(): Promise<File> {
  flushDebugLog()
  const out = new File(Paths.cache, FILE_NAME)
  if (out.exists) out.delete()
  out.create()
  const add = (s: string) => out.writeSync(s, { append: true })
  add(`${APP_NAME} ${APP_VERSION}\n${new Date().toString()}\n`)
  for (const f of debugLogFiles()) {
    add(`\n===== ${f.name} =====\n`)
    add(f.textSync())
  }
  const native = await nativeDebugLog(4000, 'D')
  if (native) add(`\n===== system =====\n${redact(native)}\n`)
  return out
}

let busy = false
/** Deschide un mail gata completat, cu jurnalul atașat. Trimiterea o apasă utilizatorul. */
export async function sendDebugLog() {
  if (busy) return
  busy = true
  try {
    const file = await build()
    if (await MailComposer.isAvailableAsync().catch(() => false)) {
      await MailComposer.composeAsync({
        recipients: [LOG_MAIL],
        subject: `${APP_NAME} debug log (${APP_VERSION})`,
        body: `${t('Scrie aici ce făceai când a apărut problema:')}\n\n`,
        attachments: [file.uri],
      })
      return
    }
    // iPhone fără cont în Mail sau telefon fără aplicație de mail: fișierul pleacă prin orice altceva
    notify(t('Nu e nicio aplicație de mail pregătită. Trimite fișierul la {mail}', { mail: LOG_MAIL }), 'info')
    await shareFile(file.uri, { mimeType: 'text/plain', UTI: 'public.plain-text', dialogTitle: t('Trimite logul') })
  } catch (e) {
    notify(t('Logul nu a putut fi trimis: {message}', { message: errorText(e) }), 'error')
  } finally {
    busy = false
  }
}
