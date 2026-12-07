import { isUser, type ChatMessage } from '../models/chat'
import type { SamplingSettings } from './settingsService'

export const DEFAULT_ROADWAY_NOTE =
  'You are a brainstorming partner for immersive roleplay. Given the ' +
  'recent scene, invent unpredictable and engaging options for what ' +
  '{{user}} could do or say next — always in first person (I/my in ' +
  '*actions*, I/you in speech). Mix dialogue, action, and curiosity. ' +
  'Keep options distinct — no repeated sentences or near-duplicates.'

/**
 * Port of `lib/services/roadway_service.dart`.
 *
 * Living Memory disposition (locked — docs/memory-system.md §5.3 / §15.4):
 * Paths player-option brainstorming ONLY. Do not read or write Canon,
 * Episodes, Now, or `memoryV2`. Do not feed fold extract/curate. Keep fully
 * decoupled from the memory pipeline.
 */
export class RoadwayService {
  static readonly defaultNote = DEFAULT_ROADWAY_NOTE
  static readonly defaultOptionCount = 6
  static readonly generateMaxTokens = 720

  static generateSampling(base: SamplingSettings): SamplingSettings {
    const capped =
      base.maxTokens == null || base.maxTokens > this.generateMaxTokens
        ? this.generateMaxTokens
        : base.maxTokens
    return {
      ...base,
      temperature: base.temperature > 0.72 ? 0.72 : base.temperature,
      maxTokens: capped,
      frequencyPenalty:
        base.frequencyPenalty < 0.35 ? 0.45 : base.frequencyPenalty,
      presencePenalty: base.presencePenalty < 0.15 ? 0.2 : base.presencePenalty,
      repetitionPenalty: base.repetitionPenalty ?? 1.1,
    }
  }

  buildMessages(options: {
    userName: string
    characterName: string
    recentMessages: ChatMessage[]
    roadwayNote?: string
    optionCount?: number
    direction?: string
  }): Array<{ role: string; content: string }> {
    const guidance =
      !options.roadwayNote?.trim()
        ? DEFAULT_ROADWAY_NOTE
        : options.roadwayNote.trim()
    const count = Math.min(9, Math.max(3, options.optionCount ?? 6))
    const steer = options.direction?.trim() ?? ''

    let system =
      'You brainstorm short next-message ideas for the human player in a ' +
      'private roleplay chat.\n\nRoadway note:\n' +
      guidance
    if (steer) {
      system +=
        `\n\nThe player asked for paths like this:\n${steer}\n` +
        `Every option must follow that request — write ${count} different ` +
        'variations of it instead of general scene options.'
    }
    system +=
      `\n\nWrite exactly ${count} numbered options (1. 2. 3. …).\n` +
      'Each option is what the player could paste as their next message — ' +
      'FIRST PERSON only: speech in "quotes" with I/you; actions in ' +
      '*asterisks* with I/my/me (e.g. *I look at her*). Never use the ' +
      "player's name inside an option body.\n" +
      'Do not write as the character. Do not continue the AI reply.\n' +
      'Each option must be a different beat — no repeated sentences, ' +
      'phrases, or near-duplicates.\n' +
      'Output only the numbered list — no title or commentary.'

    const user =
      `Player (${options.userName}) is {{user}}. Character is {{char}} (${options.characterName}).\n\n` +
      'Recent chat (newest last):\n' +
      this.recentContext(options.recentMessages, {
        userName: options.userName,
        characterName: options.characterName,
      }) +
      `\n\nGenerate ${count} numbered first-person options for {{user}}’s next message.`

    return [
      { role: 'system', content: system.trim() },
      { role: 'user', content: user.trim() },
    ]
  }

