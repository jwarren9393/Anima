import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db/animaDb'
import { BACKUP_PREFERENCE_KEYS } from './db/schema'
import { emptyCharacter } from './models/character'
import {
  chatSessionFromJson,
  chatSessionToJson,
  type ChatSession,
} from './models/chat'
import { USER_ENTITY_ID } from './models/memoryV2'
import { PromptBuilder } from './services/promptBuilder'
import {
  clearAllPromptXrays,
  clearPromptXrayForChat,
  getPromptXrayForMessage,
  listPromptXrays,
  PROMPT_XRAY_RING_MAX,
  promptXrayPersistenceForbidden,
  promptXrayRingSize,
  recordPromptXray,
  type PromptXrayDraft,
} from './services/promptXrayService'
import {
  buildRpStylePostHistoryBlock,
  dedupeCompetingStyleBlocks,
  DEFAULT_RP_STYLE,
  mergePostHistoryParts,
  parseRpStyleBalance,
  promptStackSummaryPlainEnglish,
  resolveRpStyle,
  RP_STYLE_SETTING_KEYS,
} from './services/rpStyleService'
import { seedMemoryFromWorkshop } from './services/workshopMemorySeed'

function sampleDraft(
  chatId: string,
  overrides: Partial<PromptXrayDraft> = {},
): PromptXrayDraft {
  return {
    chatId,
    speakerId: 'char_mira',
    speakerName: 'Mira',
    personaId: 'p1',
    personaName: 'Jay',
    mode: 'normal',
    isGroupBeat: false,
    lore: { triggered: ['Inn'], droppedByBudget: ['Castle'], tokens: 40 },
    memory: {
      nowInjected: true,
      injectedCanonCount: 2,
      injectedEpisodeCount: 1,
      withheldFadedOrSuperseded: 1,
      withheldKnownBy: 3,
      withheldEpisodeVisibility: 0,
      withheldBudget: 1,
      tokens: 120,
      intersectionSpeakerIds: undefined,
    },
    lateLaw: {
      sceneLawPresent: true,
      directorPresent: false,
      authorsNotePresent: true,
      moodIds: ['tense'],
      sceneLawTokens: 80,
      directorTokens: 0,
      authorsNoteTokens: 20,
    },
    sections: [
      { name: 'system', tokens: 200 },
      { name: 'living_memory', tokens: 120 },
      { name: 'post_history', tokens: 90 },
      { name: 'scene_law', tokens: 80 },
    ],
    totalTokens: 490,
    historyTokenBudget: 6000,
    ...overrides,
  }
}

describe('Phase 6 — Prompt X-Ray ring buffer', () => {
  beforeEach(() => {
    clearAllPromptXrays()
  })

  it('records entries and retrieves by reply message id', () => {
    const entry = recordPromptXray(sampleDraft('chat_a'), 'msg_1')
    expect(entry.replyMessageId).toBe('msg_1')
    expect(getPromptXrayForMessage('chat_a', 'msg_1')?.speakerName).toBe(
      'Mira',
    )
    expect(getPromptXrayForMessage('chat_a', 'msg_missing')).toBeNull()
  })

  it(`caps at PROMPT_XRAY_RING_MAX (${PROMPT_XRAY_RING_MAX})`, () => {
    for (let i = 0; i < PROMPT_XRAY_RING_MAX + 8; i++) {
      recordPromptXray(sampleDraft('chat_cap'), `msg_${i}`)
    }
    expect(promptXrayRingSize('chat_cap')).toBe(PROMPT_XRAY_RING_MAX)
    expect(getPromptXrayForMessage('chat_cap', 'msg_0')).toBeNull()
    expect(
      getPromptXrayForMessage('chat_cap', `msg_${PROMPT_XRAY_RING_MAX + 7}`)
        ?.replyMessageId,
    ).toBe(`msg_${PROMPT_XRAY_RING_MAX + 7}`)
    expect(listPromptXrays('chat_cap')).toHaveLength(PROMPT_XRAY_RING_MAX)
  })

  it('replaces prior entry for the same reply message id', () => {
    recordPromptXray(sampleDraft('chat_r', { speakerName: 'Old' }), 'msg_r')
    recordPromptXray(sampleDraft('chat_r', { speakerName: 'New' }), 'msg_r')
    expect(promptXrayRingSize('chat_r')).toBe(1)
    expect(getPromptXrayForMessage('chat_r', 'msg_r')?.speakerName).toBe('New')
  })

  it('isolates rings per chat and clearPromptXrayForChat', () => {
    recordPromptXray(sampleDraft('c1'), 'm1')
    recordPromptXray(sampleDraft('c2'), 'm2')
    clearPromptXrayForChat('c1')
    expect(promptXrayRingSize('c1')).toBe(0)
    expect(promptXrayRingSize('c2')).toBe(1)
  })

  it('never claims Dexie/backup/sync persistence', () => {
    const forbidden = promptXrayPersistenceForbidden()
    expect(forbidden).toContain('Dexie')
    expect(forbidden).toContain('anima_chats.json')
    expect(forbidden).toContain('cloud sync')
    // Sanity: recording does not write kv / documents.
    expect(PROMPT_XRAY_RING_MAX).toBe(25)
  })

  it('group-beat drafts keep intersection speaker ids + withheld counts', () => {
    const entry = recordPromptXray(
      sampleDraft('g1', {
        isGroupBeat: true,
        speakerId: 'char_a,char_b',
        speakerName: 'Alice, Bob',
        memory: {
          nowInjected: true,
          injectedCanonCount: 1,
          injectedEpisodeCount: 0,
          withheldFadedOrSuperseded: 2,
          withheldKnownBy: 4,
          withheldEpisodeVisibility: 1,
          withheldBudget: 0,
          tokens: 50,
          intersectionSpeakerIds: ['char_a', 'char_b'],
        },
      }),
      'beat_1',
    )
    expect(entry.isGroupBeat).toBe(true)
    expect(entry.memory?.intersectionSpeakerIds).toEqual(['char_a', 'char_b'])
    expect(entry.memory?.withheldKnownBy).toBe(4)
    expect(entry.memory?.withheldEpisodeVisibility).toBe(1)
  })
})

