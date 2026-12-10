/**
 * Living Memory Pass 2 — Patch Curate + deterministic patch applier
 * (docs/memory-system.md §§9–10).
 */

import type { Character } from '../models/character'
import type { ChatMessage } from '../models/chat'
import {
  cloneChatMemoryState,
  emptyChatMemoryState,
  MAX_FADED_SUPERSEDED_FACTS,
  newCanonFactId,
  newEpisodeId,
  npcEntityId,
  upsertEntityLabel,
  USER_ENTITY_ID,
  type CanonFact,
  type CanonFactStatus,
  type CanonFactType,
  type ChatMemoryState,
  type EntityAliasTable,
  type EntityId,
  type MemoryBehaviorPresetId,
  type MemoryEpisode,
  type MemoryFoldSnapshot,
  type MemoryPatchOp,
  type MemorySettings,
  type NowCheckpoint,
} from '../models/memoryV2'
import type { Persona } from '../models/persona'
import {
  parseStrictJsonObject,
  type Pass1ExtractResult,
} from './memoryExtractService'
import { nanoGptService } from './nanogptService'
import { settingsService, type SamplingSettings } from './settingsService'

const CANON_TYPES = new Set<CanonFactType>([
  'relationship',
  'event',
  'secret',
  'promise',
  'thread',
  'goal',
  'injury',
  'item',
  'world',
  'rule',
  'other',
])

const CANON_STATUSES = new Set<CanonFactStatus>([
  'open',
  'resolved',
  'faded',
  'superseded',
])

const ALLOWED_OPS = new Set([
  'add_fact',
  'update_fact',
  'add_known_by',
  'remove_known_by',
  'set_status',
  'set_importance',
  'supersede_fact',
  'fade_fact',
  'append_episode',
  'update_now',
])

const PRESET_ADDENDA: Record<MemoryBehaviorPresetId, string> = {
  balanced_chronicle:
    'Bias: keep plot threads + public world; moderate secret retention.',
  strict_intrigue:
    'Bias: prefer private knownBy; keep secrets/promises longer; rarer public promotion.',
  light_adventure:
    'Bias: prefer locations/items/goals; fade minor social promises faster.',
}

const PASS2_SYSTEM = `You are Anima Memory Curator (Pass 2). You update memory ONLY by emitting JSON patch operations.
NEVER rewrite the full canon list. NEVER output prose.

Allowed ops:
add_fact, update_fact, add_known_by, remove_known_by, set_status,
set_importance, supersede_fact, fade_fact, append_episode, update_now

Rules:
- knownBy on every add_fact is mandatory ("public" or entity IDs from the alias map).
- Merge duplicates; supersede contradictions; resolve/fade completed promises/threads.
- On timeJump=true, re-evaluate injury / short-term promise / active scene tensions
  (resolved | faded | update_fact).
- append_episode when closing a scene stretch; set visibility/presentEntityIds per rules:
  * Always set presentEntityIds to who was physically present.
  * Prefer public when Narrator/group shared camera or unsure (bias against false private).
  * Prefer private for aside/whisper/alone-with subsets.
- update_now to the latest checkpoint.
- Output STRICT JSON: { "ops": [ ... ] }`

function normKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function buildEntityAliasTable(options: {
  cast: Character[]
  personaName: string
  entityLabels: Record<EntityId, string>
}): EntityAliasTable {
  const table: EntityAliasTable = {}
  // Persisted labels first…
  for (const [id, label] of Object.entries(options.entityLabels)) {
    if (!id || !label) continue
    table[normKey(label)] = id
  }
  // …live cast/persona win for matching (§6.1)
  table[normKey(options.personaName || 'User')] = USER_ENTITY_ID
  table.user = USER_ENTITY_ID
  table['{{user}}'] = USER_ENTITY_ID
  for (const c of options.cast) {
    if (!c.id || !c.name) continue
    table[normKey(c.name)] = c.id
  }
  return table
}

/**
 * Resolve a name/id token to EntityId. Unknown named NPCs mint npc:<slug>
 * and register into entityLabels (Phase 2 lock).
 */
