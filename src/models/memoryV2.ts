/**
 * Living Memory v2 data contracts (docs/memory-system.md §6).
 * Persisted on ChatSession.memoryV2 inside anima_chats.json.
 */

export type EntityId = string
// Examples: character.id | 'user' | `npc:${slug}`

export const USER_ENTITY_ID: EntityId = 'user'

export type CanonFactType =
  | 'relationship'
  | 'event'
  | 'secret'
  | 'promise'
  | 'thread'
  | 'goal'
  | 'injury'
  | 'item'
  | 'world'
  | 'rule'
  | 'other'

export type CanonFactStatus = 'open' | 'resolved' | 'faded' | 'superseded'

export type CanonFact = {
  id: string
  type: CanonFactType
  text: string
  /** 'public' or list of EntityIds who know this truth. Mandatory. */
  knownBy: 'public' | EntityId[]
  importance: 1 | 2 | 3 | 4 | 5
  status: CanonFactStatus
  entities: EntityId[]
  sourceMessageIds: string[]
  createdAt: string
  updatedAt: string
  lastMentionedFold: number
  userBoosted?: boolean
  /** Forward-compat (unused in v1). */
  epistemicKind?: 'truth' | 'belief'
  believedBy?: EntityId[]
  /** When status === 'superseded'. */
  supersededById?: string
}

export type EpisodeVisibility = 'public' | 'private'

export type MemoryEpisode = {
  id: string
  startMessageId: string
  endMessageId: string
  title: string
  synopsis: string
  entities: EntityId[]
  presentEntityIds: EntityId[]
  visibility: EpisodeVisibility
  knownByOverride?: EntityId[]
  sceneMeta?: {
    location?: string
    timeLabel?: string
    timeJump?: boolean
  }
  createdAt: string
}

export type NowCheckpoint = {
  asOfMessageId: string
  location: string
  timeLabel: string
  presentEntityIds: EntityId[]
  sceneSummary: string
  updatedAt: string
}

export type MemoryFoldSnapshot = {
  savedAt: string
  coveredThroughMessageId: string | null
  foldCount: number
  canon: CanonFact[]
  episodes: MemoryEpisode[]
  now: NowCheckpoint | null
}

export type MemoryRunStatus =
  | { state: 'idle' }
  | { state: 'running'; startedAt: string; reason: string }
  | {
      state: 'error'
      at: string
      /** Plain-English banner copy. */
      message: string
      retryable: boolean
      /** Raw engine/API string for Memory Card debugging. */
      detail?: string
    }

export type ChatMemoryState = {
  version: 2
  coveredThroughMessageId: string | null
  foldCount: number
  dirtySinceMessageId?: string | null
  /**
   * Persisted display-name map for every EntityId ever referenced by this
   * chat's Canon / Episodes / Now / knownBy. Lives ON memoryV2 (not session
   * overrides). See docs/memory-system.md §6.1.
   */
  entityLabels: Record<EntityId, string>
  canon: CanonFact[]
  episodes: MemoryEpisode[]
  now: NowCheckpoint | null
  lastFoldSnapshot?: MemoryFoldSnapshot | null
  /** Quiet scheduler / UI status — prefer persist last error only. */
  lastRun?: MemoryRunStatus
  migratedFromLegacyAt?: string
}

export type MemoryPatchOp =
  | {
      op: 'add_fact'
      fact: Omit<CanonFact, 'createdAt' | 'updatedAt' | 'lastMentionedFold'> & {
        createdAt?: string
        updatedAt?: string
        lastMentionedFold?: number
      }
    }
  | {
      op: 'update_fact'
      id: string
      patch: Partial<
        Pick<CanonFact, 'text' | 'type' | 'entities' | 'importance' | 'userBoosted'>
      >
    }
  | { op: 'add_known_by'; id: string; entityIds: EntityId[] }
  | { op: 'remove_known_by'; id: string; entityIds: EntityId[] }
  | { op: 'set_status'; id: string; status: CanonFactStatus; supersededById?: string }
  | { op: 'set_importance'; id: string; importance: 1 | 2 | 3 | 4 | 5 }
  | {
      op: 'supersede_fact'
      id: string
      replacement: MemoryPatchOp & { op: 'add_fact' }
    }
  | { op: 'fade_fact'; id: string }
  | {
      op: 'append_episode'
      episode: Omit<MemoryEpisode, 'createdAt'> & { createdAt?: string }
    }
  | { op: 'update_now'; now: NowCheckpoint }

