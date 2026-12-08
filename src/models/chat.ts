/** Chat types for ChatMessage / ChatSession (anima_backup_v1 compatible). */

import type { Character } from './character'
import type { Lorebook } from './lorebook'
import {
  chatMemoryStateFromJson,
  chatMemoryStateToJson,
  type ChatMemoryState,
} from './memoryV2'
import type { Persona } from './persona'

export type ChatRole =
  | 'user'
  | 'assistant'
  | 'narrator'
  | 'director'
  | 'groupBeat'

export type MessageGenerationKind = 'impersonate' | 'characterGuide'

export type GroupBeatPart = {
  speakerId: string
  speakerName: string
  text: string
}

export type ChatMessage = {
  id: string
  role: ChatRole
  text: string
  swipes?: string[]
  swipeIndex?: number
  speakerId?: string | null
  speakerName?: string | null
  generationKind?: MessageGenerationKind | null
  generationGuide?: string | null
  beatLines?: GroupBeatPart[] | null
  beatSwipes?: GroupBeatPart[][] | null
}

export function isUser(m: ChatMessage): boolean {
  return m.role === 'user'
}
export function isAssistant(m: ChatMessage): boolean {
  return m.role === 'assistant'
}
export function isNarrator(m: ChatMessage): boolean {
  return m.role === 'narrator'
}
export function isDirector(m: ChatMessage): boolean {
  return m.role === 'director'
}
export function isGroupBeat(m: ChatMessage): boolean {
  return m.role === 'groupBeat'
}

export function newMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export function newSessionId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** Display text for a bubble (current swipe / beat). */
export function messageDisplayText(message: ChatMessage): string {
  if (isGroupBeat(message) && message.beatLines?.length) {
    return message.beatLines
      .map((l) => `${l.speakerName}: ${l.text}`)
      .join('\n')
  }
  const swipes = message.swipes
  if (swipes && swipes.length > 0) {
    const idx = Math.min(
      Math.max(message.swipeIndex ?? 0, 0),
      swipes.length - 1,
    )
    return swipes[idx] ?? message.text
  }
  return message.text
}

export function messageToApiMap(message: ChatMessage): {
  role: string
  content: string
} {
  if (isUser(message)) {
    return { role: 'user', content: messageDisplayText(message) }
  }
  if (isAssistant(message)) {
    return { role: 'assistant', content: messageDisplayText(message) }
  }
  return { role: 'system', content: messageDisplayText(message) }
}

export const GROUPS_KEY = '__groups__'

export type ChatSession = {
  id: string
  characterId: string
  title: string
  updatedAt: string
  messages: ChatMessage[]
  authorsNote?: string
  participantIds?: string[]
  nextSpeakerIndex?: number
  personaId?: string | null
  autoReply?: boolean
  lorebookIds?: string[] | null
  memorySummary?: string
  memoryCoveredCount?: number
  /** Living Memory v2 (optional; additive — legacy summary retained). */
  memoryV2?: ChatMemoryState
  sourceWorkshopId?: string | null
  pendingDirectorMessageId?: string | null
  pendingDirectorAssistantId?: string | null
  castJoinedAt?: Record<string, number>
  activeSceneMoodIds?: string[]
  /**
   * Per-chat RP style override (§19.2). null/undefined → inherit global.
   * Serialized in ToJson/FromJson (avoid B14-style reload loss).
   */
  rpStyleBalance?: 'dialogue_heavy' | 'balanced' | 'descriptive' | null
  /** null/undefined → inherit global strict anti-OOC. */
  rpStyleStrictAntiOoc?: boolean | null
  characterOverrides?: Record<string, Character>
  personaOverride?: Persona | null
  chatLorebook?: Lorebook | null
}

export function isGroupSession(session: ChatSession): boolean {
  return (session.participantIds?.length ?? 0) > 1
}

export function effectiveParticipantIds(session: ChatSession): string[] {
  if (session.participantIds && session.participantIds.length > 0) {
    return session.participantIds
  }
  if (!session.characterId || session.characterId === GROUPS_KEY) return []
  return [session.characterId]
}

export function joinMessageCountFor(
  session: ChatSession,
  characterId: string,
): number {
  return session.castJoinedAt?.[characterId] ?? 0
}

