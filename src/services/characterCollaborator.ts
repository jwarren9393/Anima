import type { Character } from '../models/character'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_GUIDANCE_NOTE } from './settingsService'

export type CharacterWandField =
  | 'description'
  | 'personality'
  | 'scenario'
  | 'firstMes'
  | 'alternateGreetings'
  | 'mesExample'
  | 'systemPrompt'
  | 'postHistoryInstructions'

const LABELS: Record<CharacterWandField, string> = {
  description: 'Description',
  personality: 'Personality',
  scenario: 'Scenario',
  firstMes: 'First message',
  alternateGreetings: 'Alternate greetings',
  mesExample: 'Example messages',
  systemPrompt: 'System prompt',
  postHistoryInstructions: 'Post-history instructions',
}

const PURPOSES: Record<CharacterWandField, string> = {
  description:
    'ST Description — physical appearance, age, role/occupation, and factual backstory only. Do NOT put temperament or speech style here.',
  personality:
    'ST Personality — temperament, values, habits, speech style, and behavior. Do NOT repeat appearance/backstory from Description.',
  scenario: 'ST Scenario — the current situation / scene context.',
  firstMes:
    'ST First Message — opening greeting. Write in-character; may use {{char}} and {{user}}.',
  alternateGreetings:
    'ST alternate_greetings — extra openings (one per line) for swiping.',
  mesExample:
    'ST mes_example — sample dialogue in <START> / {{user}}: / {{char}}: format.',
  systemPrompt:
    'ST system_prompt — optional custom system instructions. May use {{original}}.',
  postHistoryInstructions:
    'ST post_history_instructions — a short nudge after chat history.',
}

function valueFor(draft: Character, field: CharacterWandField): string {
  switch (field) {
    case 'description':
      return draft.description ?? ''
    case 'personality':
      return draft.personality ?? ''
    case 'scenario':
      return draft.scenario ?? ''
    case 'firstMes':
      return draft.firstMes ?? ''
    case 'alternateGreetings':
      return (draft.alternateGreetings ?? []).join('\n')
    case 'mesExample':
      return draft.mesExample ?? ''
    case 'systemPrompt':
      return draft.systemPrompt ?? ''
    case 'postHistoryInstructions':
      return draft.postHistoryInstructions ?? ''
  }
}

function contextBlock(draft: Character, exclude: CharacterWandField): string {
  const lines: string[] = []
  if (draft.name.trim()) lines.push(`Name: ${draft.name.trim()}`)
  for (const field of Object.keys(LABELS) as CharacterWandField[]) {
    if (field === exclude) continue
    const v = valueFor(draft, field).trim()
    if (v) lines.push(`${LABELS[field]}:\n${v}`)
  }
  return lines.join('\n\n')
}

export function buildCharacterWandMessages(options: {
  field: CharacterWandField
  draft: Character
  guidanceNote?: string
}): ChatMessageMap[] {
  const { field, draft } = options
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const current = valueFor(draft, field).trim()
  const other = contextBlock(draft, field)

  const system = `You are an AI collaborator helping write a SillyTavern-style character card for a private app called Anima.

Guidance note (follow closely):
${guidance}

Target field: ${LABELS[field]}
${PURPOSES[field]}

Write NEW text for that field only. The app will APPEND your reply below whatever is already in the field.
Output plain field text only — no quotes around the whole reply, no “here is…”, no field labels.

Expansion level:
Light — a short useful addition (a few sentences or one greeting).`

  const userParts = [
    other
      ? `Current character card (other filled fields):\n${other}`
      : 'No other character fields are filled yet. Use only the draft below.',
    '',
    `Target field: ${LABELS[field]}`,
    current
      ? `Current draft / hint in the target field:\n${current}\n\nExpand, continue, or refine based on that draft. Produce new text to append.`
      : 'The target field is empty. Invent fitting content from the card context above.',
  ]

  return [
    { role: 'system', content: system },
    { role: 'user', content: userParts.join('\n') },
  ]
}

export function appendGenerated(existing: string, generated: string): string {
  const addition = generated.trim()
  if (!addition) return existing
  const base = existing.trimEnd()
  if (!base) return addition
  return `${base}\n\n${addition}`
}

export function applyCharacterWand(
  draft: Character,
  field: CharacterWandField,
  generated: string,
): Character {
  const current = valueFor(draft, field)
  const next = appendGenerated(current, generated)
  switch (field) {
    case 'description':
      return { ...draft, description: next }
    case 'personality':
      return { ...draft, personality: next }
    case 'scenario':
      return { ...draft, scenario: next }
    case 'firstMes':
      return { ...draft, firstMes: next }
    case 'alternateGreetings':
      return {
        ...draft,
        alternateGreetings: next
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean),
      }
    case 'mesExample':
      return { ...draft, mesExample: next }
    case 'systemPrompt':
      return { ...draft, systemPrompt: next }
    case 'postHistoryInstructions':
      return { ...draft, postHistoryInstructions: next }
  }
}
