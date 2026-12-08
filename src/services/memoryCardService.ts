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
  type NowCheckpoint,
} from '../models/memoryV2'
import { ensureSeedMemoryState } from './memoryCurateService'
import { getLiveFoldStatus } from './memoryFoldService'
import { memorySchedulerService } from './memorySchedulerService'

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
