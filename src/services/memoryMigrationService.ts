/**
 * Heuristic Scene/Ledger/[pin] → Living Memory v2 seed
 * (docs/memory-system.md §18). Non-destructive: keeps memorySummary.
 */

import type { ChatMessage, ChatSession } from '../models/chat'
import {
  memoryFactKind,
  parseMemorySummary,
  type MemoryFact,
} from '../models/memorySummary'
import {
  emptyChatMemoryState,
  isMemoryV2Empty,
  newCanonFactId,
  newEpisodeId,
  npcEntityId,
  upsertEntityLabel,
  USER_ENTITY_ID,
  type CanonFact,
  type CanonFactType,
  type ChatMemoryState,
  type EntityId,
  type MemoryEpisode,
  type NowCheckpoint,
} from '../models/memoryV2'

export type MemoryCastMember = {
  id: string
  name: string
}

export type MigrateLegacyMemoryOptions = {
  session: ChatSession
  cast?: MemoryCastMember[]
  personaName?: string
  nowIso?: string
}

const PUBLIC_KINDS = new Set([
  'location',
  'present',
  'time',
  'world',
  'item',
  'faction',
  'rule',
  'lore',
  'setting',
])

const PRIVATE_ISH_KINDS = new Set([
  'secret',
  'event',
  'relationship',
  'injury',
  'promise',
  'change',
  'thread',
  'goal',
])

function normName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function stripBulletPrefix(text: string): string {
  let body = text.trim()
  while (
    body.startsWith('- ') ||
    body.startsWith('* ') ||
    body.startsWith('• ')
  ) {
    body = body.slice(2).trim()
  }
  return body
}

function mapFactType(kind: string): CanonFactType {
  switch (kind) {
    case 'relationship':
    case 'event':
    case 'secret':
    case 'promise':
    case 'thread':
    case 'goal':
    case 'injury':
    case 'item':
    case 'world':
    case 'rule':
      return kind
    case 'lore':
    case 'setting':
    case 'faction':
      return 'world'
    default:
      return 'other'
  }
}

function parseNameList(raw: string): string[] {
  return raw
    .split(/[,;/]|\band\b/i)
    .map((part) => part.trim())
    .filter(Boolean)
}

type WitnessParse = {
  knownBy: 'public' | string[]
  bodyWithoutTag: string
}

function parseWitnessTags(text: string): WitnessParse {
  const body = stripBulletPrefix(text)
  const knownByMatch = /\(known by\s*([^)]+)\)/i.exec(body)
  if (knownByMatch) {
    return {
      knownBy: parseNameList(knownByMatch[1] ?? ''),
      bodyWithoutTag: body.replace(knownByMatch[0], '').replace(/\s+/g, ' ').trim(),
    }
  }
  const witnessesMatch = /\(witnesses?\s*:\s*([^)]+)\)/i.exec(body)
  if (witnessesMatch) {
    return {
      knownBy: parseNameList(witnessesMatch[1] ?? ''),
      bodyWithoutTag: body
        .replace(witnessesMatch[0], '')
        .replace(/\s+/g, ' ')
        .trim(),
    }
  }
  const onlyMatch = /\(([^)]+)\s+only\)/i.exec(body)
  if (onlyMatch) {
    return {
      knownBy: parseNameList(onlyMatch[1] ?? ''),
      bodyWithoutTag: body.replace(onlyMatch[0], '').replace(/\s+/g, ' ').trim(),
    }
  }
  return { knownBy: 'public', bodyWithoutTag: body }
}

function sceneFieldValue(fact: MemoryFact, kind: string): string | null {
  if (memoryFactKind(fact.text) !== kind) return null
  const body = stripBulletPrefix(fact.text)
  const colon = body.indexOf(':')
  if (colon < 0) return body
  return body.slice(colon + 1).trim()
}

class EntityResolver {
  /** lower(name) → EntityId */
  private readonly aliases = new Map<string, EntityId>()
  entityLabels: Record<EntityId, string> = {}

