import {
  isAssistant,
  isGroupBeat,
  isNarrator,
  isUser,
  type ChatMessage,
} from '../models/chat'
import type { SamplingSettings } from './settingsService'
import { PresenceService } from './presenceService'

export const DEFAULT_NARRATOR_NOTE =
  'Describe the current moment directly — what can be seen, heard, felt, and ' +
  'done right now. Plain concrete prose; no euphemisms or roundabout phrasing. ' +
  'Only people clearly in this scene (recent chat). Do not sanitize, moralize, ' +
  'or soften intense or adult content — match the scene honestly. Private fiction.'

const CURRENT_MOMENT_RULE =
  'The current moment is the most recent user and character messages. ' +
  'Do not jump back to an earlier narrator or director card. ' +
  'Do not invent a new unrelated scene or location.'

export type NarratorSceneContinuation = {
  continued: boolean
  castWhoSpoke: Set<string>
  userSpoke: boolean
}

/** Port of `lib/services/narrator_service.dart` (incl. group scene law). */
export class NarratorService {
  static readonly defaultNote = DEFAULT_NARRATOR_NOTE
  static readonly sceneLookback = 10
  static readonly backgroundLookback = 6
  static readonly generateMaxTokens = 420

  private readonly presence: PresenceService

  constructor(presence: PresenceService = new PresenceService()) {
    this.presence = presence
  }

  static generateSampling(base: SamplingSettings): SamplingSettings {
    const capped =
      base.maxTokens == null || base.maxTokens > this.generateMaxTokens
        ? this.generateMaxTokens
        : base.maxTokens
    return {
      ...base,
      temperature: base.temperature > 0.62 ? 0.62 : base.temperature,
      maxTokens: capped,
      frequencyPenalty:
        base.frequencyPenalty < 0.25 ? 0.35 : base.frequencyPenalty,
      presencePenalty: base.presencePenalty < 0.1 ? 0.15 : base.presencePenalty,
      repetitionPenalty: base.repetitionPenalty ?? 1.08,
    }
  }

  cleanGeneratedOutput(raw: string): string {
    let text = raw.trim()
    if (!text) return text
    text = cutInstructionLeak(text)
    text = trimRepetitionLoops(text)
    text = trimCharCap(text, 1600)
    return text.trim()
  }

  formatForPrompt(options: {
    text: string
    userName: string
    charName: string
    isGroup?: boolean
  }): string {
    return this.formatActiveSceneLaw({
      ...options,
      isGroup: options.isGroup ?? false,
    })
  }

  formatActiveSceneLaw(options: {
    text: string
    userName: string
    charName: string
    isGroup?: boolean
    speakingAsName?: string
    narratorAlreadyAddressed?: boolean
    sceneContinuedInChat?: boolean
    castNames?: Iterable<string>
  }): string {
    const rawBody = options.text.trim()
    if (!rawBody) return ''
    const speaker =
      options.speakingAsName?.trim() || options.charName.trim() || 'Character'
    const body = this.presence.sanitizeStagingTextForCharacter({
      text: rawBody,
      focusCharacterName: speaker,
      castNames: options.castNames ?? [],
    })
    if (!body) return ''
    const user = options.userName.trim() || 'User'
    const char = options.charName.trim() || 'Character'
    const cast = options.isGroup ? 'Every character in this scene' : char
    const continueFromChat =
      options.narratorAlreadyAddressed || options.sceneContinuedInChat
    if (continueFromChat) {
      return this.continuedSceneBackdrop({
        excerpt: backdropExcerpt(body),
        user,
        speaker,
        char,
        presentLine: '',
        absentLine: '',
        roleLine: `You (${speaker}) stay in this scene. Follow the latest chat — not this older narrator passage.`,
      })
    }
    const namedInBeat = narratorNamesCharacter(body, speaker)
    const beatLine = namedInBeat
      ? `You are ${speaker} — this reply MUST enact the narrator beat from your ` +
        'perspective (your entrance, what you see, your first reaction). ' +
        'Do NOT behave as if you were already doing something unrelated ' +
        '(phone, script, reading, etc.) unless the narrator says so.\n'
      : ''

    return `
PLAYER NARRATOR — SCENE LAW (MANDATORY FOR THIS BEAT):
${body}

${beatLine}This is authoritative scene fact from the player — NOT optional flavor, NOT a suggestion, NOT mood you may ignore.
${cast} and ${user} (when present) MUST treat location and who is present as true.
Secrets explicitly marked as unknown to you are NOT your knowledge — never speak them or act as if you witnessed them.
React and reply as if these facts already happened. Do not ignore, soften, reinterpret, or contradict this narrator beat.
${CURRENT_MOMENT_RULE}
Do not speak as the Narrator. Do not repeat this passage verbatim or attribute it to ${user} or ${char} as dialogue.
`.trim()
  }

