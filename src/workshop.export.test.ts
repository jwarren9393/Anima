import { describe, expect, it } from 'vitest'
import { emptyCharacter } from './models/character'
import { emptyWorkshop } from './models/workshop'
import { buildPlayWorldPlan } from './services/workshopHubService'
import {
  consolidateSlimCharacterFields,
  filterCastBioDuplicates,
  formatWorkshopTranscript,
  isTemplateCharacterCandidate,
  parseCharacterCandidatesJson,
  parseLorebookJson,
  parseWorkshopCharacterJson,
} from './services/worldWorkshopBuilder'
import { lorebookFromJson } from './models/lorebook'

describe('Creation Center export helpers', () => {
  it('formats workshop transcript as User/Assistant lines', () => {
    const text = formatWorkshopTranscript([
      { id: '1', role: 'user', text: 'A harbor city' },
      { id: '2', role: 'assistant', text: 'Call it Caerwyck.' },
    ])
    expect(text).toContain('User: A harbor city')
    expect(text).toContain('Assistant: Call it Caerwyck.')
  })

  it('parses lorebook JSON and defaults empty name', () => {
    const book = parseLorebookJson(
      JSON.stringify({
        entries: [
          {
            name: 'Harbor',
            keys: ['Caerwyck'],
            content: 'A misty dockside capital ruled by merchant houses.',
          },
        ],
      }),
    )
    expect(book.name).toBe('Workshop lorebook')
    expect(book.entries).toHaveLength(1)
    expect(book.entries[0]!.keys).toContain('Caerwyck')
  })

  it('filters lore entries that only duplicate cast bios', () => {
    const cast = [
      emptyCharacter({
        id: 'c1',
        name: 'Mira',
        description: 'Dock smuggler who owes the Tide Guild a fortune.',
        personality: 'Wry and careful in crowded markets.',
      }),
    ]
    const book = lorebookFromJson({
      name: 'Test',
      entries: [
        {
          keys: ['Mira'],
          content:
            'Dock smuggler who owes the Tide Guild a fortune. Wry and careful in crowded markets. Extra padding to clear the length floor for bio filtering.',
        },
        {
          keys: ['Tide Guild'],
          content: 'Merchant syndicate that owns the docks.',
        },
      ],
    })
    const filtered = filterCastBioDuplicates(book, cast)
    expect(filtered.entries).toHaveLength(1)
    expect(filtered.entries[0]!.keys).toContain('Tide Guild')
  })

  it('rejects template character candidates', () => {
    expect(
      isTemplateCharacterCandidate('Character Name', 'short role sentence'),
    ).toBe(true)
    expect(
      isTemplateCharacterCandidate('Mira Vale', 'Dock smuggler'),
    ).toBe(false)
  })

  it('parses character detect JSON and drops placeholders', () => {
    const list = parseCharacterCandidatesJson(
      JSON.stringify({
        characters: [
          { name: 'Character Name', summary: 'short role sentence' },
          { name: 'Mira Vale', summary: 'Dock smuggler' },
          { name: 'mira vale', summary: 'duplicate' },
        ],
      }),
    )
    expect(list).toEqual([{ name: 'Mira Vale', summary: 'Dock smuggler' }])
  })

  it('parses slim workshop character cards and strips greetings', () => {
    const character = parseWorkshopCharacterJson(
      JSON.stringify({
        spec: 'chara_card_v2',
        data: {
          name: 'Mira',
          description: 'A scout of the fog docks.',
          personality: 'A scout of the fog docks. Dry humor under stress.',
          mes_example: '<START>\n{{user}}: Hi\n{{char}}: Evening.',
          first_mes: 'Should be stripped',
          scenario: 'Also stripped',
        },
      }),
      { preferredId: 'char_test' },
    )
    expect(character.id).toBe('char_test')
    expect(character.name).toBe('Mira')
    expect(character.firstMes).toBe('')
    expect(character.scenario).toBe('')
    expect(character.personality).not.toContain('A scout of the fog docks.')
    expect(character.personality).toContain('Dry humor')
  })

  it('consolidates overlapping personality sentences', () => {
    const next = consolidateSlimCharacterFields(
      emptyCharacter({
        id: 'c1',
        name: 'A',
        description: 'Tall river witch with silver hair.',
        personality: 'Tall river witch with silver hair. Speaks softly.',
      }),
    )
    expect(next.personality).toBe('Speaks softly.')
  })

  it('builds Play this world cast from linked ids and sourceWorkshopId', () => {
    const workshop = {
      ...emptyWorkshop('Fog Harbor'),
      id: 'ws_1',
      linkedCharacterIds: ['c1'],
      exportedLorebookId: 'lore_1',
      worldSummary: 'Misty docks',
    }
    const plan = buildPlayWorldPlan({
      workshop,
      allCharacters: [
        emptyCharacter({ id: 'c1', name: 'Mira' }),
        emptyCharacter({
          id: 'c2',
          name: 'Vex',
          sourceWorkshopId: 'ws_1',
        }),
        emptyCharacter({ id: 'c3', name: 'Other' }),
      ],
      linkedLorebook: {
        id: 'lore_1',
        enabled: true,
        book: lorebookFromJson({ name: 'Harbor', entries: [] }),
      },
    })
    expect(plan.characters.map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(plan.lorebookIds).toEqual(['lore_1'])
    expect(plan.authorsNote).toBe('World context: Misty docks')
    expect(plan.sourceWorkshopId).toBe('ws_1')
  })

  it('respects chat-kit cast order, note, and lore toggle', () => {
    const workshop = {
      ...emptyWorkshop('Kit World'),
      id: 'ws_2',
      linkedCharacterIds: ['c1', 'c2'],
      exportedLorebookId: 'lore_1',
      chatKit: {
        defaultLorebookEnabled: false,
        defaultAuthorsNote: 'Custom note',
        defaultPersonaId: 'p1',
        defaultCastOrder: ['c2', 'c1'],
        autoReply: true,
      },
    }
    const plan = buildPlayWorldPlan({
      workshop,
      allCharacters: [
        emptyCharacter({ id: 'c1', name: 'A' }),
        emptyCharacter({ id: 'c2', name: 'B' }),
      ],
      linkedLorebook: {
        id: 'lore_1',
        enabled: true,
        book: lorebookFromJson({ name: 'Book', entries: [] }),
      },
    })
    expect(plan.characters.map((c) => c.id)).toEqual(['c2', 'c1'])
    expect(plan.lorebookIds).toBeNull()
    expect(plan.authorsNote).toBe('Custom note')
    expect(plan.personaId).toBe('p1')
    expect(plan.autoReply).toBe(true)
  })
})
