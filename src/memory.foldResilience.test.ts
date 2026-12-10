import { describe, expect, it, vi } from 'vitest'
import { emptyCharacter } from './models/character'
import type { ChatMessage, ChatSession } from './models/chat'
import {
  emptyChatMemoryState,
  USER_ENTITY_ID,
  type ChatMemoryState,
} from './models/memoryV2'
import { PLAIN_USER_PERSONA } from './models/persona'
import {
  normalizeRawPatchOpShape,
  parsePass2Ops,
  validateRawPatchOp,
} from './services/memoryCurateService'
import { parseStrictJsonObject } from './services/memoryExtractService'
import { describeFoldError } from './services/memoryFoldErrorCopy'
import { memoryFoldService } from './services/memoryFoldService'

const mira = emptyCharacter({ id: 'char_mira', name: 'Mira' })
const persona = { ...PLAIN_USER_PERSONA, name: 'Jay' }

function msg(
  id: string,
  text: string,
  extra?: Partial<ChatMessage>,
): ChatMessage {
  return {
    id,
    role: 'assistant',
    text,
    speakerId: 'char_mira',
    speakerName: 'Mira',
    ...extra,
  }
}

function sessionWith(
  messages: ChatMessage[],
  memory: ChatMemoryState,
): ChatSession {
  return {
    id: 'chat_resilience',
    characterId: 'char_mira',
    title: 'Test',
    updatedAt: '2026-12-09T00:00:00.000Z',
    messages,
    memoryV2: memory,
  }
}

describe('Pass JSON stage labels', () => {
  it('labels Pass 2 parse failures as Pass 2, not Pass 1', () => {
    expect(() => parseStrictJsonObject('NOT JSON', 'Pass 2')).toThrow(
      /Pass 2 response is not valid JSON/,
    )
    expect(() => parsePass2Ops('NOT JSON {{{')).toThrow(/Pass 2/)
  })
})

describe('Forgiving Pass 2 normalization', () => {
  it('nests flattened append_episode fields and defaults presentEntityIds', () => {
    const normalized = normalizeRawPatchOpShape(
      {
        op: 'append_episode',
        title: 'Harbor talk',
        synopsis: 'They met at the docks.',
        visibility: 'public',
        startMessageId: 'msg_1',
        endMessageId: 'msg_4',
      },
      {
        defaultPresentEntityIds: [USER_ENTITY_ID, 'char_mira'],
        defaultStartMessageId: 'msg_1',
        defaultEndMessageId: 'msg_4',
      },
    )
    const op = validateRawPatchOp(normalized)
    expect(op.op).toBe('append_episode')
    if (op.op !== 'append_episode') return
    expect(op.episode.title).toBe('Harbor talk')
    expect(op.episode.presentEntityIds).toEqual([USER_ENTITY_ID, 'char_mira'])
    expect(op.episode.visibility).toBe('public')
  })

  it('fills missing presentEntityIds on nested episode from fold speakers', () => {
    const ops = parsePass2Ops(
      JSON.stringify({
        ops: [
          {
            op: 'append_episode',
            episode: {
              title: 'Aside',
              synopsis: 'Whisper',
              visibility: 'private',
              startMessageId: 'a',
              endMessageId: 'b',
            },
          },
        ],
      }),
      { defaultPresentEntityIds: ['char_mira', USER_ENTITY_ID] },
    )
    expect(ops[0]).toMatchObject({
      op: 'append_episode',
      episode: {
        visibility: 'private',
        presentEntityIds: ['char_mira', USER_ENTITY_ID],
      },
    })
  })
})

describe('Fold error copy', () => {
  it('maps schema strings to plain English and keeps detail', () => {
    const copy = describeFoldError(
      'append_episode requires presentEntityIds',
    )
    expect(copy.message).toMatch(/bad structure/i)
    expect(copy.detail).toBe('append_episode requires presentEntityIds')
    expect(copy.retryable).toBe(true)
  })

  it('marks Chat not found as non-retryable', () => {
    expect(describeFoldError('Chat not found').retryable).toBe(false)
  })
})

describe('Silent repair retry', () => {
  it('retries Pass 1 once after malformed JSON and succeeds', async () => {
    const messages: ChatMessage[] = []
    for (let i = 1; i <= 20; i++) {
      messages.push(
        msg(`msg_${i}`, `Beat ${i}`, {
          role: i % 2 === 0 ? 'assistant' : 'user',
        }),
      )
    }
    const memory = emptyChatMemoryState({
      coveredThroughMessageId: 'msg_2',
      foldCount: 1,
      entityLabels: {
        [USER_ENTITY_ID]: 'Jay',
        char_mira: 'Mira',
      },
    })
    const session = sessionWith(messages, memory)
    let pass1Calls = 0

    const result = await memoryFoldService.foldChat({
      session,
      cast: [mira],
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
      completePass1: async () => {
        pass1Calls++
        if (pass1Calls === 1) return 'NOT JSON {{{'
        return JSON.stringify({
          claims: [
            {
              type: 'event',
              text: 'Mira waved from the dock',
              knownByCandidate: 'public',
              entitiesMentioned: ['Mira'],
              sourceMessageIds: ['msg_10'],
              observable: true,
            },
          ],
          sceneChange: false,
          timeJump: false,
          suggestedNow: {
            location: 'Docks',
            timeLabel: 'Evening',
            presentNames: ['Mira', 'Jay'],
            sceneSummary: 'Harbor evening.',
          },
          episodeTitle: 'Dock wave',
          episodeSynopsis: 'A greeting at the docks.',
        })
      },
      completePass2: async () =>
        JSON.stringify({
          ops: [
            {
              op: 'append_episode',
              title: 'Dock wave',
              synopsis: 'A greeting at the docks.',
              visibility: 'public',
            },
            {
              op: 'update_now',
              location: 'Docks',
              timeLabel: 'Evening',
              sceneSummary: 'Harbor evening.',
            },
          ],
        }),
    })

    expect(pass1Calls).toBe(2)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.session.memoryV2?.episodes.length).toBeGreaterThan(0)
    expect(result.session.memoryV2?.lastRun?.state).not.toBe('error')
  })

  it('persists plain-English lastRun with technical detail after hard failure', async () => {
    const messages: ChatMessage[] = []
    for (let i = 1; i <= 20; i++) {
      messages.push(msg(`msg_${i}`, `Beat ${i}`))
    }
    const memory = emptyChatMemoryState({
      coveredThroughMessageId: 'msg_2',
      foldCount: 1,
      entityLabels: { [USER_ENTITY_ID]: 'Jay', char_mira: 'Mira' },
    })
    const pass1 = vi.fn(async () => 'STILL NOT JSON')
    const result = await memoryFoldService.foldChat({
      session: sessionWith(messages, memory),
      cast: [mira],
      persona,
      reason: 'cadence',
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
      completePass1: pass1,
    })

    expect(result.ok).toBe(false)
    expect(pass1).toHaveBeenCalledTimes(2)
    if (result.ok) return
    expect(result.retryable).toBe(true)
    expect(result.error).toMatch(/bad structure/i)
    const last = result.session.memoryV2?.lastRun
    expect(last?.state).toBe('error')
    if (last?.state !== 'error') return
    expect(last.message).toMatch(/bad structure/i)
    expect(last.detail).toMatch(/Pass 1/)
    expect(last.retryable).toBe(true)
  })
})
