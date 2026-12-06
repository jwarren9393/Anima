import { describe, expect, it } from 'vitest'
import { emptyCharacter } from './models/character'
import {
  compareCharacterFields,
  comparePersonaFields,
  mergeCharacterChanges,
  mergePersonaChanges,
} from './services/aiFieldChanges'
import { parseCharacterRewriteJson } from './services/characterCollaborator'
import { parsePersonaRewriteJson } from './services/personaCollaborator'

describe('Card AI tools (#2)', () => {
  it('compares and merges selected character fields', () => {
    const before = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      description: 'Scout',
      personality: 'Wry',
      firstMes: 'Hi',
    })
    const after = {
      ...before,
      description: 'Fog-dock scout',
      personality: 'Dry humor',
      firstMes: 'Evening.',
    }
    const changes = compareCharacterFields(before, after)
    expect(changes.map((c) => c.label)).toEqual([
      'Description',
      'Personality',
      'First message',
    ])
    const merged = mergeCharacterChanges(
      before,
      after,
      changes.filter((c) => c.label !== 'First message'),
    )
    expect(merged.description).toBe('Fog-dock scout')
    expect(merged.personality).toBe('Dry humor')
    expect(merged.firstMes).toBe('Hi')
  })

  it('preserves blank AI rewrite fields on the original character', () => {
    const original = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      description: 'Keep me',
      personality: 'Keep personality',
      scenario: 'Keep scenario',
      firstMes: 'Keep greeting',
      alternateGreetings: ['Alt A'],
      sourceWorkshopId: 'ws_1',
    })
    const next = parseCharacterRewriteJson(
      JSON.stringify({
        data: {
          name: 'Mira Vale',
          description: 'New description',
          personality: '',
          scenario: '',
          first_mes: '',
          alternate_greetings: [],
          mes_example: 'New example',
        },
      }),
      original,
    )
    expect(next.name).toBe('Mira Vale')
    expect(next.description).toBe('New description')
    expect(next.personality).toBe('Keep personality')
    expect(next.scenario).toBe('Keep scenario')
    expect(next.firstMes).toBe('Keep greeting')
    expect(next.alternateGreetings).toEqual(['Alt A'])
    expect(next.mesExample).toBe('New example')
    expect(next.sourceWorkshopId).toBe('ws_1')
  })

  it('compares and merges selected persona fields', () => {
    const before = {
      id: 'p1',
      name: 'Oswin',
      description: 'Pilot',
      appearance: 'Tall',
      personality: 'Calm',
      background: 'Navy',
      goals: 'Home',
    }
    const after = {
      ...before,
      appearance: 'Silver hair',
      goals: 'Protect the crew',
    }
    const changes = comparePersonaFields(before, after)
    expect(changes.map((c) => c.label)).toEqual(['Appearance', 'Goals'])
    const merged = mergePersonaChanges(before, after, [changes[0]!])
    expect(merged.appearance).toBe('Silver hair')
    expect(merged.goals).toBe('Home')
  })

  it('preserves blank AI rewrite fields on the original persona', () => {
    const original = {
      id: 'p1',
      name: 'Oswin',
      description: 'Pilot',
      appearance: 'Tall',
      personality: 'Calm',
      background: 'Navy',
      goals: 'Home',
      sourceWorkshopId: 'ws_9',
    }
    const next = parsePersonaRewriteJson(
      JSON.stringify({
        name: 'Oswin Reed',
        description: '',
        appearance: 'Silver braid',
        personality: '',
        background: '',
        goals: 'Stay free',
      }),
      original,
    )
    expect(next.name).toBe('Oswin Reed')
    expect(next.description).toBe('Pilot')
    expect(next.appearance).toBe('Silver braid')
    expect(next.personality).toBe('Calm')
    expect(next.background).toBe('Navy')
    expect(next.goals).toBe('Stay free')
    expect(next.sourceWorkshopId).toBe('ws_9')
  })
})
