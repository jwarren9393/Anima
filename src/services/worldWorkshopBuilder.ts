/**
 * Creation Center export prompts + parsers (Flutter WorldWorkshopBuilder).
 * Lorebook / slim character cards from workshop transcript — review-before-save
 * lives in the UI; this module only builds messages and cleans model output.
 */

import type { Character } from '../models/character'
import { characterFromJson, emptyCharacter } from '../models/character'
import type { ChatMessage } from '../models/chat'
import { isAssistant, isUser, messageDisplayText } from '../models/chat'
import {
  emptyLorebook,
  emptyLorebookEntry,
  lorebookEntryFromJson,
  lorebookEntryToJson,
  lorebookParseImport,
  lorebookToJson,
  type Lorebook,
  type LorebookEntry,
} from '../models/lorebook'
import { extractJsonObject, strField } from '../utils/jsonReply'
import type { ChatMessageMap } from './nanogptService'
import { DEFAULT_CHARACTER_BUILD, DEFAULT_GUIDANCE_NOTE } from './settingsService'

export const WORKSHOP_EXPORT_MIN_MAX_TOKENS = 8192

export type WorkshopCharacterCandidate = {
  name: string
  summary: string
}

export type WorkshopCardMergeDepth = 'standard' | 'enrich'

const CHARACTER_LIST_EXAMPLE = `{
  "characters": [
    {"name": "Mira Vale", "summary": "Dock smuggler who owes the Tide Guild"},
    {"name": "Captain Vex", "summary": "Hard-eyed night watch commander"}
  ]
}`

const SLIM_CHARACTER_SHAPE = `{
  "spec": "chara_card_v2",
  "spec_version": "2.0",
  "data": {
    "name": "Character Name",
    "description": "appearance, role, and factual backstory only",
    "personality": "temperament, speech style, and behavior only",
    "mes_example": "<START>\\n{{user}}: ...\\n{{char}}: ...",
    "creator_notes": "brief notes for the card author",
    "tags": ["tag1", "tag2"],
    "creator": "Anima Creation Center",
    "character_version": "1"
  }
}`

const FIELD_SPLIT_STANDARD = `FIELD SPLIT (token efficiency — critical):
- description = physical appearance, supernatural powers/abilities, weaknesses,
  role/occupation, and factual backstory (who they are on paper).
- personality = temperament, values, habits, speech style, and how they behave
  in scenes — not a repeat of description.
- Put each fact in ONE field only. Never copy the same sentence into both fields.
- If a detail could fit both, choose: facts/history/powers → description;
  behavior/voice → personality.
- Keep each field 2–4 sentences unless enrich mode or the guidance note says otherwise.
- mes_example = short RP sample only (not a third copy of bio text).`

const FIELD_SPLIT_ENRICH = `FIELD SPLIT (enrich mode — use the full token budget):
- description = appearance, anatomy, supernatural/divine powers, weaknesses,
  role, occupation, and factual backstory. Include EVERY power, trait, and
  physical detail from the workshop — nothing important may be omitted.
- personality = temperament, speech rhythm, habits, seduction style, and how
  they behave in scenes — not a repeat of description.
- Put each fact in ONE field only; split facts/powers → description, behavior → personality.
- Use multiple sentences or short paragraphs per field when the source is rich.
- mes_example = at least one substantive RP exchange in this character's voice.`

const LOREBOOK_SCOPE_RULES = `LOREBOOK SCOPE (critical — Anima uses separate character cards):
- This lorebook is WORLD INFO only: places, factions, rules, items, history,
  events, organizations, magic/tech systems, locations, and minor NPCs.
- Do NOT create lore entries that duplicate full character cards for main cast
  members who have or will get playable character cards — their description and
  personality live on the card, not in World Info.
- For playable cast: at most one short cross-reference entry ONLY when world
  context must mention them (e.g. keys: faction name; content: 1–2 sentences on
  the guild, not a character biography). Never use a cast member's name as the
  only keyword for a full bio entry.
- NPCs with no character card may get a focused lore entry (role + 2–3 facts).
- Prefer keyword triggers that will appear naturally in chat (place names,
  faction names, artifact names) — not character names alone.`

const ALIAS_IDENTITY_RULES = `IDENTITY / ALIAS RULES (critical):
- One person with multiple names (public name, true name, alias, divine name,
  nickname, title) is ONE identity — never list them as separate people.
- Example: "Marlon Williams (true name Oniasis)" = ONE entry named for how they
  are primarily known in play; mention other names in the summary field.
- Secret identities, god names, and mortal guises of the same being = ONE entry.
- Only split into multiple entries when the source clearly describes different
  individuals who are not the same person.`