describe('Phase 6 — RP style consolidation', () => {
  it('parses balance presets and resolves chat overrides', () => {
    expect(parseRpStyleBalance('dialogue_heavy')).toBe('dialogue_heavy')
    expect(parseRpStyleBalance('nope')).toBe('balanced')
    expect(
      resolveRpStyle({
        global: DEFAULT_RP_STYLE,
        chatBalance: 'descriptive',
        chatStrictAntiOoc: false,
      }),
    ).toEqual({ balance: 'descriptive', strictAntiOoc: false })
    expect(
      resolveRpStyle({
        global: { balance: 'dialogue_heavy', strictAntiOoc: false },
        chatBalance: null,
        chatStrictAntiOoc: null,
      }),
    ).toEqual({ balance: 'dialogue_heavy', strictAntiOoc: false })
  })

  it('builds a single style block with balance + anti-OOC', () => {
    const block = buildRpStylePostHistoryBlock({
      style: { balance: 'dialogue_heavy', strictAntiOoc: true },
      speakerName: 'Mira',
      charName: 'Mira',
      userName: 'Jay',
    })
    expect(block).toContain('Write ONLY as Mira')
    expect(block).toContain('dialogue-heavy')
    expect(block).toContain('Anti-OOC')
    expect(block).toContain('Modern chat tone')
  })

  it('dedupes competing RULE/LAW style chunks without dropping Scene Law', () => {
    const merged = dedupeCompetingStyleBlocks(
      [
        'Perspective (absolute — always apply for this reply):\nWrite ONLY as Mira (early global)',
        'PLAYER NARRATOR — SCENE LAW (MANDATORY FOR THIS BEAT):\nYou are in the inn.',
        'Perspective (absolute — always apply for this reply):\nWrite ONLY as Mira',
        'Anti-OOC (absolute when enabled):\nDuplicate.',
        'Anti-OOC (absolute when enabled):\nStay inside.',
      ].join('\n\n'),
    )
    expect(merged).toContain('SCENE LAW')
    expect(merged).toContain('You are in the inn.')
    // Keep last (canonical) perspective / anti-OOC — drop earlier copies.
    expect(merged).toContain('Write ONLY as Mira')
    expect(merged).not.toContain('early global')
    expect(merged).toContain('Stay inside.')
    expect(merged).not.toContain('Duplicate.')
    const perspectiveHits = merged.match(/Perspective \(absolute/g) ?? []
    expect(perspectiveHits.length).toBe(1)
    const antiHits = merged.match(/Anti-OOC/g) ?? []
    expect(antiHits.length).toBe(1)
  })

  it('PromptBuilder post-history uses consolidated style + mergePostHistoryParts', () => {
    const builder = new PromptBuilder()
    const character = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      postHistoryInstructions: 'Card reminder.',
    })
    const post = builder.buildPostHistory({
      character,
      userName: 'Jay',
      authorsNote: 'Keep replies short.',
      globalPostHistory:
        'Perspective (absolute — always apply for this reply):\nDuplicate perspective from global.',
      rpStyle: { balance: 'balanced', strictAntiOoc: true },
    })
    expect(post).toContain('Card reminder')
    expect(post).toContain("Author's note:")
    expect(post).toContain('Keep replies short')
    expect(post).toContain('Write ONLY as Mira')
    expect(post).toContain('Reply balance')
    // Global duplicate perspective header should not appear twice.
    const hits = post.match(/Perspective \(absolute/g) ?? []
    expect(hits.length).toBe(1)
  })

  it('plain-English prompt stack summary mentions authority order', () => {
    const summary = promptStackSummaryPlainEnglish()
    expect(summary).toContain('Living Memory')
    expect(summary).toContain('Scene Law')
    expect(summary).toContain('Authority')
  })

  it('mergePostHistoryParts is idempotent for style headers', () => {
    const a = buildRpStylePostHistoryBlock({
      style: DEFAULT_RP_STYLE,
      speakerName: 'Mira',
      charName: 'Mira',
      userName: 'Jay',
    })
    const once = mergePostHistoryParts([a, a])
    const twice = mergePostHistoryParts([once])
    expect(once).toBe(twice)
  })
})

