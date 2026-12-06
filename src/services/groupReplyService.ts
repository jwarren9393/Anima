import type { Character } from '../models/character'
import { PresenceService } from './presenceService'
import { PromptBuilder } from './promptBuilder'
import type { SamplingSettings } from './settingsService'

export type GroupBeatLine = {
  character: Character
  text: string
}

/** Port of core `lib/services/group_reply_service.dart`. */
export class GroupReplyService {
  private readonly promptBuilder = new PromptBuilder()
  private readonly presence = new PresenceService()

  static beatMaxTokens(speakerCount: number): number {
    const n = Math.min(8, Math.max(2, speakerCount))
    return Math.min(1400, Math.max(384, n * 160 + 128))
  }

  static beatSampling(
    base: SamplingSettings,
    speakerCount: number,
    options: { freshVariant?: boolean } = {},
  ): SamplingSettings {
    const cap = GroupReplyService.beatMaxTokens(speakerCount)
    const userMax = base.maxTokens
    const effective = userMax == null || userMax < cap ? cap : userMax
    let tuned: SamplingSettings = {
      ...base,
      maxTokens: Math.min(8192, Math.max(384, effective)),
      temperature: base.temperature > 0.78 ? 0.78 : base.temperature,
      frequencyPenalty:
        base.frequencyPenalty < 0.2 ? 0.3 : base.frequencyPenalty,
      presencePenalty: base.presencePenalty < 0.1 ? 0.15 : base.presencePenalty,
      repetitionPenalty: base.repetitionPenalty ?? 1.06,
    }
    if (options.freshVariant) {
      tuned = {
        ...tuned,
        temperature: tuned.temperature < 0.85 ? 0.85 : tuned.temperature,
        presencePenalty:
          tuned.presencePenalty < 0.4 ? 0.4 : tuned.presencePenalty,
        frequencyPenalty:
          tuned.frequencyPenalty < 0.35 ? 0.35 : tuned.frequencyPenalty,
      }
    }
    return tuned
  }

  buildBeatMessages(options: {
    speakers: Character[]
    allInChat: Character[]
    historyApiMessages: Array<{ role: string; content: string }>
    userName: string
    userPersona?: string
    memoryBlock?: string
    nudge?: string
    globalSystemPrompt?: string
    postHistory?: string
    narratorBlock?: string
    directorBlock?: string
    priorBeatToAvoid?: string
  }): Array<{ role: string; content: string }> {
    const safeUser = options.userName.trim() || 'User'
    const ordered = options.speakers.filter((c) => c.name.trim())
    if (ordered.length < 2) return []

    const nameList = ordered.map((c) => c.name.trim()).join(', ')
    const formatExample = ordered
      .map((c) => `${c.name.trim()}: *brief reaction*`)
      .join('\n')

    const systemParts = [
      'You write a single coordinated group beat for private fiction.',
      'Several characters react to the SAME moment at the SAME time — quick ' +
        'reactions, not separate monologues. Do not advance the scene between ' +
        'lines; do not contradict the tone another character sets.',
      `Characters in this beat (use every one, in this order): ${nameList}`,
      'Format — one line per character, exactly:',
      formatExample,
      'Rules:',
      '- Each line starts with the character name, colon, then their reaction.',
      `- You MUST write exactly ${ordered.length} lines — one for each character listed above. Never skip anyone.`,
      '- Brief only: usually one short action and/or one spoken line per character.',
      '- Write as that character (their voice) but keep it short.',
      `- Do not speak as ${safeUser}.`,
      '- No numbering, bullets, titles, or commentary outside the lines.',
      '- Do not sanitize or soften intense or adult content — match the scene.',
      '- This is a NEW simultaneous beat for the latest moment in chat — invent ' +
        'fresh reactions. Never copy or lightly rephrase an earlier group react.',
      this.presence.formatKnowledgeBoundary({
        charName: ordered[0]!.name,
        userName: safeUser,
      }),
    ]

    if (options.globalSystemPrompt?.trim()) {
      systemParts.push(options.globalSystemPrompt.trim())
    }
    if (options.userPersona?.trim()) {
      systemParts.push(`Player persona ({{user}}):\n${options.userPersona.trim()}`)
    }
    for (const character of ordered) {
      const summary = this.promptBuilder.characterSummary(character)
      if (summary) systemParts.push(`About ${character.name.trim()}:\n${summary}`)
    }
    if (options.memoryBlock?.trim()) systemParts.push(options.memoryBlock.trim())
    if (options.narratorBlock?.trim()) systemParts.push(options.narratorBlock.trim())
    if (options.directorBlock?.trim()) systemParts.push(options.directorBlock.trim())
    if (options.postHistory?.trim()) systemParts.push(options.postHistory.trim())
    if (options.priorBeatToAvoid?.trim()) {
      systemParts.push(
        `Do NOT reuse this earlier group react:\n${options.priorBeatToAvoid.trim()}`,
      )
    }

    const msgs: Array<{ role: string; content: string }> = [
      { role: 'system', content: systemParts.join('\n\n') },
      ...options.historyApiMessages.filter((m) => m.role !== 'system'),
    ]

    const nudge = options.nudge?.trim()
    msgs.push({
      role: 'user',
      content: nudge
        ? `Write the group beat now. Extra direction: ${nudge}`
        : 'Write the group beat now — one short line per listed character.',
    })
    return msgs
  }

  parseBeatLines(options: {
    raw: string
    speakers: Character[]
  }): GroupBeatLine[] {
    const ordered = options.speakers.filter((c) => c.name.trim())
    const lines = options.raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const out: GroupBeatLine[] = []
    for (const character of ordered) {
      const name = character.name.trim()
      const match = lines.find((line) => {
        const lower = line.toLowerCase()
        return (
          lower.startsWith(`${name.toLowerCase()}:`) ||
          lower.startsWith(`${name.toLowerCase()} -`)
        )
      })
      if (!match) continue
      const colon = match.indexOf(':')
      const dash = match.indexOf(' -')
      const cut =
        colon >= 0
          ? colon + 1
          : dash >= 0
            ? dash + 2
            : name.length
      const text = match.slice(cut).trim()
      if (text) out.push({ character, text })
    }
    return out
  }
}

export const groupReplyService = new GroupReplyService()
