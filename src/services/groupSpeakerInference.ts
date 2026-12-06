import type { Character } from '../models/character'
import {
  isAssistant,
  isGroupBeat,
  isUser,
  type ChatMessage,
} from '../models/chat'
import { emptyCharacter } from '../models/character'

/** Port of `lib/services/group_speaker_inference.dart`. */
export class GroupSpeakerInference {
  resolve(options: {
    participants: Character[]
    messages: ChatMessage[]
    primaryCharacter?: Character | null
  }): Character {
    const { participants, messages, primaryCharacter } = options
    if (participants.length === 0) {
      return primaryCharacter ?? emptyCharacter({ id: 'unknown', name: 'Character' })
    }
    if (messages.length === 0) {
      return primaryCharacter ?? participants[0]!
    }

    const last = messages[messages.length - 1]!

    if (isAssistant(last)) {
      const fromMessage = this.fromMessageSpeaker(last, participants)
      if (fromMessage) return fromMessage
    }

    if (isUser(last)) {
      const mentioned = this.mentionedInText(last.text, participants)
      if (mentioned) return mentioned

      for (let i = messages.length - 2; i >= 0; i--) {
        const m = messages[i]!
        if (isAssistant(m)) {
          const fromMessage = this.fromMessageSpeaker(m, participants)
          if (fromMessage) return fromMessage
        }
        if (isGroupBeat(m)) break
      }
    }

    if (isGroupBeat(last) && last.beatLines?.length) {
      const lastLine = last.beatLines[last.beatLines.length - 1]!
      const fromLine = this.fromMessageSpeaker(
        {
          id: 'infer',
          role: 'assistant',
          text: lastLine.text,
          speakerId: lastLine.speakerId,
          speakerName: lastLine.speakerName,
        },
        participants,
      )
      if (fromLine) return fromLine
    }

    if (
      primaryCharacter &&
      participants.some((c) => c.id === primaryCharacter.id)
    ) {
      return primaryCharacter
    }
    return participants[0]!
  }

  private fromMessageSpeaker(
    message: ChatMessage,
    participants: Character[],
  ): Character | null {
    const id = message.speakerId?.trim() ?? ''
    if (id) {
      for (const c of participants) {
        if (c.id === id) return c
      }
    }
    const name = message.speakerName?.trim() ?? ''
    if (name) {
      const lower = name.toLowerCase()
      for (const c of participants) {
        if (c.name.trim().toLowerCase() === lower) return c
      }
    }
    return null
  }

  private mentionedInText(
    text: string,
    participants: Character[],
  ): Character | null {
    const lower = text.toLowerCase()
    let best: Character | null = null
    let bestLen = 0
    for (const c of participants) {
      const name = c.name.trim()
      if (!name) continue
      const nLower = name.toLowerCase()
      if (lower.includes(nLower) && nLower.length > bestLen) {
        best = c
        bestLen = nLower.length
      }
    }
    return best
  }
}

export const groupSpeakerInference = new GroupSpeakerInference()
