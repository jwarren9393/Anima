import { describe, expect, it } from 'vitest'
import {
  chatSessionFromJson,
  chatSessionToJson,
  type ChatMessage,
  type ChatSession,
} from './models/chat'
import {
  chatMemoryStateFromJson,
  chatMemoryStateToJson,
  cloneChatMemoryState,
  emptyChatMemoryState,
  MEMORY_BACKUP_PREFERENCE_KEYS,
  npcEntityId,
  upsertEntityLabel,
  USER_ENTITY_ID,
  type ChatMemoryState,
} from './models/memoryV2'
import { BACKUP_FORMAT_ID, BACKUP_PREFERENCE_KEYS } from './db/schema'
import {
  branchMemoryV2,
  foldDisplayText,
  indexOfMessageId,
  isMessageIdInCoveredRange,
  markDirtyIfCovered,
  repairCoveredCursor,
  unfoldedMessagesAfterCursor,
} from './services/memoryCursor'
import {
  memoryMigrationService,
  migrateLegacyMemoryHeuristic,
} from './services/memoryMigrationService'
import { AppBackupService } from './services/backupService'
import { emptySnapshot, type SyncSnapshot } from './sync/snapshot'

function msg(
  id: string,
  text: string,
  extras: Partial<ChatMessage> = {},
): ChatMessage {
  return { id, role: 'assistant', text, ...extras }
}

function sampleMemory(overrides: Partial<ChatMemoryState> = {}): ChatMemoryState {
  return emptyChatMemoryState({
    coveredThroughMessageId: 'msg_2',
    foldCount: 1,
    entityLabels: {
      [USER_ENTITY_ID]: 'Jay',
      char_mira: 'Mira',
      'npc:edric': 'Edric',
    },
    canon: [
      {
        id: 'fact_1',
        type: 'secret',
        text: 'Secret: Mira stole the key',
        knownBy: ['char_mira', USER_ENTITY_ID],
        importance: 5,
        status: 'open',
        entities: ['char_mira'],
        sourceMessageIds: ['msg_1'],
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
        lastMentionedFold: 1,
        userBoosted: true,
      },
    ],
    episodes: [
      {
        id: 'ep_1',
        startMessageId: 'msg_1',
        endMessageId: 'msg_2',
        title: 'The key',
        synopsis: 'Mira takes the key at the inn.',
        entities: ['char_mira'],
        presentEntityIds: ['char_mira', USER_ENTITY_ID],
        visibility: 'public',
        createdAt: '2026-12-07T00:00:00.000Z',
      },
    ],
    now: {
      asOfMessageId: 'msg_2',
      location: 'Inn',
      timeLabel: 'Evening',
      presentEntityIds: ['char_mira', USER_ENTITY_ID],
      sceneSummary: 'At the inn counter.',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
    ...overrides,
  })
}

function sampleSession(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'chat_1',
    characterId: 'char_mira',
    title: 'Mira',
    updatedAt: '2026-12-07T00:00:00.000Z',
    messages: [
      msg('msg_1', 'Hello.'),
      msg('msg_2', 'Welcome.', {
        swipes: ['Welcome.', 'Come in quietly.'],
        swipeIndex: 1,
      }),
      msg('msg_3', 'What next?'),
    ],
    memorySummary: '',
    memoryCoveredCount: 0,
    memoryV2: sampleMemory(),
    ...overrides,
  }
}

