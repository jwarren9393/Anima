/**
 * Living Memory prompt injection (docs/memory-system.md §13–15).
 * Speaker-scoped Canon + Episode retrieval, token budgets, Now formatting,
 * joiner onboarding, lore scan haystack — Phase 3.
 */

import type { Character } from '../models/character'
import {
  USER_ENTITY_ID,
  type CanonFact,
  type ChatMemoryState,
  type EntityId,
  type MemoryEpisode,
  type MemorySettings,
  type NowCheckpoint,
} from '../models/memoryV2'

/** §14.2 precedence sentence — Living Memory wins over baseline cards/lore. */
export const LIVING_MEMORY_PRECEDENCE = `Authority order: (1) Live messages & Active Narrator Scene Law,
(2) Current Evolving Canon — Living Memory (Now, Threads, Facts & Secrets, Episodes) below,
(3) Baseline / Origin Reference (Character cards, Personas, Scenario, and Static World Info in the system prompt).
Master cards and lorebooks are starting baselines only: if Static World Info, Character card, or Persona details conflict with Living Memory, Living Memory wins for this playthrough.`

/** §13.4 Now checkpoint header — subordinate to Live Law. */
export const NOW_CHECKPOINT_HEADER =
  '[Scene Checkpoint as of earlier beat — superseded by recent messages and Active Scene Law below]'

/** Soft cap for lorebook memory-scan haystack (chars) — edge case #2. */
export const LORE_MEMORY_HAYSTACK_MAX_CHARS = 1200

export type MemoryPromptSpeakerMode =
  | { kind: 'single'; speakerId: EntityId; displayName: string }
  /** Shared group-beat prompt: intersection of eligible knowledge (no private leaks). */
  | { kind: 'group'; speakerIds: EntityId[]; displayName: string }

export type BuildMemoryPromptOptions = {
  memory: ChatMemoryState
  speaker: MemoryPromptSpeakerMode
  settings: Pick<
    MemorySettings,
    'canonTokenBudget' | 'episodeTokenBudget' | 'joinerOnboarding'
  >
  /** Present cast EntityIds for ranking overlap (optional). */
  presentEntityIds?: EntityId[]
  /**
   * Mid-chat joiner: when true, apply joinerOnboarding isolation
   * (edge case #3 / B5–B6) — private pre-join facts never inject.
   */
  isMidChatJoiner?: boolean
}

export type MemoryPromptResult = {
  block: string
  injectedCanonIds: string[]
  injectedEpisodeIds: string[]
  withheldFadedOrSuperseded: number
  withheldKnownBy: number
  withheldEpisodeVisibility: number
  withheldBudget: number
}

export function estimateMemoryTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return Math.ceil(trimmed.length / 4)
}

/** Canon status eligible for default prompt injection (§13.2). */
export function isCanonInjectibleStatus(status: CanonFact['status']): boolean {
  return status === 'open' || status === 'resolved'
}

/** Invariant 1 — Episode hard-filter before scoring. */
export function speakerCanSeeEpisode(
  episode: MemoryEpisode,
  speakerId: EntityId,
): boolean {
  if (episode.visibility === 'public') return true
  if (episode.presentEntityIds.includes(speakerId)) return true
  if (episode.knownByOverride?.includes(speakerId)) return true
  return false
}

/** Canon knownBy scope for one speaker. */
export function speakerCanKnowCanon(
  fact: CanonFact,
  speakerId: EntityId,
): boolean {
  if (fact.knownBy === 'public') return true
  return fact.knownBy.includes(speakerId)
}

/**
 * Eligibility for a shared multi-speaker prompt: every listed speaker must
 * pass (intersection). Prevents private Alice facts leaking into a beat that
 * also writes Bob (edge case #1).
 */
export function speakersCanKnowCanon(
  fact: CanonFact,
  speakerIds: EntityId[],
): boolean {
  if (speakerIds.length === 0) return false
  return speakerIds.every((id) => speakerCanKnowCanon(fact, id))
}

export function speakersCanSeeEpisode(
  episode: MemoryEpisode,
  speakerIds: EntityId[],
): boolean {
  if (speakerIds.length === 0) return false
  return speakerIds.every((id) => speakerCanSeeEpisode(episode, id))
}

function speakerIdsOf(mode: MemoryPromptSpeakerMode): EntityId[] {
  return mode.kind === 'single' ? [mode.speakerId] : mode.speakerIds
}

