import type { Character } from '../models/character'
import { characterFromJson } from '../models/character'
import {
  expansionPromptInstruction,
  type FieldWandExpansion,
} from '../models/fieldWandOptions'
import { extractJsonObject, dataMap } from '../utils/jsonReply'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_GUIDANCE_NOTE } from './settingsService'
import { consolidateSlimCharacterFields } from './worldWorkshopBuilder'

export const CARD_REWRITE_MIN_MAX_TOKENS = 8192
export const CONSISTENCY_REPORT_MIN_MAX_TOKENS = 2048

export const CARD_REWRITE_RETRY_USER =
  'Your previous reply was not valid character-card JSON. ' +
  'Reply with ONLY one complete SillyTavern chara_card_v2 JSON object. ' +
  'No markdown fences, no preamble, no questions.'

const FULL_CARD_JSON_SHAPE = `{
  "spec": "chara_card_v2",
  "spec_version": "2.0",
  "data": {
    "name": "Character Name",
    "description": "appearance, background, important facts",
    "personality": "traits, speech style, motives",
    "scenario": "current situation / scene context",
    "first_mes": "opening greeting",
    "alternate_greetings": ["extra greeting 1", "extra greeting 2"],
    "mes_example": "<START>\\n{{user}}: ...\\n{{char}}: ...",
    "system_prompt": "optional custom system instructions",
    "post_history_instructions": "short nudge after chat history",
    "tags": ["tag1", "tag2"]
  }
}`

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
  expansion?: FieldWandExpansion
  customGuidance?: string
}): ChatMessageMap[] {
  const { field, draft } = options
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const expansion = options.expansion ?? 'light'
  const custom = options.customGuidance?.trim() ?? ''
  const current = valueFor(draft, field).trim()
  const other = contextBlock(draft, field)

  const system = `You are an AI collaborator helping write a SillyTavern-style character card for a private app called Anima.

Guidance note (follow closely):
${guidance}

Target field: ${LABELS[field]}
${PURPOSES[field]}

Write NEW text for that field only. Do not repeat facts already in other fields (especially between Description and Personality). The app will APPEND your reply below whatever is already in the field.
Output plain field text only — no quotes around the whole reply, no “here is…”, no field labels.

Expansion level:
${expansionPromptInstruction(expansion)}${
    custom
      ? `\n\nAdditional user direction for this fill (follow closely):\n${custom}`
      : ''
  }`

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

export function formatCharacterCardContext(draft: Character): string {
  const lines: string[] = []
  const add = (label: string, value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    lines.push(`${label}:\n${trimmed}`)
  }
  add('Name', draft.name)
  add('Description', draft.description ?? '')
  add('Personality', draft.personality ?? '')
  add('Scenario', draft.scenario ?? '')
  add('First message', draft.firstMes ?? '')
  add('Alternate greetings', (draft.alternateGreetings ?? []).join('\n'))
  add('Example messages', draft.mesExample ?? '')
  add('System prompt', draft.systemPrompt ?? '')
  add('Post-history instructions', draft.postHistoryInstructions ?? '')
  return lines.join('\n\n')
}

function rewriteOutputRules(): string {
  return `Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Prefer this shape (chara_card_v2):
${FULL_CARD_JSON_SHAPE}
- Include every listed field from the current card (use empty string or [] when a field is intentionally blank).
- Do NOT include character_book / lorebook — lore stays separate.
- Do NOT include creator_notes, creator, or character_version.`
}

export function buildConsistencyCheckMessages(options: {
  draft: Character
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatCharacterCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You review SillyTavern-style character cards for internal consistency for a private app called Anima.

Guidance note (follow closely):
${guidance}

Hard rules:
- This is a READ-ONLY report. Do not rewrite the card.
- Do not invent a new character. Critique what is given.
- Flag contradictions (age, appearance, personality, scenario, examples, system prompt, greetings).
- Note gaps that hurt roleplay continuity.
- Flag when Description and Personality repeat the same facts (wastes tokens).
- Suggest brief, optional fixes as bullet tips — not full field rewrites.
- Finish every section you start. End with a complete summary sentence.
- Keep the report focused (~600 words max) but always complete the report.
- No moralizing or refusals about adult/dark themes.`,
    },
    {
      role: 'user',
      content: `Review this character card for consistency:\n\n${context || '(card is mostly empty)'}`,
    },
  ]
}

export function buildConsistencyFixMessages(options: {
  draft: Character
  consistencyReport: string
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const report = options.consistencyReport.trim()
  if (!report) throw new Error('Consistency report is empty.')
  const context = formatCharacterCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You fix internal inconsistencies in a SillyTavern-style character card for a private app called Anima.

Guidance note (follow closely):
${guidance}

Hard rules:
- Address the issues in the consistency report below.
- Keep the same character identity unless the report requires a rename.
- Preserve established facts that are NOT contradicted. Merge fixes into the card — do not erase unrelated content.
- Resolve contradictions (age, appearance, personality, scenario, examples, system prompt, greetings) with minimal necessary edits.
- Put each fact in one field only: description = looks/role/backstory; personality = temperament/behavior/speech; mes_example = sample lines only.
- Do not invent a new character or add moralizing notes.

${rewriteOutputRules()}`,
    },
    {
      role: 'user',
      content: `CURRENT CHARACTER CARD:\n${context || '(card is mostly empty)'}\n\nCONSISTENCY REPORT (fix these issues):\n${report}\n\nOutput the corrected character card as one JSON object. Fix only what the report requires; keep everything else aligned with the current card.`,
    },
  ]
}