  /**
   * Group scene law: everyone knows location/situation; only
   * `physicallyPresent` characters heard private dialogue in this scene.
   * Movement deltas feed `departedPresent` / `narratorBeatFor` (arrivals).
   */
  formatGroupSceneLaw(options: {
    text: string
    userName: string
    speakingAsName: string
    physicallyPresent: Set<string>
    inScene: boolean
    narratorAlreadyAddressed?: boolean
    departedPresent?: Set<string>
    narratorBeatFor?: Set<string>
    userSpokeAfterNarratorBeat?: boolean
    sceneContinuedInChat?: boolean
    castWhoContinuedScene?: Set<string>
    castNames?: Iterable<string>
  }): string {
    const rawBody = options.text.trim()
    if (!rawBody) return ''
    const body = this.presence.sanitizeStagingTextForCharacter({
      text: rawBody,
      focusCharacterName: options.speakingAsName,
      castNames: options.castNames ?? [],
    })
    if (!body) return ''
    const user = options.userName.trim() || 'User'
    const speaker = options.speakingAsName.trim() || 'Character'
    const continueFromChat =
      options.narratorAlreadyAddressed || options.sceneContinuedInChat
    const departedPresent = options.departedPresent ?? new Set<string>()
    const narratorBeatFor = options.narratorBeatFor ?? new Set<string>()
    const castWhoContinuedScene =
      options.castWhoContinuedScene ?? new Set<string>()
    const userSpokeAfterNarratorBeat =
      options.userSpokeAfterNarratorBeat ?? false

    const presentLine =
      options.physicallyPresent.size === 0
        ? 'Physically present: (see latest chat)'
        : `Physically present: ${[...options.physicallyPresent].join(', ')}`

    const absentLine =
      departedPresent.size === 0
        ? ''
        : `NOT physically present (left / away): ${[...departedPresent].join(', ')}`

    if (continueFromChat) {
      return this.continuedSceneBackdrop({
        excerpt: backdropExcerpt(body),
        user,
        speaker,
        char: speaker,
        presentLine,
        absentLine,
        roleLine:
          `You (${speaker}) ${options.inScene ? 'are physically in this scene' : 'are not physically in this scene'}. ` +
          'Follow the latest chat. Do not rewind to the narrator passage below.',
      })
    }

    const enactedBeatOwners = [...narratorBeatFor].filter((name) =>
      [...castWhoContinuedScene].some((who) => namesMatch(who, name)),
    )

    let beatOwnerLine = ''
    if (narratorBeatFor.size > 0) {
      if (this.speakerInPresentSet(speaker, narratorBeatFor)) {
        beatOwnerLine =
          `You are ${speaker} — this narrator beat is YOUR action. Enact it ` +
          'exactly; other cast must not steal it.\n'
      } else if (
        userSpokeAfterNarratorBeat &&
        [...narratorBeatFor].some((name) => namesMatch(name, user))
      ) {
        beatOwnerLine =
          `${user} already spoke after this narrator beat — respond to ` +
          'their last line. Do NOT wait for them to arrive or speak again.\n'
      } else {
        beatOwnerLine =
          `Active narrator beat belongs to: ${[...narratorBeatFor].join(', ')}. ` +
          `You are ${speaker} — do NOT perform their action (walking in, ` +
          'coming downstairs, leaving, etc.). React only from your own perspective.\n'
      }
    } else if (
      enactedBeatOwners.length > 0 &&
      !this.speakerInPresentSet(speaker, new Set(enactedBeatOwners))
    ) {
      beatOwnerLine =
        `${enactedBeatOwners.join(', ')} already enacted this narrator ` +
        `beat in chat. You (${speaker}) must answer their last line — do ` +
        'NOT act surprised by their arrival, do NOT re-hug or re-greet ' +
        'them as if they just walked in.\n'
    } else if (
      options.sceneContinuedInChat &&
      castWhoContinuedScene.size > 0
    ) {
      beatOwnerLine =
        'Chat already continued after this narrator beat ' +
        `(${[...castWhoContinuedScene].join(', ')} spoke). You (${speaker}) ` +
        'must follow what was actually said — do NOT rewind to the ' +
        'narrator moment as if nothing happened yet.\n'
    } else if (options.sceneContinuedInChat && userSpokeAfterNarratorBeat) {
      beatOwnerLine =
        `${user} already spoke after this narrator beat — respond ` +
        'to their last line. Do NOT replay the narrator entrance.\n'
    }

    const namedInBeat = narratorNamesCharacter(body, speaker)
    const beatLine =
      namedInBeat && options.inScene && narratorBeatFor.size === 0
        ? `You are ${speaker} — enact your entrance / first reaction exactly as ` +
          'the narrator describes. Do NOT default to unrelated activities ' +
          '(phone, script, reading, etc.) unless the narrator says so.\n'
        : ''

    const roleLine = options.inScene
      ? `You (${speaker}) ARE physically in this scene. React from inside it — ` +
        'positions, sights, and beats are immediate.'
      : `You (${speaker}) are NOT physically in this scene yet. You still know ` +
        'the location and situation below so you can enter naturally when ' +
        'brought in — but you did NOT hear private dialogue from this scene. ' +
        'Do not invent a conflicting location or unrelated activity.'

    const departedRule =
      departedPresent.size > 0
        ? 'Characters who left are GONE — do not speak to them as if they are still in the room.\n'
        : ''

    return `
PLAYER NARRATOR — SCENE LAW (MANDATORY FOR THIS BEAT):
${body}

${presentLine}
${absentLine ? `${absentLine}\n` : ''}${roleLine}

${beatOwnerLine}${beatLine}ALL cast treat the narrator as authoritative scene fact for location and who is physically present — NOT a suggestion.
Location, who is physically present, and what is happening in the room are law for the story.
Secrets or events explicitly marked as unknown to you (${speaker}) in the narrator text are NOT your knowledge — never speak them or react as if you heard them.
${departedRule}Characters physically present MUST react as if these facts already happened.
${CURRENT_MOMENT_RULE}
Off-screen characters know only the sanitized scene brief below — not private dialogue or secrets from this scene.
Do not speak as the Narrator. Do not repeat this passage verbatim.
Do not attribute narrator prose to ${user} or cast as dialogue.
`.trim()
  }

