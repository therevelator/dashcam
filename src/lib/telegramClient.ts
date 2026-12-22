import { deleteSecureValue } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { getSettings, updateSettings } from './settings'
import { detectChatId as detectBotChatId, sendMessage, verifyBotToken } from './telegram'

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

  /** Detectează `chat_id` prin `getUpdates` după ce utilizatorul apasă Start pe celălalt telefon. */
  async detectChatId(token?: string): Promise<{ id: string; name: string } | null> {
    const clean = (token ?? getSettings().telegram.token).trim()
    if (!clean) return null
    const chat = await detectBotChatId(clean)
    if (chat) {
      updateSettings((s) => ({ ...s, telegram: { ...s.telegram, chatId: chat.id } }))
    }
    return chat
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