export type MemoryBehaviorPresetId =
  | 'balanced_chronicle'
  | 'strict_intrigue'
  | 'light_adventure'

export type MemorySettings = {
  memoryModelId: string | null
  temperature: number
  maxTokens: number
  topP: number
  foldEvery: number
  keepRecent: number
  autoFoldOnNarratorSceneOrTimeJump: boolean
  autoFadeAfterFolds: number
  canonTokenBudget: number
  episodeTokenBudget: number
  behaviorPreset: MemoryBehaviorPresetId
  customInstructions: string
  lorebookScansMemory: boolean
  joinerOnboarding: 'none' | 'public' | 'custom'
}

/** Preference key names for backup / sync whitelist (§7.2). */
export const MEMORY_SETTING_KEYS = {
  memoryModelId: 'memory_model_id',
  temperature: 'memory_temperature',
  maxTokens: 'memory_max_tokens',
  topP: 'memory_top_p',
  foldEvery: 'memory_fold_every',
  keepRecent: 'memory_keep_recent',
  autoFoldNarrator: 'memory_auto_fold_narrator',
  autoFadeAfterFolds: 'memory_auto_fade_after_folds',
  canonTokenBudget: 'memory_canon_token_budget',
  episodeTokenBudget: 'memory_episode_token_budget',
  behaviorPreset: 'memory_behavior_preset',
  customInstructions: 'memory_custom_instructions',
  lorebookScansMemory: 'memory_lorebook_scans_memory',
  joinerOnboarding: 'memory_joiner_onboarding',
} as const

export const MEMORY_BACKUP_PREFERENCE_KEYS = [
  MEMORY_SETTING_KEYS.memoryModelId,
  MEMORY_SETTING_KEYS.temperature,
  MEMORY_SETTING_KEYS.maxTokens,
  MEMORY_SETTING_KEYS.topP,
  MEMORY_SETTING_KEYS.foldEvery,
  MEMORY_SETTING_KEYS.keepRecent,
  MEMORY_SETTING_KEYS.autoFoldNarrator,
  MEMORY_SETTING_KEYS.autoFadeAfterFolds,
  MEMORY_SETTING_KEYS.canonTokenBudget,
  MEMORY_SETTING_KEYS.episodeTokenBudget,
  MEMORY_SETTING_KEYS.behaviorPreset,
  MEMORY_SETTING_KEYS.customInstructions,
  MEMORY_SETTING_KEYS.lorebookScansMemory,
  MEMORY_SETTING_KEYS.joinerOnboarding,
] as const

export const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  memoryModelId: null,
  temperature: 0.3,
  maxTokens: 2048,
  topP: 0.95,
  foldEvery: 20,
  keepRecent: 10,
  autoFoldOnNarratorSceneOrTimeJump: true,
  autoFadeAfterFolds: 8,
  canonTokenBudget: 900,
  episodeTokenBudget: 600,
  behaviorPreset: 'balanced_chronicle',
  customInstructions: '',
  lorebookScansMemory: false,
  joinerOnboarding: 'public',
}

/**
 * Behavior presets (§9.3 / Phase 4). Selecting a preset updates
 * preset-driven defaults/guidance only — never clobbers `memoryModelId`
 * unless the user taps Reset to defaults.
 */
export type MemoryBehaviorPresetMeta = {
  id: MemoryBehaviorPresetId
  name: string
  description: string
  /** Applied on select — must omit memoryModelId. */
  defaults: Partial<Omit<MemorySettings, 'memoryModelId'>>
}