  speakerInPresentSet(
    speakerName: string,
    physicallyPresent: Set<string>,
  ): boolean {
    const focus = speakerName.trim().toLowerCase()
    if (!focus) return false
    if (physicallyPresent.has(focus)) return true
    const first = focus.split(/\s+/)[0] ?? ''
    for (const name of physicallyPresent) {
      const n = name.toLowerCase()
      if (n === focus) return true
      const parts = n.split(/\s+/)
      if (parts[0] === first && first.length >= 3) return true
    }
    return false
  }

  latestNarratorId(
    messages: ChatMessage[],
    options: { endExclusive?: number } = {},
  ): string | null {
    const end = clamp(
      options.endExclusive ?? messages.length,
      0,
      messages.length,
    )
    for (let i = end - 1; i >= 0; i--) {
      const message = messages[i]!
      if (isNarrator(message) && message.text.trim()) return message.id
    }
    return null
  }

  characterAlreadyRepliedSinceNarrator(options: {
    messages: ChatMessage[]
    narratorId: string
    speakerName: string
    endExclusive?: number
    excludeMessageIndex?: number
  }): boolean {
    const narratorIndex = options.messages.findIndex(
      (m) => m.id === options.narratorId,
    )
    if (narratorIndex < 0) return false
    const end = clamp(
      options.endExclusive ?? options.messages.length,
      0,
      options.messages.length,
    )
    for (let i = narratorIndex + 1; i < end; i++) {
      if (options.excludeMessageIndex != null && i === options.excludeMessageIndex) {
        if (messageHasSpeakerContent(options.messages[i]!, options.speakerName)) {
          return true
        }
        continue
      }
      if (messageIsFromSpeaker(options.messages[i]!, options.speakerName)) {
        return true
      }
    }
    return false
  }

  userSpokeAfterNarrator(options: {
    messages: ChatMessage[]
    narratorId: string
    endExclusive?: number
  }): boolean {
    const narratorIndex = options.messages.findIndex(
      (m) => m.id === options.narratorId,
    )
    if (narratorIndex < 0) return false
    const end = clamp(
      options.endExclusive ?? options.messages.length,
      0,
      options.messages.length,
    )
    for (let i = narratorIndex + 1; i < end; i++) {
      const message = options.messages[i]!
      if (isUser(message) && message.text.trim()) return true
    }
    return false
  }

