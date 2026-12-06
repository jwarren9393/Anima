import type { Character } from '../models/character'
import type { Persona } from '../models/persona'
import {
  dataMap,
  extractJsonObject,
  strField,
} from '../utils/jsonReply'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_CHARACTER_BUILD } from './settingsService'

const SLIM_CHARACTER_SHAPE = `{
  "spec": "chara_card_v2",
  "spec_version": "2.0",
  "data": {
    "name": "Character Name",
    "description": "appearance, role, and factual backstory only",
    "personality": "temperament, speech style, and behavior only",
    "mes_example": "<START>\\n{{user}}: ...\\n{{char}}: ...",
    "creator_notes": "brief notes for the card author",
    "tags": ["tag1", "tag2"]
  }
}`

const SLIM_CHARACTER_RULES = `Generate ONLY: name, description, personality, mes_example, creator_notes, tags.
Do NOT output scenario, first_mes, alternate_greetings, system_prompt, or post_history_instructions.
description = appearance/role/factual backstory; personality = temperament/speech/behavior — never duplicate facts.`

const SLIM_PERSONA_SHAPE = `{
  "name": "Display name",
  "description": "identity, title, occupation, and role",
  "appearance": "physical features and clothing",
  "personality": "traits, habits, speech style",
  "background": "history, relationships, abilities",
  "goals": "motives, fears, loyalties"
}`

function formatCharacterCard(c: Character): string {
  return JSON.stringify(
    {
      name: c.name,
      description: c.description ?? '',
      personality: c.personality ?? '',
      mes_example: c.mesExample ?? '',
    },
    null,
    2,
  )
}

function formatPersona(p: Persona): string {
  return JSON.stringify(
    {
      name: p.name,
      description: p.description ?? '',
      appearance: p.appearance ?? '',
      personality: p.personality ?? '',
      background: p.background ?? '',
      goals: p.goals ?? '',
    },
    null,
    2,
  )
}

export function buildPlainEnglishCharacterExportMessages(options: {
  userBrief: string
  characterName?: string
  buildPromptNote?: string
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() || DEFAULT_CHARACTER_BUILD.promptNote
  const brief = options.userBrief.trim()
  if (!brief) throw new Error('Describe the character first.')
  const name = options.characterName?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `You convert plain-English character notes into ONE SillyTavern Character Card V2 JSON object for Anima.

Guidance note (follow closely):
${guidance}

${name ? `Suggested name: ${name}\n` : ''}Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Prefer this shape:
${SLIM_CHARACTER_SHAPE}
${SLIM_CHARACTER_RULES}
- Invent only what is needed for a usable card. Keep fields concise.
- Do not sanitize or moralize.`,
    },
    {
      role: 'user',
      content: `Turn these character notes into a full slim character card:\n\n${brief}`,
    },
  ]
}

export function buildPlainEnglishCharacterUpdateMessages(options: {
  existing: Character
  userBrief: string
  buildPromptNote?: string
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() || DEFAULT_CHARACTER_BUILD.promptNote
  const brief = options.userBrief.trim()
  if (!brief) throw new Error('Describe what to change first.')
  const name = options.existing.name.trim() || 'Character'
  return [
    {
      role: 'system',
      content: `You update ONE existing SillyTavern Character Card for Anima using plain-English change notes.

Guidance note (follow closely):
${guidance}

Target character: ${name}

Preserve-and-merge: keep established facts unless notes revise them. Same person unless rename requested.
Update ONLY description, personality, mes_example, creator_notes, tags (and name if asked).

Prefer this shape:
${SLIM_CHARACTER_SHAPE}
Do not sanitize or moralize. Output only the JSON object.`,
    },
    {
      role: 'user',
      content: `CURRENT CHARACTER CARD:\n${formatCharacterCard(options.existing)}\n\nUser change notes:\n${brief}`,
    },
  ]
}

export function buildPlainEnglishPersonaExportMessages(options: {
  userBrief: string
  personaName?: string
  buildPromptNote?: string
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() ||
    DEFAULT_CHARACTER_BUILD.personaPromptNote
  const brief = options.userBrief.trim()
  if (!brief) throw new Error('Describe yourself first.')
  const name = options.personaName?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `You convert plain-English player notes into ONE user persona JSON for Anima (who {{user}} is — not an AI character).

Guidance note (follow closely):
${guidance}

${name ? `Suggested name: ${name}\n` : ''}Output rules:
- Reply with ONLY a single JSON object. No markdown fences.
- Shape:
${SLIM_PERSONA_SHAPE}
- Do not sanitize or moralize.`,
    },
    {
      role: 'user',
      content: `Turn these player persona notes into a full persona:\n\n${brief}`,
    },
  ]
}

export function buildPlainEnglishPersonaUpdateMessages(options: {
  existing: Persona
  userBrief: string
  buildPromptNote?: string
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() ||
    DEFAULT_CHARACTER_BUILD.personaPromptNote
  const brief = options.userBrief.trim()
  if (!brief) throw new Error('Describe what to change first.')
  const name = options.existing.name.trim() || 'User'
  return [
    {
      role: 'system',
      content: `You update ONE existing user persona for Anima using plain-English change notes.

Guidance note (follow closely):
${guidance}

Target persona: ${name}
Preserve-and-merge established facts. Shape:
${SLIM_PERSONA_SHAPE}
Output only the JSON object.`,
    },
    {
      role: 'user',
      content: `CURRENT PERSONA:\n${formatPersona(options.existing)}\n\nUser change notes:\n${brief}`,
    },
  ]
}

/** Apply slim character JSON onto a draft (leaves scenario/firstMes/etc.). */
export function applySlimCharacterJson(
  draft: Character,
  raw: string,
  mode: 'replace' | 'update',
): Character {
  const root = extractJsonObject(raw)
  const data = dataMap(root)
  const next: Character = { ...draft }
  const name = strField(data, 'name')
  if (name) next.name = name
  const description = strField(data, 'description')
  const personality = strField(data, 'personality')
  const mesExample = strField(data, 'mes_example', 'mesExample')
  if (mode === 'replace') {
    if (description) next.description = description
    if (personality) next.personality = personality
    if (mesExample) next.mesExample = mesExample
  } else {
    if (description) next.description = description
    if (personality) next.personality = personality
    if (mesExample) next.mesExample = mesExample
  }
  return next
}

export function applyPersonaJson(draft: Persona, raw: string): Persona {
  const data = dataMap(extractJsonObject(raw))
  return {
    ...draft,
    name: strField(data, 'name') || draft.name,
    description: strField(data, 'description') || draft.description,
    appearance: strField(data, 'appearance') || draft.appearance,
    personality: strField(data, 'personality') || draft.personality,
    background: strField(data, 'background') || draft.background,
    goals: strField(data, 'goals') || draft.goals,
  }
}
