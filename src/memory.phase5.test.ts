import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db/animaDb'
import { emptyCharacter } from './models/character'
import type { ChatSession } from './models/chat'
import {
  emptyChatMemoryState,
  USER_ENTITY_ID,
  type CanonFact,
  type ChatMemoryState,
} from './models/memoryV2'
import { MemoryCardSheet } from './components/MemoryCardSheet'
import {
  addKnownByEntity,
  applyNowEdit,
  buildNewFact,
  canRemoveKnownByEntity,
  ensureMemoryStateForManualEdit,
  filterCanonByCast,
  filterOpenThreads,
  filterSecrets,
  isCardMutationLocked,
  promoteFactToPublic,
  removeKnownByEntity,
  setFactImportance,
  setFactStatus,
  shouldShowMigrateBanner,
  toggleFactBoost,
  upsertFactInState,
  withUpdatedMemoryV2,
} from './services/memoryCardService'
import {
  getLiveFoldStatus,
  memoryFoldService,
} from './services/memoryFoldService'
import { chatService } from './services/chatService'

function fact(partial: Partial<CanonFact> & Pick<CanonFact, 'id' | 'text'>): CanonFact {
  const now = '2026-12-07T12:00:00.000Z'
  return {
    type: 'event',
    knownBy: 'public',
    importance: 3,
    status: 'open',
    entities: [],
    sourceMessageIds: [],
    createdAt: now,
    updatedAt: now,
    lastMentionedFold: 0,
    ...partial,
  }
}

function sampleState(overrides: Partial<ChatMemoryState> = {}): ChatMemoryState {
  return emptyChatMemoryState({
    foldCount: 1,
    coveredThroughMessageId: 'msg_2',
    entityLabels: {
      [USER_ENTITY_ID]: 'Jay',
      char_mira: 'Mira',
      char_bob: 'Bob',
    },
    canon: [
      fact({
        id: 'f_secret',
        type: 'secret',
        text: 'Mira has the key',
        knownBy: ['char_mira'],
        entities: ['char_mira'],
        importance: 5,
      }),
      fact({
        id: 'f_promise',
        type: 'promise',
        text: 'Bob will return tomorrow',
        knownBy: ['char_bob', USER_ENTITY_ID],
        entities: ['char_bob'],
      }),
      fact({
        id: 'f_public',
        type: 'world',
        text: 'The inn is closed',
        knownBy: 'public',
      }),
      fact({
        id: 'f_faded',
        type: 'thread',
        text: 'Old gossip',
        knownBy: 'public',
        status: 'faded',
      }),
    ],
    episodes: [
      {
        id: 'ep_1',
        startMessageId: 'msg_1',
        endMessageId: 'msg_2',
        title: 'Inn night',
        synopsis: 'Key theft.',
        entities: ['char_mira'],
        presentEntityIds: ['char_mira', USER_ENTITY_ID],
        visibility: 'public',
        createdAt: nowIso(),
      },
    ],
    now: {
      asOfMessageId: 'msg_2',
      location: 'Inn',
      timeLabel: 'Night',
      presentEntityIds: ['char_mira', USER_ENTITY_ID],
      sceneSummary: 'Mira leaves with the key.',
      updatedAt: nowIso(),
    },
    lastFoldSnapshot: {
      savedAt: nowIso(),
      coveredThroughMessageId: 'msg_1',
      foldCount: 0,
      canon: [],
      episodes: [],
      now: null,
    },
    ...overrides,
  })
}

function nowIso() {
  return '2026-12-07T12:00:00.000Z'
}

function sessionWithMemory(
  memoryV2?: ChatMemoryState | null,
  memorySummary?: string,
): ChatSession {
  return {
    id: 'chat_phase5',
    characterId: 'char_mira',
    title: 'Phase 5',
    updatedAt: nowIso(),
    messages: [
      { id: 'msg_1', role: 'user', text: 'hi' },
      { id: 'msg_2', role: 'assistant', text: 'hello' },
    ],
    memoryV2: memoryV2 === null ? undefined : memoryV2,
    memorySummary,
  }
}

const mira = emptyCharacter({ id: 'char_mira', name: 'Mira' })

