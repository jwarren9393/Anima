import { describe, expect, it } from 'vitest'
import {
  characterFromJson,
  characterToJson,
  emptyCharacter,
} from './models/character'
import {
  emptyLorebook,
  emptyLorebookEntry,
  lorebookFromJson,
  lorebookParseImport,
  lorebookToJson,
} from './models/lorebook'
import { personaFromJson, personaPromptText } from './models/persona'
import {
  emptyWorkshop,
  workshopCollaboratorSystemPrompt,
  workshopFromJson,
  workshopToJson,
} from './models/workshop'
import { CharacterService } from './services/characterService'
import { PersonaService } from './services/personaService'
import { estimateTokens, formatTokenBadge } from './utils/tokenEstimate'

describe('Phase 4 library models', () => {
  it('round-trips a character card', () => {
    const card = emptyCharacter({
      id: 'char_1',
      name: 'Mira',
      description: 'A scout',
      firstMes: 'Hello.',
      alternateGreetings: ['Hi again.'],
    })
    const again = characterFromJson(characterToJson(card))
    expect(again.name).toBe('Mira')
    expect(again.firstMes).toBe('Hello.')
    expect(again.alternateGreetings).toEqual(['Hi again.'])
  })

  it('imports ST-style character data wrapper', () => {
    const svc = new CharacterService()
    const cards = svc.importFromJson({
      spec: 'chara_card_v2',
      data: { name: 'Oswin', description: 'Butcher', first_mes: 'Stay.' },
    })
    expect(cards).toHaveLength(1)
    expect(cards[0]!.name).toBe('Oswin')
    expect(cards[0]!.firstMes).toBe('Stay.')
  })

  it('round-trips lorebook entries with ST keys', () => {
    const book = emptyLorebook('Aldemere')
    book.entries.push(
      emptyLorebookEntry({
        name: 'Castle',
        keys: ['castle', 'keep'],
        content: 'The keep sits on the ridge.',
        constant: false,
      }),
    )
    const json = lorebookToJson(book)
    const again = lorebookFromJson(json)
    expect(again.name).toBe('Aldemere')
    expect(again.entries[0]!.keys).toEqual(['castle', 'keep'])
    expect(again.entries[0]!.content).toContain('ridge')
  })

  it('parses lore import from character_book nest', () => {
    const book = lorebookParseImport({
      character_book: {
        name: 'Nested',
        entries: [{ keys: ['fog'], content: 'Thick fog.' }],
      },
    })
    expect(book.name).toBe('Nested')
    expect(book.entries[0]!.content).toBe('Thick fog.')
  })

  it('imports persona AI-field aliases', () => {
    const svc = new PersonaService()
    const list = svc.importFromJson({
      name: 'Jay',
      identity: 'A traveler',
      looks: 'Tall',
      backstory: 'From the coast',
      motivations: ['Find home'],
    })
    expect(list).toHaveLength(1)
    expect(list[0]!.description).toBe('A traveler')
    expect(list[0]!.appearance).toBe('Tall')
    expect(list[0]!.background).toBe('From the coast')
    expect(list[0]!.goals).toContain('Find home')
    expect(personaPromptText(list[0]!)).toContain('Identity and role')
  })

  it('round-trips workshops and builds collaborator prompt', () => {
    const ws = emptyWorkshop('Test world')
    ws.worldSummary = 'A rainy city.'
    ws.messages.push({
      id: 'msg_1',
      role: 'user',
      text: 'Invent a harbor.',
    })
    const again = workshopFromJson(workshopToJson(ws))
    expect(again.title).toBe('Test world')
    expect(again.messages).toHaveLength(1)
    const prompt = workshopCollaboratorSystemPrompt(again)
    expect(prompt).toContain('Creation Center collaborator')
    expect(prompt).toContain('rainy city')
    expect(prompt).toContain('Narrator card')
  })

  it('formats token badges', () => {
    expect(estimateTokens('abcd')).toBe(1)
    expect(formatTokenBadge(800)).toBe('~800')
    expect(formatTokenBadge(1200)).toBe('~1.2K')
  })

  it('personaFromJson tolerates missing fields', () => {
    const p = personaFromJson({ id: 'p1', name: 'A' })
    expect(p.description).toBe('')
    expect(p.avatarFileName).toBeNull()
  })
})