export function resolveEntityToken(
  token: string,
  alias: EntityAliasTable,
  state: ChatMemoryState,
): { id: EntityId; state: ChatMemoryState } {
  const trimmed = token.trim()
  if (!trimmed) {
    return { id: npcEntityId('unknown'), state }
  }
  // Already an id?
  if (
    trimmed === USER_ENTITY_ID ||
    trimmed.startsWith('npc:') ||
    trimmed.startsWith('char_') ||
    state.entityLabels[trimmed] ||
    Object.values(alias).includes(trimmed)
  ) {
    return { id: trimmed, state }
  }
  const key = normKey(trimmed)
  const existing = alias[key]
  if (existing) return { id: existing, state }

  const id = npcEntityId(trimmed)
  alias[key] = id
  const next = upsertEntityLabel(state, id, trimmed)
  return { id, state: next }
}

function resolveKnownBy(
  value: 'public' | string[] | unknown,
  alias: EntityAliasTable,
  state: ChatMemoryState,
): { knownBy: 'public' | EntityId[]; state: ChatMemoryState } {
  if (value === 'public') return { knownBy: 'public', state }
  if (!Array.isArray(value)) return { knownBy: 'public', state }
  let next = state
  const ids: EntityId[] = []
  const seen = new Set<string>()
  for (const token of value) {
    const { id, state: s } = resolveEntityToken(String(token), alias, next)
    next = s
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return { knownBy: ids.length ? ids : [USER_ENTITY_ID], state: next }
}

function resolveEntityList(
  value: unknown,
  alias: EntityAliasTable,
  state: ChatMemoryState,
): { ids: EntityId[]; state: ChatMemoryState } {
  if (!Array.isArray(value)) return { ids: [], state }
  let next = state
  const ids: EntityId[] = []
  const seen = new Set<string>()
  for (const token of value) {
    const { id, state: s } = resolveEntityToken(String(token), alias, next)
    next = s
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return { ids, state: next }
}

function parseImportance(value: unknown): 1 | 2 | 3 | 4 | 5 {
  const n = typeof value === 'number' ? value : Number(value)
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n
  return 3
}

function parseFactType(value: unknown): CanonFactType {
  const t = String(value ?? 'other').trim() as CanonFactType
  return CANON_TYPES.has(t) ? t : 'other'
}

function parseStatus(value: unknown): CanonFactStatus {
  const t = String(value ?? 'open').trim() as CanonFactStatus
  return CANON_STATUSES.has(t) ? t : 'open'
}

export class MemoryPatchValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MemoryPatchValidationError'
  }
}

export type PatchNormalizeDefaults = {
  /** Fold speakers — fill omitted append_episode.presentEntityIds. */
  defaultPresentEntityIds?: string[]
  defaultStartMessageId?: string
  defaultEndMessageId?: string
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MemoryPatchValidationError(`${label} must be an object`)
  }
  return value as Record<string, unknown>
}

/**
 * Tolerate common LLM shape quirks before strict validation:
 * - flattened append_episode / update_now / add_fact fields (no nested object)
 * - missing presentEntityIds → fold speakers
 * - missing start/end message ids → fold bounds
 */