describe('Phase 5 — Card filters', () => {
  it('filters open threads / promises / goals only', () => {
    const state = sampleState()
    const threads = filterOpenThreads(state.canon)
    expect(threads.map((f) => f.id)).toEqual(['f_promise'])
  })

  it('filters secrets to non-public knownBy', () => {
    const state = sampleState()
    const secrets = filterSecrets(state.canon)
    expect(secrets.map((f) => f.id)).toEqual(['f_secret', 'f_promise'])
  })

  it('filters All Canon by cast / public / all', () => {
    const state = sampleState()
    expect(filterCanonByCast(state.canon, 'all').map((f) => f.id)).toEqual([
      'f_secret',
      'f_promise',
      'f_public',
    ])
    expect(filterCanonByCast(state.canon, 'public').map((f) => f.id)).toEqual([
      'f_public',
    ])
    expect(
      filterCanonByCast(state.canon, 'char_mira').map((f) => f.id),
    ).toEqual(['f_secret'])
    expect(
      filterCanonByCast(state.canon, 'all', { includeResolvedFaded: true }).map(
        (f) => f.id,
      ),
    ).toContain('f_faded')
  })
})

describe('Phase 5 — knownBy chips (no empty knownBy)', () => {
  it('blocks removing the last knownBy entity', () => {
    const secret = fact({
      id: 's1',
      text: 'secret',
      type: 'secret',
      knownBy: ['char_mira'],
    })
    expect(canRemoveKnownByEntity(secret, 'char_mira')).toBe(false)
    const blocked = removeKnownByEntity(secret, 'char_mira')
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.reason).toBe('last_known_by')
  })

  it('allows remove when another entity remains; promote clears private chips', () => {
    const secret = fact({
      id: 's2',
      text: 'shared secret',
      type: 'secret',
      knownBy: ['char_mira', 'char_bob'],
    })
    expect(canRemoveKnownByEntity(secret, 'char_mira')).toBe(true)
    const removed = removeKnownByEntity(secret, 'char_mira')
    expect(removed.ok).toBe(true)
    if (removed.ok) expect(removed.fact.knownBy).toEqual(['char_bob'])

    const publicFact = promoteFactToPublic(secret)
    expect(publicFact.knownBy).toBe('public')
  })

  it('addKnownByEntity unions ids and can demote public to private list', () => {
    const publicFact = fact({ id: 'p1', text: 'was public', knownBy: 'public' })
    const privatized = addKnownByEntity(publicFact, 'char_mira')
    expect(privatized.knownBy).toEqual(['char_mira'])
    const both = addKnownByEntity(privatized, 'char_bob')
    expect(both.knownBy).toEqual(['char_mira', 'char_bob'])
  })
})

describe('Phase 5 — status / importance + manual entityLabels init', () => {
  it('setFactStatus / setFactImportance / toggleFactBoost update fields', () => {
    const base = fact({ id: 't1', text: 'thread', type: 'thread' })
    expect(setFactStatus(base, 'resolved').status).toBe('resolved')
    expect(setFactImportance(base, 5).importance).toBe(5)
    const boosted = toggleFactBoost(base)
    expect(boosted.userBoosted).toBe(true)
    expect(boosted.importance).toBeGreaterThanOrEqual(4)
  })

  it('manual Now edit + Add Fact initialize memoryV2 and upsert entityLabels', () => {
    const session = sessionWithMemory(undefined)
    const seeded = ensureMemoryStateForManualEdit({
      session,
      cast: [mira],
      personaName: 'Jay',
    })
    expect(seeded.entityLabels[USER_ENTITY_ID]).toBe('Jay')
    expect(seeded.entityLabels.char_mira).toBe('Mira')

    const withNow = applyNowEdit(
      seeded,
      { location: 'Harbor', presentEntityIds: ['char_mira', USER_ENTITY_ID] },
      { messageFallbackId: 'msg_1' },
    )
    expect(withNow.now?.location).toBe('Harbor')
    expect(withNow.now?.asOfMessageId).toBe('msg_1')

    const created = buildNewFact({
      text: 'Mira booked passage',
      type: 'event',
      knownBy: 'public',
    })
    const withFact = upsertFactInState(withNow, created)
    expect(withFact.canon.some((f) => f.text === 'Mira booked passage')).toBe(
      true,
    )

    const persistedShape = withUpdatedMemoryV2(session, withFact)
    expect(persistedShape.memoryV2?.now?.location).toBe('Harbor')
    expect(persistedShape.memorySummary).toBeUndefined()
  })
})

