import { describe, expect, it } from 'vitest'
import { emptyCharacter } from '../models/character'
import { expansionPromptInstruction } from '../models/fieldWandOptions'
import { buildCharacterWandMessages } from './characterCollaborator'
import { buildLoreWandMessages } from './loreCollaborator'

describe('field wand expansion prompts', () => {
  it('embeds deep-fill instructions when chosen', () => {
    const messages = buildCharacterWandMessages({
      field: 'description',
      draft: emptyCharacter({ id: 'c1', name: 'Mira', description: 'Elf ranger.' }),
      expansion: 'deep',
      customGuidance: 'Emphasize scars and travel gear.',
    })
    const system = messages[0]!.content
    expect(system).toContain(expansionPromptInstruction('deep'))
    expect(system).toContain('Emphasize scars and travel gear.')
  })

  it('applies expansion + custom guidance to lore wands', () => {
    const messages = buildLoreWandMessages({
      field: 'content',
      draft: {
        bookName: 'Aldermere',
        name: 'Overview',
        keys: 'Aldermere',
        content: 'A kingdom.',
      },
      expansion: 'light',
      customGuidance: 'Keep it political.',
    })
    expect(messages[0]!.content).toContain(expansionPromptInstruction('light'))
    expect(messages[0]!.content).toContain('Keep it political.')
  })
})
