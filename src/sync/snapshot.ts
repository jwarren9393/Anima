import { db, markSyncTransaction, type AnimaDatabase } from '../db/animaDb'
import {
  ACTIVE_PERSONA_ID_KEY,
  BACKUP_PREFERENCE_KEYS,
  DOCUMENT_FILE_NAMES,
  MAX_JSON_FILE_BYTES,
  type DocumentFileName,
  type TrashItem,
} from '../db/schema'

/** Stamp for the whole settings bag (LWW). Never included in backups as a user preference. */
export const SETTINGS_UPDATED_AT_KEY = 'sync_settings_updated_at'

export const SYNC_FORMAT_ID = 'anima_sync_v1'

/**
 * Cloud snapshot: library documents + non-secret settings + Archive (trash).
 * Never includes API key, sync credentials, avatars, or chat backgrounds.
 */
export type SyncSnapshot = {
  files: Record<string, string>
  fileUpdatedAt: Record<string, number>
  settings: Record<string, string>
  settingsUpdatedAt: number
  trash: TrashItem[]
}

export function emptySnapshot(): SyncSnapshot {
  return {
    files: {},
    fileUpdatedAt: {},
    settings: {},
    settingsUpdatedAt: 0,
    trash: [],
  }
}

export function isEmptySnapshot(s: SyncSnapshot): boolean {
  return (
    Object.keys(s.files).length === 0 &&
    Object.keys(s.settings).length === 0 &&
    s.trash.length === 0
  )
}

export function countItems(s: SyncSnapshot): number {
  return (
    Object.keys(s.files).length +
    (Object.keys(s.settings).length > 0 ? 1 : 0) +
    s.trash.length
  )
}

const ALLOWED_SETTINGS = new Set<string>([
  ...BACKUP_PREFERENCE_KEYS,
  ACTIVE_PERSONA_ID_KEY,
])

export function isAllowedDocumentName(name: string): name is DocumentFileName {
  return (DOCUMENT_FILE_NAMES as readonly string[]).includes(name)
}

export function isAllowedSettingKey(key: string): boolean {
  return ALLOWED_SETTINGS.has(key)
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/** Read the current local snapshot (documents + settings whitelist + trash). */
export async function readSnapshot(
  database: AnimaDatabase = db,
): Promise<SyncSnapshot> {
  return database.transaction(
    'r',
    database.documents,
    database.kv,
    database.trash,
    () => readSnapshotInTx(database),
  )
}

export async function readSnapshotInTx(
  database: AnimaDatabase,
): Promise<SyncSnapshot> {
  const files: Record<string, string> = {}
  const fileUpdatedAt: Record<string, number> = {}
  for (const name of DOCUMENT_FILE_NAMES) {
    const row = await database.documents.get(name)
    if (row?.content == null) continue
    files[name] = row.content
    fileUpdatedAt[name] =
      typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt)
        ? row.updatedAt
        : 0
  }

  const settings: Record<string, string> = {}
  for (const key of ALLOWED_SETTINGS) {
    const row = await database.kv.get(key)
    if (row?.value != null) settings[key] = row.value
  }

  const stampRow = await database.kv.get(SETTINGS_UPDATED_AT_KEY)
  let settingsUpdatedAt = Number(stampRow?.value ?? 0)
  if (!Number.isFinite(settingsUpdatedAt) || settingsUpdatedAt < 0) {
    settingsUpdatedAt = 0
  }
  if (Object.keys(settings).length > 0 && settingsUpdatedAt === 0) {
    settingsUpdatedAt = Date.now()
  }

  const trash = await database.trash.toArray()

  return { files, fileUpdatedAt, settings, settingsUpdatedAt, trash }
}

/**
 * Make local documents + settings match `target`. Blobs and API key are untouched.
 * Caller must open a rw transaction covering documents + kv.
 */
export async function applySnapshotInTx(
  database: AnimaDatabase,
  current: SyncSnapshot,
  target: SyncSnapshot,
): Promise<void> {
  const names = new Set([
    ...Object.keys(current.files),
    ...Object.keys(target.files),
    ...DOCUMENT_FILE_NAMES,
  ])
  for (const name of names) {
    if (!isAllowedDocumentName(name)) continue
    const next = target.files[name]
    const prev = current.files[name]
    const nextAt = target.fileUpdatedAt[name] ?? 0
    const prevAt = current.fileUpdatedAt[name] ?? 0
    if (next == null) {
      if (prev != null) await database.documents.delete(name)
      continue
    }
    if (prev === next && prevAt === nextAt) continue
    await database.documents.put({
      name,
      content: next,
      updatedAt: nextAt || Date.now(),
    })
  }

  const settingKeys = new Set([
    ...Object.keys(current.settings),
    ...Object.keys(target.settings),
  ])
  for (const key of settingKeys) {
    if (!isAllowedSettingKey(key)) continue
    const next = target.settings[key]
    const prev = current.settings[key]
    if (next == null) {
      if (prev != null) await database.kv.delete(key)
      continue
    }
    if (prev === next) continue
    await database.kv.put({ key, value: next })
  }

  await database.kv.put({
    key: SETTINGS_UPDATED_AT_KEY,
    value: String(target.settingsUpdatedAt || 0),
  })
}

/** Read → compute → write in ONE transaction, flagged as a sync write. */
export function transformLocal(
  database: AnimaDatabase,
  compute: (local: SyncSnapshot) => SyncSnapshot | null,
): Promise<{ before: SyncSnapshot; after: SyncSnapshot }> {
  return database.transaction(
    'rw',
    database.documents,
    database.kv,
    async (tx) => {
      markSyncTransaction(tx)
      const before = await readSnapshotInTx(database)
      const target = compute(before)
      if (target) await applySnapshotInTx(database, before, target)
      return { before, after: target ?? before }
    },
  )
}

/** Wire format stored in R2 (plain, before optional encryption envelope). */
export type SyncPayload = {
  format: typeof SYNC_FORMAT_ID
  exportedAt: string
  files: Record<string, string>
  fileUpdatedAt: Record<string, number>
  settings: Record<string, string>
  settingsUpdatedAt: number
  trash: TrashItem[]
}

export function snapshotToPayload(s: SyncSnapshot): SyncPayload {
  return {
    format: SYNC_FORMAT_ID,
    exportedAt: new Date().toISOString(),
    files: { ...s.files },
    fileUpdatedAt: { ...s.fileUpdatedAt },
    settings: { ...s.settings },
    settingsUpdatedAt: s.settingsUpdatedAt,
    trash: s.trash,
  }
}

export function utf8Ok(text: string): boolean {
  return utf8ByteLength(text) <= MAX_JSON_FILE_BYTES
}

/** JSON.stringify with sorted keys so equal records compare equal. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : 1,
        ),
      )
    }
    return v
  })
}
