/**
 * Living Memory background scheduler — non-blocking folds
 * (docs/memory-system.md §12).
 */

import type { Character } from '../models/character'
import type { ChatSession } from '../models/chat'
import { isMemoryV2Empty } from '../models/memoryV2'
import type { Persona } from '../models/persona'
import { chatService } from './chatService'
import {
  evaluateNarratorFoldTrigger,
  uncoveredFoldableCount,
  type MemoryFoldReason,
} from './memoryExtractService'
import {
  getLiveFoldStatus,
  memoryFoldService,
  type FoldResult,
} from './memoryFoldService'
import { settingsService } from './settingsService'

type PendingRequest = {
  reason: MemoryFoldReason
  narratorAnchorMessageId?: string | null
}

type ChatBindings = {
  cast: Character[]
  persona: Persona
}

/**
 * One active fold per chatId; coalesce overlapping requests.
 * Running status lives in RAM only (see memoryFoldService.liveFoldStatus).
 */
export class MemorySchedulerService {
  private readonly inflight = new Map<string, Promise<FoldResult>>()
  private readonly pending = new Map<string, PendingRequest>()
  private readonly bindings = new Map<string, ChatBindings>()

  /** ChatScreen (or tests) register cast/persona for background folds. */
  bindChat(chatId: string, cast: Character[], persona: Persona): void {
    this.bindings.set(chatId, { cast, persona })
  }

  unbindChat(chatId: string): void {
    this.bindings.delete(chatId)
  }

  isFolding(chatId: string): boolean {
    return this.inflight.has(chatId) || getLiveFoldStatus(chatId) != null
  }

  /**
   * After a normal turn: schedule cadence fold if uncovered ≥ foldEvery
   * (respecting keepRecent). Non-blocking.
   */
  maybeScheduleAfterTurn(options: {
    session: ChatSession
    cast: Character[]
    persona: Persona
  }): void {
    const { session, cast, persona } = options
    this.bindChat(session.id, cast, persona)
    void this.evaluateAndEnqueue({
      session,
      cast,
      persona,
      preferReason: 'cadence',
    })
  }

  /**
   * After a Narrator card is committed: maybe scene/time-jump fold.
   * Narrator folds close through the Narrator anchor (§ Phase 2 detail).
   */
  maybeScheduleAfterNarrator(options: {
    session: ChatSession
    narratorMessageId: string
    cast: Character[]
    persona: Persona
  }): void {
    const { session, cast, persona } = options
    this.bindChat(session.id, cast, persona)
    void this.evaluateAndEnqueue({
      session,
      cast,
      persona,
      preferReason: null,
      narratorMessageId: options.narratorMessageId,
    })
  }

  /** Manual Summarize Now — silent (no toast); returns the fold promise. */
  summarizeNow(options: {
    chatId: string
    cast: Character[]
    persona: Persona
    session?: ChatSession | null
  }): Promise<FoldResult> {
    this.bindChat(options.chatId, options.cast, options.persona)
    return this.enqueue({
      chatId: options.chatId,
      reason: 'manual',
      cast: options.cast,
      persona: options.persona,
      session: options.session ?? null,
    })
  }

  private async evaluateAndEnqueue(options: {
    session: ChatSession
    cast: Character[]
    persona: Persona
    preferReason: MemoryFoldReason | null
    narratorMessageId?: string
  }): Promise<void> {
    const settings = await settingsService.getMemorySettings()
    const { session } = options

    // Prefer memoryV2 path; legacy chats without memory still handled by ChatScreen fallback.
    if (!session.memoryV2 && !(session.memorySummary ?? '').trim()) {
      // Cold start: still allow cadence once messages pile up — seed empty on fold.
    }

    let reason: MemoryFoldReason | null = null
    let narratorAnchorMessageId: string | null = null

    if (options.narratorMessageId && settings.autoFoldOnNarratorSceneOrTimeJump) {
      const evalResult = evaluateNarratorFoldTrigger({
        messages: session.messages,
        narratorMessageId: options.narratorMessageId,
        cast: options.cast,
        personaName: options.persona.name,
        previousLocation: session.memoryV2?.now?.location,
      })
      if (evalResult.trigger && evalResult.reason) {
        reason = evalResult.reason
        narratorAnchorMessageId = options.narratorMessageId
      }
    }

    if (!reason && options.preferReason === 'cadence') {
      // Only auto-cadence when memory settings imply folding (foldEvery).
      // Legacy autoSummarize gate: if user disabled legacy auto-summarize AND
      // never set memory keys, still fold when memoryV2 exists OR legacy on.
      const legacy = await settingsService.getContextSettings()
      const allowAuto =
        legacy.autoSummarize ||
        !!session.memoryV2 ||
        !isMemoryV2Empty(session.memoryV2)
      if (allowAuto) {
        const uncovered = uncoveredFoldableCount({
          messages: session.messages,
          coveredThroughMessageId:
            session.memoryV2?.coveredThroughMessageId ?? null,
          keepRecent: settings.keepRecent,
        })
        if (uncovered >= settings.foldEvery) {
          reason = 'cadence'
        }
      }
    }

    if (!reason) return

    void this.enqueue({
      chatId: session.id,
      reason,
      narratorAnchorMessageId,
      cast: options.cast,
      persona: options.persona,
      session,
    })
  }

  private enqueue(options: {
    chatId: string
    reason: MemoryFoldReason
    narratorAnchorMessageId?: string | null
    cast: Character[]
    persona: Persona
    session: ChatSession | null
  }): Promise<FoldResult> {
    const existing = this.inflight.get(options.chatId)
    if (existing) {
      // Coalesce: remember latest reason for a follow-up fold.
      this.pending.set(options.chatId, {
        reason: options.reason,
        narratorAnchorMessageId: options.narratorAnchorMessageId,
      })
      return existing
    }

    const run = this.runFold(options).finally(() => {
      this.inflight.delete(options.chatId)
      const queued = this.pending.get(options.chatId)
      if (queued) {
        this.pending.delete(options.chatId)
        const bindings = this.bindings.get(options.chatId)
        if (bindings) {
          void this.enqueue({
            chatId: options.chatId,
            reason: queued.reason,
            narratorAnchorMessageId: queued.narratorAnchorMessageId,
            cast: bindings.cast,
            persona: bindings.persona,
            session: null,
          })
        }
      }
    })
    this.inflight.set(options.chatId, run)
    return run
  }

  private async runFold(options: {
    chatId: string
    reason: MemoryFoldReason
    narratorAnchorMessageId?: string | null
    cast: Character[]
    persona: Persona
    session: ChatSession | null
  }): Promise<FoldResult> {
    let session = options.session
    if (!session || session.id !== options.chatId) {
      session = await chatService.findChatById(options.chatId)
    }
    if (!session) {
      return {
        ok: false,
        session: {
          id: options.chatId,
          characterId: '',
          title: '',
          updatedAt: new Date().toISOString(),
          messages: [],
        },
        error: 'Chat not found',
        retryable: false,
      }
    }

    return memoryFoldService.foldChat({
      session,
      cast: options.cast,
      persona: options.persona,
      reason: options.reason,
      narratorAnchorMessageId: options.narratorAnchorMessageId,
    })
  }

  /** Test helper: clear locks / bindings. */
  resetForTests(): void {
    this.inflight.clear()
    this.pending.clear()
    this.bindings.clear()
  }

  /** Test helper: whether a chat currently holds the fold lock. */
  hasLock(chatId: string): boolean {
    return this.inflight.has(chatId)
  }
}

export const memorySchedulerService = new MemorySchedulerService()
