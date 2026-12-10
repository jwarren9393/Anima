/**
 * Living Memory fold orchestration — Pass1 → Pass2 → commit + rollback API
 * (docs/memory-system.md §§10–12).
 */

import type { Character } from '../models/character'
import type { ChatSession } from '../models/chat'
import {
  cloneChatMemoryState,
  emptyChatMemoryState,
  isMemoryV2Empty,
  upsertEntityLabel,
  USER_ENTITY_ID,
  type ChatMemoryState,
  type MemorySettings,
} from '../models/memoryV2'
import type { Persona } from '../models/persona'
import { chatService } from './chatService'
import {
  applyMemoryPatches,
  applyTimeJumpDecay,
  buildEntityAliasTable,
  ensureSeedMemoryState,
  restoreFromSnapshot,
  snapshotForRollback,
  memoryCurateService,
} from './memoryCurateService'
import {
  computeFoldRange,
  memoryExtractService,
  parsePass1Result,
  type MemoryFoldReason,
  type Pass1ExtractResult,
} from './memoryExtractService'
import { describeFoldError } from './memoryFoldErrorCopy'
import { migrateLegacyMemoryHeuristic } from './memoryMigrationService'
import { nanoGptService } from './nanogptService'
import { settingsService } from './settingsService'

export type FoldContext = {
  session: ChatSession
  cast: Character[]
  persona: Persona
  settings?: MemorySettings
  reason: MemoryFoldReason
  narratorAnchorMessageId?: string | null
  /** Test injectors */
  completePass1?: (args: {
    model: string
    messages: Array<{ role: string; content: string }>
    sampling: import('./settingsService').SamplingSettings
  }) => Promise<string>
  completePass2?: (args: {
    model: string
    messages: Array<{ role: string; content: string }>
    sampling: import('./settingsService').SamplingSettings
  }) => Promise<string>
  resolveModel?: () => Promise<string>
  /** When false, caller persists (tests). Default true. */
  persist?: boolean
}

export type FoldResult =
  | {
      ok: true
      session: ChatSession
      skipped?: boolean
      reason?: string
    }
  | {
      ok: false
      session: ChatSession
      error: string
      retryable: boolean
    }

/** In-RAM fold activity — never rely on persisted lastRun.state==='running'. */
const liveFoldStatus = new Map<
  string,
  { startedAt: string; reason: string }
>()

type LiveFoldListener = (
  chatId: string,
  status: { startedAt: string; reason: string } | null,
) => void

const liveFoldListeners = new Set<LiveFoldListener>()

function setLiveFoldStatus(
  chatId: string,
  status: { startedAt: string; reason: string } | null,
): void {
  if (status) liveFoldStatus.set(chatId, status)
  else liveFoldStatus.delete(chatId)
  for (const listener of liveFoldListeners) {
    try {
      listener(chatId, status)
    } catch {
      // UI listeners must not break the fold pipeline.
    }
  }
}

export function getLiveFoldStatus(
  chatId: string,
): { startedAt: string; reason: string } | null {
  return liveFoldStatus.get(chatId) ?? null
}

/** Subscribe to RAM-only fold activity (Phase 4 quiet indicators). */
export function subscribeLiveFoldStatus(
  listener: LiveFoldListener,
): () => void {
  liveFoldListeners.add(listener)
  return () => {
    liveFoldListeners.delete(listener)
  }
}

function clearDirtyIfCovered(state: ChatMemoryState): ChatMemoryState {
  if (!state.dirtySinceMessageId || !state.coveredThroughMessageId) {
    return state
  }
  // Simple clear after successful fold past dirty point.
  return { ...state, dirtySinceMessageId: null }
}

