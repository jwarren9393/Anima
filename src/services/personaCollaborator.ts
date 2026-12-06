import type { Persona } from '../models/persona'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_GUIDANCE_NOTE } from './settingsService'

export type PersonaWandField =
  | 'description'
  | 'appearance'
  | 'personality'
  | 'background'
  | 'goals'

const LABELS: Record<PersonaWandField, string> = {
  description: 'Identity and role',
  appearance: 'Appearance',
  personality: 'Personality',
  background: 'Background',
  goals: 'Goals and motivations',
}

const PURPOSES: Record<PersonaWandField, string> = {
  description:
    'Who {{user}} is — identity, title, occupation, role in the setting.',
  appearance: 'Physical features, clothing, distinguishing details.',
  personality: 'Traits, habits, temperament, and speech style.',
  background: 'History, relationships, abilities, and important facts.',
  goals: 'Motives, fears, loyalties, conflicts, and what they want.',
}

function valueFor(draft: Persona, field: PersonaWandField): string {
  return (draft[field] as string | undefined) ?? ''
}

function contextBlock(draft: Persona, exclude: PersonaWandField): string {
  const lines: string[] = []
  if (draft.name.trim()) lines.push(`Name: ${draft.name.trim()}`)
  for (const field of Object.keys(LABELS) as PersonaWandField[]) {
    if (field === exclude) continue
    const v = valueFor(draft, field).trim()
    if (v) lines.push(`${LABELS[field]}:\n${v}`)
  }
  return lines.join('\n\n')
}

export function buildPersonaWandMessages(options: {
  field: PersonaWandField
  draft: Persona
  guidanceNote?: string
}): ChatMessageMap[] {
  const { field, draft } = options
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const current = valueFor(draft, field).trim()
  const other = contextBlock(draft, field)

  const system = `You are an AI collaborator helping write a user persona for a private roleplay app called Anima (who {{user}} is — not an AI character card).

Guidance note (follow closely):
${guidance}

Target field: ${LABELS[field]}
${PURPOSES[field]}

Write NEW text for that field only. The app will APPEND your reply below whatever is already there.
Output plain field text only — no preamble or field labels.

Expansion level:
Light — a short useful addition (a few sentences).`

  const user = [
    other
      ? `Current persona (other filled fields):\n${other}`
      : 'No other persona fields are filled yet.',
    '',
    `Target field: ${LABELS[field]}`,
    current
      ? `Current draft:\n${current}\n\nExpand or refine; produce new text to append.`
      : 'The target field is empty. Invent fitting content.',
  ].join('\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function appendGenerated(existing: string, generated: string): string {
  const addition = generated.trim()
  if (!addition) return existing
  const base = existing.trimEnd()
  if (!base) return addition
  return `${base}\n\n${addition}`
}

export function applyPersonaWand(
  draft: Persona,
  field: PersonaWandField,
  generated: string,
): Persona {
  const next = appendGenerated(valueFor(draft, field), generated)
  return { ...draft, [field]: next }
}
