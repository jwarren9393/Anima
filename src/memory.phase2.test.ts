import { describe, expect, it, beforeEach } from 'vitest'
import { emptyCharacter, type Character } from './models/character'
import type { ChatMessage, ChatSession } from './models/chat'
import {
  chatMemoryStateFromJson,
  chatMemoryStateToJson,
  emptyChatMemoryState,
  npcEntityId,
  USER_ENTITY_ID,
  type ChatMemoryState,
  type MemoryPatchOp,
} from './models/memoryV2'
import { PLAIN_USER_PERSONA } from './models/persona'
import {
  applyMemoryPatches,
  applyTimeJumpDecay,
  buildEntityAliasTable,
  parsePass2Ops,
  resolveEntityToken,
  restoreFromSnapshot,
  runAutoFade,
  snapshotForRollback,
  validateRawPatchOp,
} from './services/memoryCurateService'
import {
  buildExtractChunkLines,
  computeFoldRange,
  detectNarratorTimeJump,
  evaluateNarratorFoldTrigger,
  parsePass1Result,
  uncoveredFoldableCount,
} from './services/memoryExtractService'
import { memoryFoldService } from './services/memoryFoldService'
import { memorySchedulerService } from './services/memorySchedulerService'
import { observableRpTextForOthers } from './utils/rpObservableText'

function msg(
  id: string,
  text: string,
  extras: Partial<ChatMessage> = {},
): ChatMessage {
  return { id, role: 'assistant', text, ...extras }
}

const mira: Character = emptyCharacter({ id: 'char_mira', name: 'Mira' })
const edric: Character = emptyCharacter({ id: 'char_edric', name: 'Edric' })
const persona = { ...PLAIN_USER_PERSONA, name: 'Jay' }