function entityOverlapScore(
  entities: EntityId[],
  focus: EntityId[],
): number {
  if (!entities.length || !focus.length) return 0
  const set = new Set(focus)
  let n = 0
  for (const id of entities) {
    if (set.has(id)) n += 1
  }
  return n
}

/** §13.2 ranking among injectible + knownBy-eligible facts. */
export function rankCanonFacts(
  facts: CanonFact[],
  options: {
    speakerIds: EntityId[]
    presentEntityIds?: EntityId[]
  },
): CanonFact[] {
  const overlapFocus = [
    ...options.speakerIds,
    ...(options.presentEntityIds ?? []),
  ]
  return [...facts].sort((a, b) => {
    const boost = Number(Boolean(b.userBoosted)) - Number(Boolean(a.userBoosted))
    if (boost) return boost
    const open =
      Number(b.status === 'open') - Number(a.status === 'open')
    if (open) return open
    if (b.importance !== a.importance) return b.importance - a.importance
    if (b.lastMentionedFold !== a.lastMentionedFold) {
      return b.lastMentionedFold - a.lastMentionedFold
    }
    const overlap =
      entityOverlapScore(b.entities, overlapFocus) -
      entityOverlapScore(a.entities, overlapFocus)
    if (overlap) return overlap
    return a.id.localeCompare(b.id)
  })
}

export function formatNowCheckpoint(
  now: NowCheckpoint,
  entityLabels: Record<EntityId, string>,
): string {
  const present = now.presentEntityIds
    .map((id) => entityLabels[id]?.trim() || id)
    .filter(Boolean)
    .join(', ')
  const lines = [
    NOW_CHECKPOINT_HEADER,
    `Location: ${now.location.trim() || '(unknown)'}`,
    `Time: ${now.timeLabel.trim() || '(unknown)'}`,
    `Present: ${present || '(unknown)'}`,
    `Summary: ${now.sceneSummary.trim() || '(none)'}`,
  ]
  return lines.join('\n')
}

function formatCanonLines(facts: CanonFact[]): string {
  if (!facts.length) return ''
  return facts
    .map((f) => {
      const pin = f.userBoosted ? '[pin] ' : ''
      const tag = f.type.charAt(0).toUpperCase() + f.type.slice(1)
      return `- ${pin}${tag}: ${f.text.trim()}`
    })
    .join('\n')
}

function formatEpisodeLines(
  episodes: MemoryEpisode[],
  entityLabels: Record<EntityId, string>,
): string {
  if (!episodes.length) return ''
  return episodes
    .map((ep) => {
      const who = ep.presentEntityIds
        .map((id) => entityLabels[id]?.trim() || id)
        .filter(Boolean)
        .join(', ')
      const vis = ep.visibility === 'private' ? ' (private)' : ''
      const title = ep.title.trim() || 'Untitled episode'
      const syn = ep.synopsis.trim()
      return `- ${title}${vis}${who ? ` [${who}]` : ''}: ${syn}`
    })
    .join('\n')
}

function packByBudget<T>(
  items: T[],
  budget: number,
  formatOne: (item: T) => string,
): { kept: T[]; withheldBudget: number } {
  const kept: T[] = []
  let used = 0
  let withheldBudget = 0
  for (const item of items) {
    const cost = estimateMemoryTokens(formatOne(item))
    if (kept.length && used + cost > budget) {
      withheldBudget += 1
      continue
    }
    if (!kept.length && cost > budget) {
      // Always allow at least one item even if over budget (parity with history).
      kept.push(item)
      used += cost
      continue
    }
    if (used + cost > budget) {
      withheldBudget += 1
      continue
    }
    kept.push(item)
    used += cost
  }
  return { kept, withheldBudget }
}

/**
 * Build the Living Memory system block for one turn (§13 + §14.2).
 * Now is always formatted when present (edge case #4 — outside Canon/Episode budgets).
 */
