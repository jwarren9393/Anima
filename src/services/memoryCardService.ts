/**
 * Living Memory Card helpers — Phase 5 (§17).
 * Pure mutations for Now / Canon / knownBy / filters. Persist via chatService.saveChat.
 */

import type { Character } from '../models/character'
import type { ChatSession } from '../models/chat'
import {
  emptyChatMemoryState,
  isMemoryV2Empty,
  newCanonFactId,
  upsertEntityLabel,
  USER_ENTITY_ID,
  type CanonFact,
  type CanonFactStatus,
  type CanonFactType,
  type ChatMemoryState,
  type EntityId,
  type MemoryEpisode,
  type NowCheckpoint,
} from '../models/memoryV2'
import { ensureSeedMemoryState } from './memoryCurateService'
import { getLiveFoldStatus } from './memoryFoldService'
import { memorySchedulerService } from './memorySchedulerService'

export type MemoryCardTab = 'now' | 'threads' | 'facts' | 'episodes'

export type MemorySortMode =
  | 'newest'
  | 'chronological'
  | 'importance'
  | 'character'

export const DEFAULT_SORT_BY_TAB: Record<MemoryCardTab, MemorySortMode> = {
  now: 'newest',
  threads: 'importance',
  facts: 'newest',
  episodes: 'newest',
}

export const SORT_MODE_LABELS: Record<MemorySortMode, string> = {
  newest: 'Newest first',
  chronological: 'Chronological',
  importance: 'Importance (High → Low)',
  character: 'By character',
}

export const PRIORITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  5: 'Core',
  4: 'High',
  3: 'Normal',
  2: 'Minor',
  1: 'Trivial',
}

export function formatPriorityOption(level: 1 | 2 | 3 | 4 | 5): string {
  return `Priority: ${level} · ${PRIORITY_LABELS[level]}`
}

export const FACT_TYPE_LABELS: Record<CanonFactType, string> = {
  relationship: 'Relationship',
  event: 'Event',
  secret: 'Secret',
  promise: 'Promise',
  thread: 'Plot thread',
  goal: 'Goal',
  injury: 'Injury',
  item: 'Item',
  world: 'World',
  rule: 'Rule',
  other: 'Note',
}

export const FACT_STATUS_LABELS: Record<CanonFactStatus, string> = {
  open: 'Active',
  resolved: 'Resolved',
  faded: 'Faded',
  superseded: 'Replaced',
}

export type MemoryFilterOptions = {
  query?: string
  castFilter?: CastFilterId
  showResolvedFaded?: boolean
  secretsOnly?: boolean
}

export const OPEN_THREAD_TYPES: ReadonlySet<CanonFactType> = new Set([
  'promise',
  'thread',
  'goal',
])

export type CastFilterId = 'all' | 'public' | EntityId

export type KnownByRemoveResult =
  | { ok: true; fact: CanonFact }
  | {
      ok: false
      reason: 'last_known_by' | 'not_private' | 'not_present'
      message: string
    }

/** Migrate banner: legacy summary present and memoryV2 absent/empty. */
export function shouldShowMigrateBanner(session: ChatSession): boolean {
  const legacy = (session.memorySummary ?? '').trim()
  if (!legacy) return false
  return !session.memoryV2 || isMemoryV2Empty(session.memoryV2)
}

/** True when a background fold is in-flight (RAM-only). */
export function isCardMutationLocked(chatId: string): boolean {
  return (
    getLiveFoldStatus(chatId) != null || memorySchedulerService.isFolding(chatId)
  )
}

export function entityLabel(
  state: ChatMemoryState | null | undefined,
  id: EntityId,
): string {
  if (!state) return id === USER_ENTITY_ID ? 'User' : id
  return state.entityLabels[id] ?? (id === USER_ENTITY_ID ? 'User' : id)
}

export function filterOpenThreads(canon: CanonFact[]): CanonFact[] {
  return canon.filter(
    (f) => OPEN_THREAD_TYPES.has(f.type) && f.status === 'open',
  )
}

export function filterSecrets(canon: CanonFact[]): CanonFact[] {
  return canon.filter(
    (f) =>
      f.knownBy !== 'public' &&
      Array.isArray(f.knownBy) &&
      f.knownBy.length > 0 &&
      f.status !== 'superseded',
  )
}

