import { deleteSecureValue } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { getSettings, updateSettings } from './settings'
import { detectChatId as detectBotChatId, sendMessage, verifyBotToken } from './telegram'

/** cât așteptăm mesajul /start */
const CONNECT_WAIT_MS = 3 * 60_000

/**
 * Client local pentru „Bring Your Own Telegram Bot” (cross-device: Telegram nu rulează pe telefonul
 * IronGate Drive, ci pe al doilea telefon al utilizatorului). Token-ul este păstrat exclusiv în
 * Android Keystore (AES-GCM) / iOS Keychain și nu este scris în settings.json sau în loguri.
 */
export const TelegramClient = {
  /** Verifică token-ul cu `getMe`, afișează `@username_bot` și îl salvează securizat. */
  async verify(token: string): Promise<string> {
    const clean = token.trim()
    updateSettings((s) => ({ ...s, telegramStatus: { ...s.telegramStatus, verifying: true, error: undefined } }))
    try {
      const info = await verifyBotToken(clean)
      updateSettings((s) => ({
        ...s,
        telegramStatus: { username: info.username, verifying: false },
        telegram: { ...s.telegram, token: clean, enabled: true },
      }))
      return info.username
    } catch (e) {
      const error = (e as Error).message
      updateSettings((s) => ({ ...s, telegramStatus: { ...s.telegramStatus, error, verifying: false } }))
      throw e
    }
  },

  /**
   * Un singur buton: verifică token-ul, așteaptă mesajul /start trimis botului de pe telefonul care primește
   * alertele, ține minte chatul și trimite mesajul de test. null = renunțat.
   */
  async connect(token: string, onStart: (bot: string) => void, stopped: () => boolean): Promise<{ bot: string; chat: string } | null> {
    const bot = await this.verify(token)
    onStart(bot)
    const until = Date.now() + CONNECT_WAIT_MS
    let failed = 0
    while (!stopped()) {
      let chat: { id: string; name: string } | null = null
      try {
        chat = await detectBotChatId(token)
        failed = 0
      } catch (e) {
        // o pană scurtă de internet nu strică conectarea
        if (++failed >= 4) throw e
      }
      if (stopped()) break
      if (chat) {
        const { id } = chat
        updateSettings((s) => ({ ...s, telegram: { ...s.telegram, chatId: id } }))
        await this.sendTestMessage()
        return { bot, chat: chat.name }
      }
      if (Date.now() > until) throw new Error(t('Nu a venit niciun mesaj. Trimite /start botului {bot}, apoi apasă din nou Conectează.', { bot }))
      await new Promise((r) => setTimeout(r, 2500))
    }
    return null
  },

  /** Trimite mesajul de test (`✅ IronGate Drive conectat`). */
  async sendTestMessage() {
    const s = getSettings().telegram
    await sendMessage(
      t('<b>✅ IronGate Drive conectat</b>\nAlertele și instantaneele de parcare vor ajunge aici.'),
      s,
      { html: true },
    )
  },

  /** Șterge complet token-ul din Keychain/Keystore și resetează configurarea Telegram. */
  disconnect() {
    deleteSecureValue('telegram_bot_token')
    updateSettings((s) => ({
      ...s,
      telegramStatus: undefined,
      telegram: { ...s.telegram, enabled: false, token: '', chatId: '' },
    }))
  },
}
