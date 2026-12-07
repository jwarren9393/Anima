import { db } from '../db/animaDb'
import {
  ACTIVE_PERSONA_ID_KEY,
  BACKUP_FORMAT_ID,
  BACKUP_PREFERENCE_KEYS,
  DOCUMENT_FILE_NAMES,
  LEGACY_IGNORED_PREFERENCE_KEYS,
  MAX_AVATAR_BYTES,
  MAX_AVATAR_COUNT,
  MAX_JSON_FILE_BYTES,
  blobRowId,
  isSafeImageFileName,
  isTrashKind,
  mimeFromFileName,
  type BlobKind,
  type DocumentFileName,
  type TrashItem,
} from '../db/schema'
import { archiveService } from './archiveService'
import { settingsService } from './settingsService'

export type AppBackupSummary = {
  createdAt: string
  fileCount: number
  avatarCount: number
  chatBackgroundCount: number
  settingsCount: number
  trashCount: number
}

export type AppBackupPayload = {
  files: Record<string, string>
  avatars: Record<string, Uint8Array>
  chatBackgrounds: Record<string, Uint8Array>
  settings: Record<string, string>
  trash: TrashItem[]
  summary: AppBackupSummary
}

export class AppBackupException extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AppBackupException'
  }
}

const ALLOWED_PREF = new Set<string>([
  ...BACKUP_PREFERENCE_KEYS,
  ACTIVE_PERSONA_ID_KEY,
])