function buildFallbackOps(options: {
  extract: Pass1ExtractResult
  rangeEndId: string
  rangeStartId: string
  memory: ChatMemoryState
  cast: Character[]
  personaName: string
  timeJump: boolean
}): import('../models/memoryV2').MemoryPatchOp[] {
  const alias = buildEntityAliasTable({
    cast: options.cast,
    personaName: options.personaName,
    entityLabels: options.memory.entityLabels,
  })
  const ops: import('../models/memoryV2').MemoryPatchOp[] = []
  const sn = options.extract.suggestedNow
  if (sn) {
    const presentIds = sn.presentNames.map((name) => {
      const key = name.trim().toLowerCase().replace(/\s+/g, ' ')
      return alias[key] ?? name
    })
    ops.push({
      op: 'update_now',
      now: {
        asOfMessageId: options.rangeEndId,
        location: sn.location,
        timeLabel: sn.timeLabel,
        presentEntityIds: presentIds,
        sceneSummary: sn.sceneSummary,
        updatedAt: new Date().toISOString(),
      },
    })
  }
  if (
    options.extract.episodeTitle ||
    options.extract.episodeSynopsis ||
    options.extract.sceneChange ||
    options.extract.timeJump
  ) {
    const present =
      sn?.presentNames.map((name) => {
        const key = name.trim().toLowerCase().replace(/\s+/g, ' ')
        return alias[key] ?? name
      }) ??
      options.memory.now?.presentEntityIds ??
      []
    ops.push({
      op: 'append_episode',
      episode: {
        id: '',
        startMessageId: options.rangeStartId,
        endMessageId: options.rangeEndId,
        title: options.extract.episodeTitle || 'Scene',
        synopsis:
          options.extract.episodeSynopsis ||
          sn?.sceneSummary ||
          'Folded scene stretch.',
        entities: present,
        presentEntityIds: present,
        visibility: 'public',
        sceneMeta: {
          location: sn?.location,
          timeLabel: sn?.timeLabel,
          timeJump: options.timeJump || undefined,
        },
      },
    })
  }
  return ops
}

