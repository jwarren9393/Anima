import { markSyncTransaction, type AnimaDatabase } from '../db/animaDb'
import { DOCUMENT_FILE_NAMES } from '../db/schema'
import { uiStyleFromJson, type UiStyleSettings } from '../models/uiStyle'
import {
  isAllowedDocumentName,
  isAllowedSettingKey,
  SETTINGS_UPDATED_AT_KEY,
  type SyncSnapshot,
} from './snapshot'

const UI_STYLE_KEY = 'ui_style_json'

/**
 * Overwrite local library with `incoming`.
 *
 * - Replaces all allowed documents, settings, and trash.
 * - Preserves the local `textScale` inside `ui_style_json` (device-specific).
 * - Never touches API key, sync credentials, avatars, or chat backgrounds.
 * - Flagged as a sync write so local-change listeners don't fire.
 */
export async function applyFullSnapshot(
  database: AnimaDatabase,
  incoming: SyncSnapshot,
): Promise<void> {
  await database.transaction(
    'rw',
    database.documents,
    database.kv,
    database.trash,
    async (tx) => {
      markSyncTransaction(tx)

      // --- documents ---
      for (const name of DOCUMENT_FILE_NAMES) {
        if (!isAllowedDocumentName(name)) continue
        const next = incoming.files[name]
        if (next == null) {
          await database.documents.delete(name)
        } else {
          await database.documents.put({
            name,
            content: next,
            updatedAt: incoming.fileUpdatedAt[name] || Date.now(),
          })
        }
      }

      // --- settings (preserve textScale) ---
      const localTextScale = await readLocalTextScale(database)

      // Collect all setting keys we manage
      const allKeys = new Set<string>([
        ...Object.keys(incoming.settings),
      ])
      // Also need to remove keys that are allowed but not in incoming
      const existingRows = await database.kv.toArray()
      for (const row of existingRows) {
        if (isAllowedSettingKey(row.key)) allKeys.add(row.key)
      }

      for (const key of allKeys) {
        if (!isAllowedSettingKey(key)) continue
        const next = incoming.settings[key]
        if (next == null) {
          await database.kv.delete(key)
        } else {
          await database.kv.put({ key, value: next })
        }
      }

      // After applying all settings, re-inject local textScale into ui_style_json
      if (localTextScale != null) {
        await preserveTextScale(database, localTextScale)
      }

      await database.kv.put({
        key: SETTINGS_UPDATED_AT_KEY,
        value: String(incoming.settingsUpdatedAt || 0),
      })

      // --- trash ---
      await database.trash.clear()
      if (incoming.trash.length > 0) {
        await database.trash.bulkPut(incoming.trash)
      }
    },
  )
}

/** Read the local textScale before we overwrite settings. */
async function readLocalTextScale(
  database: AnimaDatabase,
): Promise<number | null> {
  const row = await database.kv.get(UI_STYLE_KEY)
  if (!row?.value) return null
  try {
    const style = uiStyleFromJson(JSON.parse(row.value)) as UiStyleSettings
    return style.textScale
  } catch {
    return null
  }
}

/** After syncing ui_style_json, put the local textScale back. */
async function preserveTextScale(
  database: AnimaDatabase,
  localTextScale: number,
): Promise<void> {
  const row = await database.kv.get(UI_STYLE_KEY)
  if (!row?.value) return
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>
    parsed.textScale = localTextScale
    await database.kv.put({ key: UI_STYLE_KEY, value: JSON.stringify(parsed) })
  } catch {
    /* if it's not valid JSON, nothing to fix */
  }
}
