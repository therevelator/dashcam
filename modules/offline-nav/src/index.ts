import { requireOptionalNativeModule } from 'expo'

interface NativeModule {
  /** Deschide fișierul de rute; `config` = configurația Valhalla, JSON. Una nouă o înlocuiește pe cea dinainte. */
  open(config: string): Promise<void>
  /** cerere și răspuns în formatul Valhalla (JSON); erorile vin tot ca JSON, cu `code` și `message` */
  route(request: string): Promise<string>
  attributes(request: string): Promise<string>
  /** o bucată de text UTF-8 dintr-un fișier; poziția și lungimea în octeți */
  readText(path: string, offset: number, length: number): Promise<string>
  /** scoate plăcile grafului din .tar în folder și le taie din fișier; dacă sunt deja scoase, nu face nimic */
  unpack(path: string, dir: string): Promise<void>
  /** eliberează fișierul, înainte să fie șters sau înlocuit */
  close(): Promise<void>
}

/** Motorul de rute fără internet (Valhalla, licență MIT); null într-un build mai vechi. */
export const navNative = requireOptionalNativeModule<NativeModule>('OfflineNav')