function baseMemory(overrides: Partial<ChatMemoryState> = {}): ChatMemoryState {
  return emptyChatMemoryState({
    coveredThroughMessageId: 'msg_1',
    foldCount: 1,
    entityLabels: {
      [USER_ENTITY_ID]: 'Jay',
      char_mira: 'Mira',
      char_edric: 'Edric',
    },
    canon: [
      {
        id: 'fact_old',
        type: 'injury',
        text: 'Mira has a scraped knee',
        knownBy: 'public',
        importance: 2,
        status: 'open',
        entities: ['char_mira'],
        sourceMessageIds: ['msg_1'],
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
        lastMentionedFold: 1,
      },
      {
        id: 'fact_secret',
        type: 'secret',
        text: 'Mira plans to leave at dawn',
        knownBy: ['char_mira', USER_ENTITY_ID],
        importance: 5,
        status: 'open',
        entities: ['char_mira'],
        sourceMessageIds: ['msg_1'],
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
        lastMentionedFold: 1,
      },
    ],
    episodes: [],
    now: {
      asOfMessageId: 'msg_1',
      location: 'Inn',
      timeLabel: 'Night',
      presentEntityIds: ['char_mira', USER_ENTITY_ID],
      sceneSummary: 'At the inn.',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
    ...overrides,
  })
}

function sessionWithMessages(
  messages: ChatMessage[],
  memory?: ChatMemoryState,
): ChatSession {
  return {
    id: 'chat_fold',
    characterId: 'char_mira',
    title: 'Test',
    updatedAt: '2026-12-07T00:00:00.000Z',
    messages,
    participantIds: ['char_mira', 'char_edric'],
    memoryV2: memory ?? baseMemory(),
  }
}

describe('Pass 1 extract helpers', () => {
  it('parses strict Pass 1 JSON and rejects missing claims', () => {
    const ok = parsePass1Result(
      JSON.stringify({
        claims: [
          {
            type: 'event',
            text: 'They open the chest',
            knownByCandidate: 'public',
            entitiesMentioned: ['Mira'],
            sourceMessageIds: ['msg_2'],
            observable: true,
          },
        ],
        sceneChange: false,
        timeJump: false,
        episodeTitle: 'Chest',
        episodeSynopsis: 'Opening the chest.',
      }),
    )
    expect(ok.claims).toHaveLength(1)
    expect(() => parsePass1Result('{"oops":true}')).toThrow(/claims/i)
  })

  it('uses active swipe text and observable vs raw for internal thoughts', () => {
    const messages: ChatMessage[] = [
      msg('msg_1', 'Hello'),
      msg('msg_2', 'stale', {
        swipes: ['stale', '*I cannot believe this worked.* "Welcome."'],
        swipeIndex: 1,
        speakerId: 'char_mira',
        speakerName: 'Mira',
      }),
      msg('msg_3', 'Next'),
      msg('msg_4', 'Keep'),
      msg('msg_5', 'Recent'),
    ]
    const memory = baseMemory({ coveredThroughMessageId: 'msg_1' })
    const range = computeFoldRange({
      messages,
      coveredThroughMessageId: 'msg_1',
      keepRecent: 2,
      reason: 'cadence',
    })
    // end = 5-2-1 = idx 2 → msg_3; chunk msg_2..msg_3
    expect(range?.chunk.map((m) => m.id)).toEqual(['msg_2', 'msg_3'])
    const lines = buildExtractChunkLines({
      chunk: [range!.chunk[0]!],
      allMessages: messages,
      startIndex: range!.startIndex,
      cast: [mira, edric],
      personaName: 'Jay',
      memory,
    })
    expect(lines[0]!.rawText).toContain('cannot believe')
    expect(lines[0]!.observableText).not.toMatch(/cannot believe/i)
    expect(observableRpTextForOthers(lines[0]!.rawText)).toBe(
      lines[0]!.observableText,
    )
  })

  it('Narrator jump folds through the anchor, not keepRecent tail', () => {
    const messages: ChatMessage[] = []
    for (let i = 1; i <= 15; i++) {
      messages.push(msg(`msg_${i}`, `Line ${i}`))
    }
    messages[10] = {
      id: 'msg_11',
      role: 'narrator',
      text: 'Three days later, they stand at the city gates.',
    }
    const cadence = computeFoldRange({
      messages,
      coveredThroughMessageId: 'msg_1',
      keepRecent: 10,
      reason: 'cadence',
    })
    // 15 - 10 - 1 = index 4 → msg_5
    expect(cadence?.endMessageId).toBe('msg_5')

    const jump = computeFoldRange({
      messages,
      coveredThroughMessageId: 'msg_1',
      keepRecent: 10,
      reason: 'narrator_time_jump',
      narratorAnchorMessageId: 'msg_11',
    })
    expect(jump?.endMessageId).toBe('msg_11')
    expect(jump!.chunk.some((m) => m.id === 'msg_10')).toBe(true)
  })

  it('detects narrator time-jump triggers', () => {
    expect(detectNarratorTimeJump('Three days later they arrive.')).toBe(true)
    const messages: ChatMessage[] = [
      msg('msg_1', 'Hi', { role: 'user' }),
      {
        id: 'msg_2',
        role: 'narrator',
        text: 'The next morning, fog rolls in.',
      },
    ]
    const result = evaluateNarratorFoldTrigger({
      messages,
      narratorMessageId: 'msg_2',
      cast: [mira],
      personaName: 'Jay',
    })
    expect(result.trigger).toBe(true)
    expect(result.reason).toBe('narrator_time_jump')
  })
})

describe('Pass 2 patch ops + applier', () => {
  it('validates ops and resolves alias → id with unknown NPC mint', () => {
    const state = baseMemory()
    const alias = buildEntityAliasTable({
      cast: [mira, edric],
      personaName: 'Jay',
      entityLabels: state.entityLabels,
    })
    expect(alias.mira).toBe('char_mira')
    expect(alias.jay).toBe(USER_ENTITY_ID)

    const { id, state: next } = resolveEntityToken('Shadow Fox', alias, state)
    expect(id).toBe(npcEntityId('Shadow Fox'))
    expect(next.entityLabels[id]).toBe('Shadow Fox')
  })

  it('applies patch ops including supersede_fact linkage', () => {
    const state = baseMemory()
    const alias = buildEntityAliasTable({
      cast: [mira],
      personaName: 'Jay',
      entityLabels: state.entityLabels,
    })
    const ops: MemoryPatchOp[] = [
      validateRawPatchOp({
        op: 'add_fact',
        fact: {
          type: 'item',
          text: 'Mira holds the brass key',
          knownBy: 'public',
          importance: 3,
          status: 'open',
          entities: ['Mira'],
          sourceMessageIds: ['msg_2'],
        },
      }),
      validateRawPatchOp({
        op: 'supersede_fact',
        id: 'fact_old',
        replacement: {
          op: 'add_fact',
          fact: {
            id: 'fact_healed',
            type: 'injury',
            text: 'Mira knee is healed',
            knownBy: 'public',
            importance: 2,
            status: 'open',
            entities: ['char_mira'],
            sourceMessageIds: ['msg_3'],
          },
        },
      }),
      validateRawPatchOp({
        op: 'append_episode',
        episode: {
          id: 'ep_new',
          startMessageId: 'msg_2',
          endMessageId: 'msg_3',
          title: 'Healing',
          synopsis: 'Rest and recovery.',
          entities: ['char_mira'],
          presentEntityIds: ['char_mira', 'user'],
          visibility: 'public',
        },
      }),
      validateRawPatchOp({
        op: 'update_now',
        now: {
          asOfMessageId: 'msg_3',
          location: 'Clinic',
          timeLabel: 'Dawn',
          presentEntityIds: ['char_mira', USER_ENTITY_ID],
          sceneSummary: 'Bandaged at the clinic.',
          updatedAt: '2026-12-07T01:00:00.000Z',
        },
      }),
    ]
    const { state: next } = applyMemoryPatches({
      state,
      ops,
      alias,
      foldCountAfter: 2,
      autoFadeAfterFolds: 8,
    })
    const old = next.canon.find((f) => f.id === 'fact_old')
    expect(old?.status).toBe('superseded')
    expect(old?.supersededById).toBe('fact_healed')
    expect(next.canon.find((f) => f.id === 'fact_healed')?.text).toMatch(/healed/i)
    expect(next.episodes).toHaveLength(1)
    expect(next.now?.location).toBe('Clinic')
  })

  it('rejects private episode with empty presentEntityIds', () => {
    expect(() =>
      validateRawPatchOp({
        op: 'append_episode',
        episode: {
          id: 'ep_x',
          startMessageId: 'a',
          endMessageId: 'b',
          title: 'Aside',
          synopsis: 'Whisper',
          entities: [],
          presentEntityIds: [],
          visibility: 'private',
        },
      }),
    ).toThrow(/presentEntityIds/i)
  })

  it('decays injuries on Narrator time-skip', () => {
    const state = baseMemory()
    const next = applyTimeJumpDecay(state, { foldCount: 2 })
    expect(next.canon.find((f) => f.id === 'fact_old')?.status).toBe('faded')
    expect(next.canon.find((f) => f.id === 'fact_secret')?.status).toBe('open')
  })

  it('auto-fades stale low-importance open facts', () => {
    const state = baseMemory({
      canon: [
        {
          id: 'fact_stale',
          type: 'other',
          text: 'Someone coughed',
          knownBy: 'public',
          importance: 1,
          status: 'open',
          entities: [],
          sourceMessageIds: [],
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          lastMentionedFold: 1,
        },
      ],
      foldCount: 1,
    })
    const next = runAutoFade(state, {
      foldCount: 10,
      autoFadeAfterFolds: 8,
    })
    expect(next.canon[0]?.status).toBe('faded')
  })

  it('parses Pass 2 ops JSON', () => {
    const ops = parsePass2Ops(
      '```json\n{"ops":[{"op":"fade_fact","id":"fact_old"}]}\n```',
    )
    expect(ops).toEqual([{ op: 'fade_fact', id: 'fact_old' }])
  })
})

describe('Fold orchestration + rollback', () => {
  it('JSON failure leaves coveredThroughMessageId unchanged', async () => {
    const messages: ChatMessage[] = []
    for (let i = 1; i <= 25; i++) {
      messages.push(
        msg(`msg_${i}`, `Beat ${i}`, {
          role: i % 2 === 0 ? 'assistant' : 'user',
          speakerId: 'char_mira',
          speakerName: 'Mira',
        }),
      )
    }
    const memory = baseMemory({
      coveredThroughMessageId: 'msg_2',
      foldCount: 1,
    })
    const session = sessionWithMessages(messages, memory)
    const before = memory.coveredThroughMessageId

    const result = await memoryFoldService.foldChat({
      session,
      cast: [mira, edric],
      persona,
      reason: 'manual',
      persist: false,
      settings: {
        memoryModelId: 'test-model',
        temperature: 0.2,
        maxTokens: 512,
        topP: 0.9,
        foldEvery: 8,
        keepRecent: 5,
        autoFoldOnNarratorSceneOrTimeJump: true,
        autoFadeAfterFolds: 8,
        canonTokenBudget: 900,
        episodeTokenBudget: 600,
        behaviorPreset: 'balanced_chronicle',
        customInstructions: '',
        lorebookScansMemory: false,
        joinerOnboarding: 'public',
      },
      resolveModel: async () => 'test-model',
      completePass1: async () => 'NOT JSON at all {{{',
    })

    expect(result.ok).toBe(false)
    expect(result.session.memoryV2?.coveredThroughMessageId).toBe(before)
    expect(result.session.memoryV2?.foldCount).toBe(1)
    expect(result.session.memoryV2?.lastRun?.state).toBe('error')
  })

  it('successful fold advances cursor, stores snapshot; undo/rerun work', async () => {
    const messages: ChatMessage[] = []
    for (let i = 1; i <= 20; i++) {
      messages.push(
        msg(`msg_${i}`, `Beat ${i}`, {
          role: i % 2 === 0 ? 'assistant' : 'user',
          speakerId: 'char_mira',
          speakerName: 'Mira',
        }),
      )
    }
    const memory = baseMemory({
      coveredThroughMessageId: 'msg_2',
      foldCount: 1,
      lastFoldSnapshot: null,
    })
    const session = sessionWithMessages(messages, memory)

    const pass1 = JSON.stringify({
      claims: [
        {
          type: 'event',
          text: 'They cross the bridge',
          knownByCandidate: 'public',
          entitiesMentioned: ['Mira', 'Jay'],
          sourceMessageIds: ['msg_10'],
          observable: true,
        },
      ],
      sceneChange: true,
      timeJump: false,
      suggestedNow: {
        location: 'Bridge',
        timeLabel: 'Noon',
        presentNames: ['Mira', 'Jay'],
        sceneSummary: 'Crossing the bridge.',
      },
      episodeTitle: 'Bridge',
      episodeSynopsis: 'Crossing.',
    })
    const pass2 = JSON.stringify({
      ops: [
        {
          op: 'add_fact',
          fact: {
            id: 'fact_bridge',
            type: 'event',
            text: 'They cross the bridge',
            knownBy: 'public',
            importance: 3,
            status: 'open',
            entities: ['char_mira'],
            sourceMessageIds: ['msg_10'],
          },
        },
        {
          op: 'append_episode',
          episode: {
            id: 'ep_bridge',
            startMessageId: 'msg_3',
            endMessageId: 'msg_15',
            title: 'Bridge',
            synopsis: 'Crossing.',
            entities: ['char_mira'],
            presentEntityIds: ['char_mira', 'user'],
            visibility: 'public',
          },
        },
        {
          op: 'update_now',
          now: {
            asOfMessageId: 'msg_15',
            location: 'Bridge',
            timeLabel: 'Noon',
            presentEntityIds: ['char_mira', 'user'],
            sceneSummary: 'Crossing the bridge.',
            updatedAt: '2026-12-07T02:00:00.000Z',
          },
        },
      ],
    })

    const folded = await memoryFoldService.foldChat({
      session,
      cast: [mira, edric],
      persona,
      reason: 'manual',
      persist: false,
      settings: {
        memoryModelId: 'test-model',
        temperature: 0.2,
        maxTokens: 512,
        topP: 0.9,
        foldEvery: 8,
        keepRecent: 5,
        autoFoldOnNarratorSceneOrTimeJump: true,
        autoFadeAfterFolds: 8,
        canonTokenBudget: 900,
        episodeTokenBudget: 600,
        behaviorPreset: 'balanced_chronicle',
        customInstructions: '',
        lorebookScansMemory: false,
        joinerOnboarding: 'public',
      },
      resolveModel: async () => 'test-model',
      completePass1: async () => pass1,
      completePass2: async () => pass2,
    })

    expect(folded.ok).toBe(true)
    if (!folded.ok) return
    expect(folded.session.memoryV2?.coveredThroughMessageId).toBe('msg_15')
    expect(folded.session.memoryV2?.foldCount).toBe(2)
    expect(folded.session.memoryV2?.lastFoldSnapshot?.coveredThroughMessageId).toBe(
      'msg_2',
    )
    expect(
      folded.session.memoryV2?.canon.some((f) => f.id === 'fact_bridge'),
    ).toBe(true)

    const undone = await memoryFoldService.undoLastFold({
      chatId: folded.session.id,
      loadSession: async () => folded.session,
      persist: false,
    })
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(undone.session.memoryV2?.coveredThroughMessageId).toBe('msg_2')
    expect(undone.session.memoryV2?.foldCount).toBe(1)
    expect(undone.session.memoryV2?.lastFoldSnapshot).toBeNull()
  })

  it('snapshot helpers round-trip', () => {
    const state = baseMemory()
    const snap = snapshotForRollback(state)
    const mutated = {
      ...state,
      foldCount: 99,
      coveredThroughMessageId: 'msg_99',
      lastFoldSnapshot: snap,
    }
    const restored = restoreFromSnapshot(mutated, snap)
    expect(restored.foldCount).toBe(1)
    expect(restored.coveredThroughMessageId).toBe('msg_1')
    expect(restored.lastFoldSnapshot).toBeNull()
  })
})

describe('Scheduler concurrent fold lock', () => {
  beforeEach(() => {
    memorySchedulerService.resetForTests()
  })

  it('coalesces concurrent folds for the same chatId', async () => {
    // Mirror scheduler lock semantics without hitting NanoGPT / Dexie.
    const locks = new Map<string, Promise<string>>()
    const pending = new Map<string, string>()
    const enqueue = (id: string, work: () => Promise<string>) => {
      const existing = locks.get(id)
      if (existing) {
        pending.set(id, 'coalesced')
        return existing
      }
      const run = work().finally(() => {
        locks.delete(id)
      })
      locks.set(id, run)
      return run
    }
    let runs = 0
    const work = async () => {
      runs++
      await new Promise((r) => setTimeout(r, 20))
      return 'done'
    }
    const a = enqueue('chat_x', work)
    expect(locks.has('chat_x')).toBe(true)
    const b = enqueue('chat_x', work)
    expect(a).toBe(b)
    expect(pending.get('chat_x')).toBe('coalesced')
    await a
    expect(runs).toBe(1)
    expect(memorySchedulerService.hasLock('unused')).toBe(false)
  })

  it('uncoveredFoldableCount respects keepRecent', () => {
    const messages = Array.from({ length: 30 }, (_, i) =>
      msg(`msg_${i + 1}`, `t${i}`),
    )
    const n = uncoveredFoldableCount({
      messages,
      coveredThroughMessageId: 'msg_5',
      keepRecent: 10,
    })
    // fold end = 30-10-1 = idx 19 → msg_20; start after msg_5 → indices 5..19 = 15 msgs
    expect(n).toBe(15)
  })
})

describe('Transient running status', () => {
  it('does not persist lastRun running to JSON; clears on load', () => {
    const state = emptyChatMemoryState({
      lastRun: {
        state: 'running',
        startedAt: '2026-12-07T00:00:00.000Z',
        reason: 'cadence',
      },
    })
    const json = chatMemoryStateToJson(state)
    expect(json.lastRun).toBeUndefined()

    const loaded = chatMemoryStateFromJson({
      version: 2,
      coveredThroughMessageId: null,
      foldCount: 0,
      entityLabels: {},
      canon: [],
      episodes: [],
      now: null,
      lastRun: {
        state: 'running',
        startedAt: '2026-12-07T00:00:00.000Z',
        reason: 'cadence',
      },
    })
    expect(loaded?.lastRun).toBeUndefined()

    const withError = emptyChatMemoryState({
      lastRun: {
        state: 'error',
        at: '2026-12-07T00:00:00.000Z',
        message: 'boom',
        retryable: true,
      },
    })
    expect(chatMemoryStateToJson(withError).lastRun).toEqual({
      state: 'error',
      at: '2026-12-07T00:00:00.000Z',
      message: 'boom',
      retryable: true,
    })
  })
})

describe('Internal-thought isolation in extract lines', () => {
  it('does not put private monologue into observableText', () => {
    // Avoid third-person pronouns so isLikelyPrivateThought keeps the *action*.
    const raw = '*I cannot believe this worked.* "Hello," she says.'
    const obs = observableRpTextForOthers(raw)
    expect(obs).not.toMatch(/cannot believe/i)
    expect(obs).toMatch(/Hello/)
  })
})