export function roleFromJson(raw: string): ChatRole {
  switch (raw) {
    case 'user':
    case 'assistant':
    case 'narrator':
    case 'director':
    case 'groupBeat':
      return raw
    default:
      return 'assistant'
  }
}

export function chatMessageFromJson(json: Record<string, unknown>): ChatMessage {
  const role = roleFromJson(String(json.role ?? 'assistant'))
  const text = String(json.text ?? '')
  const generationKindRaw = json.generationKind
  const generationKind =
    generationKindRaw === 'impersonate' || generationKindRaw === 'characterGuide'
      ? generationKindRaw
      : null

  let beatLines: GroupBeatPart[] | null = null
  const beatLinesRaw = json.beatLines
  if (Array.isArray(beatLinesRaw)) {
    beatLines = beatLinesRaw
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
      .map((e) => ({
        speakerId: String(e.speakerId ?? ''),
        speakerName: String(e.speakerName ?? ''),
        text: String(e.text ?? ''),
      }))
      .filter((p) => p.text.trim())
  }

  let beatSwipes: GroupBeatPart[][] | null = null
  const beatSwipesRaw = json.beatSwipes
  if (Array.isArray(beatSwipesRaw)) {
    beatSwipes = beatSwipesRaw
      .map((variant) => {
        if (!Array.isArray(variant)) return []
        return variant
          .filter(
            (e): e is Record<string, unknown> => !!e && typeof e === 'object',
          )
          .map((e) => ({
            speakerId: String(e.speakerId ?? ''),
            speakerName: String(e.speakerName ?? ''),
            text: String(e.text ?? ''),
          }))
          .filter((p) => p.text.trim())
      })
      .filter((v) => v.length > 0)
  }

  const swipesRaw = json.swipes
  const swipes = Array.isArray(swipesRaw)
    ? swipesRaw.map((e) => String(e)).filter((s) => s.trim())
    : undefined

  return {
    id: String(json.id ?? newMessageId()),
    role,
    text,
    swipes,
    swipeIndex: typeof json.swipeIndex === 'number' ? json.swipeIndex : 0,
    speakerId: json.speakerId == null ? null : String(json.speakerId),
    speakerName: json.speakerName == null ? null : String(json.speakerName),
    generationKind,
    generationGuide:
      generationKind == null
        ? null
        : json.generationGuide == null
          ? ''
          : String(json.generationGuide),
    beatLines,
    beatSwipes,
  }
}

export function chatMessageToJson(
  message: ChatMessage,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: message.id,
    role: message.role,
    text: message.text,
  }
  if (message.swipes?.length) out.swipes = message.swipes
  if (message.swipeIndex != null && message.swipeIndex > 0) {
    out.swipeIndex = message.swipeIndex
  }
  if (message.speakerId) out.speakerId = message.speakerId
  if (message.speakerName) out.speakerName = message.speakerName
  if (message.generationKind) {
    out.generationKind = message.generationKind
    out.generationGuide = message.generationGuide ?? ''
  }
  if (message.beatLines?.length) out.beatLines = message.beatLines
  if (message.beatSwipes?.length) out.beatSwipes = message.beatSwipes
  return out
}

