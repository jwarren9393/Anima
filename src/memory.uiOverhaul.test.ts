import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db/animaDb'
import { isFullBleedLayoutPath } from './components/Layout'
import { emptyCharacter } from './models/character'
import type { ChatSession } from './models/chat'
import { PLAIN_USER_PERSONA } from './models/persona'
import { emptyWorkshop, workshopCollaboratorSystemPrompt } from './models/workshop'
import {
  applyMemoryProfilePreset,
  DEFAULT_MEMORY_SETTINGS,
  detectActiveMemoryProfile,
  emptyChatMemoryState,
  MEMORY_PROFILE_PRESETS,
  USER_ENTITY_ID,
  type CanonFact,
  type ChatMemoryState,
  type MemoryEpisode,
  type MemorySettings,
} from './models/memoryV2'
import { ChatTurnService } from './services/chatTurnService'
import {
  computeMemoryTabCounts,
  DEFAULT_SORT_BY_TAB,
  deleteEpisodeFromState,
  deleteFactFromState,
  filterMemoryEpisodes,
  filterMemoryFacts,
  formatPriorityOption,
  nowMatchesFilters,
  restoreDeletedMemoryEntry,
  sortMemoryEpisodes,
  sortMemoryFacts,
} from './services/memoryCardService'
import { buildLivingMemoryPrompt, LIVING_MEMORY_PRECEDENCE } from './services/memoryPromptService'
import { PromptBuilder } from './services/promptBuilder'
import {
  getEffectiveTabSort,
  getMemoryCardUiState,
  patchMemoryCardUiState,
  resetMemoryCardUiCacheForTest,
} from './services/memoryCardUiState'

function makeFact(
  partial: Partial<CanonFact> & Pick<CanonFact, 'id' | 'text'>,
): CanonFact {
  const ts = '2026-12-08T12:00:00.000Z'
  return {
    type: 'event',
    knownBy: 'public',
    importance: 3,
    status: 'open',
    entities: [],
    sourceMessageIds: [],
    createdAt: ts,
    updatedAt: ts,
    lastMentionedFold: 0,
    ...partial,
  }
}

function makeEpisode(
  partial: Partial<MemoryEpisode> & Pick<MemoryEpisode, 'id' | 'title'>,
): MemoryEpisode {
  return {
    startMessageId: 'msg_1',
    endMessageId: 'msg_2',
    synopsis: '',
    entities: [],
    presentEntityIds: [],
    visibility: 'public',
    createdAt: '2026-12-08T12:00:00.000Z',
    ...partial,
  }
}