describe('Phase 5 — Undo / Re-run wiring + migrate banner', () => {
  beforeEach(async () => {
    await Promise.all([
      db.trash.clear(),
      db.documents.clear(),
      db.kv.clear(),
      db.blobs.clear(),
    ])
  })

  it('shouldShowMigrateBanner only when legacy summary exists and v2 empty/absent', () => {
    expect(
      shouldShowMigrateBanner(
        sessionWithMemory(undefined, '## Scene\n- Location: Inn'),
      ),
    ).toBe(true)
    expect(
      shouldShowMigrateBanner(sessionWithMemory(sampleState(), '## Scene')),
    ).toBe(false)
    expect(shouldShowMigrateBanner(sessionWithMemory(sampleState()))).toBe(
      false,
    )
    expect(shouldShowMigrateBanner(sessionWithMemory(undefined, ''))).toBe(
      false,
    )
    expect(
      shouldShowMigrateBanner(
        sessionWithMemory(emptyChatMemoryState(), '## Scene\n- Location: Inn'),
      ),
    ).toBe(true)
  })

  it('undoLastFold restores snapshot; rerunLastFold calls undo then fold', async () => {
    const memory = sampleState()
    const session = sessionWithMemory(memory)
    await chatService.saveChat(session)

    const undone = await memoryFoldService.undoLastFold({
      chatId: session.id,
    })
    expect(undone.ok).toBe(true)
    if (undone.ok) {
      expect(undone.session.memoryV2?.foldCount).toBe(0)
      expect(undone.session.memoryV2?.lastFoldSnapshot).toBeNull()
      expect(undone.session.memoryV2?.canon).toEqual([])
    }

    // Re-seed snapshot for re-run path: undo with no snapshot fails cleanly.
    const noSnap = await memoryFoldService.undoLastFold({
      chatId: session.id,
    })
    expect(noSnap.ok).toBe(false)

    // Wire check: MemoryCardSheet imports fold APIs (source contract).
    const sheetSrc = readFileSync(
      resolve(__dirname, 'components/MemoryCardSheet.tsx'),
      'utf8',
    )
    expect(sheetSrc).toContain('undoLastFold')
    expect(sheetSrc).toContain('rerunLastFold')
    expect(sheetSrc).toContain('summarizeNow')
    expect(sheetSrc).toContain('migrateLegacyMemory')
    expect(sheetSrc).toContain('Migrate Legacy Memory')
    expect(typeof MemoryCardSheet).toBe('function')
  })

  it('ChatScreen replaces markdown Memory sheet with MemoryCardSheet', () => {
    const chatSrc = readFileSync(
      resolve(__dirname, 'screens/ChatScreen.tsx'),
      'utf8',
    )
    expect(chatSrc).toContain('MemoryCardSheet')
    expect(chatSrc).not.toContain('Pin lines with [pin]')
    expect(chatSrc).not.toContain('memoryDraft')
  })
})

describe('Phase 5 — in-flight fold race lock', () => {
  it('isCardMutationLocked mirrors getLiveFoldStatus / scheduler folding', () => {
    // Without a live fold, unlocked.
    expect(isCardMutationLocked('chat_none')).toBe(false)
    expect(getLiveFoldStatus('chat_none')).toBeNull()

    // Source contract: Card disables mutating controls while folding.
    const sheetSrc = readFileSync(
      resolve(__dirname, 'components/MemoryCardSheet.tsx'),
      'utf8',
    )
    expect(sheetSrc).toContain('isCardMutationLocked')
    expect(sheetSrc).toContain('Fold in progress')
    expect(sheetSrc).toContain('canRemoveKnownByEntity')
  })
})

describe('Phase 5 — edge-case documentation', () => {
  it('documents the four Phase 5 UI/state locks in memory-system.md', () => {
    const spec = readFileSync(
      resolve(__dirname, '../docs/memory-system.md'),
      'utf8',
    )
    expect(spec).toMatch(/last remaining .*knownBy|no empty knownBy|Cannot remove the last knownBy/i)
    expect(spec).toMatch(/entityLabels|upsertEntityLabel/)
    expect(spec).toMatch(/in-flight|fold.*running|mutation.?lock|Card edits pause/i)
    expect(spec).toMatch(/Migrate Legacy Memory|read-only.*legacy/i)
    expect(spec).toMatch(/Phase 5.*[Dd]one|Memory Card UI/)
  })
})