export function filterCanonByCast(
  canon: CanonFact[],
  filter: CastFilterId,
  options: { includeResolvedFaded?: boolean } = {},
): CanonFact[] {
  const includeResolvedFaded = options.includeResolvedFaded === true
  let list = canon
  if (!includeResolvedFaded) {
    list = list.filter(
      (f) => f.status === 'open' || f.status === 'resolved',
    )
  }
  if (filter === 'all') return list
  if (filter === 'public') {
    return list.filter((f) => f.knownBy === 'public')
  }
  return list.filter((f) => {
    if (f.knownBy === 'public') return false
    return f.knownBy.includes(filter) || f.entities.includes(filter)
  })
}

/**
 * Prevent emptying private knownBy via chip removal.
 * Require promote-to-public, add another entity first, or fade/resolve.
 */
export function canRemoveKnownByEntity(
  fact: CanonFact,
  entityId: EntityId,
): boolean {
  if (fact.knownBy === 'public') return false
  if (!fact.knownBy.includes(entityId)) return false
  return fact.knownBy.length > 1
}

export function removeKnownByEntity(
  fact: CanonFact,
  entityId: EntityId,
): KnownByRemoveResult {
  if (fact.knownBy === 'public') {
    return {
      ok: false,
      reason: 'not_private',
      message: 'Public facts have no private knownBy chips.',
    }
  }
  if (!fact.knownBy.includes(entityId)) {
    return {
      ok: false,
      reason: 'not_present',
      message: 'Entity is not on this fact’s knownBy list.',
    }
  }
  if (fact.knownBy.length <= 1) {
    return {
      ok: false,
      reason: 'last_known_by',
      message:
        'Cannot remove the last knownBy entity. Promote to public, add another entity, or fade/resolve the fact.',
    }
  }
  return {
    ok: true,
    fact: {
      ...fact,
      knownBy: fact.knownBy.filter((id) => id !== entityId),
      updatedAt: new Date().toISOString(),
    },
  }
}

export function addKnownByEntity(fact: CanonFact, entityId: EntityId): CanonFact {
  const id = entityId.trim()
  if (!id) return fact
  if (fact.knownBy === 'public') {
    return {
      ...fact,
      knownBy: [id],
      updatedAt: new Date().toISOString(),
    }
  }
  if (fact.knownBy.includes(id)) return fact
  return {
    ...fact,
    knownBy: [...fact.knownBy, id],
    updatedAt: new Date().toISOString(),
  }
}

export function promoteFactToPublic(fact: CanonFact): CanonFact {
  if (fact.knownBy === 'public') return fact
  return {
    ...fact,
    knownBy: 'public',
    updatedAt: new Date().toISOString(),
  }
}

export function setFactStatus(
  fact: CanonFact,
  status: CanonFactStatus,
): CanonFact {
  if (fact.status === status) return fact
  const next: CanonFact = {
    ...fact,
    status,
    updatedAt: new Date().toISOString(),
  }
  if (status !== 'superseded') {
    delete next.supersededById
  }
  return next
}

export function setFactImportance(
  fact: CanonFact,
  importance: 1 | 2 | 3 | 4 | 5,
): CanonFact {
  if (fact.importance === importance) return fact
  return {
    ...fact,
    importance,
    updatedAt: new Date().toISOString(),
  }
}

export function toggleFactBoost(fact: CanonFact): CanonFact {
  const boosted = !fact.userBoosted
  return {
    ...fact,
    userBoosted: boosted || undefined,
    importance: boosted
      ? ((Math.max(fact.importance, 4) as 1 | 2 | 3 | 4 | 5))
      : fact.importance,
    updatedAt: new Date().toISOString(),
  }
}

/** Initialize memoryV2 if absent and upsert cast/persona labels (§6.1 / B14). */
export function ensureMemoryStateForManualEdit(options: {
  session: ChatSession
  cast: Character[]
  personaName: string
}): ChatMemoryState {
  return ensureSeedMemoryState({
    memory: options.session.memoryV2,
    cast: options.cast,
    personaName: options.personaName,
  })
}

