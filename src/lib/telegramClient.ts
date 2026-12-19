import { t } from '../i18n'
import { getSettings, updateSettings } from './settings'

/**
 * Client local pentru "Bring Your Own Telegram Bot".
 * Token-ul este citit direct din stocarea securizată a telefonului (Keychain/Keystore).
 */
export const TelegramClient = {
  /** Verifică token-ul și află username-ul botului */
  async verify(token: string): Promise<string> {
    updateSettings(s => ({ ...s, telegramStatus: { verifying: true } }))
    try {
      const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`)
      const data = await resp.json()
      if (!data.ok) throw new Error(data.description || t('Token invalid'))
      
      const username = `@${data.result.username}`
      updateSettings(s => ({ 
        ...s, 
        telegramStatus: { username, verifying: false },
        telegram: { ...s.telegram, enabled: true }
      }))
      return username
    } catch (e) {
      const error = (e as Error).message
      updateSettings(s => ({ ...s, telegramStatus: { error, verifying: false } }))
      throw e
    }
  },

  /** Detectează chatId prin getUpdates (userul trebuie să apese Start) */
  async detectChatId(token: string): Promise<string | null> {
    try {
      const resp = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=1&offset=-1`)
      const data = await resp.json()
      if (data.ok && data.result.length > 0) {
        const chatId = String(data.result[0].message?.chat?.id || '')
        if (chatId) {
          updateSettings(s => ({ ...s, telegram: { ...s.telegram, chatId } }))
          return chatId
        }
      }
      return null
    } catch {
      return null
    }
  },

  /** Șterge complet configurația (Wipe) */
  async disconnect() {
    updateSettings(s => ({ 
      ...s, 
      telegramStatus: undefined,
      telegram: { ...s.telegram, enabled: false, chatId: '' }
    }))
    // Notă: Token-ul trebuie șters din Keychain/Keystore prin modulul nativ aici
  }
}