export function chatSessionFromJson(json: Record<string, unknown>): ChatSession {
  const messages: ChatMessage[] = []
  if (Array.isArray(json.messages)) {
    for (const item of json.messages) {
      if (item && typeof item === 'object') {
        messages.push(chatMessageFromJson(item as Record<string, unknown>))
      }
    }
  }

  const participantIds: string[] = []
  if (Array.isArray(json.participantIds)) {
    for (const item of json.participantIds) {
      const id = String(item).trim()
      if (id) participantIds.push(id)
    }
  }

  let lorebookIds: string[] | null | undefined
  if ('lorebookIds' in json) {
    lorebookIds = []
    if (Array.isArray(json.lorebookIds)) {
      for (const item of json.lorebookIds) {
        const id = String(item).trim()
        if (id) lorebookIds.push(id)
      }
    }
  }

  const autoReplyRaw = json.autoReply
  const autoReply =
    autoReplyRaw == null
      ? true
      : autoReplyRaw === true ||
        autoReplyRaw === 'true' ||
        autoReplyRaw === 1

  const moodIds: string[] = []
  if (Array.isArray(json.activeSceneMoodIds)) {
    for (const item of json.activeSceneMoodIds) {
      const id = String(item).trim()
      if (id) moodIds.push(id)
    }
  }

  const castJoinedAt: Record<string, number> = {}
  if (json.castJoinedAt && typeof json.castJoinedAt === 'object') {
    for (const [key, value] of Object.entries(
      json.castJoinedAt as Record<string, unknown>,
    )) {
      const n = typeof value === 'number' ? value : Number(value)
      if (key.trim() && Number.isFinite(n)) castJoinedAt[key] = n
    }
  }

  const covered = json.memoryCoveredCount
  const memoryCoveredCount =
    typeof covered === 'number' ? covered : Number(covered) || 0

  const memoryV2 = chatMemoryStateFromJson(json.memoryV2)

  const balanceRaw = String(json.rpStyleBalance ?? '').trim()
  const rpStyleBalance =
    balanceRaw === 'dialogue_heavy' ||
    balanceRaw === 'balanced' ||
    balanceRaw === 'descriptive'
      ? balanceRaw
      : null

  let rpStyleStrictAntiOoc: boolean | null = null
  if ('rpStyleStrictAntiOoc' in json && json.rpStyleStrictAntiOoc != null) {
    const v = json.rpStyleStrictAntiOoc
    rpStyleStrictAntiOoc =
      v === true || v === 'true' || v === 1
        ? true
        : v === false || v === 'false' || v === 0
          ? false
          : null
  }

  return {
    id: String(json.id ?? newSessionId()),
    characterId: String(json.characterId ?? ''),
    title: String(json.title ?? 'Chat'),
    updatedAt: String(json.updatedAt ?? new Date().toISOString()),
    messages,
    authorsNote: String(json.authorsNote ?? ''),
    participantIds,
    nextSpeakerIndex:
      typeof json.nextSpeakerIndex === 'number' ? json.nextSpeakerIndex : 0,
    personaId: String(json.personaId ?? '').trim() || null,
    autoReply,
    lorebookIds,
    memorySummary: String(json.memorySummary ?? ''),
    memoryCoveredCount,
    memoryV2,
    sourceWorkshopId: String(json.sourceWorkshopId ?? '').trim() || null,
    pendingDirectorMessageId:
      String(json.pendingDirectorMessageId ?? '').trim() || null,
    pendingDirectorAssistantId:
      String(json.pendingDirectorAssistantId ?? '').trim() || null,
    castJoinedAt,
    activeSceneMoodIds: moodIds,
    rpStyleBalance,
    rpStyleStrictAntiOoc,
  }
}

export function chatSessionToJson(
  session: ChatSession,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: session.id,
    characterId: session.characterId,
    title: session.title,
    updatedAt: session.updatedAt,
    messages: session.messages.map(chatMessageToJson),
    authorsNote: session.authorsNote ?? '',
    participantIds: session.participantIds ?? [],
    nextSpeakerIndex: session.nextSpeakerIndex ?? 0,
    autoReply: session.autoReply ?? false,
  }
  if (session.personaId) out.personaId = session.personaId
  if (session.lorebookIds != null) out.lorebookIds = session.lorebookIds
  if (session.memorySummary?.trim()) out.memorySummary = session.memorySummary
  if ((session.memoryCoveredCount ?? 0) > 0) {
    out.memoryCoveredCount = session.memoryCoveredCount
  }
  if (session.memoryV2) {
    out.memoryV2 = chatMemoryStateToJson(session.memoryV2)
  }
  if (session.sourceWorkshopId) out.sourceWorkshopId = session.sourceWorkshopId
  if (session.pendingDirectorMessageId) {
    out.pendingDirectorMessageId = session.pendingDirectorMessageId
  }
  if (session.pendingDirectorAssistantId) {
    out.pendingDirectorAssistantId = session.pendingDirectorAssistantId
  }
  if (session.activeSceneMoodIds?.length) {
    out.activeSceneMoodIds = session.activeSceneMoodIds
  }
  if (session.castJoinedAt && Object.keys(session.castJoinedAt).length) {
    out.castJoinedAt = session.castJoinedAt
  }
  // §19.2 — chat RP style overrides must survive reload (avoid B14-style loss).
  if (session.rpStyleBalance) {
    out.rpStyleBalance = session.rpStyleBalance
  }
  if (session.rpStyleStrictAntiOoc != null) {
    out.rpStyleStrictAntiOoc = session.rpStyleStrictAntiOoc
  }
  return out
}
