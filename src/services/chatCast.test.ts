import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyCharacter } from '../models/character'
import { GROUPS_KEY, type ChatSession } from '../models/chat'

vi.mock('../db/animaDb', () => {
  const store = new Map<string, { name: string; content: string; updatedAt: number }>()
  return {
    db: {
      documents: {
        get: async (name: string) => store.get(name) ?? undefined,
        put: async (row: { name: string; content: string; updatedAt: number }) => {
          store.set(row.name, row)
        },
        clear: async () => store.clear(),
        _store: store,
      },
    },
  }
})

import { chatService } from './chatService'
import { db } from '../db/animaDb'

function baseSession(
  overrides: Partial<ChatSession> & Pick<ChatSession, 'id' | 'characterId'>,
): ChatSession {
  return {
    title: 'Test',
    updatedAt: new Date().toISOString(),
    messages: [],
    ...overrides,
  }
}

describe('ChatService.updateSessionCast', () => {
  beforeEach(async () => {
    // @ts-expect-error test helper
    await db.documents.clear()
  })

  it('moves solo chat into groups bucket when a second member is added', async () => {
    const a = emptyCharacter({ id: 'a', name: 'Alice' })
    const b = emptyCharacter({ id: 'b', name: 'Bob' })
    const solo = await chatService.saveChat(
      baseSession({ id: 'c1', characterId: 'a', title: 'Alice · 01/01 00:00' }),
    )

    const next = await chatService.updateSessionCast(solo, [a, b], {
      autoReply: true,
      authorsNote: 'Keep it short.',
      title: 'Harbor crew',
    })

    expect(next.characterId).toBe(GROUPS_KEY)
    expect(next.participantIds).toEqual(['a', 'b'])
    expect(next.autoReply).toBe(true)
    expect(next.authorsNote).toBe('Keep it short.')
    expect(next.title).toBe('Harbor crew')
    expect(next.castJoinedAt?.b).toBe(0)

    expect(await chatService.getChat('a', 'c1')).toBeNull()
    expect(await chatService.getChat(GROUPS_KEY, 'c1')).not.toBeNull()
  })

  it('moves group chat back to solo bucket when only one member remains', async () => {
    const a = emptyCharacter({ id: 'a', name: 'Alice' })
    const b = emptyCharacter({ id: 'b', name: 'Bob' })
    const group = await chatService.saveChat(
      baseSession({
        id: 'c2',
        characterId: GROUPS_KEY,
        title: 'Group chat (2)',
        participantIds: ['a', 'b'],
        nextSpeakerIndex: 1,
      }),
    )

    const next = await chatService.updateSessionCast(group, [a])
    expect(next.characterId).toBe('a')
    expect(next.participantIds).toEqual([])
    expect(next.nextSpeakerIndex).toBe(0)
    expect(await chatService.getChat(GROUPS_KEY, 'c2')).toBeNull()
    expect(await chatService.getChat('a', 'c2')).not.toBeNull()
  })

  it('preserves speaker index when reordering the same cast', async () => {
    const a = emptyCharacter({ id: 'a', name: 'Alice' })
    const b = emptyCharacter({ id: 'b', name: 'Bob' })
    const c = emptyCharacter({ id: 'c', name: 'Cara' })
    const group = await chatService.saveChat(
      baseSession({
        id: 'c3',
        characterId: GROUPS_KEY,
        title: 'Group chat (3)',
        participantIds: ['a', 'b', 'c'],
        nextSpeakerIndex: 1,
      }),
    )

    const next = await chatService.updateSessionCast(group, [c, b, a])
    expect(next.participantIds).toEqual(['c', 'b', 'a'])
    // b was index 1 before; after reorder b is index 1 still
    expect(next.nextSpeakerIndex).toBe(1)
  })
})
