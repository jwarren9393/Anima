import {
  expansionPromptInstruction,
  type FieldWandExpansion,
} from '../models/fieldWandOptions'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_GUIDANCE_NOTE } from './settingsService'

export type LoreWandField = 'name' | 'keys' | 'content'

export type LoreEntryDraft = {
  bookName: string
  name: string
  keys: string
  content: string
}

export function buildLoreWandMessages(options: {
  field: LoreWandField
  draft: LoreEntryDraft
  guidanceNote?: string
  expansion?: FieldWandExpansion
  customGuidance?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const expansion = options.expansion ?? 'light'
  const custom = options.customGuidance?.trim() ?? ''
  const { field, draft } = options
  const label =
    field === 'name' ? 'Label' : field === 'keys' ? 'Keywords' : 'Lore content'
  const current =
    field === 'name' ? draft.name : field === 'keys' ? draft.keys : draft.content

  const system = `You help write SillyTavern World Info entries for a private app called Anima.

Guidance note (follow closely):
${guidance}

Target field: ${label}
${
  field === 'keys'
    ? 'Output a comma-separated keyword list only.'
    : field === 'name'
      ? 'Output a short entry label only.'
      : 'Write lore content that belongs in this World Info entry.'
}
The app will APPEND (or merge keywords). Output plain text only — no preamble.

Expansion level:
${expansionPromptInstruction(expansion)}${
    custom
      ? `\n\nAdditional user direction for this fill (follow closely):\n${custom}`
      : ''
  }`

  const user = [
    draft.bookName.trim() ? `Lorebook: ${draft.bookName.trim()}` : '',
    draft.name.trim() ? `Entry label: ${draft.name.trim()}` : '',
    draft.keys.trim() ? `Keywords: ${draft.keys.trim()}` : '',
    draft.content.trim() ? `Current content:\n${draft.content.trim()}` : '',
    '',
    `Target field: ${label}`,
    current.trim()
      ? `Current draft:\n${current.trim()}\n\nExpand or refine.`
      : 'The target field is empty. Invent fitting content.',
  ]
    .filter(Boolean)
    .join('\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function buildKeywordSuggestMessages(options: {
  draft: LoreEntryDraft
  guidanceNote?: string
}): ChatMessageMap[] {
  const guidance = options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const { draft } = options
  const system = `You extract SillyTavern World Info trigger keywords from lore text for Anima.

Guidance note (follow closely):
${guidance}

Hard rules:
- List concrete trigger words/phrases that would appear in chat (names, places, items, titles).
- Prefer 4–12 keywords. Avoid generic words.
- Output a comma-separated list only — no quotes, bullets, or preamble.
- Do not rewrite the lore content.`

  const user = [
    draft.bookName.trim() ? `Lorebook: ${draft.bookName.trim()}` : '',
    draft.name.trim() ? `Entry label: ${draft.name.trim()}` : '',
    draft.keys.trim()
      ? `Existing keywords (do not simply repeat these):\n${draft.keys.trim()}\n`
      : '',
    'Lore content:',
    draft.content.trim() || '(empty)',
  ]
    .filter(Boolean)
    .join('\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

function splitKeywords(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export function mergeKeywords(existing: string, suggested: string): string {
  const existingParts = splitKeywords(existing)
  const newParts = splitKeywords(suggested)
  if (!newParts.length) return existing.trim()
  if (!existingParts.length) return newParts.join(', ')
  const seen = new Set(existingParts.map((p) => p.toLowerCase()))
  const merged = [...existingParts]
  for (const part of newParts) {
    if (!seen.has(part.toLowerCase())) {
      seen.add(part.toLowerCase())
      merged.push(part)
    }
  }
  return merged.join(', ')
}

export function appendLoreGenerated(
  existing: string,
  generated: string,
  field: LoreWandField,
): string {
  const addition = generated.trim()
  if (!addition) return existing
  if (field === 'keys') return mergeKeywords(existing, addition)
  if (field === 'name') {
    const base = existing.trim()
    return base ? addition : addition
  }
  const base = existing.trimEnd()
  if (!base) return addition
  return `${base}\n\n${addition}`
}
