/**
 * Living Memory Pass 1 — Extract claims from an unfolded chat chunk
 * (docs/memory-system.md §8).
 */

import type { Character } from '../models/character'
import {
  isDirector,
  isGroupBeat,
  isNarrator,
  isUser,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'
import {
  emptyChatMemoryState,
  USER_ENTITY_ID,
  type ChatMemoryState,
  type EntityId,
  type MemorySettings,
  type NowCheckpoint,
} from '../models/memoryV2'
import type { Persona } from '../models/persona'
import { observableRpTextForOthers } from '../utils/rpObservableText'
import {
  foldDisplayText,
  indexOfMessageId,
  unfoldedMessagesAfterCursor,
} from './memoryCursor'
import { nanoGptService } from './nanogptService'
import { presenceService } from './presenceService'
import { settingsService, type SamplingSettings } from './settingsService'

export type MemoryFoldReason =
  | 'cadence'
  | 'manual'
  | 'narrator_scene'
  | 'narrator_time_jump'
  | 'rerun'

export type ExtractChunkMessage = {
  id: string
  role: string
  speakerLabel: string
  presentEntityIds: EntityId[]
  rawText: string
  observableText: string
  line: string
}

export type MemoryClaim = {
  type: string
  text: string
  knownByCandidate: 'public' | string[]
  entitiesMentioned: string[]
  sourceMessageIds: string[]
  observable: boolean
}

export type Pass1ExtractResult = {
  claims: MemoryClaim[]
  sceneChange: boolean
  timeJump: boolean
  suggestedNow: {
    location: string
    timeLabel: string
    presentNames: string[]
    sceneSummary: string
  } | null
  episodeTitle: string
  episodeSynopsis: string
}

export type FoldRange = {
  /** Inclusive end message id for this fold (cursor advances here on success). */
  endMessageId: string
  /** Messages included in Pass 1 (oldest → newest). */
  chunk: ChatMessage[]
  startIndex: number
  endIndexInclusive: number
}

const PASS1_SYSTEM = `You are Anima Memory Extract (Pass 1). Extract structured CLAIMS from a roleplay chat chunk.
Output STRICT JSON only — no markdown fences, no commentary.

Rules:
- Claims are clinical facts, not prose.
- Every claim MUST include knownByCandidate: "public" OR an array of speaker/character names who learned this.
- Internal thoughts / private *monologue* that are not observable MUST NOT be attributed to other people in the room.
- Narrator lines are staging truth; still mark who would know each fact.
- Flag sceneChange=true when location / present cast meaningfully changes.
- Flag timeJump=true when hours/days/weeks/months skip, "later", "the next morning", etc.
- Do not invent facts not supported by the chunk.
- Prefer many small atomic claims over one paragraph.

JSON shape:
{
  "claims": [
    {
      "type": "event|secret|promise|thread|goal|injury|item|relationship|world|rule|other",
      "text": "string",
      "knownByCandidate": "public" | ["Name", "..."],
      "entitiesMentioned": ["Name", "..."],
      "sourceMessageIds": ["msg_..."],
      "observable": true
    }
  ],
  "sceneChange": false,
  "timeJump": false,
  "suggestedNow": {
    "location": "string",
    "timeLabel": "string",
    "presentNames": ["Name", "..."],
    "sceneSummary": "string"
  },
  "episodeTitle": "string",
  "episodeSynopsis": "string"
}`

const TIME_JUMP_PATTERNS: RegExp[] = [
  /\b(hours?|days?|weeks?|months?|years?) later\b/i,
  /\b(the )?next (morning|day|night|week|month)\b/i,
  /\b(several|many|a few) (hours|days|weeks) later\b/i,
  /\btime skip\b/i,
  /\bjump cut\b/i,
  /\bmontage\b/i,
]

const SCENE_CHANGE_CUES: RegExp[] = [
  /\bmeanwhile\b/i,
  /\bacross town\b/i,
  /\bback at\b/i,
  /\bcut to\b/i,
  /\belsewhere\b/i,
  /\bin another (room|place|part)\b/i,
]

function normName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Strip optional ```json fences from model output. */
export function stripJsonFences(raw: string): string {
  let text = raw.trim()
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/u, '')
  }
  return text.trim()
}

export type MemoryJsonStage = 'Pass 1' | 'Pass 2'

export function parseStrictJsonObject(
  raw: string,
  stage: MemoryJsonStage = 'Pass 1',
): Record<string, unknown> {
  const cleaned = stripJsonFences(raw)
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    // Try first {...} slice
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start < 0 || end <= start) {
      throw new Error(`${stage} response is not valid JSON`)
    }
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      throw new Error(`${stage} response is not valid JSON`)
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${stage} response is not a JSON object`)
  }
  return parsed as Record<string, unknown>
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => String(v).trim()).filter(Boolean)
}