export const MEMORY_BEHAVIOR_PRESET_META: MemoryBehaviorPresetMeta[] = [
  {
    id: 'balanced_chronicle',
    name: 'Balanced chronicle',
    description:
      'Keep plot threads and public world facts; moderate secret retention.',
    defaults: {
      behaviorPreset: 'balanced_chronicle',
      autoFadeAfterFolds: 8,
    },
  },
  {
    id: 'strict_intrigue',
    name: 'Strict intrigue',
    description:
      'Prefer private knownBy; keep secrets and promises longer; rarer public promotion.',
    defaults: {
      behaviorPreset: 'strict_intrigue',
      autoFadeAfterFolds: 12,
    },
  },
  {
    id: 'light_adventure',
    name: 'Light adventure',
    description:
      'Prefer locations, items, and goals; fade minor social promises faster.',
    defaults: {
      behaviorPreset: 'light_adventure',
      autoFadeAfterFolds: 5,
    },
  },
]

/** Apply a behavior preset without changing the selected memory model. */
export function applyMemoryBehaviorPreset(
  current: MemorySettings,
  presetId: MemoryBehaviorPresetId,
): MemorySettings {
  const meta = MEMORY_BEHAVIOR_PRESET_META.find((p) => p.id === presetId)
  if (!meta) {
    return { ...current, behaviorPreset: presetId }
  }
  return {
    ...current,
    ...meta.defaults,
    memoryModelId: current.memoryModelId,
  }
}

export type MemoryProfilePresetId =
  | 'light_fast'
  | 'balanced_story'
  | 'deep_chronicle'

export type MemoryProfilePresetMeta = {
  id: MemoryProfilePresetId
  name: string
  badge?: string
  description: string
  summary: string
  /** Applied on tap — must never include memoryModelId. */
  settings: Pick<
    MemorySettings,
    | 'behaviorPreset'
    | 'foldEvery'
    | 'keepRecent'
    | 'autoFadeAfterFolds'
    | 'canonTokenBudget'
    | 'episodeTokenBudget'
    | 'maxTokens'
  >
}

export const MEMORY_PROFILE_PRESETS: MemoryProfilePresetMeta[] = [
  {
    id: 'light_fast',
    name: 'Light & Fast',
    description:
      'Updates more often with leaner memory limits. Focuses on locations, items, and main goals while letting minor details fade sooner.',
    summary: 'Updates every 14 messages · Keeps last 8 verbatim · Compact budgets',
    settings: {
      behaviorPreset: 'light_adventure',
      foldEvery: 14,
      keepRecent: 8,
      autoFadeAfterFolds: 5,
      canonTokenBudget: 600,
      episodeTokenBudget: 400,
      maxTokens: 1536,
    },
  },
  {
    id: 'balanced_story',
    name: 'Balanced Story',
    badge: 'Recommended',
    description:
      'Well-rounded memory for most stories. Keeps plot threads, relationships, and world facts clear without crowding your context.',
    summary: 'Updates every 20 messages · Keeps last 10 verbatim · Standard budgets',
    settings: {
      behaviorPreset: 'balanced_chronicle',
      foldEvery: 20,
      keepRecent: 10,
      autoFadeAfterFolds: 8,
      canonTokenBudget: 900,
      episodeTokenBudget: 600,
      maxTokens: 2048,
    },
  },
  {
    id: 'deep_chronicle',
    name: 'Deep Chronicle',
    description:
      'Built for long campaigns and secret-heavy intrigue. Keeps promises, secrets, and past chapters longer with larger memory budgets.',
    summary: 'Updates every 24 messages · Keeps last 12 verbatim · Extended budgets',
    settings: {
      behaviorPreset: 'strict_intrigue',
      foldEvery: 24,
      keepRecent: 12,
      autoFadeAfterFolds: 12,
      canonTokenBudget: 1300,
      episodeTokenBudget: 900,
      maxTokens: 3072,
    },
  },
]

/** Apply a one-tap Memory Profile without overwriting the selected memory model. */
export function applyMemoryProfilePreset(
  current: MemorySettings,
  profileId: MemoryProfilePresetId,
): MemorySettings {
  const profile = MEMORY_PROFILE_PRESETS.find((p) => p.id === profileId)
  if (!profile) return current
  return {
    ...current,
    ...profile.settings,
    memoryModelId: current.memoryModelId,
  }
}

