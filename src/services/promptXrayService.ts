/**
 * Prompt X-Ray — "What the AI saw" (§19.1 / §7.4).
 *
 * Bounded in-memory ring buffer ONLY. Never write to Dexie, anima_chats.json,
 * backups, or cloud sync.
 */

import type { PromptMode } from './promptBuilder'

/** §7.4 / §19.1 — hard cap per chatId in process RAM. */
export const PROMPT_XRAY_RING_MAX = 25

export type PromptXrayTokenSection = {
  name: string
  tokens: number
}

export type PromptXrayLoreInfo = {
  triggered: string[]
  droppedByBudget: string[]
  tokens: number
}

export type PromptXrayMemoryInfo = {
  nowInjected: boolean
  injectedCanonCount: number
  injectedEpisodeCount: number
  /** Per-speaker / intersection withheld reasons (group-beat fidelity). */
  withheldFadedOrSuperseded: number
  withheldKnownBy: number
  withheldEpisodeVisibility: number
  withheldBudget: number
  tokens: number
  /** Group beat: speaker ids used for intersection. */
  intersectionSpeakerIds?: string[]
}

export type PromptXrayLateLawInfo = {
  sceneLawPresent: boolean
  directorPresent: boolean
  authorsNotePresent: boolean
  moodIds: string[]
  sceneLawTokens: number
  directorTokens: number
  authorsNoteTokens: number
}

/** Diagnostics captured for one generated reply (or group beat). */
export type PromptXrayEntry = {
  id: string
  chatId: string
  replyMessageId: string
  recordedAt: string
  speakerId: string
  speakerName: string
  personaId: string | null
  personaName: string
  mode: PromptMode
  isGroupBeat: boolean
  lore: PromptXrayLoreInfo
  memory: PromptXrayMemoryInfo | null
  lateLaw: PromptXrayLateLawInfo
  sections: PromptXrayTokenSection[]
  totalTokens: number
  /** Soft hint only — never persisted. */
  historyTokenBudget?: number | null
}

/** Draft built during turn assembly; ChatScreen attaches replyMessageId. */
export type PromptXrayDraft = Omit<
  PromptXrayEntry,
  'id' | 'replyMessageId' | 'recordedAt'
>

/** chatId → newest-last ring (max PROMPT_XRAY_RING_MAX). */
const rings = new Map<string, PromptXrayEntry[]>()

function newXrayId(): string {
  return `xray_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Record one X-Ray entry for a chat. Caps at PROMPT_XRAY_RING_MAX (drops oldest).
 * Returns the stored entry.
 */
export function recordPromptXray(
  draft: PromptXrayDraft,
  replyMessageId: string,
): PromptXrayEntry {
  const chatId = draft.chatId.trim()
  const entry: PromptXrayEntry = {
    ...draft,
    id: newXrayId(),
    chatId,
    replyMessageId: replyMessageId.trim(),
    recordedAt: new Date().toISOString(),
  }
  if (!chatId || !entry.replyMessageId) return entry

  const ring = rings.get(chatId) ?? []
  // Replace prior entry for the same reply (regenerate / rewrite swipe).
  const without = ring.filter((e) => e.replyMessageId !== entry.replyMessageId)
  without.push(entry)
  while (without.length > PROMPT_XRAY_RING_MAX) {
    without.shift()
  }
  rings.set(chatId, without)
  return entry
}

/** Newest matching entry for a reply message id, or null. */
export function getPromptXrayForMessage(
  chatId: string,
  replyMessageId: string,
): PromptXrayEntry | null {
  const ring = rings.get(chatId.trim())
  if (!ring?.length) return null
  const id = replyMessageId.trim()
  for (let i = ring.length - 1; i >= 0; i--) {
    if (ring[i]!.replyMessageId === id) return ring[i]!
  }
  return null
}

/** Newest-first copy of the ring for a chat (≤25). */
export function listPromptXrays(chatId: string): PromptXrayEntry[] {
  const ring = rings.get(chatId.trim()) ?? []
  return [...ring].reverse()
}

export function clearPromptXrayForChat(chatId: string): void {
  rings.delete(chatId.trim())
}

export function clearAllPromptXrays(): void {
  rings.clear()
}

/** Test / audit helper — never call from product persistence paths. */
export function promptXrayRingSize(chatId: string): number {
  return rings.get(chatId.trim())?.length ?? 0
}

/** Assert X-Ray never touches storage APIs (used by Phase 6 tests). */
export function promptXrayPersistenceForbidden(): readonly string[] {
  return [
    'Dexie',
    'kv',
    'documents',
    'blobs',
    'anima_chats.json',
    'anima-backup',
    'cloud sync',
    'memoryV2',
  ] as const
}

export function formatPromptXraySummary(entry: PromptXrayEntry): string {
  const lines: string[] = [
    `Speaker: ${entry.speakerName} (${entry.speakerId})`,
    `Persona: ${entry.personaName}`,
    `Mode: ${entry.mode}${entry.isGroupBeat ? ' · group beat' : ''}`,
    '',
    `Lore triggered (${entry.lore.triggered.length}): ${
      entry.lore.triggered.join(', ') || '—'
    }`,
  ]
  if (entry.lore.droppedByBudget.length) {
    lines.push(
      `Lore dropped by budget: ${entry.lore.droppedByBudget.join(', ')}`,
    )
  }
  if (entry.memory) {
    const m = entry.memory
    lines.push(
      '',
      `Living Memory: Now ${m.nowInjected ? 'yes' : 'no'}; Canon ${m.injectedCanonCount}; Episodes ${m.injectedEpisodeCount}`,
      `Withheld — faded/superseded: ${m.withheldFadedOrSuperseded}; knownBy: ${m.withheldKnownBy}; episode visibility: ${m.withheldEpisodeVisibility}; budget: ${m.withheldBudget}`,
    )
    if (m.intersectionSpeakerIds?.length) {
      lines.push(
        `Group intersection speakers: ${m.intersectionSpeakerIds.join(', ')}`,
      )
    }
  } else {
    lines.push('', 'Living Memory: (legacy / none)')
  }
  lines.push(
    '',
    `Late law — Scene Law: ${entry.lateLaw.sceneLawPresent ? 'yes' : 'no'}; Director: ${entry.lateLaw.directorPresent ? 'yes' : 'no'}; Author's Note: ${entry.lateLaw.authorsNotePresent ? 'yes' : 'no'}`,
  )
  if (entry.lateLaw.moodIds.length) {
    lines.push(`Moods: ${entry.lateLaw.moodIds.join(', ')}`)
  }
  lines.push('', 'Token breakdown:')
  for (const s of entry.sections) {
    lines.push(`  ${s.name}: ~${s.tokens}`)
  }
  lines.push(`Total (est.): ~${entry.totalTokens}`)
  if (entry.historyTokenBudget != null) {
    lines.push(`History budget setting: ${entry.historyTokenBudget}`)
  }
  return lines.join('\n')
}