export function buildLivingMemoryPrompt(
  options: BuildMemoryPromptOptions,
): MemoryPromptResult {
  const { memory, speaker, settings } = options
  const ids = speakerIdsOf(speaker)
  const isJoiner = Boolean(options.isMidChatJoiner)
  const joinerMode = settings.joinerOnboarding

  // Mid-chat joiner isolation (edge case #3): never inject private Canon/Episodes
  // solely because they joined later. `none` → no memory pack; `public`/`custom`
  // → public-only knowledge as of join.
  const forcePublicOnly =
    isJoiner && (joinerMode === 'public' || joinerMode === 'custom')
  if (isJoiner && joinerMode === 'none') {
    return {
      block: '',
      injectedCanonIds: [],
      injectedEpisodeIds: [],
      withheldFadedOrSuperseded: memory.canon.filter(
        (f) => f.status === 'faded' || f.status === 'superseded',
      ).length,
      withheldKnownBy: 0,
      withheldEpisodeVisibility: 0,
      withheldBudget: 0,
    }
  }

  let withheldFadedOrSuperseded = 0
  let withheldKnownBy = 0
  let withheldEpisodeVisibility = 0

  const eligibleCanon: CanonFact[] = []
  for (const fact of memory.canon) {
    if (!isCanonInjectibleStatus(fact.status)) {
      withheldFadedOrSuperseded += 1
      continue
    }
    if (forcePublicOnly && fact.knownBy !== 'public') {
      withheldKnownBy += 1
      continue
    }
    if (!speakersCanKnowCanon(fact, ids)) {
      withheldKnownBy += 1
      continue
    }
    eligibleCanon.push(fact)
  }

  const rankedCanon = rankCanonFacts(eligibleCanon, {
    speakerIds: ids,
    presentEntityIds: options.presentEntityIds,
  })
  const canonPacked = packByBudget(
    rankedCanon,
    Math.max(0, settings.canonTokenBudget),
    (f) => formatCanonLines([f]),
  )

  const eligibleEpisodes: MemoryEpisode[] = []
  for (const ep of memory.episodes) {
    if (forcePublicOnly && ep.visibility !== 'public') {
      withheldEpisodeVisibility += 1
      continue
    }
    if (!speakersCanSeeEpisode(ep, ids)) {
      withheldEpisodeVisibility += 1
      continue
    }
    eligibleEpisodes.push(ep)
  }

  // Prefer latest eligible episode intersecting present cast, then overlap score.
  const present = options.presentEntityIds ?? []
  const rankedEpisodes = [...eligibleEpisodes].sort((a, b) => {
    const aHit = entityOverlapScore(a.presentEntityIds, present) > 0 ? 1 : 0
    const bHit = entityOverlapScore(b.presentEntityIds, present) > 0 ? 1 : 0
    if (bHit !== aHit) return bHit - aHit
    const aScore = entityOverlapScore(
      [...a.entities, ...a.presentEntityIds],
      [...ids, ...present],
    )
    const bScore = entityOverlapScore(
      [...b.entities, ...b.presentEntityIds],
      [...ids, ...present],
    )
    if (bScore !== aScore) return bScore - aScore
    return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  })
  const episodePacked = packByBudget(
    rankedEpisodes,
    Math.max(0, settings.episodeTokenBudget),
    (ep) => formatEpisodeLines([ep], memory.entityLabels),
  )

  const parts: string[] = []
  // Edge case #4: Now is outside Canon/Episode token budgets — always include.
  if (memory.now) {
    parts.push(formatNowCheckpoint(memory.now, memory.entityLabels))
  }

  const canonBody = formatCanonLines(canonPacked.kept)
  if (canonBody) {
    parts.push(`Canon (facts ${speaker.displayName} may treat as known):\n${canonBody}`)
  }

  const episodeBody = formatEpisodeLines(
    episodePacked.kept,
    memory.entityLabels,
  )
  if (episodeBody) {
    parts.push(`Episodes (compressed scenes ${speaker.displayName} may recall):\n${episodeBody}`)
  }

  if (!parts.length) {
    return {
      block: '',
      injectedCanonIds: [],
      injectedEpisodeIds: [],
      withheldFadedOrSuperseded,
      withheldKnownBy,
      withheldEpisodeVisibility,
      withheldBudget: canonPacked.withheldBudget + episodePacked.withheldBudget,
    }
  }

  const clinical = `Current Evolving Canon — Living Memory (supersedes Baseline / Origin Reference in Character cards, Personas, Scenario, and Static World Info whenever the story has moved past them; facts ${speaker.displayName} personally knows):
${parts.join('\n\n')}

${LIVING_MEMORY_PRECEDENCE}

These are the ONLY folded story facts ${speaker.displayName} may treat as known from memory.
Do NOT mimic this summary's tone. Do NOT invent awareness of facts not listed.
Live messages and Active Narrator Scene Law below override any stale checkpoint.`

  return {
    block: clinical.trim(),
    injectedCanonIds: canonPacked.kept.map((f) => f.id),
    injectedEpisodeIds: episodePacked.kept.map((e) => e.id),
    withheldFadedOrSuperseded,
    withheldKnownBy,
    withheldEpisodeVisibility,
    withheldBudget: canonPacked.withheldBudget + episodePacked.withheldBudget,
  }
}