/** Detect which Memory Profile matches current settings, or 'custom' if tuned manually. */
export function detectActiveMemoryProfile(
  settings: MemorySettings,
): MemoryProfilePresetId | 'custom' {
  for (const profile of MEMORY_PROFILE_PRESETS) {
    const s = profile.settings
    if (
      settings.behaviorPreset === s.behaviorPreset &&
      settings.foldEvery === s.foldEvery &&
      settings.keepRecent === s.keepRecent &&
      settings.autoFadeAfterFolds === s.autoFadeAfterFolds &&
      settings.canonTokenBudget === s.canonTokenBudget &&
      settings.episodeTokenBudget === s.episodeTokenBudget &&
      settings.maxTokens === s.maxTokens
    ) {
      return profile.id
    }
  }
  return 'custom'
}

/** Alias table for Pass 2 resolution: lower(name|nickname) → EntityId */
export type EntityAliasTable = Record<string, EntityId>

export function npcEntityId(slug: string): EntityId {
  const cleaned = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `npc:${cleaned || 'unnamed'}`
}

export function emptyChatMemoryState(
  overrides: Partial<ChatMemoryState> = {},
): ChatMemoryState {
  const {
    version: _ignoredVersion,
    ...rest
  } = overrides
  return {
    version: 2,
    coveredThroughMessageId: null,
    foldCount: 0,
    dirtySinceMessageId: null,
    entityLabels: {},
    canon: [],
    episodes: [],
    now: null,
    lastFoldSnapshot: null,
    ...rest,
  }
}

/** Upsert a display label for an EntityId (never delete on cast remove). */
export function upsertEntityLabel(
  state: ChatMemoryState,
  id: EntityId,
  label: string,
): ChatMemoryState {
  const trimmedId = id.trim()
  if (!trimmedId) return state
  const name = label.trim() || (trimmedId === USER_ENTITY_ID ? 'User' : trimmedId)
  if (state.entityLabels[trimmedId] === name) return state
  return {
    ...state,
    entityLabels: {
      ...state.entityLabels,
      [trimmedId]: name,
    },
  }
}

export function cloneChatMemoryState(state: ChatMemoryState): ChatMemoryState {
  return structuredClone(state)
}

export function isMemoryV2Empty(state: ChatMemoryState | null | undefined): boolean {
  if (!state) return true
  return (
    state.canon.length === 0 &&
    state.episodes.length === 0 &&
    state.now == null &&
    !state.migratedFromLegacyAt &&
    state.foldCount === 0 &&
    !state.coveredThroughMessageId
  )
}