function sampleMemoryState(): ChatMemoryState {
  return emptyChatMemoryState({
    foldCount: 2,
    coveredThroughMessageId: 'msg_10',
    entityLabels: {
      [USER_ENTITY_ID]: 'Jay',
      char_alara: 'Alara',
      char_bram: 'Bram',
    },
    now: {
      asOfMessageId: 'msg_10',
      location: 'Lantern Pier',
      timeLabel: 'Midnight',
      presentEntityIds: ['char_alara', USER_ENTITY_ID],
      sceneSummary: 'Waiting by the moored skiff in fog.',
      updatedAt: '2026-12-08T14:00:00.000Z',
    },
    canon: [
      makeFact({
        id: 'f_thread_high',
        type: 'promise',
        text: 'Jay promised Alara to return the silver compass',
        knownBy: ['char_alara', USER_ENTITY_ID],
        entities: ['char_alara'],
        importance: 5,
        createdAt: '2026-12-08T10:00:00.000Z',
        updatedAt: '2026-12-08T13:00:00.000Z',
      }),
      makeFact({
        id: 'f_thread_low',
        type: 'goal',
        text: 'Buy rope at the market',
        knownBy: 'public',
        entities: ['char_bram'],
        importance: 2,
        createdAt: '2026-12-08T11:00:00.000Z',
        updatedAt: '2026-12-08T14:00:00.000Z',
      }),
      makeFact({
        id: 'f_secret_bram',
        type: 'secret',
        text: 'Bram hid a forged ledger under the floorboards',
        knownBy: ['char_bram'],
        entities: ['char_bram'],
        importance: 4,
        userBoosted: true,
        createdAt: '2026-12-08T09:00:00.000Z',
        updatedAt: '2026-12-08T12:00:00.000Z',
      }),
      makeFact({
        id: 'f_public_alara',
        type: 'world',
        text: 'Alara runs the harbor watch',
        knownBy: 'public',
        entities: ['char_alara'],
        importance: 3,
        createdAt: '2026-12-08T08:00:00.000Z',
        updatedAt: '2026-12-08T11:00:00.000Z',
      }),
      makeFact({
        id: 'f_resolved',
        type: 'thread',
        text: 'Find the missing oar',
        knownBy: 'public',
        status: 'resolved',
        importance: 2,
        createdAt: '2026-12-08T07:00:00.000Z',
        updatedAt: '2026-12-08T10:00:00.000Z',
      }),
      makeFact({
        id: 'f_faded',
        type: 'event',
        text: 'Rain fell earlier',
        knownBy: 'public',
        status: 'faded',
        importance: 1,
        createdAt: '2026-12-08T06:00:00.000Z',
        updatedAt: '2026-12-08T09:00:00.000Z',
      }),
    ],
    episodes: [
      makeEpisode({
        id: 'ep_1',
        title: 'Arrival at the Harbor',
        synopsis: 'Jay and Alara met on the docks.',
        presentEntityIds: ['char_alara', USER_ENTITY_ID],
        entities: ['char_alara'],
        visibility: 'public',
        sceneMeta: { location: 'Harbor Gate', timeLabel: 'Dusk' },
        createdAt: '2026-12-08T10:00:00.000Z',
      }),
      makeEpisode({
        id: 'ep_2',
        title: 'Backroom Whisper',
        synopsis: 'Bram stashed the forged ledger alone.',
        presentEntityIds: ['char_bram'],
        entities: ['char_bram'],
        visibility: 'private',
        sceneMeta: { location: 'Counting House', timeLabel: 'Night' },
        createdAt: '2026-12-08T13:00:00.000Z',
      }),
    ],
  })
}

describe('Memory Card — search, filters, and tab badge counts', () => {
  it('filters active vs faded/resolved, secrets only, and cast matches across all tabs', () => {
    const state = sampleMemoryState()

    // Active only by default excludes resolved & faded
    const activeCounts = computeMemoryTabCounts(state, {
      showResolvedFaded: false,
    })
    expect(activeCounts).toEqual({
      now: 1,
      threads: 2,
      facts: 4,
      episodes: 2,
    })

    // Including faded & resolved shows all 6 canon facts and 3 threads
    const allCounts = computeMemoryTabCounts(state, {
      showResolvedFaded: true,
    })
    expect(allCounts).toEqual({
      now: 1,
      threads: 3,
      facts: 6,
      episodes: 2,
    })

    // Secrets only narrows to private facts & private episodes, and 0 on Now
    const secretCounts = computeMemoryTabCounts(state, {
      secretsOnly: true,
      showResolvedFaded: true,
    })
    expect(secretCounts).toEqual({
      now: 0,
      threads: 1,
      facts: 2,
      episodes: 1,
    })

    // Character filter matches both public facts about Alara and secrets she knows
    const alaraFacts = filterMemoryFacts(state.canon, state, {
      castFilter: 'char_alara',
    })
    expect(alaraFacts.map((f) => f.id)).toEqual([
      'f_thread_high',
      'f_public_alara',
    ])
  })

  it('dynamically searches text, titles, character names, and tags across tabs', () => {
    const state = sampleMemoryState()

    // Multi-word query across text + character label
    const compassHits = computeMemoryTabCounts(state, { query: 'alara compass' })
    expect(compassHits).toEqual({
      now: 0,
      threads: 1,
      facts: 1,
      episodes: 0,
    })

    // Query matching Now location + scene
    expect(nowMatchesFilters(state, { query: 'lantern fog' })).toBe(true)
    expect(nowMatchesFilters(state, { query: 'forged ledger' })).toBe(false)

    // Query matching episode title/location/synopsis
    const ledgerEpisodes = filterMemoryEpisodes(state.episodes, state, {
      query: 'counting forged',
    })
    expect(ledgerEpisodes.map((e) => e.id)).toEqual(['ep_2'])
  })
})

