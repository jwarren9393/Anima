import { describe, expect, it } from 'vitest'
import { emptyCharacter } from './models/character'
import { applyPreset, uiStyleFromJson } from './models/uiStyle'
import {
  applyPersonaJson,
  applySlimCharacterJson,
} from './services/cardBuilderService'
import { mergeKeywords } from './services/loreCollaborator'
import { extractJsonObject } from './utils/jsonReply'

describe('Gap-fill helpers', () => {
  it('extracts JSON from fenced AI replies', () => {
    const obj = extractJsonObject('Here:\n```json\n{"name":"Mira"}\n```')
    expect(obj.name).toBe('Mira')
  })

  it('applies slim character JSON without wiping firstMes', () => {
    const draft = emptyCharacter({
      id: 'c1',
      name: 'Old',
      firstMes: 'Hello!',
      description: 'old',
    })
    const next = applySlimCharacterJson(
      draft,
      JSON.stringify({
        data: {
          name: 'Mira',
          description: 'A scout',
          personality: 'Wry',
          mes_example: '<START>',
        },
      }),
      'replace',
    )
    expect(next.name).toBe('Mira')
    expect(next.description).toBe('A scout')
    expect(next.firstMes).toBe('Hello!')
  })

  it('applies persona JSON fields', () => {
    const p = applyPersonaJson(
      {
        id: 'p1',
        name: 'A',
        description: '',
        appearance: '',
        personality: '',
        background: '',
        goals: '',
      },
      '{"name":"Oswin","appearance":"Tall"}',
    )
    expect(p.name).toBe('Oswin')
    expect(p.appearance).toBe('Tall')
  })

  it('merges lore keywords without duplicates', () => {
    expect(mergeKeywords('Caerwyck, capital', 'capital, citadel')).toBe(
      'Caerwyck, capital, citadel',
    )
  })

  it('loads theme presets', () => {
    const s = applyPreset('ivory_ink')
    expect(s.palette.brightness).toBe('light')
    expect(uiStyleFromJson({ presetId: 'obsidian_gold' }).presetId).toBe(
      'obsidian_gold',
    )
  })
})
