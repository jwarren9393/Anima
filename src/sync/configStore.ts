import { db, type AnimaDatabase } from '../db/animaDb'
import {
  normalizeSyncConfig,
  SYNC_CONFIG_KEY,
  type SyncConfig,
} from './config'

export async function loadSyncConfig(
  database: AnimaDatabase = db,
): Promise<SyncConfig> {
  const row = await database.kv.get(SYNC_CONFIG_KEY)
  if (!row?.value) return normalizeSyncConfig(null)
  try {
    return normalizeSyncConfig(JSON.parse(row.value))
  } catch {
    return normalizeSyncConfig(null)
  }
}

/** Merge `patch` into the stored config (read-modify-write). */
export function saveSyncConfig(
  database: AnimaDatabase,
  patch: Partial<SyncConfig>,
): Promise<SyncConfig> {
  return database.transaction('rw', database.kv, async () => {
    const row = await database.kv.get(SYNC_CONFIG_KEY)
    let current = normalizeSyncConfig(null)
    if (row?.value) {
      try {
        current = normalizeSyncConfig(JSON.parse(row.value))
      } catch {
        /* start fresh */
      }
    }
    const next = { ...current, ...patch }
    await database.kv.put({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify(next),
    })
    return next
  })
}

/** Remove Worker address / token / passphrase from this device. Cloud untouched. */
export async function forgetSyncConfig(
  database: AnimaDatabase = db,
): Promise<void> {
  await database.kv.delete(SYNC_CONFIG_KEY)
}