export function upsertFactInState(
  state: ChatMemoryState,
  fact: CanonFact,
): ChatMemoryState {
  const idx = state.canon.findIndex((f) => f.id === fact.id)
  if (idx < 0) {
    return { ...state, canon: [...state.canon, fact] }
  }
  const canon = [...state.canon]
  canon[idx] = fact
  return { ...state, canon }
}

export type DeletedMemoryEntry =
  | { kind: 'fact'; fact: CanonFact; index: number }
  | { kind: 'episode'; episode: MemoryEpisode; index: number }

/**
 * Remove a fact/thread from Canon while cleaning up any dangling supersededById
 * references. Leaves fold cursor, foldCount, and snapshot untouched.
 */
export function deleteFactFromState(
  state: ChatMemoryState,
  factId: string,
): { state: ChatMemoryState; deleted: DeletedMemoryEntry | null } {
  const index = state.canon.findIndex((f) => f.id === factId)
  if (index < 0) return { state, deleted: null }
  const target = state.canon[index]!
  const canon = state.canon
    .filter((f) => f.id !== factId)
    .map((f) => {
      if (f.supersededById !== factId) return f
      const cleaned = { ...f }
      delete cleaned.supersededById
      return cleaned
    })
  return {
    state: { ...state, canon },
    deleted: { kind: 'fact', fact: target, index },
  }
}

/**
 * Remove a stale episode safely without altering coveredThroughMessageId,
 * foldCount, entityLabels, or lastFoldSnapshot.
 */
export function deleteEpisodeFromState(
  state: ChatMemoryState,
  episodeId: string,
): { state: ChatMemoryState; deleted: DeletedMemoryEntry | null } {
  const index = state.episodes.findIndex((ep) => ep.id === episodeId)
  if (index < 0) return { state, deleted: null }
  const target = state.episodes[index]!
  const episodes = state.episodes.filter((ep) => ep.id !== episodeId)
  return {
    state: { ...state, episodes },
    deleted: { kind: 'episode', episode: target, index },
  }
}

/** Restore a recently deleted fact or episode at its prior index. */
export function restoreDeletedMemoryEntry(
  state: ChatMemoryState,
  deleted: DeletedMemoryEntry,
): ChatMemoryState {
  if (deleted.kind === 'fact') {
    if (state.canon.some((f) => f.id === deleted.fact.id)) return state
    const canon = [...state.canon]
    const pos = Math.min(Math.max(0, deleted.index), canon.length)
    canon.splice(pos, 0, deleted.fact)
    return { ...state, canon }
  }
  if (state.episodes.some((ep) => ep.id === deleted.episode.id)) return state
  const episodes = [...state.episodes]
  const pos = Math.min(Math.max(0, deleted.index), episodes.length)
  episodes.splice(pos, 0, deleted.episode)
  return { ...state, episodes }
}

export function buildNewFact(options: {
  text: string
  type?: CanonFactType
  knownBy?: 'public' | EntityId[]
  importance?: 1 | 2 | 3 | 4 | 5
  entities?: EntityId[]
  nowIso?: string
}): CanonFact {
  const nowIso = options.nowIso ?? new Date().toISOString()
  const text = options.text.trim()
  const knownBy = options.knownBy ?? 'public'
  const safeKnownBy: 'public' | EntityId[] =
    knownBy === 'public'
      ? 'public'
      : knownBy.length > 0
        ? knownBy
        : [USER_ENTITY_ID]
  return {
    id: newCanonFactId(),
    type: options.type ?? 'other',
    text,
    knownBy: safeKnownBy,
    importance: options.importance ?? 3,
    status: 'open',
    entities: options.entities ?? [],
    sourceMessageIds: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    lastMentionedFold: 0,
  }
}