export const LOREBOOK_EXPORT_RETRY_USER =
  'Your previous reply was not valid lorebook JSON. ' +
  'Reply with ONLY one complete JSON object using the schema from the system ' +
  'message. No markdown fences, no preamble, no questions, no explanation.'

export const CHARACTER_DETECT_RETRY_USER =
  'Your previous reply was not valid character-list JSON, or it used ' +
  'placeholder schema text instead of real names from the conversation. ' +
  'Reply with ONLY one JSON object listing actual characters: ' +
  '{"characters":[{"name":"Real Name","summary":"short role sentence"}]} ' +
  'No markdown fences, no preamble, no questions.'

export const CHARACTER_EXPORT_RETRY_USER =
  'Your previous reply was not valid character-card JSON. ' +
  'Reply with ONLY one complete SillyTavern chara_card_v2 JSON object. ' +
  'No markdown fences, no preamble, no questions.'

function fieldSplit(depth: WorkshopCardMergeDepth): string {
  return depth === 'enrich' ? FIELD_SPLIT_ENRICH : FIELD_SPLIT_STANDARD
}

export function formatWorkshopTranscript(conversation: ChatMessage[]): string {
  const lines: string[] = []
  for (const message of conversation) {
    if (!isUser(message) && !isAssistant(message)) continue
    const who = isUser(message) ? 'User' : 'Assistant'
    const text = messageDisplayText(message).trim()
    if (!text) continue
    lines.push(`${who}: ${text}`, '')
  }
  return lines.join('\n').trim()
}

export function formatLorebookContext(book: Lorebook | null | undefined): string {
  if (!book) return ''
  return JSON.stringify(lorebookToJson(book), null, 2)
}

export function formatWorkshopCastForLoreExport(cast: Character[]): string {
  if (!cast.length) return ''
  const lines = [
    'WORKSHOP CAST (already have or will get character cards — do NOT duplicate ' +
      'these people as full lorebook bio entries):',
  ]
  for (const character of cast) {
    const name = character.name.trim()
    if (!name) continue
    const role = (character.description ?? '').trim()
    if (!role) {
      lines.push(`- ${name}`)
    } else {
      const short =
        role.length > 120 ? `${role.slice(0, 117).trimEnd()}…` : role
      lines.push(`- ${name} — ${short}`)
    }
  }
  if (lines.length <= 1) return ''
  return `${lines.join('\n')}\n`
}

/** Longest recent assistant draft (≥400 chars) becomes primary export source. */
export function formatLatestWorkshopDraftBlock(
  conversation: ChatMessage[],
): string {
  if (!conversation.length) return ''
  const window =
    conversation.length > 10
      ? conversation.slice(conversation.length - 10)
      : conversation
  let best: ChatMessage | null = null
  let bestLen = 0
  for (const message of window) {
    if (!isAssistant(message)) continue
    const len = messageDisplayText(message).trim().length
    if (len > bestLen) {
      bestLen = len
      best = message
    }
  }
  if (!best || bestLen < 400) return ''
  return (
    'PRIMARY WORKSHOP DRAFT (authoritative — include ALL of this detail in the export):\n' +
    `${messageDisplayText(best).trim()}\n\n`
  )
}

export function formatSeedEntriesForExport(entries: LorebookEntry[]): string {
  if (!entries.length) return ''
  const lines = [
    'USER-SELECTED GAP-FILL ENTRIES (include in the lorebook — keep wording, ' +
      'merge with related workshop content if needed):',
  ]
  for (const entry of entries) {
    lines.push('', JSON.stringify(lorebookEntryToJson(entry), null, 2))
  }
  return `${lines.join('\n')}\n\n`
}

function enrichMergeRules(depth: WorkshopCardMergeDepth): string {
  if (depth !== 'enrich') return ''
  return `
ENRICH MODE (important):
- The card may already look complete — still ADD relevant workshop details that are missing (powers, abilities, weaknesses, anatomy, relationships, sensory beats, backstory fragments, speech quirks, goals, secrets, divine traits, etc.).
- Use the full token budget from the guidance note. Do not summarize rich workshop drafts into short blurbs.
- Do not shorten fields unless the workshop explicitly revises them shorter.
- Prefer concrete workshop facts over generic padding.
`
}