export class MemoryFoldService {
  /**
   * Run Pass1 → Pass2 → commit. On JSON/schema/network failure: abort and
   * do NOT advance coveredThroughMessageId.
   */
  async foldChat(ctx: FoldContext): Promise<FoldResult> {
    const settings = ctx.settings ?? (await settingsService.getMemorySettings())
    let session = ctx.session

    // Ensure memoryV2 exists (migrate legacy if needed).
    if (!session.memoryV2 || isMemoryV2Empty(session.memoryV2)) {
      if ((session.memorySummary ?? '').trim()) {
        session = migrateLegacyMemoryHeuristic({
          session,
          cast: ctx.cast.map((c) => ({ id: c.id, name: c.name })),
          personaName: ctx.persona.name,
        })
      }
    }

    let memory = ensureSeedMemoryState({
      memory: session.memoryV2,
      cast: ctx.cast,
      personaName: ctx.persona.name,
    })

    const range = computeFoldRange({
      messages: session.messages,
      coveredThroughMessageId: memory.coveredThroughMessageId,
      keepRecent: settings.keepRecent,
      reason: ctx.reason,
      narratorAnchorMessageId: ctx.narratorAnchorMessageId,
    })
    if (!range) {
      return {
        ok: true,
        session: { ...session, memoryV2: memory },
        skipped: true,
        reason: 'nothing_to_fold',
      }
    }

    const chatId = session.id
    setLiveFoldStatus(chatId, {
      startedAt: new Date().toISOString(),
      reason: ctx.reason,
    })

    // Quiet in-memory status only — do not persist 'running'.
    try {
      const pass1 = await memoryExtractService.runPass1({
        session,
        memory,
        cast: ctx.cast,
        persona: ctx.persona,
        settings,
        reason: ctx.reason,
        narratorAnchorMessageId: ctx.narratorAnchorMessageId,
        complete: ctx.completePass1,
        resolveModel: ctx.resolveModel,
      })

      const emptyClaims =
        pass1.extract.claims.length === 0 &&
        !pass1.extract.sceneChange &&
        !pass1.extract.timeJump
      const narratorForced =
        ctx.reason === 'narrator_scene' || ctx.reason === 'narrator_time_jump'

      if (emptyClaims && !narratorForced && ctx.reason !== 'manual') {
        // Skip commit; leave cursor unchanged.
        setLiveFoldStatus(chatId, null)
        return {
          ok: true,
          session: { ...session, memoryV2: memory },
          skipped: true,
          reason: 'empty_claims',
        }
      }

      let ops
      try {
        ops = await memoryCurateService.runPass2({
          extract: pass1.extract,
          memory,
          cast: ctx.cast,
          persona: ctx.persona,
          settings,
          endMessageId: pass1.range.endMessageId,
          startMessageId: pass1.range.chunk[0]!.id,
          chunk: pass1.range.chunk,
          complete: ctx.completePass2,
          resolveModel: ctx.resolveModel,
        })
      } catch (e) {
        // If Pass 2 fails but we have extract + narrator force, use fallback ops
        if (narratorForced || ctx.reason === 'manual') {
          ops = buildFallbackOps({
            extract: pass1.extract,
            rangeEndId: pass1.range.endMessageId,
            rangeStartId: pass1.range.chunk[0]!.id,
            memory,
            cast: ctx.cast,
            personaName: ctx.persona.name,
            timeJump:
              pass1.extract.timeJump || ctx.reason === 'narrator_time_jump',
          })
          if (!ops.length) throw e
        } else {
          throw e
        }
      }

      // Snapshot BEFORE commit (Invariant 4).
      const snapshot = snapshotForRollback(memory)
      const foldCountAfter = memory.foldCount + 1
      const alias = buildEntityAliasTable({
        cast: ctx.cast,
        personaName: ctx.persona.name,
        entityLabels: memory.entityLabels,
      })

      let applied
      try {
        applied = applyMemoryPatches({
          state: memory,
          ops,
          alias,
          foldCountAfter,
          autoFadeAfterFolds: settings.autoFadeAfterFolds,
        })
      } catch (e) {
        throw e
      }

      let nextState = applied.state
      if (
        pass1.extract.timeJump ||
        ctx.reason === 'narrator_time_jump'
      ) {
        nextState = applyTimeJumpDecay(nextState, {
          foldCount: foldCountAfter,
        })
      }

      nextState = {
        ...nextState,
        coveredThroughMessageId: pass1.range.endMessageId,
        foldCount: foldCountAfter,
        lastFoldSnapshot: snapshot,
        lastRun: { state: 'idle' },
      }
      nextState = clearDirtyIfCovered(nextState)
      // Ensure persona + cast labels
      nextState = upsertEntityLabel(
        nextState,
        USER_ENTITY_ID,
        ctx.persona.name || 'User',
      )
      for (const c of ctx.cast) {
        nextState = upsertEntityLabel(nextState, c.id, c.name)
      }

      const nextSession: ChatSession = {
        ...session,
        memoryV2: nextState,
        // Stop advancing legacy index after migration/fold
        memoryCoveredCount: session.memoryCoveredCount,
        memorySummary: session.memorySummary,
      }

      if (ctx.persist !== false) {
        const saved = await chatService.saveChat(nextSession)
        setLiveFoldStatus(chatId, null)
        return { ok: true, session: saved }
      }
      setLiveFoldStatus(chatId, null)
      return { ok: true, session: nextSession }
    } catch (e) {
      const raw = e instanceof Error ? e.message : 'Memory fold failed'
      const copy = describeFoldError(raw)
      // Do NOT advance cursor. Persist quiet error only (not running).
      const errState: ChatMemoryState = {
        ...memory,
        lastRun: {
          state: 'error',
          at: new Date().toISOString(),
          message: copy.message,
          retryable: copy.retryable,
          detail: copy.detail,
        },
      }
      const nextSession: ChatSession = { ...session, memoryV2: errState }
      setLiveFoldStatus(chatId, null)
      if (ctx.persist !== false) {
        try {
          const saved = await chatService.saveChat(nextSession)
          return {
            ok: false,
            session: saved,
            error: copy.message,
            retryable: copy.retryable,
          }
        } catch {
          return {
            ok: false,
            session: nextSession,
            error: copy.message,
            retryable: copy.retryable,
          }
        }
      }
      return {
        ok: false,
        session: nextSession,
        error: copy.message,
        retryable: copy.retryable,
      }
    }
  }

  async summarizeNow(options: {
    chatId: string
    cast: Character[]
    persona: Persona
    loadSession?: (id: string) => Promise<ChatSession | null>
  }): Promise<FoldResult> {
    const load = options.loadSession ?? ((id) => chatService.findChatById(id))
    const session = await load(options.chatId)
    if (!session) {
      const copy = describeFoldError('Chat not found')
      return {
        ok: false,
        session: {
          id: options.chatId,
          characterId: '',
          title: '',
          updatedAt: new Date().toISOString(),
          messages: [],
        },
        error: copy.message,
        retryable: copy.retryable,
      }
    }
    return this.foldChat({
      session,
      cast: options.cast,
      persona: options.persona,
      reason: 'manual',
    })
  }