export function applyNowEdit(
  state: ChatMemoryState,
  patch: Partial<
    Pick<
      NowCheckpoint,
      'location' | 'timeLabel' | 'presentEntityIds' | 'sceneSummary'
    >
  > & { asOfMessageId?: string },
  options: { messageFallbackId?: string; nowIso?: string } = {},
): ChatMemoryState {
  const nowIso = options.nowIso ?? new Date().toISOString()
  const prev = state.now
  const asOf =
    patch.asOfMessageId?.trim() ||
    prev?.asOfMessageId ||
    options.messageFallbackId ||
    'manual_now'
  const next: NowCheckpoint = {
    asOfMessageId: asOf,
    location: patch.location ?? prev?.location ?? '',
    timeLabel: patch.timeLabel ?? prev?.timeLabel ?? '',
    presentEntityIds:
      patch.presentEntityIds ?? prev?.presentEntityIds ?? [],
    sceneSummary: patch.sceneSummary ?? prev?.sceneSummary ?? '',
    updatedAt: nowIso,
  }
  return { ...state, now: next }
}

export function addPresentEntity(
  state: ChatMemoryState,
  entityId: EntityId,
  label: string,
  options: { messageFallbackId?: string } = {},
): ChatMemoryState {
  const id = entityId.trim()
  if (!id) return state
  let next = upsertEntityLabel(state, id, label)
  const present = next.now?.presentEntityIds ?? []
  if (present.includes(id)) return next
  return applyNowEdit(
    next,
    { presentEntityIds: [...present, id] },
    { messageFallbackId: options.messageFallbackId },
  )
}

export function removePresentEntity(
  state: ChatMemoryState,
  entityId: EntityId,
): ChatMemoryState {
  if (!state.now) return state
  return applyNowEdit(state, {
    presentEntityIds: state.now.presentEntityIds.filter((id) => id !== entityId),
  })
}

/**
 * Apply a full memoryV2 replacement onto a session (optimistic Card save).
 * Always keeps legacy memorySummary untouched.
 */
export function withUpdatedMemoryV2(
  session: ChatSession,
  memoryV2: ChatMemoryState,
): ChatSession {
  return {
    ...session,
    memoryV2,
    updatedAt: new Date().toISOString(),
  }
}

/** Collect cast + persona + labeled NPCs for chip pickers. */
export function collectEntityOptions(options: {
  state: ChatMemoryState | null | undefined
  cast: Character[]
  personaName: string
}): Array<{ id: EntityId; label: string }> {
  const map = new Map<EntityId, string>()
  map.set(USER_ENTITY_ID, options.personaName.trim() || 'User')
  for (const c of options.cast) {
    map.set(c.id, c.name)
  }
  if (options.state) {
    for (const [id, label] of Object.entries(options.state.entityLabels)) {
      if (!map.has(id)) map.set(id, label)
    }
  }
  return [...map.entries()].map(([id, label]) => ({ id, label }))
}

/** Cold empty seed used only when Card needs a writable blank state. */
export function blankMemoryState(
  cast: Character[],
  personaName: string,
): ChatMemoryState {
  return ensureSeedMemoryState({
    memory: emptyChatMemoryState(),
    cast,
    personaName,
  })
}

function normalizeQueryTerms(query?: string): string[] {
  const trimmed = (query ?? '').trim().toLowerCase()
  if (!trimmed) return []
  return trimmed.split(/\s+/).filter(Boolean)
}

function matchesAllTerms(haystackParts: Array<string | undefined>, terms: string[]): boolean {
  if (!terms.length) return true
  const haystack = haystackParts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return terms.every((t) => haystack.includes(t))
}

function isFactSecret(fact: CanonFact): boolean {
  return (
    fact.knownBy !== 'public' &&
    Array.isArray(fact.knownBy) &&
    fact.knownBy.length > 0
  )
}

/** Unified search + filter predicate for Threads and Facts & Secrets tabs. */
export function filterMemoryFacts(
  canon: CanonFact[],
  state: ChatMemoryState | null | undefined,
  options: MemoryFilterOptions & { threadsOnly?: boolean } = {},
): CanonFact[] {
  const showResolvedFaded = options.showResolvedFaded === true
  const secretsOnly = options.secretsOnly === true
  const castFilter = options.castFilter ?? 'all'
  const terms = normalizeQueryTerms(options.query)

  return canon.filter((fact) => {
    if (options.threadsOnly && !OPEN_THREAD_TYPES.has(fact.type)) {
      return false
    }
    if (!showResolvedFaded && fact.status !== 'open') {
      return false
    }
    if (secretsOnly && !isFactSecret(fact)) {
      return false
    }
    if (castFilter === 'public') {
      if (fact.knownBy !== 'public') return false
    } else if (castFilter !== 'all') {
      const inKnownBy =
        fact.knownBy !== 'public' && fact.knownBy.includes(castFilter)
      const inEntities = fact.entities.includes(castFilter)
      if (!inKnownBy && !inEntities) return false
    }
    if (!terms.length) return true

    const knownLabels =
      fact.knownBy === 'public'
        ? ['public']
        : ['secret', 'private', ...fact.knownBy.map((id) => entityLabel(state, id))]
    const entityLabels = fact.entities.map((id) => entityLabel(state, id))
    return matchesAllTerms(
      [
        fact.text,
        fact.type,
        FACT_TYPE_LABELS[fact.type],
        fact.status,
        FACT_STATUS_LABELS[fact.status],
        PRIORITY_LABELS[fact.importance],
        ...knownLabels,
        ...entityLabels,
      ],
      terms,
    )
  })
}

