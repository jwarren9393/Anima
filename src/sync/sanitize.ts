import {
  ACTIVE_PERSONA_ID_KEY,
  BACKUP_PREFERENCE_KEYS,
  DOCUMENT_FILE_NAMES,
  LEGACY_IGNORED_PREFERENCE_KEYS,
  MAX_JSON_FILE_BYTES,
  isTrashKind,
  type TrashItem,
} from '../db/schema'
import { SyncError } from './errors'
import {
  emptySnapshot,
  isAllowedDocumentName,
  SYNC_FORMAT_ID,
  type SyncPayload,
  type SyncSnapshot,
} from './snapshot'

const ALLOWED_SETTINGS = new Set<string>([
  ...BACKUP_PREFERENCE_KEYS,
  ACTIVE_PERSONA_ID_KEY,
])

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/**
 * Rebuild a snapshot from untrusted cloud JSON.
 * Drops unknown files/keys, API key, sync secrets, and oversize content.
 */
export function sanitizePayload(raw: unknown): SyncSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new SyncError('bad-remote', 'The data in the cloud is not an Anima sync snapshot.')
  }
  const map = raw as Record<string, unknown>
  if (map.format !== SYNC_FORMAT_ID) {
    throw new SyncError(
      'bad-remote',
      map.format == null
        ? 'The data in the cloud is not an Anima sync snapshot.'
        : `The cloud data uses an unknown format (“${String(map.format)}”).`,
    )
  }

  const out = emptySnapshot()

  const filesRaw = map.files
  if (filesRaw != null && typeof filesRaw === 'object') {
    for (const [name, value] of Object.entries(
      filesRaw as Record<string, unknown>,
    )) {
      if (!isAllowedDocumentName(name)) continue
      if (!(DOCUMENT_FILE_NAMES as readonly string[]).includes(name)) continue
      const text = value == null ? '' : String(value)
      if (utf8ByteLength(text) > MAX_JSON_FILE_BYTES) {
        throw new SyncError(
          'bad-remote',
          `Cloud file “${name}” is too large.`,
        )
      }
      if (text.trim() && name.toLowerCase().endsWith('.json')) {
        try {
          JSON.parse(text)
        } catch {
          throw new SyncError(
            'bad-remote',
            `Cloud file “${name}” is not valid JSON.`,
          )
        }
      }
      out.files[name] = text
    }
  }

  const stampsRaw = map.fileUpdatedAt
  if (stampsRaw != null && typeof stampsRaw === 'object') {
    for (const [name, value] of Object.entries(
      stampsRaw as Record<string, unknown>,
    )) {
      if (!isAllowedDocumentName(name)) continue
      if (!(name in out.files)) continue
      const n = typeof value === 'number' ? value : Number(value)
      out.fileUpdatedAt[name] =
        Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
    }
  }
  for (const name of Object.keys(out.files)) {
    if (out.fileUpdatedAt[name] == null) out.fileUpdatedAt[name] = 0
  }

  const settingsRaw = map.settings
  if (settingsRaw != null && typeof settingsRaw === 'object') {
    for (const [key, value] of Object.entries(
      settingsRaw as Record<string, unknown>,
    )) {
      if (key === 'nanogpt_api_key') continue
      if (key === 'cloud_sync_config') continue
      if (LEGACY_IGNORED_PREFERENCE_KEYS.has(key)) continue
      if (!ALLOWED_SETTINGS.has(key)) continue
      out.settings[key] = value == null ? '' : String(value)
    }
  }

  const stamp = map.settingsUpdatedAt
  const n =
    typeof stamp === 'number'
      ? stamp
      : typeof stamp === 'string'
        ? Number(stamp)
        : 0
  out.settingsUpdatedAt =
    Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0

  out.trash = sanitizeTrash(map.trash)

  return out
}

function sanitizeTrash(raw: unknown): TrashItem[] {
  if (raw == null) return []
  if (!Array.isArray(raw)) return []
  const out: TrashItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const id = String(row.id ?? '').trim()
    const kind = row.kind
    const payload = row.payload == null ? '' : String(row.payload)
    const title = String(row.title ?? '').trim() || 'Archived item'
    const deletedAt = Number(row.deletedAt)
    if (!id || !isTrashKind(kind) || !payload) continue
    if (!Number.isFinite(deletedAt) || deletedAt < 0) continue
    if (utf8ByteLength(payload) > MAX_JSON_FILE_BYTES) continue
    const preview =
      row.preview == null || String(row.preview).trim() === ''
        ? undefined
        : String(row.preview)
    out.push({ id, kind, deletedAt, title, preview, payload })
  }
  return out
}

export function assertSyncPayload(raw: unknown): SyncPayload {
  const snapshot = sanitizePayload(raw)
  return {
    format: SYNC_FORMAT_ID,
    exportedAt:
      raw &&
      typeof raw === 'object' &&
      typeof (raw as { exportedAt?: unknown }).exportedAt === 'string'
        ? (raw as { exportedAt: string }).exportedAt
        : new Date().toISOString(),
    files: snapshot.files,
    fileUpdatedAt: snapshot.fileUpdatedAt,
    settings: snapshot.settings,
    settingsUpdatedAt: snapshot.settingsUpdatedAt,
    trash: snapshot.trash,
  }
}
