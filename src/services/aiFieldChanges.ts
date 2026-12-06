/** Selective AI field review — Flutter ai_field_changes.dart (character + persona). */

import type { Character } from '../models/character'
import type { Persona } from '../models/persona'

export type AiFieldChange = {
  label: string
  before: string
  after: string
}

function changed(before: string, after: string): boolean {
  return before.trim() !== after.trim()
}

function addIfChanged(
  out: AiFieldChange[],
  label: string,
  before: string,
  after: string,
): void {
  if (!changed(before, after)) return
  out.push({ label, before: before.trim(), after: after.trim() })
}

export function compareCharacterFields(
  before: Character,
  after: Character,
): AiFieldChange[] {
  const out: AiFieldChange[] = []
  addIfChanged(out, 'Name', before.name, after.name)
  addIfChanged(out, 'Description', before.description ?? '', after.description ?? '')
  addIfChanged(out, 'Personality', before.personality ?? '', after.personality ?? '')
  addIfChanged(out, 'Scenario', before.scenario ?? '', after.scenario ?? '')
  addIfChanged(out, 'First message', before.firstMes ?? '', after.firstMes ?? '')
  addIfChanged(
    out,
    'Alternate greetings',
    (before.alternateGreetings ?? []).join('\n'),
    (after.alternateGreetings ?? []).join('\n'),
  )
  addIfChanged(out, 'Example messages', before.mesExample ?? '', after.mesExample ?? '')
  addIfChanged(out, 'System prompt', before.systemPrompt ?? '', after.systemPrompt ?? '')
  addIfChanged(
    out,
    'Post-history instructions',
    before.postHistoryInstructions ?? '',
    after.postHistoryInstructions ?? '',
  )
  return out
}

export function mergeCharacterChanges(
  before: Character,
  after: Character,
  selected: AiFieldChange[],
): Character {
  const pick = new Set(selected.map((c) => c.label))
  if (!pick.size) return before
  const field = (label: string, next: string, prev: string) =>
    pick.has(label) ? next : prev
  return {
    ...before,
    name: field('Name', after.name, before.name),
    description: field(
      'Description',
      after.description ?? '',
      before.description ?? '',
    ),
    personality: field(
      'Personality',
      after.personality ?? '',
      before.personality ?? '',
    ),
    scenario: field('Scenario', after.scenario ?? '', before.scenario ?? ''),
    firstMes: field('First message', after.firstMes ?? '', before.firstMes ?? ''),
    alternateGreetings: pick.has('Alternate greetings')
      ? (after.alternateGreetings ?? [])
      : (before.alternateGreetings ?? []),
    mesExample: field(
      'Example messages',
      after.mesExample ?? '',
      before.mesExample ?? '',
    ),
    systemPrompt: field(
      'System prompt',
      after.systemPrompt ?? '',
      before.systemPrompt ?? '',
    ),
    postHistoryInstructions: field(
      'Post-history instructions',
      after.postHistoryInstructions ?? '',
      before.postHistoryInstructions ?? '',
    ),
  }
}

export function comparePersonaFields(
  before: Persona,
  after: Persona,
): AiFieldChange[] {
  const out: AiFieldChange[] = []
  addIfChanged(out, 'Name', before.name, after.name)
  addIfChanged(
    out,
    'Identity and role',
    before.description ?? '',
    after.description ?? '',
  )
  addIfChanged(out, 'Appearance', before.appearance ?? '', after.appearance ?? '')
  addIfChanged(out, 'Personality', before.personality ?? '', after.personality ?? '')
  addIfChanged(out, 'Background', before.background ?? '', after.background ?? '')
  addIfChanged(out, 'Goals', before.goals ?? '', after.goals ?? '')
  return out
}

export function mergePersonaChanges(
  before: Persona,
  after: Persona,
  selected: AiFieldChange[],
): Persona {
  const pick = new Set(selected.map((c) => c.label))
  if (!pick.size) return before
  const field = (label: string, next: string, prev: string) =>
    pick.has(label) ? next : prev
  return {
    ...before,
    name: field('Name', after.name, before.name),
    description: field(
      'Identity and role',
      after.description ?? '',
      before.description ?? '',
    ),
    appearance: field('Appearance', after.appearance ?? '', before.appearance ?? ''),
    personality: field(
      'Personality',
      after.personality ?? '',
      before.personality ?? '',
    ),
    background: field('Background', after.background ?? '', before.background ?? ''),
    goals: field('Goals', after.goals ?? '', before.goals ?? ''),
  }
}
