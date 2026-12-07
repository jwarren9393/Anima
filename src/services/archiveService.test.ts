import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/animaDb'
import { emptyCharacter } from '../models/character'
import {
  newMessageId,
  newSessionId,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'
import { archiveService } from './archiveService'
import { characterService } from './characterService'
import { chatService } from './chatService'

async function resetDb(): Promise<void> {
  await Promise.all([
    db.trash.clear(),
    db.documents.clear(),
    db.kv.clear(),
    db.blobs.clear(),
  ])
}

function sampleSession(
  overrides: Partial<ChatSession> = {},
): ChatSession {
  const messages: ChatMessage[] = [
    {
      id: newMessageId(),
      role: 'assistant',
      text: 'Hello there.',
    },
    {
      id: newMessageId(),
      role: 'user',
      text: 'Hi back.',
    },
  ]
  return {
    id: newSessionId(),
    characterId: 'char_archive_test',
    title: 'Archive test chat',
    updatedAt: new Date().toISOString(),
    messages,
    ...overrides,
  }
}

describe('archiveService', () => {
  beforeEach(async () => {
    await resetDb()
  })

  it('archives a character, restores it, then purges', async () => {
    const card = emptyCharacter({
      id: 'char_archive_test',
      name: 'Mira',
      description: 'A scout',
    })
    await characterService.upsert(card)

    const trash = await archiveService.archiveCharacter(card.id)
    expect(trash?.kind).toBe('character')
    expect(await characterService.getById(card.id)).toBeNull()

    const listed = await archiveService.list('character')
    expect(listed).toHaveLength(1)

    const restored = await archiveService.restore(listed[0]!.id)
    expect(restored.restoredId).toBe(card.id)
    expect(restored.renamed).toBe(false)
    expect((await characterService.getById(card.id))?.name).toBe('Mira')
    expect(await archiveService.list()).toHaveLength(0)

    await archiveService.archiveCharacter(card.id)
    const again = await archiveService.list('character')
    await archiveService.purge(again[0]!.id)
    expect(await archiveService.list()).toHaveLength(0)
    expect(await characterService.getById(card.id)).toBeNull()
  })

  it('archives and restores a chat session', async () => {
    const session = sampleSession()
    await chatService.saveChat(session)

    await archiveService.archiveChat(session.characterId, session.id)
    expect(
      await chatService.getChat(session.characterId, session.id),
    ).toBeNull()

    const [item] = await archiveService.list('chat')
    expect(item?.title).toBe('Archive test chat')

    const result = await archiveService.restore(item!.id)
    expect(result.kind).toBe('chat')
    const live = await chatService.findChatById(result.restoredId)
    expect(live?.messages).toHaveLength(2)
  })

  it('refuses message restore when parent chat is missing', async () => {
    const session = sampleSession()
    const message = session.messages[1]!
    await archiveService.archiveMessage(session, message, 1)

    const [item] = await archiveService.list('message')
    await expect(archiveService.restore(item!.id)).rejects.toThrow(
      /parent chat no longer exists/i,
    )
  })

  it('restores a message into a live parent chat', async () => {
    const session = sampleSession()
    await chatService.saveChat(session)
    const message = session.messages[1]!
    await archiveService.archiveMessage(session, message, 1)
    await chatService.saveChat({
      ...session,
      messages: [session.messages[0]!],
    })

    const [item] = await archiveService.list('message')
    const result = await archiveService.restore(item!.id)
    expect(result.kind).toBe('message')
    const live = await chatService.findChatById(session.id)
    expect(live?.messages).toHaveLength(2)
    expect(live?.messages.some((m) => m.text === 'Hi back.')).toBe(true)
  })

  it('tells you to restore the parent chat when it is also archived', async () => {
    const session = sampleSession()
    await chatService.saveChat(session)
    const message = session.messages[0]!
    await archiveService.archiveMessage(session, message, 0)
    await archiveService.archiveChat(session.characterId, session.id)

    const messages = await archiveService.list('message')
    await expect(archiveService.restore(messages[0]!.id)).rejects.toThrow(
      /restore the parent chat/i,
    )
  })

  it('empty clears by kind', async () => {
    const card = emptyCharacter({ id: 'char_x', name: 'X' })
    await characterService.upsert(card)
    await archiveService.archiveCharacter(card.id)
    const session = sampleSession({ characterId: 'char_y' })
    await chatService.saveChat(session)
    await archiveService.archiveChat(session.characterId, session.id)

    expect((await archiveService.stats()).total).toBe(2)
    const removed = await archiveService.empty('character')
    expect(removed).toBe(1)
    expect((await archiveService.stats()).byKind.chat).toBe(1)
    expect((await archiveService.stats()).byKind.character).toBe(0)
  })
})