  sceneContinuedAfterNarrator(options: {
    messages: ChatMessage[]
    narratorId: string
    speakerName: string
    endExclusive?: number
    excludeMessageIndex?: number
  }): NarratorSceneContinuation {
    const narratorIndex = options.messages.findIndex(
      (m) => m.id === options.narratorId,
    )
    if (narratorIndex < 0) {
      return { continued: false, castWhoSpoke: new Set(), userSpoke: false }
    }

    const castWhoSpoke = new Set<string>()
    let userSpoke = false
    const end = clamp(
      options.endExclusive ?? options.messages.length,
      0,
      options.messages.length,
    )
    for (let i = narratorIndex + 1; i < end; i++) {
      if (options.excludeMessageIndex != null && i === options.excludeMessageIndex) {
        continue
      }
      const message = options.messages[i]!
      if (isUser(message)) {
        if (message.text.trim()) userSpoke = true
        continue
      }
      if (isGroupBeat(message) && message.beatLines) {
        for (const line of message.beatLines) {
          const name = line.speakerName.trim()
          if (!name) continue
          if (!namesMatch(name, options.speakerName)) castWhoSpoke.add(name)
        }
        continue
      }
      if (!isAssistant(message) || !message.text.trim()) continue
      const named = message.speakerName?.trim()
      if (!named) continue
      if (!namesMatch(named, options.speakerName)) castWhoSpoke.add(named)
    }

    return {
      continued: userSpoke || castWhoSpoke.size > 0,
      castWhoSpoke,
      userSpoke,
    }
  }

  /** Active narrator beat — place late in the prompt (before Director if any). */
  activeSceneLawBlock(options: {
    messages: ChatMessage[]
    activeNarratorId: string | null | undefined
    userName: string
    charName: string
    isGroup?: boolean
    speakingAsName?: string
    physicallyPresent?: Set<string>
    departedPresent?: Set<string>
    narratorBeatFor?: Set<string>
    userSpokeAfterNarratorBeat?: boolean
    endExclusive?: number
    excludeMessageIndex?: number
    castNames?: Iterable<string>
  }): string | null {
    if (!options.activeNarratorId) return null
    for (const message of options.messages) {
      if (message.id !== options.activeNarratorId || !isNarrator(message)) {
        continue
      }
      const speaker =
        options.speakingAsName?.trim() || options.charName.trim() || 'Character'
      const alreadyAddressed = this.characterAlreadyRepliedSinceNarrator({
        messages: options.messages,
        narratorId: options.activeNarratorId,
        speakerName: speaker,
        endExclusive: options.endExclusive,
        excludeMessageIndex: options.excludeMessageIndex,
      })
      const userSpoke = this.userSpokeAfterNarrator({
        messages: options.messages,
        narratorId: options.activeNarratorId,
        endExclusive: options.endExclusive,
      })
      const continuation = this.sceneContinuedAfterNarrator({
        messages: options.messages,
        narratorId: options.activeNarratorId,
        speakerName: speaker,
        endExclusive: options.endExclusive,
        excludeMessageIndex: options.excludeMessageIndex,
      })

      const physicallyPresent = options.physicallyPresent ?? new Set<string>()
      let block: string
      if (options.isGroup) {
        const inScene =
          physicallyPresent.size === 0
            ? narratorNamesCharacter(message.text, speaker)
            : this.speakerInPresentSet(speaker, physicallyPresent)
        block = this.formatGroupSceneLaw({
          text: message.text,
          userName: options.userName,
          speakingAsName: speaker,
          physicallyPresent,
          inScene,
          narratorAlreadyAddressed: alreadyAddressed,
          departedPresent: options.departedPresent,
          narratorBeatFor: options.narratorBeatFor,
          userSpokeAfterNarratorBeat: userSpoke,
          sceneContinuedInChat: continuation.continued,
          castWhoContinuedScene: continuation.castWhoSpoke,
          castNames: options.castNames,
        })
      } else {
        block = this.formatActiveSceneLaw({
          text: message.text,
          userName: options.userName,
          charName: options.charName,
          isGroup: false,
          speakingAsName: speaker,
          narratorAlreadyAddressed: alreadyAddressed,
          sceneContinuedInChat: continuation.continued,
          castNames: options.castNames,
        })
      }
      return block.trim() ? block : null
    }
    return null
  }

