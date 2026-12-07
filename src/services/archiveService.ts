import { db } from '../db/animaDb'
import {
  isTrashKind,
  type TrashItem,
  type TrashKind,
} from '../db/schema'
import { characterFromJson, characterToJson } from '../models/character'
import {
  chatMessageFromJson,
  chatMessageToJson,
  chatSessionFromJson,
  chatSessionToJson,
  messageDisplayText,
  newMessageId,
  newSessionId,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'
import {
  personaFromJson,
  personaToJson,
  PLAIN_USER_PERSONA,
} from '../models/persona'
import { workshopFromJson, workshopToJson } from '../models/workshop'
import { characterService } from './characterService'
import { chatService, ChatService } from './chatService'
import { personaService } from './personaService'
import {
  worldInfoService,
  type GlobalLorebook,
} from './worldInfoService'
import { workshopService } from './workshopService'
import { lorebookParseImport, lorebookToJson } from '../models/lorebook'

export type ArchiveStats = {
  total: number
  byKind: Record<TrashKind, number>
}

export type ArchiveRestoreResult = {
  kind: TrashKind
  restoredId: string
  renamed: boolean
}

function newTrashId(): string {
  return `trash_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function previewText(text: string, max = 120): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= max) return oneLine
  return `${oneLine.slice(0, max - 1)}…`
}

function restoredName(name: string): string {
  const base = name.trim() || 'Untitled'
  if (/\(restored\)\s*$/i.test(base)) return base
  return `${base} (restored)`
}

async function putTrash(item: Omit<TrashItem, 'id' | 'deletedAt'> & {
  id?: string
  deletedAt?: number
}): Promise<TrashItem> {
  const row: TrashItem = {
    id: item.id ?? newTrashId(),
    kind: item.kind,
    deletedAt: item.deletedAt ?? Date.now(),
    title: item.title,
    preview: item.preview,
    payload: item.payload,
  }
  await db.trash.put(row)
  return row
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    /* fall through */
  }
  throw new Error('Archive item is corrupted and cannot be restored.')
}

function globalLorebookToJson(book: GlobalLorebook): Record<string, unknown> {
  return {
    id: book.id,
    enabled: book.enabled,
    book: lorebookToJson(book.book),
  }
}

function globalLorebookFromJson(json: Record<string, unknown>): GlobalLorebook {
  const id = String(json.id ?? '').trim()
  if (!id) throw new Error('Archived lorebook is missing an id.')
  const rawBook =
    json.book && typeof json.book === 'object'
      ? (json.book as Record<string, unknown>)
      : json
  return {
    id,
    enabled: json.enabled !== false,
    book: lorebookParseImport(rawBook),
  }
}

export class ArchiveService {
  async list(kind?: TrashKind): Promise<TrashItem[]> {
    const rows = kind
      ? await db.trash.where('kind').equals(kind).toArray()
      : await db.trash.toArray()
    rows.sort((a, b) => b.deletedAt - a.deletedAt)
    return rows
  }

  async get(id: string): Promise<TrashItem | null> {
    return (await db.trash.get(id)) ?? null
  }

  async stats(): Promise<ArchiveStats> {
    const byKind: Record<TrashKind, number> = {
      chat: 0,
      message: 0,
      character: 0,
      persona: 0,
      lorebook: 0,
      workshop: 0,
    }
    const all = await db.trash.toArray()
    for (const row of all) {
      if (isTrashKind(row.kind)) byKind[row.kind] += 1
    }
    return {
      total: all.length,
      byKind,
    }
  }

  async purge(id: string): Promise<void> {
    await db.trash.delete(id)
  }

  async empty(kind?: TrashKind): Promise<number> {
    if (!kind) {
      const count = await db.trash.count()
      await db.trash.clear()
      return count
    }
    const rows = await db.trash.where('kind').equals(kind).primaryKeys()
    await db.trash.bulkDelete(rows)
    return rows.length
  }

  // ---------------------------------------------------------------------------
  // Archive (soft-delete)
  // ---------------------------------------------------------------------------

  async archiveChat(characterId: string, chatId: string): Promise<TrashItem | null> {
    const session = await chatService.getChat(characterId, chatId)
    if (!session) return null
    const title = ChatService.displayTitle(session)
    const last = session.messages[session.messages.length - 1]
    const row = await putTrash({
      kind: 'chat',
      title: title || 'Chat',
      preview: last
        ? previewText(messageDisplayText(last))
        : `${session.messages.length} messages`,
      payload: JSON.stringify({
        characterId: session.characterId,
        session: chatSessionToJson(session),
      }),
    })
    await chatService.deleteChat(characterId, chatId)
    return row
  }

  async archiveMessage(
    session: ChatSession,
    message: ChatMessage,
    indexHint: number,
  ): Promise<TrashItem> {
    return putTrash({
      kind: 'message',
      title: message.role === 'user' ? 'Your message' : message.speakerName || 'Message',
      preview: previewText(messageDisplayText(message)),
      payload: JSON.stringify({
        chatId: session.id,
        characterId: session.characterId,
        indexHint,
        message: chatMessageToJson(message),
      }),
    })
  }

  /** Archive each message that will be removed by a rewind (keep through index). */
  async archiveMessagesFromRewind(
    session: ChatSession,
    keepThroughIndex: number,
  ): Promise<TrashItem[]> {
    const removed = session.messages.slice(keepThroughIndex + 1)
    const out: TrashItem[] = []
    for (let i = 0; i < removed.length; i++) {
      const msg = removed[i]!
      const indexHint = keepThroughIndex + 1 + i
      out.push(await this.archiveMessage(session, msg, indexHint))
    }
    return out
  }

  async archiveCharacter(id: string): Promise<TrashItem | null> {
    const character = await characterService.getById(id)
    if (!character) return null
    const row = await putTrash({
      kind: 'character',
      title: character.name.trim() || 'Character',
      preview: previewText(character.description ?? ''),
      payload: JSON.stringify({ character: characterToJson(character) }),
    })
    await characterService.delete(id)
    return row
  }

  async archivePersona(id: string): Promise<TrashItem | null> {
    if (id === PLAIN_USER_PERSONA.id) return null
    const persona = await personaService.getById(id)
    if (!persona || persona.id === PLAIN_USER_PERSONA.id) return null
    const row = await putTrash({
      kind: 'persona',
      title: persona.name.trim() || 'Persona',
      preview: previewText(persona.description ?? ''),
      payload: JSON.stringify({ persona: personaToJson(persona) }),
    })
    await personaService.delete(id)
    return row
  }

  async archiveLorebook(id: string): Promise<TrashItem | null> {
    const books = await worldInfoService.loadBooks()
    const book = books.find((b) => b.id === id)
    if (!book) return null
    const row = await putTrash({
      kind: 'lorebook',
      title: book.book.name.trim() || 'Lorebook',
      preview: `${book.book.entries.length} entries`,
      payload: JSON.stringify({ lorebook: globalLorebookToJson(book) }),
    })
    await worldInfoService.delete(id)
    return row
  }

  async archiveWorkshop(id: string): Promise<TrashItem | null> {
    const workshop = await workshopService.getById(id)
    if (!workshop) return null
    const row = await putTrash({
      kind: 'workshop',
      title: workshop.title.trim() || 'Workshop',
      preview: `${workshop.messages.length} messages`,
      payload: JSON.stringify({ workshop: workshopToJson(workshop) }),
    })
    await workshopService.delete(id)
    return row
  }

  // ---------------------------------------------------------------------------
  // Restore
  // ---------------------------------------------------------------------------

  async restore(id: string): Promise<ArchiveRestoreResult> {
    const item = await db.trash.get(id)
    if (!item) throw new Error('That archive item is gone.')
    const payload = parsePayload(item.payload)

    let result: ArchiveRestoreResult
    switch (item.kind) {
      case 'chat':
        result = await this.restoreChat(payload)
        break
      case 'message':
        result = await this.restoreMessage(payload)
        break
      case 'character':
        result = await this.restoreCharacter(payload)
        break
      case 'persona':
        result = await this.restorePersona(payload)
        break
      case 'lorebook':
        result = await this.restoreLorebook(payload)
        break
      case 'workshop':
        result = await this.restoreWorkshop(payload)
        break
      default:
        throw new Error(`Unknown archive kind: ${String(item.kind)}`)
    }

    await db.trash.delete(id)
    return result
  }

  private async restoreChat(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const rawSession =
      payload.session && typeof payload.session === 'object'
        ? (payload.session as Record<string, unknown>)
        : payload
    let session = chatSessionFromJson(rawSession)
    const bucket =
      String(payload.characterId ?? session.characterId ?? '').trim() ||
      session.characterId
    session = { ...session, characterId: bucket }

    const existing = await chatService.findChatById(session.id)
    let renamed = false
    if (existing) {
      session = { ...session, id: newSessionId() }
      renamed = true
    }
    await chatService.saveChat(session)
    return { kind: 'chat', restoredId: session.id, renamed }
  }

  private async restoreMessage(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const chatId = String(payload.chatId ?? '').trim()
    const characterId = String(payload.characterId ?? '').trim()
    if (!chatId) throw new Error('Archived message is missing its chat id.')

    let session =
      (characterId
        ? await chatService.getChat(characterId, chatId)
        : null) ?? (await chatService.findChatById(chatId))

    if (!session) {
      const trashedChat = await this.findTrashedChat(chatId)
      if (trashedChat) {
        throw new Error(
          'Restore the parent chat from Archive first, then restore this message.',
        )
      }
      throw new Error(
        'The parent chat no longer exists, so this message cannot be restored.',
      )
    }

    const rawMsg =
      payload.message && typeof payload.message === 'object'
        ? (payload.message as Record<string, unknown>)
        : payload
    let message = chatMessageFromJson(rawMsg)
    let renamed = false
    if (session.messages.some((m) => m.id === message.id)) {
      message = { ...message, id: newMessageId() }
      renamed = true
    }

    const indexHint = Number(payload.indexHint)
    const insertAt = Number.isFinite(indexHint)
      ? Math.min(Math.max(0, Math.floor(indexHint)), session.messages.length)
      : session.messages.length
    const messages = [...session.messages]
    messages.splice(insertAt, 0, message)
    await chatService.saveChat({ ...session, messages })
    return { kind: 'message', restoredId: message.id, renamed }
  }

  private async findTrashedChat(chatId: string): Promise<TrashItem | null> {
    const chats = await db.trash.where('kind').equals('chat').toArray()
    for (const row of chats) {
      try {
        const payload = parsePayload(row.payload)
        const rawSession =
          payload.session && typeof payload.session === 'object'
            ? (payload.session as Record<string, unknown>)
            : payload
        if (String(rawSession.id ?? '') === chatId) return row
      } catch {
        /* skip corrupt */
      }
    }
    return null
  }

  private async restoreCharacter(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const raw =
      payload.character && typeof payload.character === 'object'
        ? (payload.character as Record<string, unknown>)
        : payload
    let character = characterFromJson(raw)
    const clash = await characterService.getById(character.id)
    let renamed = false
    if (clash) {
      character = {
        ...character,
        id: characterService.newId(),
        name: restoredName(character.name),
      }
      renamed = true
    }
    await characterService.upsert(character)
    return { kind: 'character', restoredId: character.id, renamed }
  }

  private async restorePersona(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const raw =
      payload.persona && typeof payload.persona === 'object'
        ? (payload.persona as Record<string, unknown>)
        : payload
    let persona = personaFromJson(raw)
    if (persona.id === PLAIN_USER_PERSONA.id) {
      persona = {
        ...persona,
        id: `persona_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: restoredName(persona.name || 'Persona'),
      }
    }
    const clash = await personaService.getById(persona.id)
    let renamed = false
    if (clash && clash.id !== PLAIN_USER_PERSONA.id) {
      persona = {
        ...persona,
        id: `persona_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: restoredName(persona.name),
      }
      renamed = true
    }
    await personaService.upsert(persona)
    return { kind: 'persona', restoredId: persona.id, renamed }
  }

  private async restoreLorebook(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const raw =
      payload.lorebook && typeof payload.lorebook === 'object'
        ? (payload.lorebook as Record<string, unknown>)
        : payload
    let book = globalLorebookFromJson(raw)
    const existing = await worldInfoService.loadBooks()
    let renamed = false
    if (existing.some((b) => b.id === book.id)) {
      book = {
        ...book,
        id: `lore_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        book: {
          ...book.book,
          name: restoredName(book.book.name),
        },
      }
      renamed = true
    }
    await worldInfoService.upsert(book)
    return { kind: 'lorebook', restoredId: book.id, renamed }
  }

  private async restoreWorkshop(
    payload: Record<string, unknown>,
  ): Promise<ArchiveRestoreResult> {
    const raw =
      payload.workshop && typeof payload.workshop === 'object'
        ? (payload.workshop as Record<string, unknown>)
        : payload
    let workshop = workshopFromJson(raw)
    const clash = await workshopService.getById(workshop.id)
    let renamed = false
    if (clash) {
      workshop = {
        ...workshop,
        id: `workshop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: restoredName(workshop.title),
      }
      renamed = true
    }
    await workshopService.upsert(workshop)
    return { kind: 'workshop', restoredId: workshop.id, renamed }
  }

  // ---------------------------------------------------------------------------
  // Backup helpers (local .anima-backup only — never sync)
  // ---------------------------------------------------------------------------

  async exportForBackup(): Promise<TrashItem[]> {
    return this.list()
  }

  async replaceFromBackup(items: TrashItem[]): Promise<void> {
    await db.trash.clear()
    if (items.length === 0) return
    await db.trash.bulkPut(items)
  }
}

export const archiveService = new ArchiveService()

export function trashKindLabel(kind: TrashKind): string {
  switch (kind) {
    case 'chat':
      return 'Chats'
    case 'message':
      return 'Messages'
    case 'character':
      return 'Characters'
    case 'persona':
      return 'Personas'
    case 'lorebook':
      return 'Lorebooks'
    case 'workshop':
      return 'Workshops'
  }
}

export function formatDeletedAt(ms: number): string {
  try {
    return new Date(ms).toLocaleString()
  } catch {
    return ''
  }
}
