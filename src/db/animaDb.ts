import Dexie, { type EntityTable } from 'dexie'
import type { BlobRow, DocumentRow, KvRow, TrashItem } from './schema'

/**
 * Offline-first Anima library.
 *
 * - `kv` — API key + settings preference strings (Flutter SettingsStore keys)
 * - `documents` — raw JSON/txt library files for backup compatibility
 * - `blobs` — avatars + chat backgrounds (local only — never cloud-synced)
 * - `trash` — soft-deleted items (local Archive; backed up, never cloud-synced)
 */
export class AnimaDatabase extends Dexie {
  kv!: EntityTable<KvRow, 'key'>
  documents!: EntityTable<DocumentRow, 'name'>
  blobs!: EntityTable<BlobRow, 'id'>
  trash!: EntityTable<TrashItem, 'id'>

  constructor(name = 'anima_pwa') {
    super(name)
    this.version(1).stores({
      kv: 'key',
      documents: 'name, updatedAt',
      blobs: 'id, kind, fileName, updatedAt',
    })
    this.version(2).stores({
      trash: 'id, kind, deletedAt',
    })

    this.documents.hook('creating', (_key, obj: { updatedAt?: unknown }, tx) => {
      if (isSyncWrite(tx)) return
      if (typeof obj.updatedAt !== 'number') obj.updatedAt = Date.now()
      notifyLocalChange()
    })
    this.documents.hook('updating', (_mods, _key, _obj, tx) => {
      if (isSyncWrite(tx)) return undefined
      notifyLocalChange()
      return { updatedAt: Date.now() }
    })
    this.documents.hook('deleting', (_key, _obj, tx) => {
      if (isSyncWrite(tx)) return
      notifyLocalChange()
    })

    this.kv.hook('creating', (_key, obj: KvRow, tx) => {
      if (isSyncWrite(tx) || isLocalOnlyKvKey(obj.key)) return
      notifyLocalChange()
    })
    this.kv.hook('updating', (_mods, key, _obj, tx) => {
      if (isSyncWrite(tx) || isLocalOnlyKvKey(String(key))) return undefined
      notifyLocalChange()
      return undefined
    })
    this.kv.hook('deleting', (key, _obj, tx) => {
      if (isSyncWrite(tx) || isLocalOnlyKvKey(String(key))) return
      notifyLocalChange()
    })
  }
}

export const db = new AnimaDatabase()

// ---------------------------------------------------------------------------------------------
// Sync-write flag + local-change notifications
// ---------------------------------------------------------------------------------------------

interface FlaggedTransaction {
  animaSync?: boolean
}

/** Marks a Dexie transaction as written by the sync engine (keep remote stamps). */
export function markSyncTransaction(tx: unknown): void {
  ;(tx as FlaggedTransaction).animaSync = true
}

function isSyncWrite(tx: unknown): boolean {
  return Boolean(tx && (tx as FlaggedTransaction).animaSync)
}

/** Keys that never leave this device — changing them must not trigger cloud sync. */
function isLocalOnlyKvKey(key: string): boolean {
  return (
    key === 'nanogpt_api_key' ||
    key === 'cloud_sync_config' ||
    key === 'sync_settings_updated_at'
  )
}

const changeListeners = new Set<() => void>()

/** Subscribe to "the user changed local library data" (never fires for sync-engine writes). */
export function onLocalChange(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => void changeListeners.delete(listener)
}

export function notifyLocalChange(): void {
  for (const l of changeListeners) {
    try {
      l()
    } catch {
      /* a listener must never break a database write */
    }
  }
}
