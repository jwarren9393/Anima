/**
 * Living Memory Phase 3 — prompt injection, adjacent engines, Roadway no-op.
 * docs/memory-system.md §13–15, §20 Phase 3 matrix.
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db/animaDb'
import { emptyCharacter, type Character } from './models/character'
import type { ChatMessage, ChatSession } from './models/chat'
import {
  DEFAULT_MEMORY_SETTINGS,
  emptyChatMemoryState,
  USER_ENTITY_ID,
  type ChatMemoryState,
  type CanonFact,
  type MemoryEpisode,
} from './models/memoryV2'
import { PLAIN_USER_PERSONA } from './models/persona'
import { ChatContextService } from './services/chatContextService'
import { chatTurnService } from './services/chatTurnService'
import { LorebookService } from './services/lorebookService'
import {
  buildJoinerOnboardingBlock,
  buildLivingMemoryPrompt,
  buildLoreMemoryHaystack,
  filterSpeakersByPresence,
  LIVING_MEMORY_PRECEDENCE,
  NOW_CHECKPOINT_HEADER,
  rankCanonFacts,
  speakerCanKnowCanon,
  speakerCanSeeEpisode,
  speakersCanKnowCanon,
  speakersCanSeeEpisode,
} from './services/memoryPromptService'
import { PresenceService } from './services/presenceService'
import { RoadwayService } from './services/roadwayService'

const alice: Character = emptyCharacter({ id: 'char_alice', name: 'Alice' })
const bob: Character = emptyCharacter({ id: 'char_bob', name: 'Bob' })
const charlie: Character = emptyCharacter({
  id: 'char_charlie',
  name: 'Charlie',
})

function fact(partial: Partial<CanonFact> & Pick<CanonFact, 'id' | 'text'>): CanonFact {
  return {
    type: 'event',
    knownBy: 'public',
    importance: 3,
    status: 'open',
    entities: [],
    sourceMessageIds: ['msg_1'],
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
    lastMentionedFold: 1,
    ...partial,
  }
}

function episode(
  partial: Partial<MemoryEpisode> & Pick<MemoryEpisode, 'id' | 'title' | 'synopsis'>,
): MemoryEpisode {
  return {
    startMessageId: 'msg_1',
    endMessageId: 'msg_2',
    entities: [],
    presentEntityIds: [],
    visibility: 'public',
    createdAt: '2026-12-07T00:00:00.000Z',
    ...partial,
  }
}

function sampleMemory(overrides: Partial<ChatMemoryState> = {}): ChatMemoryState {
  return emptyChatMemoryState({
    coveredThroughMessageId: 'msg_2',
    foldCount: 2,
    entityLabels: {
      [USER_ENTITY_ID]: 'Jay',
      char_alice: 'Alice',
      char_bob: 'Bob',
      char_charlie: 'Charlie',
    },
    canon: [
      fact({
        id: 'fact_public',
        text: 'The tavern is open late',
        knownBy: 'public',
        type: 'world',
        importance: 2,
      }),
      fact({
        id: 'fact_private_ab',
        text: 'Alice and Bob hid the letter',
        knownBy: ['char_alice', 'char_bob'],
        type: 'secret',
        importance: 5,
      }),
      fact({
        id: 'fact_faded',
        text: 'Old rumor about the bridge',
        knownBy: 'public',
        status: 'faded',
        importance: 1,
      }),
      fact({
        id: 'fact_superseded',
        text: 'Alice was injured (old)',
        knownBy: 'public',
        status: 'superseded',
        supersededById: 'fact_injury_new',
        importance: 4,
      }),
      fact({
        id: 'fact_injury_new',
        text: 'Alice recovered from the injury',
        knownBy: 'public',
        importance: 4,
      }),
    ],
    episodes: [
      episode({
        id: 'ep_public',
        title: 'Arrival at the inn',
        synopsis: 'The party reaches the inn together.',
        visibility: 'public',
        presentEntityIds: ['char_alice', 'char_bob', USER_ENTITY_ID],
      }),
      episode({
        id: 'ep_private_ab',
        title: 'Alice and Bob alone',
        synopsis: 'They plan the theft in private.',
        visibility: 'private',
        presentEntityIds: ['char_alice', 'char_bob'],
        entities: ['char_charlie'],
      }),
    ],
    now: {
      asOfMessageId: 'msg_2',
      location: 'Tavern common room',
      timeLabel: 'Evening',
      presentEntityIds: ['char_alice', 'char_bob', USER_ENTITY_ID],
      sceneSummary: 'Drinking by the fire.',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
    ...overrides,
  })
}

const budgets = {
  canonTokenBudget: 900,
  episodeTokenBudget: 600,
  joinerOnboarding: 'public' as const,
}

describe('Phase 3 — Canon / Episode scoping (Invariant 1)', () => {
  it('Alice/Bob private Canon never leaks to Charlie', () => {
    const memory = sampleMemory()
    const forCharlie = buildLivingMemoryPrompt({
      memory,
      speaker: {
        kind: 'single',
        speakerId: 'char_charlie',
        displayName: 'Charlie',
      },
      settings: budgets,
    })
    expect(forCharlie.block).toContain('tavern is open late')
    expect(forCharlie.block).not.toContain('hid the letter')
    expect(forCharlie.injectedCanonIds).not.toContain('fact_private_ab')
    expect(speakerCanKnowCanon(memory.canon[1]!, 'char_charlie')).toBe(false)
    expect(speakerCanKnowCanon(memory.canon[1]!, 'char_alice')).toBe(true)
  })

  it('Alice/Bob private Episode never leaks to Charlie even if entities mention Charlie', () => {
    const memory = sampleMemory()
    const privateEp = memory.episodes.find((e) => e.id === 'ep_private_ab')!
    expect(privateEp.entities).toContain('char_charlie')
    expect(speakerCanSeeEpisode(privateEp, 'char_charlie')).toBe(false)
    expect(speakerCanSeeEpisode(privateEp, 'char_alice')).toBe(true)

    const forCharlie = buildLivingMemoryPrompt({
      memory,
      speaker: {
        kind: 'single',
        speakerId: 'char_charlie',
        displayName: 'Charlie',
      },
      settings: budgets,
    })
    expect(forCharlie.block).not.toContain('plan the theft')
    expect(forCharlie.injectedEpisodeIds).not.toContain('ep_private_ab')
  })

  it('public Episodes still inject for absent-but-eligible speakers', () => {
    const memory = sampleMemory()
    // Charlie was not present, but episode is public → Invariant 1 allows it.
    const forCharlie = buildLivingMemoryPrompt({
      memory,
      speaker: {
        kind: 'single',
        speakerId: 'char_charlie',
        displayName: 'Charlie',
      },
      settings: budgets,
    })
    expect(speakerCanSeeEpisode(memory.episodes[0]!, 'char_charlie')).toBe(true)
    expect(forCharlie.injectedEpisodeIds).toContain('ep_public')
    expect(forCharlie.block).toContain('Arrival at the inn')
  })

  it('group-beat intersection never leaks Alice-only secrets to Bob', () => {
    const memory = sampleMemory({
      canon: [
        fact({
          id: 'fact_alice_only',
          text: 'Alice keeps a second dagger',
          knownBy: ['char_alice'],
          type: 'secret',
          importance: 5,
        }),
        fact({
          id: 'fact_both',
          text: 'Alice and Bob share a password',
          knownBy: ['char_alice', 'char_bob'],
          type: 'secret',
          importance: 4,
        }),
        fact({
          id: 'fact_pub',
          text: 'It is raining',
          knownBy: 'public',
        }),
      ],
    })
    expect(
      speakersCanKnowCanon(memory.canon[0]!, ['char_alice', 'char_bob']),
    ).toBe(false)
    expect(
      speakersCanKnowCanon(memory.canon[1]!, ['char_alice', 'char_bob']),
    ).toBe(true)

    const beat = buildLivingMemoryPrompt({
      memory,
      speaker: {
        kind: 'group',
        speakerIds: ['char_alice', 'char_bob'],
        displayName: 'Alice, Bob',
      },
      settings: budgets,
    })
    expect(beat.block).not.toContain('second dagger')
    expect(beat.block).toContain('share a password')
    expect(beat.block).toContain('raining')
  })

  it('group-beat intersection excludes private episodes not shared by all speakers', () => {
    const ep = episode({
      id: 'ep_alice_aside',
      title: 'Alice aside',
      synopsis: 'Alice whispers alone with Jay.',
      visibility: 'private',
      presentEntityIds: ['char_alice', USER_ENTITY_ID],
    })
    expect(speakersCanSeeEpisode(ep, ['char_alice', 'char_bob'])).toBe(false)
    expect(speakersCanSeeEpisode(ep, ['char_alice'])).toBe(true)
  })
})

describe('Phase 3 — faded / superseded exclusion (§13.2)', () => {
  it('excludes faded and superseded from prompts but keeps them in state', () => {
    const memory = sampleMemory()
    expect(memory.canon.some((f) => f.id === 'fact_faded')).toBe(true)
    expect(memory.canon.some((f) => f.id === 'fact_superseded')).toBe(true)

    const prompt = buildLivingMemoryPrompt({
      memory,
      speaker: {
        kind: 'single',
        speakerId: 'char_alice',
        displayName: 'Alice',
      },
      settings: budgets,
    })
    expect(prompt.block).not.toContain('Old rumor about the bridge')
    expect(prompt.block).not.toContain('Alice was injured (old)')
    expect(prompt.block).toContain('Alice recovered from the injury')
    expect(prompt.withheldFadedOrSuperseded).toBeGreaterThanOrEqual(2)
    expect(prompt.injectedCanonIds).not.toContain('fact_faded')
    expect(prompt.injectedCanonIds).not.toContain('fact_superseded')
    // State unchanged
    expect(memory.canon.find((f) => f.id === 'fact_faded')?.status).toBe('faded')
  })
})

describe('Phase 3 — Now formatting + token budgets (edge case #4)', () => {
  it('formats Now with subordinate-to-Live-Law header', () => {
    const prompt = buildLivingMemoryPrompt({
      memory: sampleMemory(),
      speaker: {
        kind: 'single',
        speakerId: 'char_alice',
        displayName: 'Alice',
      },
      settings: budgets,
    })
    expect(prompt.block).toContain(NOW_CHECKPOINT_HEADER)
    expect(prompt.block).toContain('Tavern common room')
    expect(prompt.block).toContain(LIVING_MEMORY_PRECEDENCE)
    expect(prompt.block).toContain('Do NOT mimic')
  })

  it('keeps Now even when Canon/Episode budgets are tiny', () => {
    const prompt = buildLivingMemoryPrompt({
      memory: sampleMemory(),
      speaker: {
        kind: 'single',
        speakerId: 'char_alice',
        displayName: 'Alice',
      },
      settings: {
        canonTokenBudget: 1,
        episodeTokenBudget: 1,
        joinerOnboarding: 'public',
      },
    })
    expect(prompt.block).toContain(NOW_CHECKPOINT_HEADER)
    expect(prompt.block).toContain('Tavern common room')
    expect(prompt.block).toContain('Drinking by the fire')
  })

  it('ranks userBoosted and importance before packing', () => {
    const facts = [
      fact({ id: 'a', text: 'low', importance: 1, lastMentionedFold: 1 }),
      fact({
        id: 'b',
        text: 'boosted',
        importance: 2,
        userBoosted: true,
        lastMentionedFold: 0,
      }),
      fact({ id: 'c', text: 'high', importance: 5, lastMentionedFold: 2 }),
    ]
    const ranked = rankCanonFacts(facts, { speakerIds: ['char_alice'] })
    expect(ranked.map((f) => f.id)).toEqual(['b', 'c', 'a'])
  })
})

describe('Phase 3 — joiner onboarding (B5/B6, edge case #3)', () => {
  it('public onboarding excludes private Canon and private Episodes', () => {
    const memory = sampleMemory()
    const block = buildJoinerOnboardingBlock({
      memory,
      joinerOnboarding: 'public',
      characterName: 'Charlie',
    })
    expect(block).toContain('You just entered the scene')
    expect(block).toContain('tavern is open late')
    expect(block).not.toContain('hid the letter')
    expect(block).toContain('Arrival at the inn')
    expect(block).not.toContain('plan the theft')
  })

  it('none onboarding yields empty pack', () => {
    expect(
      buildJoinerOnboardingBlock({
        memory: sampleMemory(),
        joinerOnboarding: 'none',
        characterName: 'Charlie',
      }),
    ).toBe('')
  })

  it('mid-chat joiner Living Memory force-public never injects private facts', () => {
    const prompt = buildLivingMemoryPrompt({
      memory: sampleMemory(),
      speaker: {
        kind: 'single',
        speakerId: 'char_charlie',
        displayName: 'Charlie',
      },
      settings: budgets,
      isMidChatJoiner: true,
    })
    expect(prompt.block).not.toContain('hid the letter')
    expect(prompt.block).not.toContain('plan the theft')
    expect(prompt.injectedCanonIds).not.toContain('fact_private_ab')
  })

  it('legacy filterMemoryForCharacter uses joinedAt (B5) — public only', () => {
    const presence = new PresenceService()
    const memory = `## Scene
- Location: The tower
## Ledger
- Location: Harbor
- Secret (known by Charlie): Pre-join secret wrongly tagged
- Secret (known by Alice): Alice only secret
- Event: Alice slipped the letter privately.
`
    const out = presence.filterMemoryForCharacter({
      memory,
      characterName: 'Charlie',
      userName: 'Jay',
      castNames: ['Alice', 'Bob', 'Charlie', 'Jay'],
      joinedAtMessageCount: 10,
    })
    expect(out).toContain('Harbor')
    expect(out).toContain('tower')
    expect(out).not.toContain('Pre-join secret')
    expect(out).not.toContain('Alice only')
    expect(out).not.toContain('slipped the letter')
  })
})

describe('Phase 3 — lore vs canon precedence (B8, edge case #2)', () => {
  it('lore memory haystack is public-only and bounded', () => {
    const memory = sampleMemory()
    const hay = buildLoreMemoryHaystack(memory, { maxChars: 80 })
    expect(hay).toContain('Tavern')
    expect(hay).toContain('open late')
    expect(hay).not.toContain('hid the letter')
    expect(hay.length).toBeLessThanOrEqual(80)
  })

  it('lorebookScansMemory extra haystack can trigger public keywords without private text', () => {
    const lore = new LorebookService()
    const character = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      characterBook: {
        name: 'Test',
        scan_depth: 2,
        token_budget: 500,
        entries: [
          {
            keys: ['Tavern common room'],
            content: 'World info: the tavern has a secret cellar.',
            insertion_order: 1,
            position: 'before_char',
          },
        ],
      },
    })
    const hay = buildLoreMemoryHaystack(sampleMemory())
    const inj = lore.buildInjection({
      character,
      messages: [{ id: 'm1', role: 'user', text: 'Hello.' }],
      extraScanHaystack: hay,
    })
    expect(inj.matchedCount).toBe(1)
    expect(inj.beforeChar).toContain('secret cellar')
    // Haystack itself must not have carried private Canon into the scan source.
    expect(hay).not.toContain('hid the letter')
  })

  it('exposes Living Memory precedence sentence', () => {
    expect(LIVING_MEMORY_PRECEDENCE).toContain('Living Memory wins')
    expect(LIVING_MEMORY_PRECEDENCE).toContain('Static World Info')
  })
})

describe('Phase 3 — group react presence guard (B7)', () => {
  it('filters absent cast out of proposed speakers', () => {
    const filtered = filterSpeakersByPresence({
      speakers: [alice, bob, charlie],
      presentNames: ['alice', 'bob', 'jay'],
    })
    expect(filtered.map((c) => c.id)).toEqual(['char_alice', 'char_bob'])
  })

  it('keeps original list when filtering would leave fewer than 2', () => {
    const filtered = filterSpeakersByPresence({
      speakers: [alice, bob, charlie],
      presentNames: ['alice'],
    })
    expect(filtered).toHaveLength(3)
  })

  it('honors explicit override', () => {
    const filtered = filterSpeakersByPresence({
      speakers: [alice, bob, charlie],
      presentNames: ['alice'],
      explicitOverride: true,
    })
    expect(filtered).toHaveLength(3)
  })
})

describe('Phase 3 — live-window message-ID history (B1)', () => {
  it('selectHistory skips messages through coveredThroughMessageId', () => {
    const ctx = new ChatContextService()
    const messages: ChatMessage[] = [
      { id: 'msg_1', role: 'user', text: 'covered one' },
      { id: 'msg_2', role: 'assistant', text: 'covered two' },
      { id: 'msg_3', role: 'user', text: 'live three' },
      { id: 'msg_4', role: 'assistant', text: 'live four' },
    ]
    const picked = ctx.selectHistory({
      messages,
      endExclusive: messages.length,
      memoryCoveredCount: 99, // legacy would wrongly cover everything
      historyTokenBudget: 5000,
      coveredThroughMessageId: 'msg_2',
    })
    expect(picked.map((m) => m.id)).toEqual(['msg_3', 'msg_4'])
  })

  it('null coveredThroughMessageId treats nothing as covered', () => {
    const ctx = new ChatContextService()
    const messages: ChatMessage[] = [
      { id: 'msg_1', role: 'user', text: 'a' },
      { id: 'msg_2', role: 'assistant', text: 'b' },
    ]
    const picked = ctx.selectHistory({
      messages,
      endExclusive: 2,
      memoryCoveredCount: 2,
      historyTokenBudget: 5000,
      coveredThroughMessageId: null,
    })
    expect(picked.map((m) => m.id)).toEqual(['msg_1', 'msg_2'])
  })
})

describe('Phase 3 — ChatTurnService Living Memory wiring', () => {
  beforeEach(async () => {
    await Promise.all([
      db.trash.clear(),
      db.documents.clear(),
      db.kv.clear(),
      db.blobs.clear(),
    ])
  })

  it('injects Living Memory for Alice and withholds private facts from Charlie', async () => {
    const memory = sampleMemory()
    const session: ChatSession = {
      id: 'chat_1',
      characterId: alice.id,
      title: 'Test',
      updatedAt: '2026-12-07T00:00:00.000Z',
      participantIds: [alice.id, bob.id, charlie.id],
      messages: [
        { id: 'msg_1', role: 'user', text: 'Hello' },
        {
          id: 'msg_2',
          role: 'assistant',
          text: 'Hi.',
          speakerName: 'Alice',
          speakerId: alice.id,
        },
        { id: 'msg_3', role: 'user', text: 'What now?' },
      ],
      memoryV2: memory,
    }
    const persona = { ...PLAIN_USER_PERSONA, name: 'Jay' }

    const aliceTurn = await chatTurnService.buildApiMessages({
      session,
      participants: [alice, bob, charlie],
      speakingAs: alice,
      persona,
    })
    const aliceBlob = aliceTurn.messages.map((m) => m.content).join('\n')
    expect(aliceBlob).toContain('hid the letter')
    expect(aliceBlob).toContain(NOW_CHECKPOINT_HEADER)
    expect(aliceBlob).toContain(LIVING_MEMORY_PRECEDENCE)

    const charlieTurn = await chatTurnService.buildApiMessages({
      session,
      participants: [alice, bob, charlie],
      speakingAs: charlie,
      persona,
    })
    const charlieBlob = charlieTurn.messages.map((m) => m.content).join('\n')
    expect(charlieBlob).not.toContain('hid the letter')
    expect(charlieBlob).not.toContain('plan the theft')
    expect(charlieBlob).toContain('Arrival at the inn')
  })

  it('mid-chat joiner gets onboarding notice without private pre-join facts', async () => {
    const memory = sampleMemory()
    const session: ChatSession = {
      id: 'chat_2',
      characterId: alice.id,
      title: 'Join',
      updatedAt: '2026-12-07T00:00:00.000Z',
      participantIds: [alice.id, charlie.id],
      messages: [
        { id: 'msg_1', role: 'user', text: 'Before' },
        {
          id: 'msg_2',
          role: 'assistant',
          text: 'Private beat.',
          speakerName: 'Alice',
          speakerId: alice.id,
        },
        { id: 'msg_3', role: 'user', text: 'Charlie arrives.' },
      ],
      memoryV2: memory,
      castJoinedAt: { [charlie.id]: 2 },
    }
    const turn = await chatTurnService.buildApiMessages({
      session,
      participants: [alice, charlie],
      speakingAs: charlie,
      persona: { ...PLAIN_USER_PERSONA, name: 'Jay' },
    })
    const blob = turn.messages.map((m) => m.content).join('\n')
    expect(blob).toContain('You just entered the scene')
    expect(blob).not.toContain('hid the letter')
    expect(blob).not.toContain('plan the theft')
  })

  it('groupBeatSpeakers uses intersection memory (no Alice-only leak to Bob)', async () => {
    const memory = sampleMemory({
      canon: [
        fact({
          id: 'fact_alice_only',
          text: 'Alice keeps a second dagger',
          knownBy: ['char_alice'],
          type: 'secret',
          importance: 5,
        }),
        fact({
          id: 'fact_pub',
          text: 'It is raining outside',
          knownBy: 'public',
        }),
      ],
    })
    const session: ChatSession = {
      id: 'chat_3',
      characterId: alice.id,
      title: 'Beat',
      updatedAt: '2026-12-07T00:00:00.000Z',
      participantIds: [alice.id, bob.id],
      messages: [
        { id: 'msg_1', role: 'user', text: 'React!' },
        {
          id: 'msg_2',
          role: 'assistant',
          text: 'Ok.',
          speakerName: 'Alice',
          speakerId: alice.id,
        },
      ],
      memoryV2: memory,
    }
    const turn = await chatTurnService.buildApiMessages({
      session,
      participants: [alice, bob],
      speakingAs: alice,
      persona: { ...PLAIN_USER_PERSONA, name: 'Jay' },
      groupBeatSpeakers: [alice, bob],
    })
    const blob = turn.messages.map((m) => m.content).join('\n')
    expect(blob).not.toContain('second dagger')
    expect(blob).toContain('raining outside')
  })

  it('falls back to legacy markdown memory when memoryV2 absent', async () => {
    const session: ChatSession = {
      id: 'chat_legacy',
      characterId: alice.id,
      title: 'Legacy',
      updatedAt: '2026-12-07T00:00:00.000Z',
      participantIds: [alice.id],
      messages: [{ id: 'msg_1', role: 'user', text: 'Hi' }],
      memorySummary: '## Scene\n- Location: Dock\n## Ledger\n- Location: Pier',
      memoryCoveredCount: 0,
    }
    const turn = await chatTurnService.buildApiMessages({
      session,
      participants: [alice],
      speakingAs: alice,
      persona: { ...PLAIN_USER_PERSONA, name: 'Jay' },
    })
    const blob = turn.messages.map((m) => m.content).join('\n')
    expect(blob).toContain('Memory index')
    expect(blob).toContain('Dock')
    expect(blob).not.toContain(NOW_CHECKPOINT_HEADER)
  })
})

describe('Phase 3 — Roadway disposition (locked no-op)', () => {
  it('RoadwayService still builds Paths options without touching memory types', () => {
    const roadway = new RoadwayService()
    const built = roadway.buildMessages({
      userName: 'Jay',
      characterName: 'Alice',
      recentMessages: [
        { id: '1', role: 'user', text: 'I smile.' },
        {
          id: '2',
          role: 'assistant',
          text: '*I wave.*',
          speakerName: 'Alice',
        },
      ],
    })
    expect(built[0]?.role).toBe('system')
    expect(built[0]?.content).toContain('brainstorm')
    // Sanity: defaults still exist; no Canon/Episode coupling in API surface.
    expect(DEFAULT_MEMORY_SETTINGS.joinerOnboarding).toBe('public')
    expect(typeof RoadwayService.defaultOptionCount).toBe('number')
  })
})