function primaryFactCharacterKey(
  fact: CanonFact,
  state: ChatMemoryState | null | undefined,
): { isNamed: boolean; label: string } {
  const primaryId =
    fact.entities[0] ??
    (fact.knownBy !== 'public' ? fact.knownBy[0] : undefined)
  if (!primaryId) {
    return { isNamed: false, label: 'Public' }
  }
  return { isNamed: true, label: entityLabel(state, primaryId).toLowerCase() }
}

/** Sort Canon facts deterministically according to the active SortMode. */
export function sortMemoryFacts(
  facts: CanonFact[],
  sortMode: MemorySortMode,
  state: ChatMemoryState | null | undefined,
): CanonFact[] {
  const indexed = facts.map((item, idx) => ({ item, idx }))
  indexed.sort((a, b) => {
    if (sortMode === 'chronological') {
      const cmp = a.item.createdAt.localeCompare(b.item.createdAt)
      if (cmp !== 0) return cmp
      return a.idx - b.idx
    }
    if (sortMode === 'importance') {
      if (b.item.importance !== a.item.importance) {
        return b.item.importance - a.item.importance
      }
      const boostDiff =
        (b.item.userBoosted ? 1 : 0) - (a.item.userBoosted ? 1 : 0)
      if (boostDiff !== 0) return boostDiff
      const updatedCmp = b.item.updatedAt.localeCompare(a.item.updatedAt)
      if (updatedCmp !== 0) return updatedCmp
      return b.idx - a.idx
    }
    if (sortMode === 'character') {
      const ka = primaryFactCharacterKey(a.item, state)
      const kb = primaryFactCharacterKey(b.item, state)
      if (ka.isNamed !== kb.isNamed) return ka.isNamed ? -1 : 1
      const labelCmp = ka.label.localeCompare(kb.label)
      if (labelCmp !== 0) return labelCmp
      if (b.item.importance !== a.item.importance) {
        return b.item.importance - a.item.importance
      }
      const updatedCmp = b.item.updatedAt.localeCompare(a.item.updatedAt)
      if (updatedCmp !== 0) return updatedCmp
      return a.idx - b.idx
    }
    // 'newest'
    const updatedCmp = b.item.updatedAt.localeCompare(a.item.updatedAt)
    if (updatedCmp !== 0) return updatedCmp
    const createdCmp = b.item.createdAt.localeCompare(a.item.createdAt)
    if (createdCmp !== 0) return createdCmp
    return b.idx - a.idx
  })
  return indexed.map((entry) => entry.item)
}

/** Search + filter Episodes tab. */
export function filterMemoryEpisodes(
  episodes: MemoryEpisode[],
  state: ChatMemoryState | null | undefined,
  options: Pick<MemoryFilterOptions, 'query' | 'castFilter' | 'secretsOnly'> = {},
): MemoryEpisode[] {
  const secretsOnly = options.secretsOnly === true
  const castFilter = options.castFilter ?? 'all'
  const terms = normalizeQueryTerms(options.query)

  return episodes.filter((ep) => {
    if (secretsOnly && ep.visibility !== 'private') return false
    if (castFilter === 'public') {
      if (ep.visibility !== 'public') return false
    } else if (castFilter !== 'all') {
      const matchesCast =
        ep.presentEntityIds.includes(castFilter) ||
        ep.entities.includes(castFilter) ||
        (ep.knownByOverride?.includes(castFilter) ?? false)
      if (!matchesCast) return false
    }
    if (!terms.length) return true

    const presentLabels = ep.presentEntityIds.map((id) => entityLabel(state, id))
    const entityLabels = ep.entities.map((id) => entityLabel(state, id))
    return matchesAllTerms(
      [
        ep.title,
        ep.synopsis,
        ep.visibility,
        ep.visibility === 'private' ? 'secret' : undefined,
        ep.sceneMeta?.location,
        ep.sceneMeta?.timeLabel,
        ...presentLabels,
        ...entityLabels,
      ],
      terms,
    )
  })
}