  historyBlockFor(_options: {
    message: ChatMessage
    activeNarratorId: string | null | undefined
    focusCharacterName?: string
    castNames?: Iterable<string>
  }): Record<string, string> | null {
    return null
  }

  private continuedSceneBackdrop(options: {
    excerpt: string
    user: string
    speaker: string
    char: string
    presentLine: string
    absentLine: string
    roleLine: string
  }): string {
    return `
NARRATOR BACKDROP (already played — do not rewind):
${options.excerpt}

${options.presentLine ? `${options.presentLine}\n` : ''}${options.absentLine ? `${options.absentLine}\n` : ''}${options.roleLine}

The scene has already moved on — continue from the latest chat messages. Do NOT re-walk-in, re-arrive, or replay entrances or first reactions that already happened in chat.
Honor location and who is present only as backdrop. New actions come from chat history, not this narrator passage.
${CURRENT_MOMENT_RULE}
Do not speak as the Narrator. Do not repeat this passage. Do not attribute it to ${options.user} or ${options.char} as dialogue.
`.trim()
  }
}

export const narratorService = new NarratorService()

function narratorNamesCharacter(text: string, characterName: string): boolean {
  const lower = text.toLowerCase()
  for (const token of nameTokens(characterName)) {
    if (new RegExp(`\\b${escapeReg(token)}\\b`, 'i').test(lower)) return true
  }
  return false
}

function nameTokens(name: string): string[] {
  const trimmed = name.trim()
  if (!trimmed) return []
  const out = [trimmed.toLowerCase()]
  const parts = trimmed.split(/\s+/)
  if (parts.length > 1 && parts[0]!.length >= 3) {
    out.push(parts[0]!.toLowerCase())
  }
  return out
}

function namesMatch(a: string, b: string): boolean {
  const left = a.trim().toLowerCase()
  const right = b.trim().toLowerCase()
  if (!left || !right) return false
  if (left === right) return true
  const leftFirst = left.split(/\s+/)[0] ?? ''
  const rightFirst = right.split(/\s+/)[0] ?? ''
  return (
    leftFirst.length >= 3 &&
    rightFirst.length >= 3 &&
    leftFirst === rightFirst
  )
}

function messageHasSpeakerContent(
  message: ChatMessage,
  speakerName: string,
): boolean {
  const named = message.speakerName?.trim()
  const matchesSpeaker =
    named && named.length > 0
      ? namesMatch(named, speakerName)
      : isAssistant(message)
  if (!matchesSpeaker) return false
  if (message.text.trim()) return true
  return (message.swipes ?? []).some((s) => s.trim())
}

function messageIsFromSpeaker(
  message: ChatMessage,
  speakerName: string,
): boolean {
  if (isUser(message) || isNarrator(message) || message.role === 'director') {
    return false
  }
  if (isGroupBeat(message) && message.beatLines) {
    return message.beatLines.some((line) =>
      namesMatch(line.speakerName, speakerName),
    )
  }
  if (!isAssistant(message) || !message.text.trim()) return false
  const named = message.speakerName?.trim()
  if (named) return namesMatch(named, speakerName)
  return true
}

function backdropExcerpt(body: string, maxChars = 280): string {
  const trimmed = body.trim()
  if (trimmed.length <= maxChars) return trimmed
  const sentence = /.*?[.!?](\s|$)/.exec(trimmed)
  if (sentence && sentence[0]!.length <= maxChars + 40) {
    return sentence[0]!.trim()
  }
  return trimCharCap(trimmed, maxChars)
}

function cutInstructionLeak(text: string): string {
  const markers = [
    /^(?:system|assistant|user)\s*:/im,
    /\bPLAYER NARRATOR\b/,
    /\bSCENE LAW\b/,
  ]
  let cut = text
  for (const marker of markers) {
    const idx = cut.search(marker)
    if (idx > 40) cut = cut.slice(0, idx).trim()
  }
  return cut
}

function trimRepetitionLoops(text: string): string {
  const lines = text.split('\n')
  if (lines.length < 6) return text
  const seen = new Map<string, number>()
  const kept: string[] = []
  for (const line of lines) {
    const key = line.trim().toLowerCase()
    if (!key) {
      kept.push(line)
      continue
    }
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count > 3) continue
    kept.push(line)
  }
  return kept.join('\n')
}

function trimCharCap(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max).trimEnd()}…`
}

function escapeReg(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}