describe('memoryV2 schema + entityLabels', () => {
  it('round-trips ChatMemoryState JSON', () => {
    const state = sampleMemory()
    const again = chatMemoryStateFromJson(chatMemoryStateToJson(state))
    expect(again?.entityLabels.char_mira).toBe('Mira')
    expect(again?.canon[0]?.knownBy).toEqual(['char_mira', USER_ENTITY_ID])
    expect(again?.episodes[0]?.visibility).toBe('public')
    expect(again?.now?.location).toBe('Inn')
  })

  it('upsertEntityLabel updates without dropping other ids', () => {
    const state = sampleMemory()
    const next = upsertEntityLabel(state, 'npc:edric', 'Sir Edric')
    expect(next.entityLabels['npc:edric']).toBe('Sir Edric')
    expect(next.entityLabels.char_mira).toBe('Mira')
  })

  it('npcEntityId normalizes slugs', () => {
    expect(npcEntityId('Sir Edric!')).toBe('npc:sir-edric')
  })

  it('persists memoryV2 on ChatSession without characterOverrides (B14)', () => {
    const session = sampleSession({
      characterOverrides: {
        'npc:temp': {
          id: 'npc:temp',
          name: 'Temp Guard',
          temporary: true,
        },
      },
    })
    // Simulate labels surviving without overrides serialization
    session.memoryV2 = upsertEntityLabel(
      session.memoryV2!,
      'npc:temp',
      'Temp Guard',
    )
    const json = chatSessionToJson(session)
    expect(json.characterOverrides).toBeUndefined()
    expect(json.memoryV2).toBeTruthy()
    const again = chatSessionFromJson(json)
    expect(again.characterOverrides).toBeUndefined()
    expect(again.memoryV2?.entityLabels['npc:temp']).toBe('Temp Guard')
    expect(again.memoryV2?.entityLabels.char_mira).toBe('Mira')
  })

  it('keeps legacy memorySummary / memoryCoveredCount alongside memoryV2', () => {
    const session = sampleSession({
      memorySummary: '## Scene\n- Location: Inn',
      memoryCoveredCount: 2,
    })
    const again = chatSessionFromJson(chatSessionToJson(session))
    expect(again.memorySummary).toContain('Location: Inn')
    expect(again.memoryCoveredCount).toBe(2)
    expect(again.memoryV2?.version).toBe(2)
  })

  it('loads Flutter-style chats without memoryV2', () => {
    const again = chatSessionFromJson({
      id: 'chat_legacy',
      characterId: 'char_1',
      title: 'Old',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [{ id: 'm1', role: 'user', text: 'Hi' }],
      memorySummary: '## Ledger\n- Event: Met at the gate',
      memoryCoveredCount: 1,
    })
    expect(again.memoryV2).toBeUndefined()
    expect(again.memorySummary).toContain('Met at the gate')
  })
})

describe('message-ID cursor utilities', () => {
  const messages = [
    msg('msg_1', 'a'),
    msg('msg_2', 'b', { swipes: ['b', 'B-alt'], swipeIndex: 1 }),
    msg('msg_3', 'c'),
  ]

  it('finds covered range by message id', () => {
    expect(indexOfMessageId(messages, 'msg_2')).toBe(1)
    expect(isMessageIdInCoveredRange(messages, 'msg_2', 'msg_1')).toBe(true)
    expect(isMessageIdInCoveredRange(messages, 'msg_2', 'msg_3')).toBe(false)
  })

  it('returns unfolded slice after cursor', () => {
    expect(unfoldedMessagesAfterCursor(messages, 'msg_2').map((m) => m.id)).toEqual([
      'msg_3',
    ])
    expect(unfoldedMessagesAfterCursor(messages, null).map((m) => m.id)).toEqual([
      'msg_1',
      'msg_2',
      'msg_3',
    ])
    expect(unfoldedMessagesAfterCursor(messages, 'missing').map((m) => m.id)).toEqual([
      'msg_1',
      'msg_2',
      'msg_3',
    ])
  })

  it('foldDisplayText uses active swipe', () => {
    expect(foldDisplayText(messages[1]!)).toBe('B-alt')
  })

  it('marks dirty on edit/delete inside covered range', () => {
    const state = sampleMemory({ coveredThroughMessageId: 'msg_2' })
    const dirty = markDirtyIfCovered(state, messages, 'msg_1')
    expect(dirty?.dirtySinceMessageId).toBe('msg_1')
    const clean = markDirtyIfCovered(state, messages, 'msg_3')
    expect(clean?.dirtySinceMessageId ?? null).toBeNull()
  })

  it('repairs cursor when tip is before covered message', () => {
    const state = sampleMemory({ coveredThroughMessageId: 'msg_3' })
    const branchMsgs = messages.slice(0, 2)
    const repaired = repairCoveredCursor(state, branchMsgs)
    expect(repaired.coveredThroughMessageId).toBe('msg_2')
    expect(repaired.dirtySinceMessageId).toBeTruthy()
  })

  it('clears covered when truncate empties messages', () => {
    const state = sampleMemory({ coveredThroughMessageId: 'msg_2' })
    const repaired = repairCoveredCursor(state, [])
    expect(repaired.coveredThroughMessageId).toBeNull()
    expect(repaired.dirtySinceMessageId).toBe('msg_2')
  })
})