function primaryEpisodeCharacterKey(
  ep: MemoryEpisode,
  state: ChatMemoryState | null | undefined,
): { isNamed: boolean; label: string } {
  const primaryId = ep.presentEntityIds[0] ?? ep.entities[0]
  if (!primaryId) return { isNamed: false, label: 'General' }
  return { isNamed: true, label: entityLabel(state, primaryId).toLowerCase() }
}

/** Sort Episodes deterministically (importance falls back to newest first). */
export function sortMemoryEpisodes(
  episodes: MemoryEpisode[],
  sortMode: MemorySortMode,
  state: ChatMemoryState | null | undefined,
): MemoryEpisode[] {
  const indexed = episodes.map((item, idx) => ({ item, idx }))
  indexed.sort((a, b) => {
    if (sortMode === 'chronological') {
      const cmp = a.item.createdAt.localeCompare(b.item.createdAt)
      if (cmp !== 0) return cmp
      return a.idx - b.idx
    }
    if (sortMode === 'character') {
      const ka = primaryEpisodeCharacterKey(a.item, state)
      const kb = primaryEpisodeCharacterKey(b.item, state)
      if (ka.isNamed !== kb.isNamed) return ka.isNamed ? -1 : 1
      const labelCmp = ka.label.localeCompare(kb.label)
      if (labelCmp !== 0) return labelCmp
      const cmp = b.item.createdAt.localeCompare(a.item.createdAt)
      if (cmp !== 0) return cmp
      return b.idx - a.idx
    }
    // 'newest' (and 'importance' fallback)
    const cmp = b.item.createdAt.localeCompare(a.item.createdAt)
    if (cmp !== 0) return cmp
    return b.idx - a.idx
  })
  return indexed.map((entry) => entry.item)
}

export function hasNowContent(now: NowCheckpoint | null | undefined): boolean {
  if (!now) return false
  return Boolean(
    now.location.trim() ||
      now.timeLabel.trim() ||
      now.sceneSummary.trim() ||
      now.presentEntityIds.length > 0,
  )
}

/** True when the Now checkpoint matches the active search & filters. */
export function nowMatchesFilters(
  state: ChatMemoryState | null | undefined,
  options: Pick<MemoryFilterOptions, 'query' | 'castFilter' | 'secretsOnly'> = {},
): boolean {
  const now = state?.now
  if (!hasNowContent(now)) return false
  if (options.secretsOnly) return false

  const castFilter = options.castFilter ?? 'all'
  if (castFilter !== 'all' && castFilter !== 'public') {
    if (!now!.presentEntityIds.includes(castFilter)) return false
  }

  const terms = normalizeQueryTerms(options.query)
  if (!terms.length) return true

  const presentLabels = now!.presentEntityIds.map((id) => entityLabel(state, id))
  return matchesAllTerms(
    [now!.location, now!.timeLabel, now!.sceneSummary, ...presentLabels],
    terms,
  )
}

export function computeMemoryTabCounts(
  state: ChatMemoryState | null | undefined,
  options: MemoryFilterOptions = {},
): Record<MemoryCardTab, number> {
  if (!state) {
    return { now: 0, threads: 0, facts: 0, episodes: 0 }
  }
  return {
    now: nowMatchesFilters(state, options) ? 1 : 0,
    threads: filterMemoryFacts(state.canon, state, {
      ...options,
      threadsOnly: true,
    }).length,
    facts: filterMemoryFacts(state.canon, state, options).length,
    episodes: filterMemoryEpisodes(state.episodes, state, options).length,
  }
}