export function normalizeRawPatchOpShape(
  raw: unknown,
  defaults: PatchNormalizeDefaults = {},
): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const obj = { ...(raw as Record<string, unknown>) }
  const op = String(obj.op ?? '').trim()

  if (op === 'append_episode') {
    let episode: Record<string, unknown>
    if (obj.episode && typeof obj.episode === 'object' && !Array.isArray(obj.episode)) {
      episode = { ...(obj.episode as Record<string, unknown>) }
    } else {
      episode = {
        id: obj.id,
        startMessageId: obj.startMessageId,
        endMessageId: obj.endMessageId,
        title: obj.title,
        synopsis: obj.synopsis,
        entities: obj.entities,
        presentEntityIds: obj.presentEntityIds,
        visibility: obj.visibility,
        knownByOverride: obj.knownByOverride,
        sceneMeta: obj.sceneMeta,
        createdAt: obj.createdAt,
      }
    }
    if (
      !('presentEntityIds' in episode) ||
      !Array.isArray(episode.presentEntityIds)
    ) {
      episode.presentEntityIds = [
        ...(defaults.defaultPresentEntityIds ?? []),
      ]
    }
    if (!String(episode.startMessageId ?? '').trim() && defaults.defaultStartMessageId) {
      episode.startMessageId = defaults.defaultStartMessageId
    }
    if (!String(episode.endMessageId ?? '').trim() && defaults.defaultEndMessageId) {
      episode.endMessageId = defaults.defaultEndMessageId
    }
    if (!('visibility' in episode) || episode.visibility == null || episode.visibility === '') {
      episode.visibility = 'public'
    }
    return { op: 'append_episode', episode }
  }

  if (op === 'update_now') {
    let now: Record<string, unknown>
    if (obj.now && typeof obj.now === 'object' && !Array.isArray(obj.now)) {
      now = { ...(obj.now as Record<string, unknown>) }
    } else {
      now = {
        asOfMessageId: obj.asOfMessageId,
        location: obj.location,
        timeLabel: obj.timeLabel,
        presentEntityIds: obj.presentEntityIds,
        sceneSummary: obj.sceneSummary,
        updatedAt: obj.updatedAt,
      }
    }
    if (!String(now.asOfMessageId ?? '').trim() && defaults.defaultEndMessageId) {
      now.asOfMessageId = defaults.defaultEndMessageId
    }
    if (
      !('presentEntityIds' in now) ||
      !Array.isArray(now.presentEntityIds)
    ) {
      now.presentEntityIds = [...(defaults.defaultPresentEntityIds ?? [])]
    }
    return { op: 'update_now', now }
  }

  if (op === 'add_fact') {
    if (!obj.fact || typeof obj.fact !== 'object' || Array.isArray(obj.fact)) {
      const {
        op: _op,
        fact: _fact,
        ...rest
      } = obj
      return { op: 'add_fact', fact: rest }
    }
  }

  return obj
}