describe('Paths branchMemoryV2', () => {
  it('deep-clones memory including entityLabels and isolates mutations', () => {
    const original = sampleMemory({
      coveredThroughMessageId: 'msg_3',
      entityLabels: { [USER_ENTITY_ID]: 'Jay', char_mira: 'Mira' },
    })
    const branchMsgs = [
      msg('msg_1', 'a'),
      msg('msg_2', 'b'),
    ]
    const branched = branchMemoryV2(original, branchMsgs)!
    expect(branched.entityLabels.char_mira).toBe('Mira')
    expect(branched.coveredThroughMessageId).toBe('msg_2')

    branched.entityLabels.char_mira = 'Mutated'
    branched.canon[0]!.text = 'changed'
    expect(original.entityLabels.char_mira).toBe('Mira')
    expect(original.canon[0]!.text).toContain('stole the key')
    expect(cloneChatMemoryState(original).foldCount).toBe(original.foldCount)
  })
})

describe('MemoryMigrationService heuristic', () => {
  const legacySummary = `## Scene
- Location: The Crow Inn
- Present: Mira, Jay, Edric
- Time: Dusk

## Ledger
- ${'[pin]'} Secret (known by Mira): Mira stole the vault key
- Event (witnesses: Mira, Jay): They entered the tower
- Promise (Mira only): Mira will return the key
- Item: Brass lantern on the table
- Thread: Find the missing map
`

  it('seeds Now / Canon / public Episode and keeps legacy string', () => {
    const session = sampleSession({
      memoryV2: undefined,
      memorySummary: legacySummary,
      memoryCoveredCount: 2,
      messages: [
        msg('msg_1', 'Hi'),
        msg('msg_2', 'Enter'),
        msg('msg_3', 'Later'),
      ],
    })
    const migrated = migrateLegacyMemoryHeuristic({
      session,
      cast: [
        { id: 'char_mira', name: 'Mira' },
        { id: 'char_edric', name: 'Edric' },
      ],
      personaName: 'Jay',
      nowIso: '2026-12-07T12:00:00.000Z',
    })

    expect(migrated.memorySummary).toBe(legacySummary)
    expect(migrated.memoryV2?.migratedFromLegacyAt).toBe(
      '2026-12-07T12:00:00.000Z',
    )
    expect(migrated.memoryV2?.coveredThroughMessageId).toBe('msg_2')
    expect(migrated.memoryV2?.now?.location).toBe('The Crow Inn')
    expect(migrated.memoryV2?.now?.presentEntityIds).toContain('char_mira')
    expect(migrated.memoryV2?.now?.presentEntityIds).toContain(USER_ENTITY_ID)

    const secret = migrated.memoryV2?.canon.find((f) =>
      f.text.toLowerCase().includes('vault key'),
    )
    expect(secret?.userBoosted).toBe(true)
    expect(secret?.importance).toBe(5)
    expect(secret?.knownBy).toEqual(['char_mira'])

    const item = migrated.memoryV2?.canon.find((f) =>
      f.text.toLowerCase().includes('lantern'),
    )
    expect(item?.knownBy).toBe('public')

    const promise = migrated.memoryV2?.canon.find((f) =>
      f.text.toLowerCase().includes('return the key'),
    )
    expect(promise?.knownBy).toEqual(['char_mira'])

    const episode = migrated.memoryV2?.episodes[0]
    expect(episode?.visibility).toBe('public')
    expect(episode?.title).toBe('Pre-migration history')
    expect(episode?.presentEntityIds).toContain('char_mira')

    expect(migrated.memoryV2?.entityLabels[USER_ENTITY_ID]).toBe('Jay')
    expect(migrated.memoryV2?.entityLabels.char_mira).toBe('Mira')
    expect(memoryMigrationService.needsMigration(migrated)).toBe(false)
  })

  it('is idempotent when memoryV2 already seeded', () => {
    const first = migrateLegacyMemoryHeuristic({
      session: sampleSession({
        memoryV2: undefined,
        memorySummary: legacySummary,
        memoryCoveredCount: 1,
      }),
      cast: [{ id: 'char_mira', name: 'Mira' }],
      personaName: 'Jay',
    })
    const second = migrateLegacyMemoryHeuristic({
      session: first,
      cast: [{ id: 'char_mira', name: 'Mira' }],
      personaName: 'Jay',
    })
    expect(second.memoryV2?.canon.length).toBe(first.memoryV2?.canon.length)
    expect(second.memoryV2?.migratedFromLegacyAt).toBe(
      first.memoryV2?.migratedFromLegacyAt,
    )
  })

  it('resolves unknown present names to npc: ids and labels', () => {
    const migrated = migrateLegacyMemoryHeuristic({
      session: sampleSession({
        memoryV2: undefined,
        memorySummary:
          '## Scene\n- Location: Alley\n- Present: Shadow Fox\n\n## Ledger\n- Secret (known by Shadow Fox): A codeword',
        memoryCoveredCount: 1,
      }),
      cast: [{ id: 'char_mira', name: 'Mira' }],
      personaName: 'Jay',
    })
    const npcId = npcEntityId('Shadow Fox')
    expect(migrated.memoryV2?.entityLabels[npcId]).toBe('Shadow Fox')
    expect(migrated.memoryV2?.now?.presentEntityIds).toContain(npcId)
  })
})

