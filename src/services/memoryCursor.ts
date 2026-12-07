/**
 * Message-ID anchored Living Memory cursors (docs/memory-system.md Invariant 5).
 * Never use array indices for coverage after migration.
 */

import {
  messageDisplayText,
  type ChatMessage,
} from '../models/chat'
import {
  cloneChatMemoryState,
  type ChatMemoryState,
} from '../models/memoryV2'

/** Index of message id in the array, or -1. */
export function indexOfMessageId(
  messages: ChatMessage[],
  messageId: string | null | undefined,
): number {
  if (!messageId) return -1
  return messages.findIndex((m) => m.id === messageId)
}

/** Parse `msg_${ms}_…` timestamps; returns null when unparseable. */
export function parseMessageIdTimestamp(
  messageId: string | null | undefined,
): number | null {
  if (!messageId) return null
  const match = /^msg_(\d+)/.exec(messageId)
  if (!match) return null
  const ts = Number(match[1])
  return Number.isFinite(ts) ? ts : null
}

/**
 * Quiet chat divider placement (§16 / Phase 4).
 * If `coveredThroughMessageId` is still present → use it.
 * If missing (delete/rewind mid-span) → latest surviving message whose id
 * timestamp is ≤ the covered tip (or omit cleanly). Never throws.
 */
export function resolveMemorySyncDividerMessageId(
  messages: ChatMessage[],
  coveredThroughMessageId: string | null | undefined,
): string | null {
  if (!coveredThroughMessageId || messages.length === 0) return null
  if (indexOfMessageId(messages, coveredThroughMessageId) >= 0) {
    return coveredThroughMessageId
  }
  const coveredTs = parseMessageIdTimestamp(coveredThroughMessageId)
  if (coveredTs == null) return null
  let bestId: string | null = null
  let bestTs = -Infinity
  for (const m of messages) {
    const ts = parseMessageIdTimestamp(m.id)
    if (ts == null || ts > coveredTs) continue
    if (ts >= bestTs) {
      bestTs = ts
      bestId = m.id
    }
  }
  return bestId
}

/** True when candidateId appears at or before coveredThroughMessageId. */
export function isMessageIdInCoveredRange(
  messages: ChatMessage[],
  coveredThroughMessageId: string | null | undefined,
  candidateId: string,
): boolean {
  if (!coveredThroughMessageId) return false
  const coveredIdx = indexOfMessageId(messages, coveredThroughMessageId)
  const candidateIdx = indexOfMessageId(messages, candidateId)
  if (coveredIdx < 0 || candidateIdx < 0) return false
  return candidateIdx <= coveredIdx
}

/**
 * Messages strictly after the covered cursor (unfolded live window base).
 * If the covered id is missing, treat nothing as covered (full list unfolded).
 */
export function unfoldedMessagesAfterCursor(
  messages: ChatMessage[],
  coveredThroughMessageId: string | null | undefined,
): ChatMessage[] {
  const idx = indexOfMessageId(messages, coveredThroughMessageId)
  if (idx < 0) return [...messages]
  return messages.slice(idx + 1)
}

/**
 * Fold / extract text for a message — always the active swipe / beat
 * (never stale `message.text` alone when swipes exist).
 */
export function foldDisplayText(message: ChatMessage): string {
  return messageDisplayText(message)
}

/**
 * Mark dirty when an edit/delete touches a message inside the covered range.
 * Pass the message list that still contains `touchedMessageId` (pre-delete).
 */
export function markDirtyIfCovered(
  state: ChatMemoryState | undefined,
  messagesContainingTouched: ChatMessage[],
  touchedMessageId: string,
): ChatMemoryState | undefined {
  if (!state?.coveredThroughMessageId) return state
  if (
    !isMessageIdInCoveredRange(
      messagesContainingTouched,
      state.coveredThroughMessageId,
      touchedMessageId,
    )
  ) {
    return state
  }
  if (state.dirtySinceMessageId === touchedMessageId) return state
  return {
    ...state,
    dirtySinceMessageId: touchedMessageId,
  }
}

/**
 * After rewind / Paths branch / truncate: if covered tip is no longer present,
 * clamp covered to the last remaining message id (all remaining msgs were
 * covered) and mark dirty. If no messages remain, clear covered + dirty.
 */
export function repairCoveredCursor(
  state: ChatMemoryState,
  remainingMessages: ChatMessage[],
): ChatMemoryState {
  const coveredId = state.coveredThroughMessageId
  if (!coveredId) return state

  if (indexOfMessageId(remainingMessages, coveredId) >= 0) {
    return state
  }

  if (remainingMessages.length === 0) {
    return {
      ...state,
      coveredThroughMessageId: null,
      dirtySinceMessageId: coveredId,
    }
  }

  const tipId = remainingMessages[remainingMessages.length - 1]!.id
  return {
    ...state,
    coveredThroughMessageId: tipId,
    dirtySinceMessageId: state.dirtySinceMessageId ?? tipId,
  }
}

/**
 * Deep-clone memoryV2 for a Paths branch and repair the cursor against the
 * truncated message list (Invariant 5 / B4).
 */
export function branchMemoryV2(
  memoryV2: ChatMemoryState | undefined,
  branchMessages: ChatMessage[],
): ChatMemoryState | undefined {
  if (!memoryV2) return undefined
  const cloned = cloneChatMemoryState(memoryV2)
  return repairCoveredCursor(cloned, branchMessages)
}

/** Apply truncate repair when session already has memoryV2. */
export function withRepairedMemoryAfterTruncate(
  memoryV2: ChatMemoryState | undefined,
  remainingMessages: ChatMessage[],
): ChatMemoryState | undefined {
  if (!memoryV2) return undefined
  return repairCoveredCursor(memoryV2, remainingMessages)
}