export function newCanonFactId(): string {
  return `fact_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function newEpisodeId(): string {
  return `ep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** Compact prune cap for faded/superseded trivia (Invariant 7 / §10). */
export const MAX_FADED_SUPERSEDED_FACTS = 80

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

function asString(value: unknown, fallback = ''): string {
  return value == null ? fallback : String(value)
}

function asIso(value: unknown, fallback: string): string {
  const s = asString(value).trim()
  return s || fallback
}

function parseImportance(value: unknown): 1 | 2 | 3 | 4 | 5 {
  const n = typeof value === 'number' ? value : Number(value)
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n
  return 3
}

function parseKnownBy(value: unknown): 'public' | EntityId[] {
  if (value === 'public') return 'public'
  if (Array.isArray(value)) {
    return value.map((e) => String(e).trim()).filter(Boolean)
  }
  return 'public'
}

function parseEntityIds(value: unknown): EntityId[] {
  if (!Array.isArray(value)) return []
  return value.map((e) => String(e).trim()).filter(Boolean)
}

function parseCanonFact(
  raw: Record<string, unknown>,
  nowIso: string,
): CanonFact | null {
  const id = asString(raw.id).trim()
  const text = asString(raw.text).trim()
  if (!id || !text) return null
  const typeRaw = asString(raw.type, 'other').trim() as CanonFactType
  const type = CANON_TYPES.has(typeRaw) ? typeRaw : 'other'
  const statusRaw = asString(raw.status, 'open').trim() as CanonFactStatus
  const status = CANON_STATUSES.has(statusRaw) ? statusRaw : 'open'
  const fact: CanonFact = {
    id,
    type,
    text,
    knownBy: parseKnownBy(raw.knownBy),
    importance: parseImportance(raw.importance),
    status,
    entities: parseEntityIds(raw.entities),
    sourceMessageIds: parseEntityIds(raw.sourceMessageIds),
    createdAt: asIso(raw.createdAt, nowIso),
    updatedAt: asIso(raw.updatedAt, nowIso),
    lastMentionedFold:
      typeof raw.lastMentionedFold === 'number'
        ? raw.lastMentionedFold
        : Number(raw.lastMentionedFold) || 0,
  }
  if (raw.userBoosted === true) fact.userBoosted = true
  if (raw.epistemicKind === 'truth' || raw.epistemicKind === 'belief') {
    fact.epistemicKind = raw.epistemicKind
  }
  if (Array.isArray(raw.believedBy)) {
    fact.believedBy = parseEntityIds(raw.believedBy)
  }
  const supersededById = asString(raw.supersededById).trim()
  if (supersededById) fact.supersededById = supersededById
  return fact
}

function parseEpisode(
  raw: Record<string, unknown>,
  nowIso: string,
): MemoryEpisode | null {
  const id = asString(raw.id).trim()
  if (!id) return null
  const visibilityRaw = asString(raw.visibility, 'public').trim()
  const visibility: EpisodeVisibility =
    visibilityRaw === 'private' ? 'private' : 'public'
  const episode: MemoryEpisode = {
    id,
    startMessageId: asString(raw.startMessageId).trim(),
    endMessageId: asString(raw.endMessageId).trim(),
    title: asString(raw.title).trim() || 'Episode',
    synopsis: asString(raw.synopsis).trim(),
    entities: parseEntityIds(raw.entities),
    presentEntityIds: parseEntityIds(raw.presentEntityIds),
    visibility,
    createdAt: asIso(raw.createdAt, nowIso),
  }
  const override = parseEntityIds(raw.knownByOverride)
  if (override.length) episode.knownByOverride = override
  if (raw.sceneMeta && typeof raw.sceneMeta === 'object') {
    const meta = raw.sceneMeta as Record<string, unknown>
    episode.sceneMeta = {
      location: asString(meta.location).trim() || undefined,
      timeLabel: asString(meta.timeLabel).trim() || undefined,
      timeJump: meta.timeJump === true ? true : undefined,
    }
  }
  return episode
}

function parseNow(
  raw: unknown,
  nowIso: string,
): NowCheckpoint | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const asOfMessageId = asString(obj.asOfMessageId).trim()
  if (!asOfMessageId) return null
  return {
    asOfMessageId,
    location: asString(obj.location).trim(),
    timeLabel: asString(obj.timeLabel).trim(),
    presentEntityIds: parseEntityIds(obj.presentEntityIds),
    sceneSummary: asString(obj.sceneSummary).trim(),
    updatedAt: asIso(obj.updatedAt, nowIso),
  }
}

function parseFoldSnapshot(
  raw: unknown,
  nowIso: string,
): MemoryFoldSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const canon: CanonFact[] = []
  if (Array.isArray(obj.canon)) {
    for (const item of obj.canon) {
      if (item && typeof item === 'object') {
        const fact = parseCanonFact(item as Record<string, unknown>, nowIso)
        if (fact) canon.push(fact)
      }
    }
  }
  const episodes: MemoryEpisode[] = []
  if (Array.isArray(obj.episodes)) {
    for (const item of obj.episodes) {
      if (item && typeof item === 'object') {
        const ep = parseEpisode(item as Record<string, unknown>, nowIso)
        if (ep) episodes.push(ep)
      }
    }
  }
  return {
    savedAt: asIso(obj.savedAt, nowIso),
    coveredThroughMessageId:
      obj.coveredThroughMessageId == null
        ? null
        : asString(obj.coveredThroughMessageId).trim() || null,
    foldCount:
      typeof obj.foldCount === 'number'
        ? obj.foldCount
        : Number(obj.foldCount) || 0,
    canon,
    episodes,
    now: parseNow(obj.now, nowIso),
  }
}

function parseLastRun(raw: unknown): MemoryRunStatus | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const obj = raw as Record<string, unknown>
  const state = asString(obj.state).trim()
  if (state === 'idle') return { state: 'idle' }
  if (state === 'running') {
    return {
      state: 'running',
      startedAt: asString(obj.startedAt),
      reason: asString(obj.reason),
    }
  }
  if (state === 'error') {
    const detail = asString(obj.detail).trim()
    return {
      state: 'error',
      at: asString(obj.at),
      message: asString(obj.message),
      retryable: obj.retryable === true,
      ...(detail ? { detail } : {}),
    }
  }
  return undefined
}

