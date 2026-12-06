import { describe, expect, it } from 'vitest'
import { emptyCharacter } from './models/character'
import { chatKitFromJson, emptyWorkshop, workshopFromJson } from './models/workshop'
import {
  parseChecklistJson,
  parseGapFillJson,
  parseCharacterUpdateJson,
  parsePersonaWorkshopJson,
} from './services/worldWorkshopBuilder'

describe('Creation Center polish helpers', () => {
  it('round-trips chat kit on workshop JSON', () => {
    const w = emptyWorkshop('Test')
    w.chatKit = {
      defaultLorebookEnabled: false,
      defaultAuthorsNote: 'Note',
      defaultPersonaId: 'p1',
      defaultCastOrder: ['c1'],
      autoReply: true,
    }
    w.lorebookUpdatedAtMessageCount = 12
    const again = workshopFromJson(
      JSON.parse(JSON.stringify({ ...w, messages: [] })),
    )
    expect(again.chatKit.defaultLorebookEnabled).toBe(false)
    expect(again.chatKit.defaultAuthorsNote).toBe('Note')
    expect(again.chatKit.defaultCastOrder).toEqual(['c1'])
    expect(again.lorebookUpdatedAtMessageCount).toBe(12)
    expect(chatKitFromJson(null).defaultLorebookEnabled).toBe(true)
  })

  it('parses checklist and gap-fill JSON', () => {
    expect(
      parseChecklistJson('{"items":["Missing harbor lore","Faction thin"]}'),
    ).toEqual(['Missing harbor lore', 'Faction thin'])
    const gaps = parseGapFillJson(
      JSON.stringify({
        suggestions: [
          {
            id: 'gap_1',
            gap: 'Harbor',
            entry: {
              name: 'Docks',
              keys: ['Caerwyck'],
              content: 'Misty capital docks.',
            },
          },
        ],
      }),
    )
    expect(gaps).toHaveLength(1)
    expect(gaps[0]!.entry.keys).toContain('Caerwyck')
  })

  it('parses character update without wiping greetings', () => {
    const original = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      description: 'Old',
      firstMes: 'Hello!',
      scenario: 'Keep',
      alternateGreetings: ['Alt'],
    })
    const next = parseCharacterUpdateJson(
      JSON.stringify({
        data: {
          name: 'Mira',
          description: 'New scout',
          personality: 'Wry',
          mes_example: '<START>',
          first_mes: 'Should not apply',
          scenario: 'Should not apply',
        },
      }),
      original,
    )
    expect(next.description).toBe('New scout')
    expect(next.firstMes).toBe('Hello!')
    expect(next.scenario).toBe('Keep')
    expect(next.alternateGreetings).toEqual(['Alt'])
  })

  it('parses workshop persona JSON', () => {
    const p = parsePersonaWorkshopJson(
      '{"name":"Oswin","appearance":"Tall","goals":"Freedom"}',
      { preferredId: 'p1', fallbackName: 'User' },
    )
    expect(p.id).toBe('p1')
    expect(p.name).toBe('Oswin')
    expect(p.appearance).toBe('Tall')
    expect(p.goals).toBe('Freedom')
  })
})