export function buildLorebookExportMessages(options: {
  conversation: ChatMessage[]
  guidanceNote?: string
  sourceLorebook?: Lorebook | null
  worldSummary?: string
  workshopCast?: Character[]
  seedEntries?: LorebookEntry[]
}): ChatMessageMap[] {
  const guidance =
    options.guidanceNote?.trim() || DEFAULT_GUIDANCE_NOTE
  const isUpdate = !!options.sourceLorebook
  const system = `You convert a world-building conversation into one SillyTavern-compatible
World Info lorebook JSON object for the Anima app.

Guidance note (follow closely):
${guidance}

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Do NOT ask questions or offer to draft later — output the complete lorebook now.
- Shape:
{
  "name": "short book title",
  "description": "one-line summary",
  "scan_depth": 4,
  "token_budget": 512,
  "recursive_scanning": false,
  "entries": [
    {
      "name": "optional label",
      "keys": ["keyword", "alias"],
      "secondary_keys": [],
      "content": "lore text injected when keys match",
      "enabled": true,
      "constant": false,
      "selective": false,
      "insertion_order": 100,
      "priority": 10,
      "case_sensitive": false,
      "position": "before_char",
      "comment": ""
    }
  ]
}
- Create useful keyword entries (places, factions, rules, items, events).
- Prefer several focused entries over one giant dump.
- Use "constant": true only for a short always-on overview if helpful.
- keys should be words/phrases that would appear in chat to trigger the entry.
- content should be raw lore text (not JSON). Do not sanitize or moralize.

${LOREBOOK_SCOPE_RULES}`

  const source = formatLorebookContext(options.sourceLorebook)
  const castBlock = formatWorkshopCastForLoreExport(options.workshopCast ?? [])
  const seedBlock = formatSeedEntriesForExport(options.seedEntries ?? [])
  const summary = options.worldSummary?.trim() ?? ''
  const summaryBlock = summary ? `World summary:\n${summary}\n\n` : ''
  const updateRules = isUpdate
    ? `
UPDATE MODE (linked lorebook present):
- This is an UPDATE, not a blank slate. Preserve existing entry IDs, extensions,
  and settings unless the workshop explicitly asks to remove them.
- ADD new world entries (places, factions, rules, items) established in the
  workshop but missing from the current book — not duplicate character bios.
- REMOVE or shorten lore entries that only repeat character-card bios for cast
  members listed below (world context may stay if keyed on factions/places).
- REVISE existing entries when the chat updates or contradicts older lore —
  prefer workshop conversation and world summary over stale book text.
- Resolve contradictions by aligning the book with the latest workshop canon.
`
    : ''

  const user = `${summaryBlock}${castBlock ? `${castBlock}\n` : ''}${seedBlock}${
    source
      ? `This is the current linked lorebook. Preserve its entries, IDs, settings, and
extensions unless the conversation explicitly asks to change or remove them:

${source}

${updateRules}
`
      : ''
  }Turn this workshop conversation into one complete lorebook JSON object:

${formatWorkshopTranscript(options.conversation)}`.trim()

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function buildCharacterDetectMessages(options: {
  conversation: ChatMessage[]
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  existingCast?: Character[]
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() || DEFAULT_CHARACTER_BUILD.promptNote
  const system = `You scan a world-building conversation and list distinct characters who are
developed enough to become playable SillyTavern-style character cards.

Guidance note (follow closely):
${guidance}

Include:
- Named people / beings the user clearly wants as characters
- Recurring figures with personality, role, or backstory

Skip:
- Vague crowd mentions with no identity
- Pure places, factions, or items (unless they are also a person/being)
- Characters who already have cards in the workshop cast list below

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Do NOT ask questions or offer to draft later — output the character list now.
- Use REAL names from the conversation below — never copy schema placeholder text.
- Example shape (fill with actual people from the transcript; names are illustrative only):
${CHARACTER_LIST_EXAMPLE}
${ALIAS_IDENTITY_RULES}
- If none qualify, return {"characters":[]}.`

  const source = formatLorebookContext(options.sourceLorebook)
  const castBlock = formatWorkshopCastForLoreExport(options.existingCast ?? [])
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  const user = `${castBlock ? `${castBlock}\n` : ''}${
    source
      ? `Use this linked lorebook as source material:

${source}

`
      : ''
  }${draft}List playable characters from the linked lorebook and workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim()

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function buildPersonaDetectMessages(options: {
  conversation: ChatMessage[]
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  existingCast?: Character[]
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() ||
    DEFAULT_CHARACTER_BUILD.personaPromptNote
  const source = formatLorebookContext(options.sourceLorebook)
  const castBlock = formatWorkshopCastForLoreExport(options.existingCast ?? [])
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  return [
    {
      role: 'system',
      content: `You scan a world-building conversation and list who the HUMAN PLAYER might
portray in roleplay (their persona / {{user}} identity).

Guidance note (follow closely):
${guidance}

Include:
- The player character identity developed in the workshop (who {{user}} is)
- Recurring figures clearly meant as the player's role, not NPCs they only talk to

Skip:
- NPCs the player will not portray
- Pure places, factions, or items
- Identities that already have a saved persona in the workshop (if listed below)

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Do NOT ask questions — output the list now.
- Use REAL names from the conversation — never copy schema placeholder text.
- Example shape:
${CHARACTER_LIST_EXAMPLE}
${ALIAS_IDENTITY_RULES}
- If none qualify, return {"characters":[]}.`,
    },
    {
      role: 'user',
      content: `${castBlock ? `${castBlock}\n` : ''}${
        source
          ? `Use this linked lorebook as source material:\n\n${source}\n\n`
          : ''
      }${draft}List playable player identities from the linked lorebook and workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

export function buildCharacterExportMessages(options: {
  conversation: ChatMessage[]
  characterName: string
  characterSummary?: string
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  mergeDepth?: WorkshopCardMergeDepth
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() || DEFAULT_CHARACTER_BUILD.promptNote
  const name = options.characterName.trim()
  const summary = options.characterSummary?.trim() ?? ''
  const depth = options.mergeDepth ?? 'standard'
  const system = `You convert a world-building conversation into ONE SillyTavern Character Card
V2 JSON object for the Anima app (playable chat character).

Guidance note (follow closely):
${guidance}

Target character: ${name}
${summary ? `Identity hint: ${summary}` : ''}

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Prefer this shape (chara_card_v2):
${SLIM_CHARACTER_SHAPE}
- Generate ONLY these card fields: name, description, personality, mes_example,
  creator_notes, and tags.
- Do NOT output scenario, first_mes, alternate_greetings, system_prompt, or
  post_history_instructions. Anima uses app-wide system/post-history prompts
  instead of per-character copies of those fields.
- Do NOT include a character_book / lorebook on the card — world lore stays in
  the separate global lorebook.
${fieldSplit(depth)}
- Fill fields from the conversation. Invent only what is needed for a usable card.
${
  depth === 'enrich'
    ? '- Include rich, specific detail from the workshop — use the full token budget.'
    : '- Keep each field concise (a few sentences each) unless the guidance note says otherwise.'
}
- Do not sanitize or moralize. Output only the JSON object.`

  const source = formatLorebookContext(options.sourceLorebook)
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  const user = `${draft}${
    source
      ? `Use this linked lorebook as source material:

${source}

`
      : ''
  }Build a full character card for "${name}" from the linked lorebook and workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim()

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function lorebookJsonMissingMessage(raw: string): string {
  const text = raw.trim()
  if (!text) {
    return 'The AI returned an empty reply. Try Create lorebook again.'
  }
  if (text.includes('{') && !text.trim().endsWith('}')) {
    return (
      'The lorebook JSON was cut off before it finished. ' +
      'Try Create lorebook again — exports use a higher token limit.'
    )
  }
  if (!text.includes('{')) {
    return (
      'The AI replied with text instead of lorebook JSON. ' +
      'Try Create lorebook again (use the ⋮ menu button, not chat).'
    )
  }
  return 'Could not find valid lorebook JSON in the AI reply. Try Create lorebook again.'
}

export function parseLorebookJson(
  raw: string,
  workshopCast: Character[] = [],
): Lorebook {
  let map: Record<string, unknown>
  try {
    map = extractJsonObject(raw)
  } catch {
    throw new Error(lorebookJsonMissingMessage(raw))
  }
  let book = lorebookParseImport(map)
  if (!book.entries.length) {
    throw new Error(
      'The AI returned a lorebook with no entries. Try chatting a bit more, then Create again.',
    )
  }
  book = filterCastBioDuplicates(book, workshopCast)
  if (!book.name.trim()) {
    book = { ...book, name: 'Workshop lorebook' }
  }
  return book
}

export function isTemplateCharacterCandidate(
  name: string,
  summary: string,
): boolean {
  const n = name.trim().toLowerCase()
  const s = summary.trim().toLowerCase()
  if (!n) return true
  if (
    n === 'exact character name' ||
    n === 'character name' ||
    n === 'name' ||
    n === 'example name'
  ) {
    return true
  }
  if (
    s.includes('one short sentence') ||
    s.includes('who they are / role') ||
    s === 'short role sentence'
  ) {
    return true
  }
  return false
}

export function parseCharacterCandidatesJson(
  raw: string,
): WorkshopCharacterCandidate[] {
  const map = extractJsonObject(raw)
  const listRaw = map.characters ?? map.candidates
  if (listRaw == null) {
    throw new Error('Character list JSON must include a “characters” array.')
  }
  if (!Array.isArray(listRaw)) {
    throw new Error('Character list “characters” must be an array.')
  }
  const seen = new Set<string>()
  const out: WorkshopCharacterCandidate[] = []
  let rawCount = 0
  for (const item of listRaw) {
    if (!item || typeof item !== 'object') continue
    rawCount++
    const data = item as Record<string, unknown>
    const name = strField(data, 'name')
    if (!name) continue
    const summary = strField(data, 'summary', 'description')
    if (isTemplateCharacterCandidate(name, summary)) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ name, summary })
  }
  if (!out.length && rawCount > 0) {
    throw new Error(
      'The AI returned placeholder text instead of real character names. Try Create characters again.',
    )
  }
  return out
}

function normalizeOverlapText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim()
}

function splitIntoSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/)
}

function wordOverlapRatio(a: string, b: string): number {
  const wordsA = new Set(a.split(/\s+/).filter((w) => w.length > 2))
  if (!wordsA.size) return 0
  const wordsB = new Set(b.split(/\s+/).filter((w) => w.length > 2))
  if (!wordsB.size) return 0
  let overlap = 0
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap++
  }
  return overlap / wordsA.size
}

export function consolidateSlimCharacterFields(character: Character): Character {
  const desc = (character.description ?? '').trim()
  const pers = (character.personality ?? '').trim()
  if (!desc || !pers) return character
  const descNorm = normalizeOverlapText(desc)
  const kept: string[] = []
  for (const sentence of splitIntoSentences(pers)) {
    const trimmed = sentence.trim()
    if (!trimmed) continue
    const sentNorm = normalizeOverlapText(trimmed)
    if (sentNorm.length >= 12) {
      if (descNorm.includes(sentNorm)) continue
      if (wordOverlapRatio(sentNorm, descNorm) >= 0.72) continue
    }
    kept.push(trimmed)
  }
  if (!kept.length) return character
  const merged = kept.join(' ').trim()
  if (merged === pers) return character
  return { ...character, personality: merged }
}

function entryDuplicatesCastCard(
  entry: Lorebook['entries'][number],
  cast: Character[],
  castNames: Set<string>,
): boolean {
  if (entry.constant) return false
  const keyList = [...entry.keys, ...entry.secondaryKeys]
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
  if (!keyList.length) return false
  if (!keyList.every((k) => castNames.has(k))) return false
  const content = entry.content.trim()
  if (content.length < 80) return false
  const contentNorm = normalizeOverlapText(content)
  for (const character of cast) {
    const cardText = normalizeOverlapText(
      `${character.description ?? ''} ${character.personality ?? ''}`,
    )
    if (!cardText) continue
    if (wordOverlapRatio(contentNorm, cardText) > 0.45) return true
  }
  return false
}

export function filterCastBioDuplicates(
  book: Lorebook,
  workshopCast: Character[] = [],
): Lorebook {
  if (!workshopCast.length) return book
  const castNames = new Set(
    workshopCast
      .map((c) => c.name.trim().toLowerCase())
      .filter(Boolean),
  )
  if (!castNames.size) return book
  const filtered = book.entries.filter(
    (entry) => !entryDuplicatesCastCard(entry, workshopCast, castNames),
  )
  if (!filtered.length || filtered.length === book.entries.length) return book
  return { ...book, entries: filtered }
}

export function parseWorkshopCharacterJson(
  raw: string,
  options: { preferredId?: string; fallbackName?: string } = {},
): Character {
  const map = extractJsonObject(raw)
  const data =
    map.data && typeof map.data === 'object' && !Array.isArray(map.data)
      ? (map.data as Record<string, unknown>)
      : map
  const id =
    options.preferredId?.trim() ||
    `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const parsed = characterFromJson({ ...data, id })
  const cleaned = emptyCharacter({
    ...parsed,
    id,
    name: parsed.name.trim() || options.fallbackName?.trim() || 'Character',
    scenario: '',
    firstMes: '',
    alternateGreetings: [],
    systemPrompt: '',
    postHistoryInstructions: '',
    characterBook: null,
  })
  if (!cleaned.name.trim()) {
    throw new Error('The AI returned a character card without a name.')
  }
  return consolidateSlimCharacterFields(cleaned)
}

/** Empty shell used only when we need a typed lorebook placeholder. */
export function emptyWorkshopLorebook(name = 'Workshop lorebook'): Lorebook {
  return emptyLorebook(name)
}

export type LorebookGapSuggestion = {
  id: string
  gap: string
  entry: LorebookEntry
}

export function buildPreExportChecklistMessages(options: {
  conversation: ChatMessage[]
  sourceLorebook?: Lorebook | null
  worldSummary?: string
}): ChatMessageMap[] {
  const source = formatLorebookContext(options.sourceLorebook)
  const summary = options.worldSummary?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `Audit a workshop before lorebook export. Reply with ONLY JSON:
{"items": ["short actionable note", ...]}

WORLD INFO GAPS ONLY — flag missing or thin:
- Locations (districts, landmarks, geography)
- Factions, organizations, institutions
- World rules (magic, tech, law, culture)
- Items, artifacts, systems, historical events
- Contradictions between summary, lorebook, and chat
- Lore entries that duplicate character-card bios (should be removed)

Do NOT flag:
- Missing linked character cards (characters are separate from World Info)
- Individual character appearance, personality, backstory, or dialogue style
  (those belong on character cards, not in a lorebook)
- Cast member details that should live on a character card

Max 8 items. Empty list if ready.`,
    },
    {
      role: 'user',
      content: `${summary ? `Summary:\n${summary}\n\n` : ''}${
        source ? `Lorebook:\n${source}\n\n` : ''
      }${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

export function parseChecklistJson(raw: string): string[] {
  const map = extractJsonObject(raw)
  const rawItems = map.items
  if (!Array.isArray(rawItems)) return []
  return rawItems
    .map((item) => String(item).trim())
    .filter(Boolean)
    .slice(0, 8)
}

export function buildGapFillMessages(options: {
  conversation: ChatMessage[]
  gaps: string[]
  sourceLorebook?: Lorebook | null
  worldSummary?: string
  workshopCast?: Character[]
}): ChatMessageMap[] {
  if (!options.gaps.length) throw new Error('gaps must not be empty')
  const gapList = options.gaps.map((g) => `- ${g}`).join('\n')
  const castBlock = formatWorkshopCastForLoreExport(options.workshopCast ?? [])
  const source = formatLorebookContext(options.sourceLorebook)
  const summary = options.worldSummary?.trim() ?? ''
  return [
    {
      role: 'system',
      content: `You draft World Info lorebook ENTRIES to fill specific workshop gaps before export.

Reply with ONLY JSON:
{
  "suggestions": [
    {
      "id": "gap_1",
      "gap": "short restatement of the gap this entry fixes",
      "entry": {
        "name": "optional label",
        "keys": ["keyword", "alias"],
        "secondary_keys": [],
        "content": "lore text injected when keys match",
        "enabled": true,
        "constant": false,
        "selective": false,
        "insertion_order": 100,
        "priority": 10,
        "case_sensitive": false,
        "position": "before_char",
        "comment": ""
      }
    }
  ]
}

Rules:
- One suggestion per gap listed below (same order). Use ids gap_1, gap_2, …
- WORLD INFO only — places, factions, rules, items, events, organizations.
- Do NOT write full character-card bios for playable cast (see cast list).
- Base content on the workshop chat, summary, and canon — invent only small glue.
- Keep each entry focused; prefer concrete keywords that appear in chat.
- content is plain lore text, not JSON.

${LOREBOOK_SCOPE_RULES}`,
    },
    {
      role: 'user',
      content: `${summary ? `Summary:\n${summary}\n\n` : ''}${
        castBlock ? `${castBlock}\n` : ''
      }${source ? `Current lorebook:\n${source}\n\n` : ''}Gaps to fill (one entry each):
${gapList}

Workshop conversation:
${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

export function parseGapFillJson(raw: string): LorebookGapSuggestion[] {
  const map = extractJsonObject(raw)
  const rawSuggestions = map.suggestions
  if (!Array.isArray(rawSuggestions)) return []
  const out: LorebookGapSuggestion[] = []
  const baseId = Date.now()
  for (let i = 0; i < rawSuggestions.length; i++) {
    const item = rawSuggestions[i]
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const gap = String(row.gap ?? '').trim() || 'Suggested World Info entry'
    const entryRaw = row.entry
    if (!entryRaw || typeof entryRaw !== 'object') continue
    let entry = lorebookEntryFromJson(entryRaw as Record<string, unknown>)
    if (!entry.content.trim() && !entry.keys.length) continue
    if (entry.id == null) {
      entry = emptyLorebookEntry({ ...entry, id: baseId + i })
    }
    const id = String(row.id ?? `gap_${i + 1}`).trim() || `gap_${i + 1}`
    out.push({ id, gap, entry })
  }
  return out
}

export function buildCharacterUpdateMessages(options: {
  conversation: ChatMessage[]
  existing: Character
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  mergeDepth?: WorkshopCardMergeDepth
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() || DEFAULT_CHARACTER_BUILD.promptNote
  const name = options.existing.name.trim() || 'Character'
  const depth = options.mergeDepth ?? 'standard'
  const currentCard = JSON.stringify(
    {
      name: options.existing.name,
      description: options.existing.description ?? '',
      personality: options.existing.personality ?? '',
      mes_example: options.existing.mesExample ?? '',
    },
    null,
    2,
  )
  const source = formatLorebookContext(options.sourceLorebook)
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  return [
    {
      role: 'system',
      content: `You update ONE existing SillyTavern Character Card for the Anima app.

Guidance note (follow closely):
${guidance}

Target character: ${name}

Preserve-and-merge rules:
- Keep established facts from the CURRENT CARD unless the workshop conversation clearly revises them.
- Merge in new details established or requested in the workshop / linked lorebook.
- Do not invent large contradictions or erase personality, history, or looks that the current card already states.
- Prefer richer, specific wording over vague replacements.
- Keep the same character identity (same person). Do not rename unless the workshop explicitly asks for a name change.
${enrichMergeRules(depth)}
Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Prefer this shape (chara_card_v2):
${SLIM_CHARACTER_SHAPE}
- Update ONLY: description, personality, mes_example, creator_notes, and tags (plus name only if the workshop explicitly requests a rename).
- Do NOT output or change scenario, first_mes, alternate_greetings, system_prompt, or post_history_instructions — the app keeps the existing card's values for those fields.
- Do NOT include a character_book / lorebook on the card — world lore stays in the separate global lorebook.
${fieldSplit(depth)}
- Do not sanitize or moralize. Output only the JSON object.`,
    },
    {
      role: 'user',
      content: `CURRENT CHARACTER CARD (preserve established facts; merge workshop updates):
${currentCard}

${draft}${
        source
          ? `Use this linked lorebook as additional source material:\n\n${source}\n\n`
          : ''
      }Update the character card for "${name}" using the current card plus workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

/** Slim update merge — preserves greetings/scenario/prompts/book/avatar. */
export function parseCharacterUpdateJson(
  raw: string,
  original: Character,
): Character {
  const slim = parseWorkshopCharacterJson(raw, {
    preferredId: original.id,
    fallbackName: original.name,
  })
  return consolidateSlimCharacterFields({
    ...original,
    name: slim.name.trim() || original.name,
    description: (slim.description ?? '').trim() || original.description,
    personality: (slim.personality ?? '').trim() || original.personality,
    mesExample: (slim.mesExample ?? '').trim() || original.mesExample,
    sourceWorkshopId: original.sourceWorkshopId ?? slim.sourceWorkshopId,
  })
}

export function buildPersonaExportMessages(options: {
  conversation: ChatMessage[]
  personaName: string
  personaSummary?: string
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  mergeDepth?: WorkshopCardMergeDepth
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() ||
    DEFAULT_CHARACTER_BUILD.personaPromptNote
  const name = options.personaName.trim()
  const summary = options.personaSummary?.trim() ?? ''
  const depth = options.mergeDepth ?? 'standard'
  const source = formatLorebookContext(options.sourceLorebook)
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  const personaRules =
    depth === 'enrich'
      ? `- Generate ONLY these persona fields: name, description, appearance, personality, background, and goals.
- This is the human player ({{user}}), not an AI character card.
- Use the full token budget. background MUST include powers, abilities, weaknesses, relationships, secrets, and nuanced facts from the workshop.
- Multiple sentences or short paragraphs per field are expected when the source is rich.`
      : `- Generate ONLY these persona fields: name, description, appearance, personality, background, and goals.
- This is the human player ({{user}}), not an AI character card.
- background must include abilities, powers, relationships, and key personal facts.
- Keep each field concise unless enrich mode or the guidance note says otherwise.`
  return [
    {
      role: 'system',
      content: `You convert a world-building conversation into ONE user persona JSON object for the Anima roleplay app. This is the identity the human user will play, not an AI-controlled character.

Guidance note (follow closely):
${guidance}

Target persona: ${name}
${summary ? `Identity hint: ${summary}` : ''}

Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Shape:
{
  "name": "${name}",
  "description": "concise identity, title, occupation, and role in the setting",
  "appearance": "physical features, clothing, and distinguishing details",
  "personality": "traits, habits, temperament, and speech style",
  "background": "history, relationships, abilities, and important personal facts",
  "goals": "current goals, motives, fears, loyalties, and conflicts"
}
- Write facts about the target persona only. Keep broad world history in the separate lorebook instead of repeating it here.
${personaRules}
${enrichMergeRules(depth)}
- Do not include greetings, example dialogue, system instructions, or commands telling the assistant to roleplay this persona.
- Preserve established facts. Do not sanitize or moralize.`,
    },
    {
      role: 'user',
      content: `${draft}${
        source
          ? `Use this linked lorebook as source material:\n\n${source}\n\n`
          : ''
      }Build the player persona "${name}" from the linked lorebook and workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

export function buildPersonaUpdateMessages(options: {
  conversation: ChatMessage[]
  existing: import('../models/persona').Persona
  buildPromptNote?: string
  sourceLorebook?: Lorebook | null
  worldSummary?: string
  mergeDepth?: WorkshopCardMergeDepth
}): ChatMessageMap[] {
  const guidance =
    options.buildPromptNote?.trim() ||
    DEFAULT_CHARACTER_BUILD.personaPromptNote
  const name = options.existing.name.trim() || 'User'
  const depth = options.mergeDepth ?? 'standard'
  const current = JSON.stringify(
    {
      name: options.existing.name,
      description: options.existing.description ?? '',
      appearance: options.existing.appearance ?? '',
      personality: options.existing.personality ?? '',
      background: options.existing.background ?? '',
      goals: options.existing.goals ?? '',
    },
    null,
    2,
  )
  const source = formatLorebookContext(options.sourceLorebook)
  const summary = options.worldSummary?.trim() ?? ''
  const draft = formatLatestWorkshopDraftBlock(options.conversation)
  return [
    {
      role: 'system',
      content: `You update ONE existing user persona JSON object for the Anima roleplay app. This is who the human player is — not an AI character.

Guidance note (follow closely):
${guidance}

Target persona: ${name}

Preserve-and-merge rules:
- Keep established facts from CURRENT PERSONA unless the workshop clearly revises them.
- Merge in new details from the workshop conversation and lorebook.
- Do not invent contradictions or erase identity the persona already states.
- Keep the same person (same name unless the workshop explicitly renames them).
${enrichMergeRules(depth)}
Output rules:
- Reply with ONLY a single JSON object. No markdown fences. No preamble.
- Shape:
{
  "name": "${name}",
  "description": "concise identity, title, occupation, and role in the setting",
  "appearance": "physical features, clothing, and distinguishing details",
  "personality": "traits, habits, temperament, and speech style",
  "background": "history, relationships, abilities, and important personal facts",
  "goals": "current goals, motives, fears, loyalties, and conflicts"
}
- Do not include greetings, example dialogue, system instructions, or commands telling the assistant to roleplay this persona.
- Preserve established facts. Do not sanitize or moralize.`,
    },
    {
      role: 'user',
      content: `CURRENT PERSONA (preserve established facts; merge workshop updates):
${current}

${summary ? `World summary:\n${summary}\n\n` : ''}${draft}${
        source ? `Linked lorebook:\n\n${source}\n\n` : ''
      }Update the persona for "${name}" using the current persona plus workshop conversation:

${formatWorkshopTranscript(options.conversation)}`.trim(),
    },
  ]
}

export function parsePersonaWorkshopJson(
  raw: string,
  options: {
    preferredId?: string
    fallbackName?: string
    original?: import('../models/persona').Persona | null
  } = {},
): import('../models/persona').Persona {
  const data = extractJsonObject(raw)
  const pick = (key: string, prev: string) => {
    const next = String(data[key] ?? '').trim()
    return next || prev
  }
  const original = options.original
  const id =
    options.preferredId?.trim() ||
    original?.id ||
    `persona_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  return {
    id,
    name:
      pick('name', original?.name ?? options.fallbackName ?? '') ||
      options.fallbackName ||
      'Persona',
    description: pick('description', original?.description ?? ''),
    appearance: pick('appearance', original?.appearance ?? ''),
    personality: pick('personality', original?.personality ?? ''),
    background: pick('background', original?.background ?? ''),
    goals: pick('goals', original?.goals ?? ''),
    avatarFileName: original?.avatarFileName ?? null,
    sourceWorkshopId: original?.sourceWorkshopId ?? null,
  }
}