  async undoLastFold(options: {
    chatId: string
    loadSession?: (id: string) => Promise<ChatSession | null>
    persist?: boolean
  }): Promise<FoldResult> {
    const load = options.loadSession ?? ((id) => chatService.findChatById(id))
    const session = await load(options.chatId)
    if (!session?.memoryV2?.lastFoldSnapshot) {
      return {
        ok: false,
        session: session ?? {
          id: options.chatId,
          characterId: '',
          title: '',
          updatedAt: new Date().toISOString(),
          messages: [],
        },
        error: 'Nothing to undo',
        retryable: false,
      }
    }
    const restored = restoreFromSnapshot(
      session.memoryV2,
      session.memoryV2.lastFoldSnapshot,
    )
    const next: ChatSession = { ...session, memoryV2: restored }
    if (options.persist !== false) {
      const saved = await chatService.saveChat(next)
      return { ok: true, session: saved }
    }
    return { ok: true, session: next }
  }

  async rerunLastFold(options: {
    chatId: string
    cast: Character[]
    persona: Persona
    loadSession?: (id: string) => Promise<ChatSession | null>
  }): Promise<FoldResult> {
    const undone = await this.undoLastFold({
      chatId: options.chatId,
      loadSession: options.loadSession,
    })
    if (!undone.ok) return undone
    return this.foldChat({
      session: undone.session,
      cast: options.cast,
      persona: options.persona,
      reason: 'rerun',
    })
  }

  /**
   * Heuristic migrate + optional LLM Pass-1-like cleanup on the legacy blob.
   * Never deletes the raw memorySummary string.
   */
  async migrateLegacyMemory(options: {
    session: ChatSession
    cast: Character[]
    persona: Persona
    llmAssist?: boolean
    complete?: (args: {
      model: string
      messages: Array<{ role: string; content: string }>
      sampling: import('./settingsService').SamplingSettings
    }) => Promise<string>
    persist?: boolean
  }): Promise<ChatSession> {
    let session = migrateLegacyMemoryHeuristic({
      session: options.session,
      cast: options.cast.map((c) => ({ id: c.id, name: c.name })),
      personaName: options.persona.name,
    })

    if (
      options.llmAssist &&
      (options.session.memorySummary ?? '').trim() &&
      session.memoryV2
    ) {
      // Optional light cleanup: ask Pass 1 style for suggestedNow polish only.
      try {
        const settings = await settingsService.getMemorySettings()
        const complete =
          options.complete ??
          ((args) => nanoGptService.complete(args))
        const raw = await complete({
          model: settings.memoryModelId || (await settingsService.getModel()),
          messages: [
            {
              role: 'system',
              content:
                'Polish this legacy memory into STRICT JSON with keys suggestedNow {location,timeLabel,presentNames,sceneSummary} and claims []. No fences.',
            },
            {
              role: 'user',
              content: options.session.memorySummary ?? '',
            },
          ],
          sampling: {
            temperature: settings.temperature,
            topP: settings.topP,
            maxTokens: Math.min(settings.maxTokens, 1200),
            frequencyPenalty: 0,
            presencePenalty: 0,
          },
        })
        const extract = parsePass1Result(raw)
        if (extract.suggestedNow && session.memoryV2) {
          const alias = buildEntityAliasTable({
            cast: options.cast,
            personaName: options.persona.name,
            entityLabels: session.memoryV2.entityLabels,
          })
          const present = extract.suggestedNow.presentNames.map((n) => {
            const key = n.trim().toLowerCase().replace(/\s+/g, ' ')
            return alias[key] ?? n
          })
          session = {
            ...session,
            memoryV2: {
              ...session.memoryV2,
              now: {
                asOfMessageId:
                  session.memoryV2.now?.asOfMessageId ??
                  session.messages[session.messages.length - 1]?.id ??
                  'legacy_seed',
                location: extract.suggestedNow.location,
                timeLabel: extract.suggestedNow.timeLabel,
                presentEntityIds: present,
                sceneSummary: extract.suggestedNow.sceneSummary,
                updatedAt: new Date().toISOString(),
              },
            },
          }
        }
      } catch {
        // Heuristic seed already applied; LLM assist is best-effort.
      }
    }

    if (!session.memoryV2) {
      session = {
        ...session,
        memoryV2: ensureSeedMemoryState({
          memory: emptyChatMemoryState(),
          cast: options.cast,
          personaName: options.persona.name,
        }),
      }
    }

    if (options.persist !== false) {
      return chatService.saveChat(session)
    }
    return session
  }
}

export const memoryFoldService = new MemoryFoldService()

export { cloneChatMemoryState }