export function parsePass1Result(raw: string): Pass1ExtractResult {
  const obj = parseStrictJsonObject(raw, 'Pass 1')
  if (!('claims' in obj) || !Array.isArray(obj.claims)) {
    throw new Error('Pass 1 JSON missing claims array')
  }
  const claims: MemoryClaim[] = []
  for (const item of obj.claims) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const text = String(row.text ?? '').trim()
    if (!text) continue
    let knownByCandidate: 'public' | string[]
    if (row.knownByCandidate === 'public') {
      knownByCandidate = 'public'
    } else if (Array.isArray(row.knownByCandidate)) {
      knownByCandidate = asStringArray(row.knownByCandidate)
    } else {
      knownByCandidate = 'public'
    }
    claims.push({
      type: String(row.type ?? 'other').trim() || 'other',
      text,
      knownByCandidate,
      entitiesMentioned: asStringArray(row.entitiesMentioned),
      sourceMessageIds: asStringArray(row.sourceMessageIds),
      observable: row.observable !== false,
    })
  }

  let suggestedNow: Pass1ExtractResult['suggestedNow'] = null
  if (obj.suggestedNow && typeof obj.suggestedNow === 'object') {
    const sn = obj.suggestedNow as Record<string, unknown>
    suggestedNow = {
      location: String(sn.location ?? '').trim(),
      timeLabel: String(sn.timeLabel ?? '').trim(),
      presentNames: asStringArray(sn.presentNames),
      sceneSummary: String(sn.sceneSummary ?? '').trim(),
    }
  }

  return {
    claims,
    sceneChange: obj.sceneChange === true,
    timeJump: obj.timeJump === true,
    suggestedNow,
    episodeTitle: String(obj.episodeTitle ?? '').trim(),
    episodeSynopsis: String(obj.episodeSynopsis ?? '').trim(),
  }
}

export function detectNarratorTimeJump(text: string): boolean {
  return TIME_JUMP_PATTERNS.some((re) => re.test(text))
}

export function detectNarratorSceneCue(text: string): boolean {
  return SCENE_CHANGE_CUES.some((re) => re.test(text))
}

/**
 * Compute fold range.
 * Cadence/manual: fold through messages.length - keepRecent.
 * Narrator jump: fold through the Narrator anchor (closes prior stretch;
 * does not leave pre-jump messages stranded in the keepRecent live tail).
 */
export function computeFoldRange(options: {
  messages: ChatMessage[]
  coveredThroughMessageId: string | null | undefined
  keepRecent: number
  reason: MemoryFoldReason
  narratorAnchorMessageId?: string | null
}): FoldRange | null {
  const { messages, coveredThroughMessageId, reason } = options
  if (!messages.length) return null

  let endIndexInclusive: number
  if (
    (reason === 'narrator_scene' || reason === 'narrator_time_jump') &&
    options.narratorAnchorMessageId
  ) {
    const anchorIdx = indexOfMessageId(messages, options.narratorAnchorMessageId)
    if (anchorIdx < 0) return null
    endIndexInclusive = anchorIdx
  } else {
    const keep = Math.max(2, options.keepRecent)
    endIndexInclusive = messages.length - keep - 1
  }

  if (endIndexInclusive < 0) return null

  const coveredIdx = indexOfMessageId(messages, coveredThroughMessageId)
  const startIndex = coveredIdx < 0 ? 0 : coveredIdx + 1
  if (startIndex > endIndexInclusive) return null

  const chunk = messages.slice(startIndex, endIndexInclusive + 1)
  if (!chunk.length) return null
  const endMessage = messages[endIndexInclusive]
  if (!endMessage) return null

  return {
    endMessageId: endMessage.id,
    chunk,
    startIndex,
    endIndexInclusive,
  }
}

export function uncoveredFoldableCount(options: {
  messages: ChatMessage[]
  coveredThroughMessageId: string | null | undefined
  keepRecent: number
}): number {
  const range = computeFoldRange({
    ...options,
    reason: 'cadence',
  })
  return range?.chunk.length ?? 0
}