describe('Memory Card — sorting & priority labels', () => {
  it('sorts facts by newest, chronological, importance, and character', () => {
    const state = sampleMemoryState()
    const active = filterMemoryFacts(state.canon, state, {
      showResolvedFaded: false,
    })

    expect(sortMemoryFacts(active, 'newest', state).map((f) => f.id)).toEqual([
      'f_thread_low',
      'f_thread_high',
      'f_secret_bram',
      'f_public_alara',
    ])

    expect(
      sortMemoryFacts(active, 'chronological', state).map((f) => f.id),
    ).toEqual([
      'f_public_alara',
      'f_secret_bram',
      'f_thread_high',
      'f_thread_low',
    ])

    expect(
      sortMemoryFacts(active, 'importance', state).map((f) => f.id),
    ).toEqual([
      'f_thread_high',
      'f_secret_bram',
      'f_public_alara',
      'f_thread_low',
    ])

    // By character: Alara (importance 5 then 3) before Bram (importance 4 then 2)
    expect(
      sortMemoryFacts(active, 'character', state).map((f) => f.id),
    ).toEqual([
      'f_thread_high',
      'f_public_alara',
      'f_secret_bram',
      'f_thread_low',
    ])
  })

  it('sorts episodes chronologically, newest first, and by character', () => {
    const state = sampleMemoryState()
    expect(
      sortMemoryEpisodes(state.episodes, 'newest', state).map((e) => e.id),
    ).toEqual(['ep_2', 'ep_1'])
    expect(
      sortMemoryEpisodes(state.episodes, 'chronological', state).map(
        (e) => e.id,
      ),
    ).toEqual(['ep_1', 'ep_2'])
    expect(
      sortMemoryEpisodes(state.episodes, 'character', state).map((e) => e.id),
    ).toEqual(['ep_1', 'ep_2'])
  })

  it('formats human-readable priority options', () => {
    expect(formatPriorityOption(5)).toBe('Priority: 5 · Core')
    expect(formatPriorityOption(4)).toBe('Priority: 4 · High')
    expect(formatPriorityOption(3)).toBe('Priority: 3 · Normal')
    expect(formatPriorityOption(2)).toBe('Priority: 2 · Minor')
    expect(formatPriorityOption(1)).toBe('Priority: 1 · Trivial')
  })
})

describe('Memory Card — per-chat scroll & view state persistence', () => {
  beforeEach(() => {
    resetMemoryCardUiCacheForTest()
  })

  it('persists active tab, filters, search, per-tab sort, and scroll offset per chatId', () => {
    patchMemoryCardUiState('chat_alpha', {
      activeTab: 'facts',
      searchQuery: 'compass',
      castFilter: 'char_alara',
      showResolvedFaded: true,
      secretsOnly: true,
      sortByTab: { facts: 'chronological' },
      scrollTopByTab: { facts: 420 },
    })

    const alpha = getMemoryCardUiState('chat_alpha')
    expect(alpha.activeTab).toBe('facts')
    expect(alpha.searchQuery).toBe('compass')
    expect(alpha.castFilter).toBe('char_alara')
    expect(alpha.showResolvedFaded).toBe(true)
    expect(alpha.secretsOnly).toBe(true)
    expect(getEffectiveTabSort(alpha, 'facts')).toBe('chronological')
    expect(getEffectiveTabSort(alpha, 'threads')).toBe(
      DEFAULT_SORT_BY_TAB.threads,
    )
    expect(alpha.scrollTopByTab.facts).toBe(420)

    // Other chats stay isolated
    const beta = getMemoryCardUiState('chat_beta')
    expect(beta.activeTab).toBe('now')
    expect(beta.searchQuery).toBe('')
    expect(beta.scrollTopByTab.facts).toBeUndefined()

    // Written to sessionStorage
    const raw = sessionStorage.getItem('anima_pwa_memory_card_ui_v1')
    expect(raw).toBeTruthy()
    expect(raw).toContain('chat_alpha')
    expect(raw).toContain('420')
  })
})