describe('Phase 6 — chat RP style serialization (avoid B14 reload loss)', () => {
  it('round-trips rpStyleBalance + rpStyleStrictAntiOoc in chat JSON', () => {
    const session: ChatSession = {
      id: 'chat_style',
      characterId: 'c1',
      title: 'Style chat',
      updatedAt: '2026-12-07T12:00:00.000Z',
      messages: [],
      rpStyleBalance: 'dialogue_heavy',
      rpStyleStrictAntiOoc: false,
    }
    const json = chatSessionToJson(session)
    expect(json.rpStyleBalance).toBe('dialogue_heavy')
    expect(json.rpStyleStrictAntiOoc).toBe(false)
    const again = chatSessionFromJson(json)
    expect(again.rpStyleBalance).toBe('dialogue_heavy')
    expect(again.rpStyleStrictAntiOoc).toBe(false)
  })

  it('omits unset overrides and maps blank balance to null', () => {
    const session: ChatSession = {
      id: 'chat_plain',
      characterId: 'c1',
      title: 'Plain',
      updatedAt: '2026-12-07T12:00:00.000Z',
      messages: [],
    }
    const json = chatSessionToJson(session)
    expect(json.rpStyleBalance).toBeUndefined()
    expect(json.rpStyleStrictAntiOoc).toBeUndefined()
    const again = chatSessionFromJson({
      ...json,
      rpStyleBalance: '',
    })
    expect(again.rpStyleBalance).toBeNull()
  })

  it('BACKUP_PREFERENCE_KEYS includes global RP style defaults', () => {
    expect(BACKUP_PREFERENCE_KEYS).toContain(RP_STYLE_SETTING_KEYS.balance)
    expect(BACKUP_PREFERENCE_KEYS).toContain(
      RP_STYLE_SETTING_KEYS.strictAntiOoc,
    )
  })
})

describe('Phase 6b — Workshop → Canon seed', () => {
  it('seeds public Canon + Now and upserts entityLabels for user + cast', () => {
    const mira = emptyCharacter({
      id: 'char_mira',
      name: 'Mira',
      description: 'A careful scout.',
    })
    const bob = emptyCharacter({
      id: 'char_bob',
      name: 'Bob',
      personality: 'Blunt.',
    })
    const state = seedMemoryFromWorkshop({
      worldSummary: 'A rainy port city on the edge of empire.',
      cast: [mira, bob],
      personaName: 'Jay',
    })
    expect(state.entityLabels[USER_ENTITY_ID]).toBe('Jay')
    expect(state.entityLabels.char_mira).toBe('Mira')
    expect(state.entityLabels.char_bob).toBe('Bob')
    expect(state.now?.location).toBeTruthy()
    expect(state.now?.presentEntityIds).toEqual([
      USER_ENTITY_ID,
      'char_mira',
      'char_bob',
    ])
    expect(state.canon.some((f) => f.knownBy === 'public')).toBe(true)
    expect(
      state.canon.some((f) => f.text.includes('rainy port city')),
    ).toBe(true)
  })
})

describe('Phase 6 — X-Ray does not touch IndexedDB', () => {
  beforeEach(async () => {
    clearAllPromptXrays()
    await db.kv.clear()
    await db.documents.clear()
  })

  it('recordPromptXray leaves Dexie kv/documents empty', async () => {
    for (let i = 0; i < 30; i++) {
      recordPromptXray(sampleDraft('dexie_safe'), `m_${i}`)
    }
    expect(promptXrayRingSize('dexie_safe')).toBe(25)
    expect(await db.kv.count()).toBe(0)
    expect(await db.documents.count()).toBe(0)
  })
})