export function chatMemoryStateFromJson(
  json: unknown,
  nowIso: string = new Date().toISOString(),
): ChatMemoryState | undefined {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined
  const obj = json as Record<string, unknown>
  const version = obj.version === 2 ? 2 : 2

  const entityLabels: Record<EntityId, string> = {}
  if (obj.entityLabels && typeof obj.entityLabels === 'object') {
    for (const [id, label] of Object.entries(
      obj.entityLabels as Record<string, unknown>,
    )) {
      const key = id.trim()
      const name = asString(label).trim()
      if (key && name) entityLabels[key] = name
    }
  }

  const canon: CanonFact[] = []
  if (Array.isArray(obj.canon)) {
    for (const item of obj.canon) {
      if (item && typeof item === 'object') {
        const fact = parseCanonFact(item as Record<string, unknown>, nowIso)
        if (fact) canon.push(fact)
      }
    }
  }

  const episodes: MemoryEpisode[] = []
  if (Array.isArray(obj.episodes)) {
    for (const item of obj.episodes) {
      if (item && typeof item === 'object') {
        const ep = parseEpisode(item as Record<string, unknown>, nowIso)
        if (ep) episodes.push(ep)
      }
    }
  }

  const state: ChatMemoryState = {
    version,
    coveredThroughMessageId:
      obj.coveredThroughMessageId == null
        ? null
        : asString(obj.coveredThroughMessageId).trim() || null,
    foldCount:
      typeof obj.foldCount === 'number'
        ? obj.foldCount
        : Number(obj.foldCount) || 0,
    entityLabels,
    canon,
    episodes,
    now: parseNow(obj.now, nowIso),
  }

  if ('dirtySinceMessageId' in obj) {
    state.dirtySinceMessageId =
      obj.dirtySinceMessageId == null
        ? null
        : asString(obj.dirtySinceMessageId).trim() || null
  }
  if ('lastFoldSnapshot' in obj) {
    state.lastFoldSnapshot = parseFoldSnapshot(obj.lastFoldSnapshot, nowIso)
  }
  const lastRun = parseLastRun(obj.lastRun)
  // Never keep a stuck 'running' from a prior tab/reload (§ Phase 2 lock).
  if (lastRun && lastRun.state !== 'running') state.lastRun = lastRun
  const migrated = asString(obj.migratedFromLegacyAt).trim()
  if (migrated) state.migratedFromLegacyAt = migrated

  return state
}

export function chatMemoryStateToJson(
  state: ChatMemoryState,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    version: 2,
    coveredThroughMessageId: state.coveredThroughMessageId,
    foldCount: state.foldCount,
    entityLabels: { ...state.entityLabels },
    canon: state.canon,
    episodes: state.episodes,
    now: state.now,
  }
  if (state.dirtySinceMessageId != null) {
    out.dirtySinceMessageId = state.dirtySinceMessageId
  }
  if (state.lastFoldSnapshot != null) {
    out.lastFoldSnapshot = state.lastFoldSnapshot
  }
  // Persist errors only — never write transient 'running' to IndexedDB/sync.
  if (state.lastRun?.state === 'error') {
    out.lastRun = state.lastRun
  }
  if (state.migratedFromLegacyAt) {
    out.migratedFromLegacyAt = state.migratedFromLegacyAt
  }
  return out
}

export function parseBehaviorPreset(raw: string | null | undefined): MemoryBehaviorPresetId {
  if (
    raw === 'strict_intrigue' ||
    raw === 'light_adventure' ||
    raw === 'balanced_chronicle'
  ) {
    return raw
  }
  return DEFAULT_MEMORY_SETTINGS.behaviorPreset
}

export function parseJoinerOnboarding(
  raw: string | null | undefined,
): MemorySettings['joinerOnboarding'] {
  if (raw === 'none' || raw === 'public' || raw === 'custom') return raw
  return DEFAULT_MEMORY_SETTINGS.joinerOnboarding
}
