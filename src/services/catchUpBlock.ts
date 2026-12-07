import {
  isDirector,
  isGroupBeat,
  isNarrator,
  isUser,
  type ChatMessage,
} from '../models/chat'

/**
 * Mid-chat join catch-up (from Flutter `chat_screen._buildCatchUpBlock`).
 *
 * Phase 3: Living Memory chats use `buildJoinerOnboardingBlock` from
 * `memoryPromptService` instead (knownBy-aware public pack). This raw snippet
 * remains only as the legacy fallback when `memoryV2` is absent.
 */
export function buildCatchUpBlock(options: {
  messages: ChatMessage[]
  joinIndex: number
  userName: string
}): string {
  const { messages, joinIndex, userName } = options
  if (joinIndex <= 0) return ''
  const start = Math.max(0, Math.min(joinIndex - 5, messages.length))
  if (start >= joinIndex) return ''

  const snippets: string[] = []
  for (let i = start; i < joinIndex; i++) {
    const msg = messages[i]!
    if (isDirector(msg)) continue
    if (!msg.text.trim()) continue
    if (isNarrator(msg)) {
      snippets.push(`[Setting: ${msg.text.trim()}]`)
      continue
    }
    if (isGroupBeat(msg) && msg.beatLines) {
      for (const line of msg.beatLines) {
        const body = line.text.trim()
        if (body) snippets.push(`${line.speakerName}: ${body}`)
      }
      continue
    }
    if (isUser(msg)) {
      snippets.push(`${userName}: ${msg.text.trim()}`)
    } else if (msg.speakerName?.trim()) {
      const body = msg.text.trim()
      if (body) snippets.push(`${msg.speakerName}: ${body}`)
    }
  }
  if (!snippets.length) return ''
  return `You just entered the scene. From what you can see and hear:\n${snippets.join('\n')}`
}
