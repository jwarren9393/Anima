import type { Persona } from '../models/persona'
import {
  expansionPromptInstruction,
  type FieldWandExpansion,
} from '../models/fieldWandOptions'
import { extractJsonObject, strField } from '../utils/jsonReply'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_GUIDANCE_NOTE } from './settingsService'

export const PERSONA_REWRITE_RETRY_USER =
  'Your previous reply was not valid persona JSON. ' +
  'Reply with ONLY one complete persona JSON object. No markdown fences, no preamble.'

const PERSONA_JSON_SHAPE = `{
  "name": "Display name",
  "description": "identity, title, occupation, and role",
  "appearance": "physical features and clothing",
  "personality": "traits, temperament, speech",
  "background": "history and important personal facts",
  "goals": "motivations and what they want"
}`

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
  expansion?: FieldWandExpansion
  customGuidance?: string
}): ChatMessageMap[] {
  const { field, draft } = options
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const expansion = options.expansion ?? 'light'
  const custom = options.customGuidance?.trim() ?? ''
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
${expansionPromptInstruction(expansion)}${
    custom
      ? `\n\nAdditional user direction for this fill (follow closely):\n${custom}`
      : ''
  }`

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

export function formatPersonaCardContext(draft: Persona): string {
  const lines: string[] = []
  const add = (label: string, value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    lines.push(`${label}:\n${trimmed}`)
  }
  add('Name', draft.name)
  add('Identity and role', draft.description ?? '')
  add('Appearance', draft.appearance ?? '')
  add('Personality', draft.personality ?? '')
  add('Background', draft.background ?? '')
  add('Goals', draft.goals ?? '')
  return lines.join('\n\n')
}

export function formatPersonaSourceBlock(persona: Persona): string {
  return formatPersonaCardContext(persona)
}

export function buildCompactPersonaMessages(options: {
  draft: Persona
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatPersonaCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You compact a user persona ({{user}}) for a private mobile roleplay app called Anima.

Guidance note (follow closely):
${guidance}

Goal: shorten the persona for fewer prompt tokens while keeping everything needed for good roleplay.

Hard rules:
- Keep the same player identity, voice, and established facts.
- Remove filler, repetition, and prose that does not change play.
- Put each fact in one field only (identity vs appearance vs personality vs background vs goals).
- Prefer tight bullet phrases over long paragraphs where possible.
- Aim for roughly 30–50% shorter overall when the persona is verbose.
- Do not invent new plot or moralize.
- If a field is already minimal, leave it unchanged or only lightly trim.

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Shape:
${PERSONA_JSON_SHAPE}
- Include every listed field (use empty string when intentionally blank).`,
    },
    {
      role: 'user',
      content: `CURRENT PERSONA (compact this):\n${context || '(persona is mostly empty)'}\n\nOutput the compacted persona as one JSON object. Shorter, denser, same player.`,
    },
  ]
}

export function buildExpandPersonaMessages(options: {
  draft: Persona
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatPersonaCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You expand a user persona ({{user}}) for a private mobile roleplay app called Anima.

Guidance note (follow closely):
${guidance}

Goal: enrich the persona with vivid, playable detail the writer did not have to specify. Invent interesting ideas that fit.

Hard rules:
- Keep the same player identity, names (including aliases), voice, and established facts. Do not split one person into two.
- Do NOT contradict, drop, or sanitize existing facts.
- ADD new material: appearance texture, habits, speech, abilities/powers/weaknesses, relationships, history, and goals.
- Put each fact in one field only (identity vs appearance vs personality vs background vs goals).
- Fill sparse or empty fields when you can invent fitting material.
- Aim for roughly 1.5–2× richer overall when the persona is thin; still add at least a few new concrete facts if it is already long.
- Do not moralize. Adult or dark content already present may stay and be expanded in the same register.

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Shape:
${PERSONA_JSON_SHAPE}
- Include every listed field (use empty string when intentionally blank).`,
    },
    {
      role: 'user',
      content: `CURRENT PERSONA (expand this — invent extra detail):\n${context || '(persona is mostly empty)'}\n\nOutput the expanded persona as one JSON object. Same player, more texture and ideas.`,
    },
  ]
}

export function buildCrossReferencePersonaMessages(options: {
  draft: Persona
  sourceLabel: string
  sourceBlock: string
  notes?: string
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatPersonaCardContext(options.draft)
  const notes = options.notes?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `You adapt a user persona ({{user}}) for a private mobile roleplay app called Anima.

Guidance note (follow closely):
${guidance}

Task: CROSS-REFERENCE. The SOURCE card is reference material; the TARGET is the user persona ({{user}}) you are drafting. Ground the target in the source’s shared world so both cards fit together in the same chats.

Hard rules:
- The TARGET comes first. Keep the player name (and aliases) exactly; never replace the persona with the source character.
- Keep everything already written on the persona unless it directly conflicts with a borrowed fact; resolve conflicts in favor of the persona.
- Borrow concrete shared-world facts from the SOURCE (places, factions, organizations, events, history, speech register) and re-point them at the player.
- Invent glue where the source is silent: how the player fits the same world, and optionally how they know of or cross paths with the source.
- The player is a distinct person: do NOT copy the source bio wholesale or duplicate the source identity, appearance, or voice.
- Put each fact in one field only (identity vs appearance vs personality vs background vs goals).
- Fill sparse or empty fields with grounded material.
- Do not moralize. Match the register of the source and target cards.

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Shape:
${PERSONA_JSON_SHAPE}
- Include every listed field (use empty string when intentionally blank).`,
    },
    {
      role: 'user',
      content: [
        `SOURCE CARD (reference material — ${options.sourceLabel}):`,
        options.sourceBlock.trim() || '(source card is empty)',
        'TARGET PERSONA (draft this):',
        context ||
          '(persona is mostly empty — draft it from the source’s world)',
        notes ? `HOW THEY CONNECT (follow this):\n${notes}` : '',
        'Output the cross-referenced persona as one JSON object. Same player, grounded in the source’s world.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ]
}

/** Parse persona rewrite JSON; blank AI fields keep the original. */
export function parsePersonaRewriteJson(
  raw: string,
  original: Persona,
): Persona {
  const data = extractJsonObject(raw)
  const pick = (key: string, prev: string) => {
    const next = strField(data, key)
    return next || prev
  }
  return {
    ...original,
    name: pick('name', original.name) || original.name,
    description: pick('description', original.description ?? ''),
    appearance: pick('appearance', original.appearance ?? ''),
    personality: pick('personality', original.personality ?? ''),
    background: pick('background', original.background ?? ''),
    goals: pick('goals', original.goals ?? ''),
  }
}