  constructor(options: {
    cast: MemoryCastMember[]
    personaName: string
  }) {
    this.upsert(USER_ENTITY_ID, options.personaName || 'User')
    this.aliases.set(normName(options.personaName || 'User'), USER_ENTITY_ID)
    this.aliases.set('user', USER_ENTITY_ID)
    this.aliases.set('{{user}}', USER_ENTITY_ID)

    for (const member of options.cast) {
      const id = member.id.trim()
      const name = member.name.trim()
      if (!id || !name) continue
      this.upsert(id, name)
      this.aliases.set(normName(name), id)
    }
  }

  upsert(id: EntityId, label: string): void {
    const key = id.trim()
    if (!key) return
    this.entityLabels[key] = label.trim() || key
  }

  resolveName(name: string): EntityId {
    const trimmed = name.trim()
    if (!trimmed) return npcEntityId('unknown')
    const key = normName(trimmed)
    const existing = this.aliases.get(key)
    if (existing) return existing
    const id = npcEntityId(trimmed)
    this.aliases.set(key, id)
    this.upsert(id, trimmed)
    return id
  }

  resolveNames(names: string[]): EntityId[] {
    const out: EntityId[] = []
    const seen = new Set<string>()
    for (const name of names) {
      const id = this.resolveName(name)
      if (seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out
  }
}

function coveredMessageIdFromLegacy(
  messages: ChatMessage[],
  memoryCoveredCount: number | undefined,
): string | null {
  if (!messages.length) return null
  const count = memoryCoveredCount ?? 0
  if (count <= 0) return null
  const idx = Math.min(count, messages.length) - 1
  if (idx < 0) return null
  return messages[idx]?.id ?? null
}

function ledgerToCanonFact(
  fact: MemoryFact,
  resolver: EntityResolver,
  nowIso: string,
  sourceMessageIds: string[],
): CanonFact | null {
  const kind = memoryFactKind(fact.text)
  const { knownBy: witnessNames, bodyWithoutTag } = parseWitnessTags(fact.text)
  const text = bodyWithoutTag.trim()
  if (!text) return null

  let knownBy: 'public' | EntityId[]
  if (Array.isArray(witnessNames)) {
    knownBy =
      witnessNames.length > 0
        ? resolver.resolveNames(witnessNames)
        : [USER_ENTITY_ID]
  } else if (PUBLIC_KINDS.has(kind)) {
    knownBy = 'public'
  } else if (PRIVATE_ISH_KINDS.has(kind)) {
    // Conservative: untagged private-ish → user only (§18)
    knownBy = [USER_ENTITY_ID]
  } else {
    knownBy = 'public'
  }

  const entities =
    knownBy === 'public' ? [] : [...knownBy].filter((id) => id !== USER_ENTITY_ID)

  return {
    id: newCanonFactId(),
    type: mapFactType(kind),
    text,
    knownBy,
    importance: fact.pinned ? 5 : 3,
    status: 'open',
    entities,
    sourceMessageIds,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastMentionedFold: 0,
    userBoosted: fact.pinned ? true : undefined,
  }
}

/**
 * Heuristic migration. Returns the same session if already migrated / empty
 * legacy. Always retains the original memorySummary string.
 */
export function migrateLegacyMemoryHeuristic(
  options: MigrateLegacyMemoryOptions,
): ChatSession {
  const session = options.session
  const nowIso = options.nowIso ?? new Date().toISOString()
  const legacy = (session.memorySummary ?? '').trim()

  if (!legacy) {
    return session
  }

  if (session.memoryV2 && !isMemoryV2Empty(session.memoryV2)) {
    return session
  }

  const doc = parseMemorySummary(legacy)
  const resolver = new EntityResolver({
    cast: options.cast ?? [],
    personaName: options.personaName ?? 'User',
  })

  const location =
    doc.scene.map((f) => sceneFieldValue(f, 'location')).find((v) => v) ?? ''
  const timeLabel =
    doc.scene.map((f) => sceneFieldValue(f, 'time')).find((v) => v) ?? ''
  const presentRaw =
    doc.scene.map((f) => sceneFieldValue(f, 'present')).find((v) => v) ?? ''
  const presentNames = presentRaw ? parseNameList(presentRaw) : []
  const presentEntityIds = resolver.resolveNames(presentNames)

  const coveredId = coveredMessageIdFromLegacy(
    session.messages,
    session.memoryCoveredCount,
  )
  const sourceIds = coveredId ? [coveredId] : []

  const canon: CanonFact[] = []
  for (const fact of doc.ledger) {
    const mapped = ledgerToCanonFact(fact, resolver, nowIso, sourceIds)
    if (mapped) canon.push(mapped)
  }

  // Scene non-Location/Present/Time lines → public world/other facts
  for (const fact of doc.scene) {
    const kind = memoryFactKind(fact.text)
    if (kind === 'location' || kind === 'present' || kind === 'time') continue
    const mapped = ledgerToCanonFact(
      { ...fact, pinned: false },
      resolver,
      nowIso,
      sourceIds,
    )
    if (mapped) {
      mapped.knownBy = 'public'
      canon.push(mapped)
    }
  }

  let now: NowCheckpoint | null = null
  if (coveredId || location || timeLabel || presentEntityIds.length || doc.scene.length) {
    const sceneBits = doc.scene
      .map((f) => stripBulletPrefix(f.text))
      .filter(Boolean)
    now = {
      asOfMessageId: coveredId ?? session.messages[0]?.id ?? 'legacy_seed',
      location,
      timeLabel,
      presentEntityIds,
      sceneSummary: sceneBits.join('; '),
      updatedAt: nowIso,
    }
  }

  const episodes: MemoryEpisode[] = []
  if (session.messages.length > 0 && (canon.length > 0 || now)) {
    const startId = session.messages[0]!.id
    const endId = coveredId ?? session.messages[session.messages.length - 1]!.id
    episodes.push({
      id: newEpisodeId(),
      startMessageId: startId,
      endMessageId: endId,
      title: 'Pre-migration history',
      synopsis:
        now?.sceneSummary?.trim() ||
        'Seeded from legacy Scene / Ledger memory before Living Memory v2.',
      entities: [
        ...new Set([
          ...presentEntityIds,
          ...canon.flatMap((f) => f.entities),
        ]),
      ],
      presentEntityIds,
      visibility: 'public',
      sceneMeta: {
        location: location || undefined,
        timeLabel: timeLabel || undefined,
      },
      createdAt: nowIso,
    })
  }

  let state: ChatMemoryState = emptyChatMemoryState({
    coveredThroughMessageId: coveredId,
    foldCount: 0,
    entityLabels: { ...resolver.entityLabels },
    canon,
    episodes,
    now,
    migratedFromLegacyAt: nowIso,
  })

  // Ensure 'user' always present once memory exists (§6.1)
  state = upsertEntityLabel(
    state,
    USER_ENTITY_ID,
    options.personaName?.trim() || resolver.entityLabels[USER_ENTITY_ID] || 'User',
  )

  return {
    ...session,
    memoryV2: state,
    // Retain legacy string; stop treating index as source of truth for new folds
    memorySummary: session.memorySummary,
    memoryCoveredCount: session.memoryCoveredCount,
  }
}

export class MemoryMigrationService {
  migrateSession(options: MigrateLegacyMemoryOptions): ChatSession {
    return migrateLegacyMemoryHeuristic(options)
  }

  needsMigration(session: ChatSession): boolean {
    const legacy = (session.memorySummary ?? '').trim()
    if (!legacy) return false
    return !session.memoryV2 || isMemoryV2Empty(session.memoryV2)
  }
}

export const memoryMigrationService = new MemoryMigrationService()