/** Validate a single raw op (pre-alias). Throws on reject. */
export function validateRawPatchOp(raw: unknown): MemoryPatchOp {
  const obj = requireObject(raw, 'op')
  const op = String(obj.op ?? '').trim()
  if (!ALLOWED_OPS.has(op)) {
    throw new MemoryPatchValidationError(`Unknown op: ${op || '(empty)'}`)
  }

  switch (op) {
    case 'add_fact': {
      const fact = requireObject(obj.fact, 'add_fact.fact')
      const text = String(fact.text ?? '').trim()
      if (!text) throw new MemoryPatchValidationError('add_fact requires text')
      if (!('knownBy' in fact)) {
        throw new MemoryPatchValidationError('add_fact requires knownBy')
      }
      return {
        op: 'add_fact',
        fact: {
          id: String(fact.id ?? '').trim() || newCanonFactId(),
          type: parseFactType(fact.type),
          text,
          knownBy:
            fact.knownBy === 'public'
              ? 'public'
              : Array.isArray(fact.knownBy)
                ? fact.knownBy.map(String)
                : 'public',
          importance: parseImportance(fact.importance),
          status: parseStatus(fact.status),
          entities: Array.isArray(fact.entities)
            ? fact.entities.map(String)
            : [],
          sourceMessageIds: Array.isArray(fact.sourceMessageIds)
            ? fact.sourceMessageIds.map(String)
            : [],
          userBoosted: fact.userBoosted === true ? true : undefined,
          createdAt:
            typeof fact.createdAt === 'string' ? fact.createdAt : undefined,
          updatedAt:
            typeof fact.updatedAt === 'string' ? fact.updatedAt : undefined,
          lastMentionedFold:
            typeof fact.lastMentionedFold === 'number'
              ? fact.lastMentionedFold
              : undefined,
        },
      }
    }
    case 'update_fact': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError('update_fact requires id')
      const patch = requireObject(obj.patch, 'update_fact.patch')
      return {
        op: 'update_fact',
        id,
        patch: {
          text: patch.text != null ? String(patch.text) : undefined,
          type: patch.type != null ? parseFactType(patch.type) : undefined,
          entities: Array.isArray(patch.entities)
            ? patch.entities.map(String)
            : undefined,
          importance:
            patch.importance != null
              ? parseImportance(patch.importance)
              : undefined,
          userBoosted:
            patch.userBoosted === true
              ? true
              : patch.userBoosted === false
                ? false
                : undefined,
        },
      }
    }
    case 'add_known_by':
    case 'remove_known_by': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError(`${op} requires id`)
      const entityIds = Array.isArray(obj.entityIds)
        ? obj.entityIds.map(String)
        : []
      if (!entityIds.length) {
        throw new MemoryPatchValidationError(`${op} requires entityIds`)
      }
      return { op, id, entityIds }
    }
    case 'set_status': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError('set_status requires id')
      const status = parseStatus(obj.status)
      const supersededById = String(obj.supersededById ?? '').trim()
      return {
        op: 'set_status',
        id,
        status,
        ...(supersededById ? { supersededById } : {}),
      }
    }
    case 'set_importance': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError('set_importance requires id')
      return { op: 'set_importance', id, importance: parseImportance(obj.importance) }
    }
    case 'supersede_fact': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError('supersede_fact requires id')
      const replacement = validateRawPatchOp(obj.replacement)
      if (replacement.op !== 'add_fact') {
        throw new MemoryPatchValidationError(
          'supersede_fact.replacement must be add_fact',
        )
      }
      return { op: 'supersede_fact', id, replacement }
    }
    case 'fade_fact': {
      const id = String(obj.id ?? '').trim()
      if (!id) throw new MemoryPatchValidationError('fade_fact requires id')
      return { op: 'fade_fact', id }
    }
    case 'append_episode': {
      const episode = requireObject(obj.episode, 'append_episode.episode')
      if (!('visibility' in episode)) {
        throw new MemoryPatchValidationError(
          'append_episode requires visibility',
        )
      }
      if (!('presentEntityIds' in episode) || !Array.isArray(episode.presentEntityIds)) {
        throw new MemoryPatchValidationError(
          'append_episode requires presentEntityIds',
        )
      }
      const visibility =
        String(episode.visibility).trim() === 'private' ? 'private' : 'public'
      const presentEntityIds = episode.presentEntityIds.map(String)
      if (visibility === 'private' && presentEntityIds.length === 0) {
        throw new MemoryPatchValidationError(
          'private episode cannot have empty presentEntityIds',
        )
      }
      return {
        op: 'append_episode',
        episode: {
          id: String(episode.id ?? '').trim() || newEpisodeId(),
          startMessageId: String(episode.startMessageId ?? '').trim(),
          endMessageId: String(episode.endMessageId ?? '').trim(),
          title: String(episode.title ?? '').trim() || 'Episode',
          synopsis: String(episode.synopsis ?? '').trim(),
          entities: Array.isArray(episode.entities)
            ? episode.entities.map(String)
            : [],
          presentEntityIds,
          visibility,
          knownByOverride: Array.isArray(episode.knownByOverride)
            ? episode.knownByOverride.map(String)
            : undefined,
          sceneMeta:
            episode.sceneMeta && typeof episode.sceneMeta === 'object'
              ? (episode.sceneMeta as MemoryEpisode['sceneMeta'])
              : undefined,
          createdAt:
            typeof episode.createdAt === 'string'
              ? episode.createdAt
              : undefined,
        },
      }
    }
    case 'update_now': {
      const now = requireObject(obj.now, 'update_now.now')
      const asOfMessageId = String(now.asOfMessageId ?? '').trim()
      if (!asOfMessageId) {
        throw new MemoryPatchValidationError(
          'update_now requires now.asOfMessageId',
        )
      }
      return {
        op: 'update_now',
        now: {
          asOfMessageId,
          location: String(now.location ?? '').trim(),
          timeLabel: String(now.timeLabel ?? '').trim(),
          presentEntityIds: Array.isArray(now.presentEntityIds)
            ? now.presentEntityIds.map(String)
            : [],
          sceneSummary: String(now.sceneSummary ?? '').trim(),
          updatedAt:
            String(now.updatedAt ?? '').trim() || new Date().toISOString(),
        },
      }
    }
    default:
      throw new MemoryPatchValidationError(`Unhandled op: ${op}`)
  }
}

export function parsePass2Ops(
  raw: string,
  defaults: PatchNormalizeDefaults = {},
): MemoryPatchOp[] {
  const obj = parseStrictJsonObject(raw, 'Pass 2')
  if (!('ops' in obj) || !Array.isArray(obj.ops)) {
    throw new MemoryPatchValidationError('Pass 2 JSON missing ops array')
  }
  return obj.ops.map((op) =>
    validateRawPatchOp(normalizeRawPatchOpShape(op, defaults)),
  )
}