describe('Memory Engine Settings — one-tap Memory Profiles & plain-English UI', () => {
  it('applies Memory Profile presets without overwriting memoryModelId or customInstructions', () => {
    const base: MemorySettings = {
      ...DEFAULT_MEMORY_SETTINGS,
      memoryModelId: 'anthropic/claude-haiku-4.5',
      customInstructions: 'Track currencies carefully.',
      lorebookScansMemory: true,
      joinerOnboarding: 'none',
    }

    const deep = applyMemoryProfilePreset(base, 'deep_chronicle')
    expect(deep.memoryModelId).toBe('anthropic/claude-haiku-4.5')
    expect(deep.customInstructions).toBe('Track currencies carefully.')
    expect(deep.lorebookScansMemory).toBe(true)
    expect(deep.joinerOnboarding).toBe('none')
    expect(deep.behaviorPreset).toBe('strict_intrigue')
    expect(deep.canonTokenBudget).toBe(1300)
    expect(deep.episodeTokenBudget).toBe(900)
    expect(deep.autoFadeAfterFolds).toBe(12)
    expect(detectActiveMemoryProfile(deep)).toBe('deep_chronicle')

    const light = applyMemoryProfilePreset(deep, 'light_fast')
    expect(light.memoryModelId).toBe('anthropic/claude-haiku-4.5')
    expect(light.behaviorPreset).toBe('light_adventure')
    expect(light.foldEvery).toBe(14)
    expect(detectActiveMemoryProfile(light)).toBe('light_fast')

    const tweaked: MemorySettings = { ...light, foldEvery: 30 }
    expect(detectActiveMemoryProfile(tweaked)).toBe('custom')
    expect(MEMORY_PROFILE_PRESETS).toHaveLength(3)
  })

  it('verifies MemoryCardSheet and MemorySettingsScreen UX contracts', () => {
    const cardSrc = readFileSync(
      resolve(__dirname, 'components/MemoryCardSheet.tsx'),
      'utf8',
    )
    expect(cardSrc).toContain('fillHeight')
    expect(cardSrc).toContain('flexBody')
    expect(cardSrc).toContain('Facts & Secrets')
    expect(cardSrc).toContain('Back to top')
    expect(cardSrc).toContain('Priority guide:')
    expect(cardSrc).toContain('Show faded & resolved')
    expect(cardSrc).toContain('Secrets only')

    const settingsSrc = readFileSync(
      resolve(__dirname, 'screens/MemorySettingsScreen.tsx'),
      'utf8',
    )
    expect(settingsSrc).toContain('Browse Models')
    expect(settingsSrc).toContain('Advanced engine tuning')
    expect(settingsSrc).toContain('useState(false)')
    expect(settingsSrc).toContain('MEMORY_PROFILE_PRESETS')
    // No developer jargon left in UI copy
    expect(settingsSrc).not.toContain('keep-recent tail')
    expect(settingsSrc).not.toContain('haystack')
    expect(settingsSrc).not.toContain('uncovered messages')
    expect(settingsSrc).not.toContain('Pass 1 / Pass 2')
  })
})

describe('Memory Card — safe delete & undo without breaking fold integrity', () => {
  it('deletes facts/threads cleanly, clears dangling supersededById, and preserves fold cursor', () => {
    const base = sampleMemoryState()
    base.canon.push(
      makeFact({
        id: 'f_old',
        text: 'Old fact',
        status: 'superseded',
        supersededById: 'f_public_alara',
      }),
    )

    const { state: afterDelete, deleted } = deleteFactFromState(
      base,
      'f_public_alara',
    )
    expect(deleted?.kind).toBe('fact')
    expect(afterDelete.canon.some((f) => f.id === 'f_public_alara')).toBe(false)
    expect(
      afterDelete.canon.find((f) => f.id === 'f_old')?.supersededById,
    ).toBeUndefined()
    expect(afterDelete.coveredThroughMessageId).toBe(
      base.coveredThroughMessageId,
    )
    expect(afterDelete.foldCount).toBe(base.foldCount)
    expect(afterDelete.entityLabels).toEqual(base.entityLabels)

    const restored = restoreDeletedMemoryEntry(afterDelete, deleted!)
    expect(restored.canon.map((f) => f.id)).toEqual(base.canon.map((f) => f.id))
  })

  it('deletes stale episodes safely and restores them cleanly on Undo', () => {
    const base = sampleMemoryState()
    const { state: afterEpDelete, deleted } = deleteEpisodeFromState(base, 'ep_1')
    expect(deleted?.kind).toBe('episode')
    expect(afterEpDelete.episodes.map((e) => e.id)).toEqual(['ep_2'])
    expect(afterEpDelete.coveredThroughMessageId).toBe(
      base.coveredThroughMessageId,
    )
    expect(afterEpDelete.foldCount).toBe(base.foldCount)
    expect(afterEpDelete.canon).toEqual(base.canon)
    expect(afterEpDelete.now).toEqual(base.now)

    const restored = restoreDeletedMemoryEntry(afterEpDelete, deleted!)
    expect(restored.episodes.map((e) => e.id)).toEqual(['ep_1', 'ep_2'])
  })

  it('MemoryCardSheet exposes two-step delete confirmation and Undo restore', () => {
    const cardSrc = readFileSync(
      resolve(__dirname, 'components/MemoryCardSheet.tsx'),
      'utf8',
    )
    expect(cardSrc).toContain('Confirm delete')
    expect(cardSrc).toContain('deleteFactFromState')
    expect(cardSrc).toContain('deleteEpisodeFromState')
    expect(cardSrc).toContain('restoreDeletedMemoryEntry')
  })
})