export function buildCompactCardMessages(options: {
  draft: Character
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatCharacterCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You compact SillyTavern-style character cards for a private mobile app called Anima.

Guidance note (follow closely):
${guidance}

Goal: shorten the card for fewer prompt tokens while keeping everything needed for good roleplay.

Hard rules:
- Keep the same character identity, voice, and established facts.
- Remove filler, repetition, and prose that does not change behavior.
- Put each fact in one field only: description = looks/role/backstory; personality = temperament/behavior/speech; mes_example = sample lines only.
- Shorten greetings and examples — keep tone, cut padding.
- Prefer tight bullet phrases over long paragraphs where possible.
- Aim for roughly 30–50% shorter overall when the card is verbose.
- Do not add moralizing notes or invent new plot.
- If a field is already minimal, leave it unchanged or only lightly trim.

${rewriteOutputRules()}`,
    },
    {
      role: 'user',
      content: `CURRENT CHARACTER CARD (compact this):\n${context || '(card is mostly empty)'}\n\nOutput the compacted character card as one JSON object. Shorter, denser, same character.`,
    },
  ]
}

export function buildExpandCardMessages(options: {
  draft: Character
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatCharacterCardContext(options.draft)
  return [
    {
      role: 'system',
      content: `You expand SillyTavern-style character cards for a private mobile app called Anima.

Guidance note (follow closely):
${guidance}

Goal: enrich the card with vivid, playable detail the writer did not have to specify. Invent interesting ideas that fit what is already on the card.

Hard rules:
- Keep the same character identity, names (including aliases), voice, and established facts. Do not split one person into two.
- Do NOT contradict, drop, or sanitize existing facts.
- ADD new material: sensory appearance, habits, speech tics, relationships, abilities/powers/weaknesses, secrets, history beats, and example lines that show the new texture.
- Put each fact in one field only: description = looks/role/backstory/powers; personality = temperament/behavior/speech; mes_example = sample lines only.
- Fill sparse or empty creative fields when you can invent fitting material. Leave system_prompt and post_history_instructions unchanged unless they already have text that needs a matching expand.
- Aim for roughly 1.5–2× richer overall when the card is thin; still add at least a few new concrete facts if it is already long.
- Do not moralize. Adult or dark content already on the card may stay and be expanded in the same register.

${rewriteOutputRules()}`,
    },
    {
      role: 'user',
      content: `CURRENT CHARACTER CARD (expand this — invent extra detail):\n${context || '(card is mostly empty)'}\n\nOutput the expanded character card as one JSON object. Same person, more texture and ideas.`,
    },
  ]
}

export function buildCrossReferenceCardMessages(options: {
  draft: Character
  sourceLabel: string
  sourceBlock: string
  notes?: string
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const context = formatCharacterCardContext(options.draft)
  const notes = options.notes?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `You adapt SillyTavern-style character cards for a private mobile app called Anima.

Guidance note (follow closely):
${guidance}

Task: CROSS-REFERENCE. The SOURCE card is reference material; the TARGET is the character card you are drafting. Ground the target in the source’s shared world so both cards fit together in the same chats.

Hard rules:
- The TARGET comes first. Keep its name (and aliases) exactly; never replace the target with the source character.
- Keep everything already written on the target unless it directly conflicts with a borrowed fact; resolve conflicts in favor of the target.
- Borrow concrete shared-world facts from the SOURCE (places, factions, organizations, events, history, speech register) and re-point them at the target.
- Invent glue where the source is silent: how the target fits the same world, and optionally how they know of or cross paths with the source.
- The target is a distinct person: do NOT copy the source bio wholesale or duplicate the source identity, appearance, or voice.
- Put each fact in one field only: description = looks/role/backstory; personality = temperament/behavior/speech; mes_example = sample lines only.
- Fill sparse or empty creative fields with grounded material. Leave system_prompt and post_history_instructions unchanged.
- Do not moralize. Match the register of the source and target cards.

${rewriteOutputRules()}`,
    },
    {
      role: 'user',
      content: [
        `SOURCE CARD (reference material — ${options.sourceLabel}):`,
        options.sourceBlock.trim() || '(source card is empty)',
        'TARGET CHARACTER CARD (draft this):',
        context ||
          '(target card is mostly empty — draft it from the source’s world)',
        notes ? `HOW THEY CONNECT (follow this):\n${notes}` : '',
        'Output the cross-referenced target card as one JSON object. Same target, grounded in the source’s world.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
  ]
}

/** Parse full-card rewrite JSON; blank AI fields keep the original (cannot erase). */
export function parseCharacterRewriteJson(
  raw: string,
  original: Character,
): Character {
  const root = extractJsonObject(raw)
  const data = dataMap(root)
  const parsed = characterFromJson({ ...data, id: original.id })
  const pick = (next: string | undefined, prev: string | undefined) => {
    const trimmed = (next ?? '').trim()
    return trimmed ? trimmed : (prev ?? '')
  }
  const alts = parsed.alternateGreetings ?? []
  const next: Character = {
    ...original,
    name: pick(parsed.name, original.name) || original.name,
    description: pick(parsed.description, original.description),
    personality: pick(parsed.personality, original.personality),
    scenario: pick(parsed.scenario, original.scenario),
    firstMes: pick(parsed.firstMes, original.firstMes),
    mesExample: pick(parsed.mesExample, original.mesExample),
    systemPrompt: pick(parsed.systemPrompt, original.systemPrompt),
    postHistoryInstructions: pick(
      parsed.postHistoryInstructions,
      original.postHistoryInstructions,
    ),
    alternateGreetings: alts.length
      ? alts
      : (original.alternateGreetings ?? []),
    characterBook: original.characterBook,
    avatarFileName: original.avatarFileName,
    sourceWorkshopId: original.sourceWorkshopId,
    temporary: original.temporary,
  }
  return consolidateSlimCharacterFields(next)
}

export function formatCharacterSourceBlock(character: Character): string {
  return formatCharacterCardContext(character)
}