/** Resolve default present speakers for Pass 2 normalization. */
export function defaultPresentEntityIdsForFold(options: {
  extract: Pass1ExtractResult
  memory: ChatMemoryState
  cast: Character[]
  personaName: string
}): string[] {
  const alias = buildEntityAliasTable({
    cast: options.cast,
    personaName: options.personaName,
    entityLabels: options.memory.entityLabels,
  })
  const names = options.extract.suggestedNow?.presentNames ?? []
  if (names.length) {
    return names.map((name) => {
      const key = name.trim().toLowerCase().replace(/\s+/g, ' ')
      return alias[key] ?? name
    })
  }
  if (options.memory.now?.presentEntityIds?.length) {
    return [...options.memory.now.presentEntityIds]
  }
  return [USER_ENTITY_ID, ...options.cast.map((c) => c.id)]
}

export type ApplyPatchesResult = {
  state: ChatMemoryState
  applied: number
}

function findFactIndex(canon: CanonFact[], id: string): number {
  return canon.findIndex((f) => f.id === id)
}

/**
 * Apply validated ops in order. Resolves name tokens → EntityIds and
 * auto-registers unknown NPCs. Handles supersede_fact linkage.
 */
export function applyMemoryPatches(options: {
  state: ChatMemoryState
  ops: MemoryPatchOp[]
  alias: EntityAliasTable
  foldCountAfter: number
  nowIso?: string
  autoFadeAfterFolds: number
}): ApplyPatchesResult {
  const nowIso = options.nowIso ?? new Date().toISOString()
  let state = cloneChatMemoryState(options.state)
  const alias = { ...options.alias }
  let applied = 0

  const touch = (fact: CanonFact): CanonFact => ({
    ...fact,
    updatedAt: nowIso,
    lastMentionedFold: options.foldCountAfter,
  })

  for (const op of options.ops) {
    switch (op.op) {
      case 'add_fact': {
        let known = resolveKnownBy(op.fact.knownBy, alias, state)
        state = known.state
        const ents = resolveEntityList(op.fact.entities, alias, state)
        state = ents.state
        const id = op.fact.id?.trim() || newCanonFactId()
        const fact: CanonFact = {
          id,
          type: op.fact.type,
          text: op.fact.text.trim(),
          knownBy: known.knownBy,
          importance: op.fact.importance,
          status: op.fact.status ?? 'open',
          entities: ents.ids,
          sourceMessageIds: [...(op.fact.sourceMessageIds ?? [])],
          createdAt: op.fact.createdAt ?? nowIso,
          updatedAt: op.fact.updatedAt ?? nowIso,
          lastMentionedFold:
            op.fact.lastMentionedFold ?? options.foldCountAfter,
          ...(op.fact.userBoosted ? { userBoosted: true } : {}),
        }
        state = {
          ...state,
          canon: [...state.canon, fact],
        }
        applied++
        break
      }
      case 'update_fact': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `update_fact: unknown id ${op.id}`,
          )
        }
        const prev = state.canon[idx]!
        let entities = prev.entities
        if (op.patch.entities) {
          const resolved = resolveEntityList(op.patch.entities, alias, state)
          state = resolved.state
          entities = resolved.ids
        }
        const next: CanonFact = touch({
          ...prev,
          text: op.patch.text?.trim() || prev.text,
          type: op.patch.type ?? prev.type,
          entities,
          importance: op.patch.importance ?? prev.importance,
          userBoosted:
            op.patch.userBoosted === undefined
              ? prev.userBoosted
              : op.patch.userBoosted || undefined,
        })
        const canon = [...state.canon]
        canon[idx] = next
        state = { ...state, canon }
        applied++
        break
      }
      case 'add_known_by': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `add_known_by: unknown id ${op.id}`,
          )
        }
        const prev = state.canon[idx]!
        if (prev.knownBy === 'public') {
          applied++
          break
        }
        const resolved = resolveEntityList(op.entityIds, alias, state)
        state = resolved.state
        const set = new Set(prev.knownBy)
        for (const id of resolved.ids) set.add(id)
        const canon = [...state.canon]
        canon[idx] = touch({ ...prev, knownBy: [...set] })
        state = { ...state, canon }
        applied++
        break
      }
      case 'remove_known_by': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `remove_known_by: unknown id ${op.id}`,
          )
        }
        const prev = state.canon[idx]!
        if (prev.knownBy === 'public') {
          throw new MemoryPatchValidationError(
            'remove_known_by cannot target public facts',
          )
        }
        const resolved = resolveEntityList(op.entityIds, alias, state)
        state = resolved.state
        const drop = new Set(resolved.ids)
        const nextKnown = prev.knownBy.filter((id) => !drop.has(id))
        if (nextKnown.length === 0) {
          throw new MemoryPatchValidationError(
            'remove_known_by would leave empty knownBy',
          )
        }
        const canon = [...state.canon]
        canon[idx] = touch({ ...prev, knownBy: nextKnown })
        state = { ...state, canon }
        applied++
        break
      }
      case 'set_status': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `set_status: unknown id ${op.id}`,
          )
        }
        const prev = state.canon[idx]!
        const canon = [...state.canon]
        canon[idx] = touch({
          ...prev,
          status: op.status,
          ...(op.supersededById
            ? { supersededById: op.supersededById }
            : {}),
        })
        state = { ...state, canon }
        applied++
        break
      }
      case 'set_importance': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `set_importance: unknown id ${op.id}`,
          )
        }
        const prev = state.canon[idx]!
        const canon = [...state.canon]
        canon[idx] = touch({ ...prev, importance: op.importance })
        state = { ...state, canon }
        applied++
        break
      }
      case 'supersede_fact': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(
            `supersede_fact: unknown id ${op.id}`,
          )
        }
        // Apply replacement add_fact first so we have a stable id.
        const replacementOp = op.replacement
        let known = resolveKnownBy(replacementOp.fact.knownBy, alias, state)
        state = known.state
        const ents = resolveEntityList(replacementOp.fact.entities, alias, state)
        state = ents.state
        const replacementId =
          replacementOp.fact.id?.trim() || newCanonFactId()
        const replacement: CanonFact = {
          id: replacementId,
          type: replacementOp.fact.type,
          text: replacementOp.fact.text.trim(),
          knownBy: known.knownBy,
          importance: replacementOp.fact.importance,
          status: replacementOp.fact.status ?? 'open',
          entities: ents.ids,
          sourceMessageIds: [
            ...(replacementOp.fact.sourceMessageIds ?? []),
          ],
          createdAt: replacementOp.fact.createdAt ?? nowIso,
          updatedAt: nowIso,
          lastMentionedFold: options.foldCountAfter,
          ...(replacementOp.fact.userBoosted ? { userBoosted: true } : {}),
        }
        const prev = state.canon[idx]!
        const canon = [...state.canon]
        canon[idx] = {
          ...prev,
          status: 'superseded',
          supersededById: replacementId,
          updatedAt: nowIso,
        }
        canon.push(replacement)
        state = { ...state, canon }
        applied++
        break
      }
      case 'fade_fact': {
        const idx = findFactIndex(state.canon, op.id)
        if (idx < 0) {
          throw new MemoryPatchValidationError(`fade_fact: unknown id ${op.id}`)
        }
        const prev = state.canon[idx]!
        const canon = [...state.canon]
        canon[idx] = touch({ ...prev, status: 'faded' })
        state = { ...state, canon }
        applied++
        break
      }
      case 'append_episode': {
        const present = resolveEntityList(
          op.episode.presentEntityIds,
          alias,
          state,
        )
        state = present.state
        if (
          op.episode.visibility === 'private' &&
          present.ids.length === 0
        ) {
          throw new MemoryPatchValidationError(
            'private episode cannot have empty presentEntityIds',
          )
        }
        const entities = resolveEntityList(op.episode.entities, alias, state)
        state = entities.state
        let knownByOverride: EntityId[] | undefined
        if (op.episode.knownByOverride?.length) {
          const ov = resolveEntityList(op.episode.knownByOverride, alias, state)
          state = ov.state
          knownByOverride = ov.ids
        }
        const episode: MemoryEpisode = {
          id: op.episode.id?.trim() || newEpisodeId(),
          startMessageId: op.episode.startMessageId,
          endMessageId: op.episode.endMessageId,
          title: op.episode.title || 'Episode',
          synopsis: op.episode.synopsis,
          entities: entities.ids,
          presentEntityIds: present.ids,
          visibility: op.episode.visibility,
          ...(knownByOverride ? { knownByOverride } : {}),
          ...(op.episode.sceneMeta ? { sceneMeta: op.episode.sceneMeta } : {}),
          createdAt: op.episode.createdAt ?? nowIso,
        }
        state = {
          ...state,
          episodes: [...state.episodes, episode],
        }
        applied++
        break
      }
      case 'update_now': {
        const present = resolveEntityList(
          op.now.presentEntityIds,
          alias,
          state,
        )
        state = present.state
        const now: NowCheckpoint = {
          asOfMessageId: op.now.asOfMessageId,
          location: op.now.location,
          timeLabel: op.now.timeLabel,
          presentEntityIds: present.ids,
          sceneSummary: op.now.sceneSummary,
          updatedAt: op.now.updatedAt || nowIso,
        }
        state = { ...state, now }
        applied++
        break
      }
    }
  }

  state = runAutoFade(state, {
    foldCount: options.foldCountAfter,
    autoFadeAfterFolds: options.autoFadeAfterFolds,
    nowIso,
  })
  state = pruneFadedTrivia(state)

  return { state, applied }
}