describe('Creation Center AI scroll & worldbuilding steer', () => {
  it('excludes /settings/creation-center/ai from fullBleed overflow-hidden layout', () => {
    expect(isFullBleedLayoutPath('/settings/creation-center/ai')).toBe(false)
    expect(isFullBleedLayoutPath('/settings/creation-center/ai/')).toBe(false)
    expect(isFullBleedLayoutPath('/settings/creation-center')).toBe(false)
    expect(isFullBleedLayoutPath('/settings/creation-center/ws_123')).toBe(true)
    expect(isFullBleedLayoutPath('/chat/chat_1')).toBe(true)
  })

  it('steers Creation Center collaborator toward worldbuilding architecture over plot arcs', () => {
    const ws = emptyWorkshop('Oakhaven')
    const prompt = workshopCollaboratorSystemPrompt(ws)
    expect(prompt).toContain('worldbuilder and setting architect')
    expect(prompt).toContain('NOT a plot writer')
    expect(prompt).toContain('Do NOT pitch story arcs')
  })
})

describe('Baseline cards/lore vs Current Evolving Canon framing', () => {
  beforeEach(async () => {
    await Promise.all([
      db.trash.clear(),
      db.documents.clear(),
      db.kv.clear(),
      db.blobs.clear(),
    ])
  })

  it('frames static cards/persona/lore as Baseline / Origin Reference when Living Memory is active', async () => {
    const prompts = new PromptBuilder()
    const alara = emptyCharacter({
      id: 'char_alara',
      name: 'Alara',
      description: 'Lives in Oakhaven with her silver locket.',
      personality: 'Guarded.',
      scenario: 'First meeting at the tavern.',
    })
    const sysWithMemory = prompts.buildSystemPrompt({
      character: alara,
      userName: 'Jay',
      userPersona: 'Penniless drifter.',
      hasLivingMemory: true,
    })
    expect(sysWithMemory).toContain('Baseline / Origin Reference')
    expect(sysWithMemory).toContain('Current Evolving Canon')

    const sysWithoutMemory = prompts.buildSystemPrompt({
      character: alara,
      userName: 'Jay',
      hasLivingMemory: false,
    })
    expect(sysWithoutMemory).not.toContain('Baseline / Origin Reference')

    const memory = sampleMemoryState()
    const living = buildLivingMemoryPrompt({
      memory,
      speaker: { kind: 'single', speakerId: 'char_alara', displayName: 'Alara' },
      settings: {
        canonTokenBudget: 900,
        episodeTokenBudget: 600,
        joinerOnboarding: 'public',
      },
    })
    expect(living.block).toContain('Current Evolving Canon — Living Memory')
    expect(living.block).toContain(LIVING_MEMORY_PRECEDENCE)

    // ChatTurnService always injects Baseline framing + LIVING_MEMORY_PRECEDENCE when memoryV2 is present,
    // even if zero lorebook entries matched on this turn.
    const turn = await new ChatTurnService().buildApiMessages({
      session: {
        id: 'chat_canon_test',
        characterId: alara.id,
        title: 'Campaign',
        updatedAt: '2026-12-09T00:00:00.000Z',
        messages: [{ id: 'msg_1', role: 'user', text: 'Hey Alara.' }],
        memoryV2: memory,
      } satisfies ChatSession,
      participants: [alara],
      speakingAs: alara,
      persona: { ...PLAIN_USER_PERSONA, name: 'Jay' },
    })
    const sysMsg = turn.messages[0]?.content ?? ''
    expect(sysMsg).toContain('Baseline / Origin Reference')
    expect(sysMsg).toContain(LIVING_MEMORY_PRECEDENCE)
  })
})