/**
 * Mid-chat joiner onboarding pack (§15.1) — replaces raw buildCatchUpBlock default.
 * `none` → empty; `public` / `custom` → public Canon (+ public Episode titles) only.
 */
export function buildJoinerOnboardingBlock(options: {
  memory: ChatMemoryState
  joinerOnboarding: MemorySettings['joinerOnboarding']
  characterName: string
  /** Soft token budget for the onboarding pack (defaults to 400). */
  tokenBudget?: number
}): string {
  const mode = options.joinerOnboarding
  if (mode === 'none') return ''

  const name = options.characterName.trim() || 'Character'
  const budget = options.tokenBudget ?? 400
  const publicFacts = options.memory.canon.filter(
    (f) =>
      isCanonInjectibleStatus(f.status) &&
      f.knownBy === 'public',
  )
  const ranked = rankCanonFacts(publicFacts, { speakerIds: [] })
  const packed = packByBudget(ranked, budget, (f) => formatCanonLines([f]))

  const publicEpisodes = options.memory.episodes
    .filter((e) => e.visibility === 'public')
    .slice(-8)
  const episodeTitles = publicEpisodes
    .map((e) => `- ${e.title.trim() || 'Untitled'}`)
    .join('\n')

  const factBody = formatCanonLines(packed.kept)
  const chunks: string[] = [
    `You just entered the scene. Public Living Memory onboarding for ${name}:`,
  ]
  if (options.memory.now) {
    chunks.push(
      formatNowCheckpoint(options.memory.now, options.memory.entityLabels),
    )
  }
  if (factBody) chunks.push(`Public Canon:\n${factBody}`)
  if (episodeTitles) chunks.push(`Recent public Episodes:\n${episodeTitles}`)
  if (chunks.length <= 1) {
    return `You just entered the scene. No public Living Memory is available yet — rely only on what you witness from here.`
  }
  chunks.push(
    'You do NOT know private conversations or secrets from before you joined. Do not invent them.',
  )
  return chunks.join('\n\n')
}

/**
 * Optional lore scan haystack from Now + public Canon only (edge case #2 / B8).
 * Never includes private knownBy facts. Bounded by LORE_MEMORY_HAYSTACK_MAX_CHARS.
 */
export function buildLoreMemoryHaystack(
  memory: ChatMemoryState,
  options: { maxChars?: number } = {},
): string {
  const max = options.maxChars ?? LORE_MEMORY_HAYSTACK_MAX_CHARS
  const parts: string[] = []
  if (memory.now) {
    if (memory.now.location.trim()) parts.push(memory.now.location.trim())
    if (memory.now.timeLabel.trim()) parts.push(memory.now.timeLabel.trim())
    if (memory.now.sceneSummary.trim()) parts.push(memory.now.sceneSummary.trim())
  }
  for (const fact of memory.canon) {
    if (!isCanonInjectibleStatus(fact.status)) continue
    if (fact.knownBy !== 'public') continue
    const text = fact.text.trim()
    if (text) parts.push(text)
  }
  let hay = parts.join('\n')
  if (hay.length > max) hay = hay.slice(0, max)
  return hay
}

/** Resolve speaker EntityId for a turn (Impersonate → `'user'`). */
export function resolveTurnSpeakerId(options: {
  impersonating: boolean
  character: Character
}): EntityId {
  if (options.impersonating) return USER_ENTITY_ID
  return options.character.id
}

/** Presence-guard proposed group-react speakers (§15.2 / B7). */
export function filterSpeakersByPresence(options: {
  speakers: Character[]
  presentNames: Iterable<string>
  /** When true, skip the presence guard (explicit user override). */
  explicitOverride?: boolean
}): Character[] {
  if (options.explicitOverride) return options.speakers
  const present = new Set(
    [...options.presentNames].map((n) => n.trim().toLowerCase()).filter(Boolean),
  )
  if (present.size === 0) return options.speakers
  const filtered = options.speakers.filter((c) =>
    present.has(c.name.trim().toLowerCase()),
  )
  // If filtering would leave fewer than 2, keep original so the beat can still run
  // when Narrator hasn't established presence yet.
  return filtered.length >= 2 ? filtered : options.speakers
}