/** Auto-fade stale low-importance open facts (Invariant 6). */
export function runAutoFade(
  state: ChatMemoryState,
  options: {
    foldCount: number
    autoFadeAfterFolds: number
    nowIso?: string
  },
): ChatMemoryState {
  const nowIso = options.nowIso ?? new Date().toISOString()
  const threshold = Math.max(1, options.autoFadeAfterFolds)
  let changed = false
  const canon = state.canon.map((fact) => {
    if (fact.status !== 'open') return fact
    if (fact.userBoosted) return fact
    if (fact.importance > 2) return fact
    if (options.foldCount - fact.lastMentionedFold < threshold) return fact
    changed = true
    return { ...fact, status: 'faded' as const, updatedAt: nowIso }
  })
  return changed ? { ...state, canon } : state
}

/**
 * On timeJump, decay short-term injuries / low importance promises that
 * were not refreshed this fold (used when Pass 2 omitted them).
 */
export function applyTimeJumpDecay(
  state: ChatMemoryState,
  options: { foldCount: number; nowIso?: string },
): ChatMemoryState {
  const nowIso = options.nowIso ?? new Date().toISOString()
  let changed = false
  const canon = state.canon.map((fact) => {
    if (fact.status !== 'open' || fact.userBoosted) return fact
    if (fact.lastMentionedFold >= options.foldCount) return fact
    if (fact.type === 'injury' || (fact.type === 'promise' && fact.importance <= 2)) {
      changed = true
      return { ...fact, status: 'faded' as const, updatedAt: nowIso }
    }
    return fact
  })
  return changed ? { ...state, canon } : state
}

