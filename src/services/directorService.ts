import {
  isDirector,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'

/** Port of `lib/services/director_service.dart`. */
export class DirectorService {
  pendingText(session: ChatSession): string | null {
    const id = session.pendingDirectorMessageId
    if (!id?.trim()) return null
    for (const message of session.messages) {
      if (message.id === id && isDirector(message)) {
        const text = message.text.trim()
        return text || null
      }
    }
    return null
  }

  reconcilePendingId(
    messages: ChatMessage[],
    currentPendingId: string | null | undefined,
  ): string | null {
    if (!currentPendingId?.trim()) return null
    for (const message of messages) {
      if (message.id === currentPendingId && isDirector(message)) {
        return currentPendingId
      }
    }
    return null
  }

  formatActiveInstruction(options: {
    text: string
    charName: string
    userName: string
    isGroup?: boolean
    groupBeat?: boolean
  }): string {
    const body = options.text.trim()
    if (!body) return ''
    const char = options.charName.trim() || 'Character'
    const user = options.userName.trim() || 'User'
    const groupBeat = options.groupBeat ?? false
    const isGroup = options.isGroup ?? false
    const target = groupBeat
      ? 'Every character line in this group beat'
      : char

    return `
PLAYER DIRECTOR INSTRUCTION — MANDATORY FOR THIS REPLY ONLY:
${body}

This is authoritative scene direction from the player. It is NOT dialogue from ${user} and NOT a suggestion.
${target} MUST follow this direction exactly for this one generation — actions, emotions, tone, intent, beats, and how they respond are law.
This note may include omniscient staging. Secrets or events other characters did not witness are NOT common knowledge — do NOT speak them aloud, confess them, or confirm them to unaware characters. Play subtle; keep private facts private in dialogue.
Do not ignore, soften, reinterpret, or contradict this instruction.
Do not default to unrelated habits or props from your character card if they contradict this direction.
This direction is for THIS reply only. Do not rewind to an older director note. Do not invent a new unrelated scene.
${isGroup && !groupBeat ? `Only ${char} is speaking in this reply — obey the direction for ${char}.` : ''}
Do not speak for ${user}.
Stay in character while obeying the direction.
`.trim()
  }

  formatHistoricalNote(options: { text: string }): string {
    const body = options.text.trim()
    if (!body) return ''
    return `
Earlier player director note (already addressed — do not re-enact unless still true in chat):
${body}
`.trim()
  }

  historyBlockFor(_options: {
    message: ChatMessage
    pendingDirectorId: string | null | undefined
  }): Record<string, string> | null {
    return null
  }
}

export const directorService = new DirectorService()