function resolvePresentEntityIds(options: {
  presentNames: Set<string>
  cast: Character[]
  personaName: string
  entityLabels: Record<EntityId, string>
}): EntityId[] {
  const { cast, personaName, entityLabels } = options
  const byNorm = new Map<string, EntityId>()
  byNorm.set(normName(personaName || 'User'), USER_ENTITY_ID)
  byNorm.set('user', USER_ENTITY_ID)
  for (const c of cast) {
    byNorm.set(normName(c.name), c.id)
  }
  for (const [id, label] of Object.entries(entityLabels)) {
    byNorm.set(normName(label), id)
  }

  const out: EntityId[] = []
  const seen = new Set<string>()
  for (const name of options.presentNames) {
    const key = normName(name)
    if (!key) continue
    const id = byNorm.get(key)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function buildExtractChunkLines(options: {
  chunk: ChatMessage[]
  allMessages: ChatMessage[]
  startIndex: number
  cast: Character[]
  personaName: string
  memory: ChatMemoryState
}): ExtractChunkMessage[] {
  const { chunk, allMessages, cast, personaName, memory } = options
  const castNames = new Set(cast.map((c) => c.name))
  const lines: ExtractChunkMessage[] = []

  for (let i = 0; i < chunk.length; i++) {
    const message = chunk[i]!
    const globalIndex = options.startIndex + i
    const presentNames = presenceService.inferPresentAt({
      messages: allMessages,
      upToIndex: globalIndex,
      userName: personaName,
      castNames,
      participants: cast,
    })
    const presentEntityIds = resolvePresentEntityIds({
      presentNames,
      cast,
      personaName,
      entityLabels: memory.entityLabels,
    })

    const rawText = foldDisplayText(message)
    let speakerLabel = 'Unknown'
    let roleTag = message.role
    if (isUser(message)) {
      speakerLabel = personaName || 'User'
      roleTag = 'user'
    } else if (isNarrator(message)) {
      speakerLabel = 'Narrator'
      roleTag = 'narrator'
    } else if (isDirector(message)) {
      speakerLabel = 'Director'
      roleTag = 'director'
    } else if (isGroupBeat(message)) {
      speakerLabel = 'Group'
      roleTag = 'groupBeat'
    } else {
      speakerLabel =
        message.speakerName?.trim() ||
        cast.find((c) => c.id === message.speakerId)?.name ||
        'Character'
      roleTag = 'assistant'
    }

    const observableText =
      roleTag === 'assistant' || roleTag === 'groupBeat'
        ? observableRpTextForOthers(rawText)
        : rawText

    const presentCsv = presentEntityIds.join(',')
    const prefix = `[id=${message.id}] [role=${roleTag}] [speaker=${speakerLabel}] [present=${presentCsv}]`
    let body: string
    if (isNarrator(message)) {
      body = `Narrator: ${rawText}`
    } else if (isDirector(message)) {
      body = `Director: ${rawText}`
    } else if (isUser(message)) {
      body = `User: ${rawText}`
    } else if (isGroupBeat(message) && message.beatLines?.length) {
      body = message.beatLines
        .map((l) => {
          const obs = observableRpTextForOthers(l.text)
          return `${l.speakerName}: ${obs}`
        })
        .join('\n')
    } else {
      body = `${speakerLabel}: ${observableText}`
    }

    lines.push({
      id: message.id,
      role: roleTag,
      speakerLabel,
      presentEntityIds,
      rawText,
      observableText,
      line: `${prefix} ${body}`,
    })
  }
  return lines
}

function formatAliasList(options: {
  cast: Character[]
  personaName: string
  memory: ChatMemoryState
}): string {
  const rows: string[] = [
    `- user → ${options.personaName || 'User'}`,
  ]
  for (const c of options.cast) {
    rows.push(`- ${c.id} → ${c.name}`)
  }
  for (const [id, label] of Object.entries(options.memory.entityLabels)) {
    if (id === USER_ENTITY_ID) continue
    if (options.cast.some((c) => c.id === id)) continue
    rows.push(`- ${id} → ${label}`)
  }
  return rows.join('\n')
}

function formatNow(now: NowCheckpoint | null, labels: Record<EntityId, string>): string {
  if (!now) return '(empty)'
  const present = now.presentEntityIds
    .map((id) => labels[id] ?? id)
    .join(', ')
  return [
    `asOf: ${now.asOfMessageId}`,
    `location: ${now.location || '(unknown)'}`,
    `time: ${now.timeLabel || '(unknown)'}`,
    `present: ${present || '(unknown)'}`,
    `summary: ${now.sceneSummary || '(none)'}`,
  ].join('\n')
}

export function buildPass1Messages(options: {
  chunkLines: ExtractChunkMessage[]
  cast: Character[]
  personaName: string
  memory: ChatMemoryState
}): Array<{ role: string; content: string }> {
  const userPayload = [
    'Cast alias list:',
    formatAliasList(options),
    '',
    'Current Now checkpoint (may be empty):',
    formatNow(options.memory.now, options.memory.entityLabels),
    '',
    'Chunk (oldest → newest), each line:',
    ...options.chunkLines.map((l) => l.line),
  ].join('\n')

  return [
    { role: 'system', content: PASS1_SYSTEM },
    { role: 'user', content: userPayload },
  ]
}

export type RunPass1Options = {
  session: ChatSession
  memory: ChatMemoryState
  cast: Character[]
  persona: Persona
  settings: MemorySettings
  reason: MemoryFoldReason
  narratorAnchorMessageId?: string | null
  /** Injected for tests. */
  complete?: (args: {
    model: string
    messages: Array<{ role: string; content: string }>
    sampling: SamplingSettings
  }) => Promise<string>
  resolveModel?: () => Promise<string>
}

export type RunPass1Success = {
  extract: Pass1ExtractResult
  range: FoldRange
  chunkLines: ExtractChunkMessage[]
}

/**
 * Deterministic narrator trigger check (TS first; Pass 1 may confirm later).
 */
export function evaluateNarratorFoldTrigger(options: {
  messages: ChatMessage[]
  narratorMessageId: string
  cast: Character[]
  personaName: string
  previousLocation?: string
}): { trigger: boolean; reason: 'narrator_scene' | 'narrator_time_jump' | null } {
  const idx = indexOfMessageId(options.messages, options.narratorMessageId)
  if (idx < 0) return { trigger: false, reason: null }
  const message = options.messages[idx]!
  if (!isNarrator(message)) return { trigger: false, reason: null }
  const text = foldDisplayText(message)

  if (detectNarratorTimeJump(text)) {
    return { trigger: true, reason: 'narrator_time_jump' }
  }

  const castNames = new Set(options.cast.map((c) => c.name))
  const prior =
    idx > 0
      ? presenceService.inferPresentAt({
          messages: options.messages,
          upToIndex: idx - 1,
          userName: options.personaName,
          castNames,
          participants: options.cast,
        })
      : new Set<string>()
  const snap = presenceService.resolveNarratorScene({
    narratorText: text,
    castNames,
    user: normName(options.personaName),
    previousPresent: prior,
  })
  if (snap.departed.size > 0 || snap.arriving.size > 0) {
    return { trigger: true, reason: 'narrator_scene' }
  }
  if (detectNarratorSceneCue(text)) {
    return { trigger: true, reason: 'narrator_scene' }
  }
  return { trigger: false, reason: null }
}

export class MemoryExtractService {
  async runPass1(options: RunPass1Options): Promise<RunPass1Success> {
    const memory = options.memory ?? emptyChatMemoryState()
    const range = computeFoldRange({
      messages: options.session.messages,
      coveredThroughMessageId: memory.coveredThroughMessageId,
      keepRecent: options.settings.keepRecent,
      reason: options.reason,
      narratorAnchorMessageId: options.narratorAnchorMessageId,
    })
    if (!range) {
      throw new Error('Nothing to fold yet')
    }

    const chunkLines = buildExtractChunkLines({
      chunk: range.chunk,
      allMessages: options.session.messages,
      startIndex: range.startIndex,
      cast: options.cast,
      personaName: options.persona.name,
      memory,
    })

    const messages = buildPass1Messages({
      chunkLines,
      cast: options.cast,
      personaName: options.persona.name,
      memory,
    })

    const model =
      (await options.resolveModel?.()) ||
      options.settings.memoryModelId ||
      (await settingsService.getModel())

    const sampling: SamplingSettings = {
      temperature: options.settings.temperature,
      topP: options.settings.topP,
      maxTokens: options.settings.maxTokens,
      frequencyPenalty: 0,
      presencePenalty: 0,
    }

    const complete =
      options.complete ??
      ((args) =>
        nanoGptService.complete({
          model: args.model,
          messages: args.messages,
          sampling: args.sampling,
        }))

    const raw = await complete({ model, messages, sampling })
    try {
      const extract = parsePass1Result(raw)
      return { extract, range, chunkLines }
    } catch (firstError) {
      // One silent repair retry — feed the validation error back to the model.
      const errMsg =
        firstError instanceof Error
          ? firstError.message
          : 'Pass 1 response failed validation'
      const repairMessages = [
        ...messages,
        { role: 'assistant', content: raw },
        {
          role: 'user',
          content: `Your previous reply failed validation: ${errMsg}\nReturn corrected STRICT JSON only with a "claims" array. No prose.`,
        },
      ]
      const repaired = await complete({
        model,
        messages: repairMessages,
        sampling,
      })
      const extract = parsePass1Result(repaired)
      return { extract, range, chunkLines }
    }
  }
}

export const memoryExtractService = new MemoryExtractService()

/** Re-export for callers that only need unfolded window helpers. */
export { unfoldedMessagesAfterCursor }