export function pruneFadedTrivia(state: ChatMemoryState): ChatMemoryState {
  const faded = state.canon.filter(
    (f) => f.status === 'faded' || f.status === 'superseded',
  )
  if (faded.length <= MAX_FADED_SUPERSEDED_FACTS) return state
  const keepActive = state.canon.filter(
    (f) => f.status !== 'faded' && f.status !== 'superseded',
  )
  const sorted = [...faded].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  )
  return {
    ...state,
    canon: [...keepActive, ...sorted.slice(0, MAX_FADED_SUPERSEDED_FACTS)],
  }
}

export function snapshotForRollback(state: ChatMemoryState): MemoryFoldSnapshot {
  return {
    savedAt: new Date().toISOString(),
    coveredThroughMessageId: state.coveredThroughMessageId,
    foldCount: state.foldCount,
    canon: cloneChatMemoryState(state).canon,
    episodes: cloneChatMemoryState(state).episodes,
    now: state.now ? { ...state.now } : null,
  }
}

export function restoreFromSnapshot(
  state: ChatMemoryState,
  snapshot: MemoryFoldSnapshot,
): ChatMemoryState {
  return {
    ...state,
    coveredThroughMessageId: snapshot.coveredThroughMessageId,
    foldCount: snapshot.foldCount,
    canon: structuredClone(snapshot.canon),
    episodes: structuredClone(snapshot.episodes),
    now: snapshot.now ? structuredClone(snapshot.now) : null,
    lastFoldSnapshot: null,
    dirtySinceMessageId: state.dirtySinceMessageId,
  }
}

