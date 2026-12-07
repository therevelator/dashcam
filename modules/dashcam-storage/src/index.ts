import { requireOptionalNativeModule } from 'expo'

export interface StorageVolume {
  /** calea absolută a folderului `loop` de pe volum */
  path: string
  /** calea absolută a folderului `saved` (clipurile și pozele păstrate) */
  savedPath: string
  /** card SD / stick USB */
  removable: boolean
  primary: boolean
  freeBytes: number
  totalBytes: number
  writable: boolean
}

interface NativeModule {
  getVolumes(): StorageVolume[]
}

const native = requireOptionalNativeModule<NativeModule>('DashcamStorage')

/** Volumele externe pe care putem scrie (doar Android; pe iOS lista e goală). */
export function getVolumes(): StorageVolume[] {
  try {
    return native?.getVolumes() ?? []
  } catch {
    return []
  }
}