function bytesFromBase64(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export class AppBackupService {
  async createBackup(): Promise<{ json: string; summary: AppBackupSummary }> {
    const files: Record<string, string> = {}
    for (const name of DOCUMENT_FILE_NAMES) {
      const row = await db.documents.get(name)
      if (row?.content != null) files[name] = row.content
    }

    const avatars: Record<string, string> = {}
    const chatBackgrounds: Record<string, string> = {}
    const blobRows = await db.blobs.toArray()
    for (const row of blobRows) {
      if (!isSafeImageFileName(row.fileName)) continue
      const buf = new Uint8Array(await row.blob.arrayBuffer())
      if (buf.byteLength > MAX_AVATAR_BYTES) {
        throw new AppBackupException(
          `${row.kind === 'avatar' ? 'Avatar' : 'Chat background'} “${row.fileName}” is too large to include in a backup.`,
        )
      }
      const encoded = base64FromBytes(buf)
      if (row.kind === 'avatar') avatars[row.fileName] = encoded
      else chatBackgrounds[row.fileName] = encoded
    }

    const preferences = await settingsService.exportForBackup()
    const activeId = await settingsService.getActivePersonaId()
    if (activeId) preferences[ACTIVE_PERSONA_ID_KEY] = activeId

    const trash = await archiveService.exportForBackup()

    const createdAt = new Date().toISOString()
    const payload = {
      format: BACKUP_FORMAT_ID,
      createdAt,
      files,
      avatars,
      ...(Object.keys(chatBackgrounds).length > 0
        ? { chatBackgrounds }
        : {}),
      settings: preferences,
      ...(trash.length > 0 ? { trash } : {}),
    }

    const json = `${JSON.stringify(payload, null, 2)}\n`
    return {
      json,
      summary: {
        createdAt,
        fileCount: Object.keys(files).length,
        avatarCount: Object.keys(avatars).length,
        chatBackgroundCount: Object.keys(chatBackgrounds).length,
        settingsCount: Object.keys(preferences).length,
        trashCount: trash.length,
      },
    }
  }

  async inspectBackup(bytes: Uint8Array): Promise<AppBackupPayload> {
    return this.decode(bytes)
  }

  /** Replace library documents/blobs/settings/trash. Does not touch the API key. */
  async restoreBackup(bytes: Uint8Array): Promise<AppBackupSummary> {
    const payload = this.decode(bytes)

    await db.transaction(
      'rw',
      db.documents,
      db.blobs,
      db.kv,
      db.trash,
      async () => {
        for (const name of DOCUMENT_FILE_NAMES) {
          const content = payload.files[name]
          if (content != null) {
            await db.documents.put({
              name,
              content,
              updatedAt: Date.now(),
            })
          } else {
            await db.documents.delete(name)
          }
        }

        const existing = await db.blobs.toArray()
        for (const row of existing) {
          if (row.kind === 'avatar' || row.kind === 'chatBackground') {
            await db.blobs.delete(row.id)
          }
        }

        await this.putBlobs('avatar', payload.avatars)
        await this.putBlobs('chatBackground', payload.chatBackgrounds)

        const settingsOnly = { ...payload.settings }
        const active = settingsOnly[ACTIVE_PERSONA_ID_KEY]
        delete settingsOnly[ACTIVE_PERSONA_ID_KEY]
        await settingsService.importFromBackup(settingsOnly)
        await settingsService.setActivePersonaId(active?.trim() || null)

        await archiveService.replaceFromBackup(payload.trash)
      },
    )

    return payload.summary
  }

  private async putBlobs(
    kind: BlobKind,
    map: Record<string, Uint8Array>,
  ): Promise<void> {
    for (const [fileName, bytes] of Object.entries(map)) {
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const blob = new Blob([copy], {
        type: mimeFromFileName(fileName),
      })
      await db.blobs.put({
        id: blobRowId(kind, fileName),
        kind,
        fileName,
        mimeType: mimeFromFileName(fileName),
        blob,
        updatedAt: Date.now(),
      })
    }
  }

  private decode(bytes: Uint8Array): AppBackupPayload {
    if (bytes.byteLength === 0) {
      throw new AppBackupException('That backup file is empty.')
    }

    let decoded: unknown
    try {
      decoded = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      throw new AppBackupException(
        'That file is not a valid Anima backup (bad JSON).',
      )
    }
    if (!decoded || typeof decoded !== 'object') {
      throw new AppBackupException('That file is not a valid Anima backup.')
    }
    const map = decoded as Record<string, unknown>
    const format = map.format != null ? String(map.format) : null
    if (format !== BACKUP_FORMAT_ID) {
      throw new AppBackupException(
        format == null
          ? 'That file is not an Anima backup.'
          : `This backup format (“${format}”) is not supported.`,
      )
    }

    const filesRaw = map.files
    if (!filesRaw || typeof filesRaw !== 'object') {
      throw new AppBackupException('Backup is missing its file list.')
    }
    const files: Record<string, string> = {}
    for (const [name, value] of Object.entries(
      filesRaw as Record<string, unknown>,
    )) {
      if (!(DOCUMENT_FILE_NAMES as readonly string[]).includes(name)) {
        throw new AppBackupException(`Backup has an unexpected file: ${name}`)
      }
      const text = value == null ? '' : String(value)
      if (utf8ByteLength(text) > MAX_JSON_FILE_BYTES) {
        throw new AppBackupException(`Backup file “${name}” is too large.`)
      }
      if (text.trim() && name.toLowerCase().endsWith('.json')) {
        try {
          JSON.parse(text)
        } catch {
          throw new AppBackupException(
            `Backup file “${name}” is not valid JSON.`,
          )
        }
      }
      files[name] = text
    }

    const avatars = this.decodeImageMap(map.avatars, 'avatar')
    const chatBackgrounds = this.decodeImageMap(
      map.chatBackgrounds,
      'chat background',
    )

    const settingsRaw = map.settings
    if (settingsRaw != null && typeof settingsRaw !== 'object') {
      throw new AppBackupException('Backup settings list is invalid.')
    }
    const settings: Record<string, string> = {}
    if (settingsRaw && typeof settingsRaw === 'object') {
      for (const [key, value] of Object.entries(
        settingsRaw as Record<string, unknown>,
      )) {
        if (key === 'nanogpt_api_key') continue
        if (LEGACY_IGNORED_PREFERENCE_KEYS.has(key)) continue
        if (!ALLOWED_PREF.has(key)) {
          throw new AppBackupException(
            `Backup has an unexpected setting: ${key}`,
          )
        }
        settings[key] = value == null ? '' : String(value)
      }
    }

    let createdAt: string
    try {
      createdAt = new Date(String(map.createdAt ?? '')).toISOString()
    } catch {
      createdAt = new Date().toISOString()
    }

    const trash = this.decodeTrash(map.trash)

    return {
      files,
      avatars,
      chatBackgrounds,
      settings,
      trash,
      summary: {
        createdAt,
        fileCount: Object.keys(files).length,
        avatarCount: Object.keys(avatars).length,
        chatBackgroundCount: Object.keys(chatBackgrounds).length,
        settingsCount: Object.keys(settings).length,
        trashCount: trash.length,
      },
    }
  }

  private decodeTrash(raw: unknown): TrashItem[] {
    if (raw == null) return []
    if (!Array.isArray(raw)) {
      throw new AppBackupException('Backup Archive list is invalid.')
    }
    const out: TrashItem[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') {
        throw new AppBackupException('Backup Archive entry is invalid.')
      }
      const row = item as Record<string, unknown>
      const id = String(row.id ?? '').trim()
      const kind = row.kind
      const payload = row.payload == null ? '' : String(row.payload)
      const title = String(row.title ?? '').trim() || 'Archived item'
      const deletedAt = Number(row.deletedAt)
      if (!id || !isTrashKind(kind) || !payload) {
        throw new AppBackupException('Backup Archive entry is incomplete.')
      }
      if (!Number.isFinite(deletedAt) || deletedAt < 0) {
        throw new AppBackupException('Backup Archive entry has a bad date.')
      }
      if (utf8ByteLength(payload) > MAX_JSON_FILE_BYTES) {
        throw new AppBackupException(
          `Backup Archive item “${title}” is too large.`,
        )
      }
      const preview =
        row.preview == null || String(row.preview).trim() === ''
          ? undefined
          : String(row.preview)
      out.push({ id, kind, deletedAt, title, preview, payload })
    }
    return out
  }

  private decodeImageMap(
    raw: unknown,
    label: string,
  ): Record<string, Uint8Array> {
    if (raw == null) return {}
    if (typeof raw !== 'object') {
      throw new AppBackupException(`Backup ${label} list is invalid.`)
    }
    const entries = Object.entries(raw as Record<string, unknown>)
    if (entries.length > MAX_AVATAR_COUNT) {
      throw new AppBackupException(`Backup has too many ${label}s.`)
    }
    const out: Record<string, Uint8Array> = {}
    for (const [name, value] of entries) {
      if (!isSafeImageFileName(name)) {
        throw new AppBackupException(
          `Backup has an unsafe ${label} name: ${name}`,
        )
      }
      try {
        const bytes = bytesFromBase64(value == null ? '' : String(value))
        if (bytes.byteLength > MAX_AVATAR_BYTES) {
          throw new AppBackupException(
            `${label[0]?.toUpperCase()}${label.slice(1)} “${name}” is too large.`,
          )
        }
        out[name] = bytes
      } catch (e) {
        if (e instanceof AppBackupException) throw e
        throw new AppBackupException(
          `${label[0]?.toUpperCase()}${label.slice(1)} “${name}” could not be decoded.`,
        )
      }
    }
    return out
  }
}

export const backupService = new AppBackupService()

/** Convenience: after restore, document JSON is in IndexedDB for later phases. */
export async function getDocumentJson(
  name: DocumentFileName,
): Promise<string | null> {
  const row = await db.documents.get(name)
  return row?.content ?? null
}