function compactCanonIndex(state: ChatMemoryState): unknown[] {
  return state.canon
    .filter((f) => f.status === 'open' || f.status === 'resolved')
    .slice(0, 80)
    .map((f) => ({
      id: f.id,
      type: f.type,
      text: f.text,
      knownBy: f.knownBy,
      status: f.status,
      importance: f.importance,
    }))
}

export function buildPass2Messages(options: {
  extract: Pass1ExtractResult
  memory: ChatMemoryState
  alias: EntityAliasTable
  settings: MemorySettings
  endMessageId: string
  startMessageId: string
}): Array<{ role: string; content: string }> {
  const recentEps = options.memory.episodes.slice(-8).map((e) => ({
    id: e.id,
    title: e.title,
    visibility: e.visibility,
  }))
  const idToLabel: Record<string, string> = { ...options.memory.entityLabels }
  for (const [name, id] of Object.entries(options.alias)) {
    if (!idToLabel[id]) idToLabel[id] = name
  }

  const userPayload = {
    aliasMap: options.alias,
    entityLabels: idToLabel,
    canonIndex: compactCanonIndex(options.memory),
    recentEpisodes: recentEps,
    pass1: options.extract,
    foldBounds: {
      startMessageId: options.startMessageId,
      endMessageId: options.endMessageId,
    },
    customInstructions: options.settings.customInstructions,
    behaviorPreset: options.settings.behaviorPreset,
    presetBias: PRESET_ADDENDA[options.settings.behaviorPreset],
  }

  return [
    { role: 'system', content: PASS2_SYSTEM },
    { role: 'user', content: JSON.stringify(userPayload, null, 2) },
  ]
}

export type RunPass2Options = {
  extract: Pass1ExtractResult
  memory: ChatMemoryState
  cast: Character[]
  persona: Persona
  settings: MemorySettings
  endMessageId: string
  startMessageId: string
  chunk: ChatMessage[]
  complete?: (args: {
    model: string
    messages: Array<{ role: string; content: string }>
    sampling: SamplingSettings
  }) => Promise<string>
  resolveModel?: () => Promise<string>
}

export class MemoryCurateService {
  buildAlias(options: {
    cast: Character[]
    personaName: string
    entityLabels: Record<EntityId, string>
  }): EntityAliasTable {
    return buildEntityAliasTable(options)
  }

  async runPass2(options: RunPass2Options): Promise<MemoryPatchOp[]> {
    const alias = buildEntityAliasTable({
      cast: options.cast,
      personaName: options.persona.name,
      entityLabels: options.memory.entityLabels,
    })
    const messages = buildPass2Messages({
      extract: options.extract,
      memory: options.memory,
      alias,
      settings: options.settings,
      endMessageId: options.endMessageId,
      startMessageId: options.startMessageId,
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

    const defaults: PatchNormalizeDefaults = {
      defaultPresentEntityIds: defaultPresentEntityIdsForFold({
        extract: options.extract,
        memory: options.memory,
        cast: options.cast,
        personaName: options.persona.name,
      }),
      defaultStartMessageId: options.startMessageId,
      defaultEndMessageId: options.endMessageId,
    }

    const raw = await complete({ model, messages, sampling })
    try {
      return parsePass2Ops(raw, defaults)
    } catch (firstError) {
      // One silent repair retry — feed the validation error back to the model.
      const errMsg =
        firstError instanceof Error
          ? firstError.message
          : 'Pass 2 response failed validation'
      const repairMessages = [
        ...messages,
        { role: 'assistant', content: raw },
        {
          role: 'user',
          content: `Your previous JSON failed validation: ${errMsg}\nReturn corrected STRICT JSON only: { "ops": [ ... ] }. No prose.`,
        },
      ]
      const repaired = await complete({
        model,
        messages: repairMessages,
        sampling,
      })
      return parsePass2Ops(repaired, defaults)
    }
  }
}

export const memoryCurateService = new MemoryCurateService()

export function ensureSeedMemoryState(options: {
  memory?: ChatMemoryState | null
  cast: Character[]
  personaName: string
}): ChatMemoryState {
  let state = options.memory
    ? cloneChatMemoryState(options.memory)
    : emptyChatMemoryState()
  state = upsertEntityLabel(
    state,
    USER_ENTITY_ID,
    options.personaName.trim() || 'User',
  )
  for (const c of options.cast) {
    state = upsertEntityLabel(state, c.id, c.name)
  }
  return state
}