  buildCombineMessages(options: {
    userName: string
    characterName: string
    recentMessages: ChatMessage[]
    selectedOptions: string[]
    roadwayNote?: string
  }): Array<{ role: string; content: string }> {
    const cleaned = options.selectedOptions
      .map((o) => o.trim())
      .filter(Boolean)
    if (cleaned.length < 2) return []

    const guidance =
      !options.roadwayNote?.trim()
        ? DEFAULT_ROADWAY_NOTE
        : options.roadwayNote.trim()

    const system =
      'You draft the player’s next roleplay message by combining ideas they ' +
      'already liked.\n\nRoadway note:\n' +
      guidance +
      '\n\nWrite ONE cohesive first-person message for {{user}} — speech in ' +
      '"quotes" with I/you; actions in *asterisks* with I/my/me. Never use ' +
      "the player's name inside *actions*.\n" +
      'Weave the selected ideas together; do not list them separately.\n' +
      'Do not write as the character. Do not continue the AI reply.\n' +
      'Output only the final message text — no numbering or commentary.'

    const user =
      `Player (${options.userName}) is {{user}}. Character is {{char}} (${options.characterName}).\n\n` +
      'Recent chat (newest last):\n' +
      this.recentContext(options.recentMessages, {
        userName: options.userName,
        characterName: options.characterName,
      }) +
      '\n\nSelected path ideas to combine:\n' +
      cleaned.map((o, i) => `${i + 1}. ${o}`).join('\n') +
      '\n\nCombine those selected ideas into one natural {{user}} message.'

    return [
      { role: 'system', content: system.trim() },
      { role: 'user', content: user.trim() },
    ]
  }

  parseCombinedMessage(raw: string, userName = ''): string {
    let text = raw.replaceAll('\r\n', '\n').trim()
    if (!text) return ''
    if (text.startsWith('```') && text.endsWith('```')) {
      const lines = text.split('\n')
      if (lines.length >= 2) {
        text = lines.slice(1, -1).join('\n').trim()
      }
    }
    if (
      (text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith('“') && text.endsWith('”'))
    ) {
      text = text.slice(1, -1).trim()
    }
    const options = this.parseOptions(text, { max: 12, userName })
    if (options.length >= 2) {
      return this.normalizeUserPerspective(options.join(' '), { userName })
    }
    return this.normalizeUserPerspective(text, { userName })
  }

  parseOptions(
    raw: string,
    options?: { max?: number; userName?: string },
  ): string[] {
    const max = options?.max ?? RoadwayService.defaultOptionCount
    const userName = options?.userName ?? ''
    const lines = raw.replaceAll('\r\n', '\n').split('\n')
    const out: string[] = []
    const bullet = /^\s*(?:(?:\d+)[.)\-:]|[-*•])\s+(.+)$/

    for (const line of lines) {
      const match = bullet.exec(line)
      if (!match) continue
      let text = (match[1] ?? '').trim()
      if (
        (text.startsWith('"') && text.endsWith('"')) ||
        (text.startsWith('“') && text.endsWith('”'))
      ) {
        text = text.slice(1, -1).trim()
      }
      if (!text) continue
      out.push(this.normalizeUserPerspective(text, { userName }))
      if (out.length >= max) break
    }

    if (out.length) return this.dedupeOptions(out)

    const blocks = raw
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean)
    for (const block of blocks) {
      const cleaned = this.normalizeUserPerspective(
        block.replace(/\s+/g, ' ').trim(),
        { userName },
      )
      if (!cleaned) continue
      out.push(cleaned)
      if (out.length >= max) break
    }
    return this.dedupeOptions(out)
  }

  normalizeUserPerspective(
    text: string,
    options: { userName: string },
  ): string {
    let out = text.trim()
    if (!out) return out
    const name = options.userName.trim()
    if (!name) return out
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\*${escaped}\\s+`, 'gi'), '*I ')
    out = out.replace(new RegExp(`\\*${escaped}'s\\s+`, 'gi'), '*my ')
    out = out.replace(new RegExp(`\\*${escaped}\\b`, 'gi'), '*I')
    return out.trim()
  }

  dedupeOptions(options: string[]): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const option of options) {
      const key = option
        .toLowerCase()
        .replace(/[^\w\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(option)
    }
    return out
  }

  private recentContext(
    messages: ChatMessage[],
    options: { userName: string; characterName: string; maxMessages?: number },
  ): string {
    if (!messages.length) return '(no messages yet)'
    const maxMessages = options.maxMessages ?? 8
    const start =
      messages.length > maxMessages ? messages.length - maxMessages : 0
    const lines: string[] = []
    for (let i = start; i < messages.length; i++) {
      const m = messages[i]!
      const text = m.text.trim()
      if (!text) continue
      const name = isUser(m)
        ? 'You'
        : m.speakerName?.trim() || options.characterName
      const role = isUser(m) ? 'player' : 'assistant'
      lines.push(`${name} (${role}): ${text}`)
    }
    return lines.length ? lines.join('\n') : '(no messages yet)'
  }
}

export const roadwayService = new RoadwayService()