describe('backup + sync compactness for memoryV2', () => {
  it('includes memory preference keys in backup whitelist', () => {
    for (const key of MEMORY_BACKUP_PREFERENCE_KEYS) {
      expect(BACKUP_PREFERENCE_KEYS).toContain(key)
    }
  })

  it('memoryV2 rides inside anima_chats.json backup payload and stays compact', async () => {
    const session = sampleSession()
    // Ensure no raw transcript dump inside canon/episodes
    const encoded = JSON.stringify({
      char_mira: {
        chats: [chatSessionToJson(session)],
        activeChatId: session.id,
      },
    })
    expect(encoded.length).toBeLessThan(8_000)
    // Compactness: Canon/Episodes store ids + short facts, not live transcripts
    const memoryJson = JSON.stringify(chatSessionToJson(session).memoryV2)
    expect(memoryJson).not.toContain('Come in quietly.')
    expect(memoryJson).not.toContain('What next?')
    expect(memoryJson).toContain('msg_1')

    const payload = {
      format: BACKUP_FORMAT_ID,
      createdAt: '2026-12-07T00:00:00.000Z',
      files: { 'anima_chats.json': encoded },
      avatars: {},
      settings: {},
    }
    const bytes = new TextEncoder().encode(JSON.stringify(payload))
    const inspected = await new AppBackupService().inspectBackup(bytes)
    expect(inspected.summary.fileCount).toBe(1)

    const root = JSON.parse(inspected.files['anima_chats.json']!) as {
      char_mira: { chats: Record<string, unknown>[] }
    }
    const again = chatSessionFromJson(root.char_mira.chats[0]!)
    expect(again.memoryV2?.entityLabels.char_mira).toBe('Mira')
    expect(again.memoryV2?.episodes[0]?.visibility).toBe('public')
  })

  it('sync snapshot can carry compact memoryV2 chat documents', () => {
    const session = sampleSession()
    const chatsJson = JSON.stringify({
      char_mira: {
        chats: [chatSessionToJson(session)],
        activeChatId: session.id,
      },
    })
    const snapshot: SyncSnapshot = {
      ...emptySnapshot(),
      files: { 'anima_chats.json': chatsJson },
      fileUpdatedAt: { 'anima_chats.json': 1 },
    }
    expect(new TextEncoder().encode(JSON.stringify(snapshot)).length).toBeLessThan(
      20_000,
    )
    const parsed = JSON.parse(snapshot.files['anima_chats.json']!) as {
      char_mira: { chats: Record<string, unknown>[] }
    }
    const again = chatSessionFromJson(parsed.char_mira.chats[0]!)
    expect(again.memoryV2?.entityLabels[USER_ENTITY_ID]).toBe('Jay')
    expect(again.memoryV2?.canon[0]?.sourceMessageIds).toEqual(['msg_1'])
  })
})
