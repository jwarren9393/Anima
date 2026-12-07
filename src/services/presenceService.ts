/**
 * Port of `lib/services/presence_service.dart`.
 *
 * Automatic presence / knowledge filtering for live chat prompts.
 *
 * Always on — no settings. Characters only receive history, memory, lore
 * scans, and narrator context from scenes they personally witnessed.
 *
 * Note: the Flutter "catch-up block" for mid-chat joiners lives in the prompt
 * builder; presence only exposes the `joinedAtMessageCount` rule (a character
 * witnesses every non-Director message from their join index onward).
 */

import type { Character } from '../models/character'
import {
  isAssistant,
  isDirector,
  isGroupBeat,
  isNarrator,
  isUser,
  type ChatMessage,
} from '../models/chat'
import { observableRpTextForOthers } from '../utils/rpObservableText'

/** Who is in-scene and who moved per a narrator beat. */
export class NarratorSceneSnapshot {
  readonly present: Set<string>
  readonly departed: Set<string>
  readonly arriving: Set<string>

  constructor(options: {
    present: Set<string>
    departed: Set<string>
    arriving: Set<string>
  }) {
    this.present = options.present
    this.departed = options.departed
    this.arriving = options.arriving
  }
}

/** Dart `RegExp.escape`. */
function escapeRegExp(value: string): string {
  return value.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&')
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function removeWhere<T>(set: Set<T>, test: (value: T) => boolean): void {
  for (const value of [...set]) {
    if (test(value)) set.delete(value)
  }
}

export class PresenceService {
  readonly sceneLookback: number

  constructor(options: { sceneLookback?: number } = {}) {
    this.sceneLookback = options.sceneLookback ?? 12
  }

  static readonly knowledgeBoundaryPrompt = `Knowledge boundaries (absolute — never break these):
- You are {{char}}. You ONLY know what {{char}} personally witnessed in-scene or was told directly while present.
- Chat history below is filtered to {{char}}'s knowledge — scenes {{char}} missed are omitted. Other characters' *asterisk* blocks that read like private thoughts are omitted; their visible actions and spoken "dialogue" remain.
- Player Narrator and Director blocks may include omniscient staging for the story. Facts explicitly marked as unknown to {{char}}, or secrets {{char}} did not witness in chat, are NOT {{char}}'s knowledge — never speak them, confess them, or react as if you heard them.
- If something is missing from history, {{char}} does NOT know it — do not guess, infer, or "sense" off-screen events.
- Do NOT reference private conversations, moods, actions, or thoughts from scenes where {{char}} was not present — not even vaguely, not even "I heard", not even unless {{user}} told you in-scene.
- Other character summaries in the system prompt are identity reference only — not shared knowledge.
- If uncertain, stay neutral or ask — never invent awareness.
- Narrator establishes who is present and the scene backdrop — honor that. Do not contradict it. Do not treat narrator secrets meant for other characters as facts {{char}} knows.
- {{user}}'s agency stays intact; do not speak for {{user}}.
`

  /** Used by Impersonate / My line… — the model is writing as the player. */
  static readonly playerPerspectiveBoundaryPrompt = `Player perspective (absolute — never break these):
- You are writing ONLY as {{user}} (the player). You are NOT {{char}}.
- Write {{user}}'s next message only — never {{char}}'s lines, thoughts, or reactions.
- You only know what {{user}} personally witnessed in-scene or was told directly.
- Do not invent {{char}}'s private thoughts or off-screen knowledge for {{user}}.
- Narrator scene facts {{user}} would know remain true; honor them from {{user}}'s point of view.
- Other character card text below is identity reference for people in the scene — not your voice.
`

  /**
   * Strips omniscient staging (narrator / director) that `focusCharacterName`
   * must not treat as personal knowledge.
   */
  sanitizeStagingTextForCharacter(options: {
    text: string
    focusCharacterName: string
    castNames?: Iterable<string>
  }): string {
    const body = options.text.trim()
    if (!body) return body

    const focus = this.normName(options.focusCharacterName)
    if (!focus) return body

    const cast = new Set(
      [...(options.castNames ?? [])]
        .map((n) => this.normName(n))
        .filter((n) => n.length > 0),
    )
    const kept: string[] = []
    for (const sentence of this.splitStagingSentences(body)) {
      if (this.dropStagingSentenceForCharacter({ sentence, focus, cast })) {
        continue
      }
      kept.push(sentence)
    }
    return kept.join(' ').trim()
  }

  /**
   * History text another character may witness — keeps visible *actions*,
   * strips *asterisk* blocks that read like private internal monologue.
   */
  observableMessageTextForCharacter(options: {
    text: string
    messageSpeakerName: string
    observerCharacterName: string
  }): string {
    const observer = this.normName(options.observerCharacterName)
    const speaker = this.normName(options.messageSpeakerName)
    if (!observer || !speaker) return options.text
    if (observer === speaker || this.namesEquivalent(observer, speaker)) {
      return options.text
    }
    return observableRpTextForOthers(options.text)
  }

  /** Hard-coded system addendum with macros applied. */
  formatKnowledgeBoundary(options: {
    charName: string
    userName: string
  }): string {
    const char = options.charName.trim() === '' ? 'Character' : options.charName.trim()
    const user = options.userName.trim() === '' ? 'User' : options.userName.trim()
    return PresenceService.knowledgeBoundaryPrompt
      .replaceAll('{{char}}', char)
      .replaceAll('{{user}}', user)
      .trim()
  }

  /** Impersonate / My line… — knowledge rules for writing as the player. */
  formatPlayerPerspectiveBoundary(options: {
    charName: string
    userName: string
  }): string {
    const char = options.charName.trim() === '' ? 'Character' : options.charName.trim()
    const user = options.userName.trim() === '' ? 'User' : options.userName.trim()
    return PresenceService.playerPerspectiveBoundaryPrompt
      .replaceAll('{{char}}', char)
      .replaceAll('{{user}}', user)
      .trim()
  }

  /**
   * Filter recent history for one speaking character.
   *
   * Solo chats skip filtering — one character and the user share the thread.
   */
  filterHistoryForCharacter(options: {
    history: ChatMessage[]
    allMessages: ChatMessage[]
    focusCharacter: Character
    participants: Character[]
    userName: string
    joinedAtMessageCount?: number
  }): ChatMessage[] {
    const { history, allMessages, focusCharacter, participants, userName } =
      options
    const joinedAtMessageCount = options.joinedAtMessageCount ?? 0
    if (history.length === 0) return history
    if (participants.length <= 1) return history
    const focus = focusCharacter.name.trim()
    if (!focus) return history

    const castNames = this.castNames(participants, userName)
    const isSolo = participants.length <= 1

    return history.filter((message) => {
      const index = this.indexOfMessage(allMessages, message)
      if (index < 0) return true
      return this.isMessageVisibleToCharacter({
        message,
        messageIndex: index,
        allMessages,
        focusCharacterName: focus,
        userName,
        castNames,
        participants,
        soloChat: isSolo,
        joinedAtMessageCount,
      })
    })
  }

  /** Union filter for group beats — visible if any beat speaker could witness it. */
  filterHistoryForSpeakers(options: {
    history: ChatMessage[]
    allMessages: ChatMessage[]
    speakers: Character[]
    participants: Character[]
    userName: string
    joinedAtMessageCount?: number
  }): ChatMessage[] {
    const { history, allMessages, speakers, participants, userName } = options
    const joinedAtMessageCount = options.joinedAtMessageCount ?? 0
    if (speakers.length === 0) return history
    if (speakers.length === 1) {
      return this.filterHistoryForCharacter({
        history,
        allMessages,
        focusCharacter: speakers[0]!,
        participants,
        userName,
        joinedAtMessageCount,
      })
    }

    return history.filter((message) => {
      for (const speaker of speakers) {
        const index = this.indexOfMessage(allMessages, message)
        if (index < 0) return true
        if (
          this.isMessageVisibleToCharacter({
            message,
            messageIndex: index,
            allMessages,
            focusCharacterName: speaker.name,
            userName,
            castNames: this.castNames(participants, userName),
            participants,
            soloChat: false,
            joinedAtMessageCount,
          })
        ) {
          return true
        }
      }
      return false
    })
  }

  isMessageVisibleToCharacter(options: {
    message: ChatMessage
    messageIndex: number
    allMessages: ChatMessage[]
    focusCharacterName: string
    userName: string
    castNames: Set<string>
    participants?: Character[]
    soloChat?: boolean
    joinedAtMessageCount?: number
  }): boolean {
    const {
      message,
      messageIndex,
      allMessages,
      focusCharacterName,
      userName,
      castNames,
    } = options
    const participants = options.participants ?? []
    const soloChat = options.soloChat ?? false
    const joinedAtMessageCount = options.joinedAtMessageCount ?? 0

    const focus = this.normName(focusCharacterName)
    if (!focus) return true

    if (isDirector(message)) {
      return false
    }

    // A character who joined mid-chat witnesses every non-Director message from
    // their join point onward (they were in the scene from that moment).
    if (joinedAtMessageCount > 0 && messageIndex >= joinedAtMessageCount) {
      return true
    }

    if (isNarrator(message)) {
      const prior =
        messageIndex > 0
          ? this.inferPresentAt({
              messages: allMessages,
              upToIndex: messageIndex - 1,
              userName,
              castNames,
              participants,
            })
          : new Set<string>()
      const scenePresent = this.presentFromNarrator(
        message.text,
        castNames,
        this.normName(userName),
        prior,
      )
      return scenePresent.has(focus)
    }

    if (isUser(message)) {
      if (soloChat) return true
      const mentioned = this.mentionedCastFromText(message.text, castNames)
      if (mentioned.size > 0) {
        return mentioned.has(focus)
      }
      const present = this.inferPresentAt({
        messages: allMessages,
        upToIndex: messageIndex,
        userName,
        castNames,
        participants,
      })
      return present.has(focus)
    }

    const speaker = this.messageSpeakerName(message, focusCharacterName)
    if (speaker != null && this.normName(speaker) === focus) {
      return true
    }

    if (isGroupBeat(message) && message.beatLines) {
      for (const line of message.beatLines) {
        if (this.normName(line.speakerName) === focus) return true
      }
    }

    const present = this.inferPresentAt({
      messages: allMessages,
      upToIndex: messageIndex,
      userName,
      castNames,
      participants,
    })

    return present.has(focus)
  }

  /**
   * The replying character must always see the latest user message, even when
   * presence filtering would otherwise hide it (common in long group chats).
   */
  ensureLastUserMessageIncluded(options: {
    visibleHistory: ChatMessage[]
    allMessages: ChatMessage[]
    endExclusive: number
  }): ChatMessage[] {
    const { visibleHistory, allMessages, endExclusive } = options
    if (endExclusive <= 0) return visibleHistory

    let lastUser: ChatMessage | null = null
    for (let i = endExclusive - 1; i >= 0; i--) {
      const message = allMessages[i]
      if (message && isUser(message) && message.text.trim().length > 0) {
        lastUser = message
        break
      }
    }
    if (lastUser == null) return visibleHistory
    const lastUserId = lastUser.id
    if (visibleHistory.some((m) => m.id === lastUserId)) {
      return visibleHistory
    }

    const merged = [...visibleHistory, lastUser]
    merged.sort((a, b) => {
      const ai = this.indexOfMessage(allMessages, a)
      const bi = this.indexOfMessage(allMessages, b)
      return ai - bi
    })
    return merged
  }

  /**
   * Who is physically in the scene per the latest narrator beat (group chats).
   *
   * Empty when there is no narrator yet — `inferPresentAt` handles that case.
   */
  physicallyPresentFromLatestNarrator(options: {
    messages: ChatMessage[]
    participants: Character[]
    userName: string
    endExclusive?: number | null
  }): Set<string> {
    return this.sceneSnapshotFromLatestNarrator(options).present
  }

  /** Present + movement cast for the latest narrator beat (departures / arrivals). */
  sceneSnapshotFromLatestNarrator(options: {
    messages: ChatMessage[]
    participants: Character[]
    userName: string
    endExclusive?: number | null
  }): NarratorSceneSnapshot {
    const { messages, participants, userName } = options
    const castNames = this.castNames(participants, userName)
    const user = this.normName(userName)
    const end = clamp(options.endExclusive ?? messages.length, 0, messages.length)
    for (let i = end - 1; i >= 0; i--) {
      const message = messages[i]!
      if (!isNarrator(message) || message.text.trim().length === 0) continue
      const prior =
        i > 0
          ? this.inferPresentAt({
              messages,
              upToIndex: i - 1,
              userName,
              castNames,
              participants,
            })
          : new Set<string>()
      return this.resolveNarratorScene({
        narratorText: message.text,
        castNames,
        user,
        previousPresent: prior,
      })
    }
    return new NarratorSceneSnapshot({
      present: new Set(),
      departed: new Set(),
      arriving: new Set(),
    })
  }

  /** Who is in the scene at `upToIndex` (inclusive). */
  inferPresentAt(options: {
    messages: ChatMessage[]
    upToIndex: number
    userName: string
    castNames: Set<string>
    participants?: Character[]
  }): Set<string> {
    const { messages, upToIndex, userName, castNames } = options
    const participants = options.participants ?? []
    const user = this.normName(userName)
    const soloChat = participants.length <= 1
    const present = this.seedPresent({
      castNames,
      user,
      participants,
      soloChat,
      messages,
    })

    if (messages.length === 0) return present

    const end = clamp(upToIndex, 0, messages.length - 1)
    let sceneStart = 0
    for (let i = end; i >= 0; i--) {
      if (isNarrator(messages[i]!)) {
        sceneStart = i
        break
      }
    }

    const windowStart = clamp(end - this.sceneLookback + 1, 0, end)
    const start = sceneStart < windowStart ? sceneStart : windowStart

    for (let i = start; i <= end; i++) {
      const message = messages[i]!
      if (isNarrator(message)) {
        const prior = new Set(present)
        present.clear()
        for (const name of this.resolveNarratorScene({
          narratorText: message.text,
          castNames,
          user,
          previousPresent: prior,
        }).present) {
          present.add(name)
        }
        continue
      }

      const speaker = this.messageSpeakerName(message, '')
      if (speaker != null && speaker.trim().length > 0) {
        present.add(this.normName(speaker))
      }
      if (isUser(message)) {
        if (user) present.add(user)
        for (const name of this.mentionedCastFromText(message.text, castNames)) {
          present.add(name)
        }
      }
      if (isGroupBeat(message) && message.beatLines) {
        for (const line of message.beatLines) {
          const name = line.speakerName.trim()
          if (name) present.add(this.normName(name))
        }
      }
    }

    if (present.size === 0 && user) {
      present.add(user)
    }
    return present
  }

  /** Memory bullets filtered to what `characterName` could know. */
  filterMemoryForCharacter(options: {
    memory: string
    characterName: string
    userName: string
    castNames: Iterable<string>
    /**
     * Mid-chat join index (B5). When &gt; 0, only public Scene/Ledger lines
     * inject — private pre-join facts never leak solely because the character
     * joined later (legacy markdown path; Living Memory uses joiner onboarding).
     */
    joinedAtMessageCount?: number
  }): string {
    const body = options.memory.trim()
    if (!body) return ''

    const focus = this.normName(options.characterName)
    const cast = new Set(
      [...options.castNames]
        .map((n) => this.normName(n))
        .filter((n) => n.length > 0),
    )
    const midJoiner = (options.joinedAtMessageCount ?? 0) > 0

    const kept: string[] = []
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim()
      if (!line) continue
      if (this.isMemorySectionHeader(line)) {
        kept.push(line)
        continue
      }
      if (midJoiner) {
        // B5: joiners only receive public-label bullets (Location/Item/World/…).
        const label = this.memoryLabelBody(line.toLowerCase())
        if (this.isPublicMemoryLabel(label)) kept.push(line)
        continue
      }
      if (this.memoryLineVisibleTo(line, focus, cast)) {
        kept.push(line)
      }
    }
    return this.dropOrphanMemoryHeaders(kept.join('\n'))
  }

  /** Union memory filter for coordinated group beats. */
  filterMemoryForSpeakers(options: {
    memory: string
    speakers: Character[]
    userName: string
    castNames: Iterable<string>
    joinedAtMessageCount?: number
  }): string {
    const body = options.memory.trim()
    if (!body || options.speakers.length === 0) return ''

    const castNames = [...options.castNames]
    const kept = new Set<string>()
    for (const speaker of options.speakers) {
      const slice = this.filterMemoryForCharacter({
        memory: body,
        characterName: speaker.name,
        userName: options.userName,
        castNames,
        joinedAtMessageCount: options.joinedAtMessageCount ?? 0,
      })
      for (const line of slice.split('\n')) {
        const trimmed = line.trim()
        if (trimmed) kept.add(trimmed)
      }
    }
    return [...kept].join('\n')
  }

  formatFilteredMemoryForPrompt(options: {
    filteredMemory: string
    charName: string
  }): string {
    const body = options.filteredMemory.trim()
    if (!body) return ''
    const char = options.charName.trim() === '' ? 'Character' : options.charName.trim()
    return `Memory index (facts ${char} personally knows — reference only):
${body}

These are the ONLY story facts ${char} may treat as known. Do NOT mimic this summary's tone.
Do NOT use facts from scenes ${char} did not witness. If a fact is not listed, ${char} does not know it.
`.trim()
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private seedPresent(options: {
    castNames: Set<string>
    user: string
    participants: Character[]
    soloChat: boolean
    messages: ChatMessage[]
  }): Set<string> {
    const { user, participants, soloChat, messages } = options
    const present = new Set<string>()
    if (user) present.add(user)

    if (soloChat && participants.length === 1) {
      present.add(this.normName(participants[0]!.name))
      return present
    }

    for (const message of messages) {
      if (isAssistant(message)) {
        const speaker = message.speakerName?.trim()
        if (speaker) {
          present.add(this.normName(speaker))
        }
        break
      }
      if (isGroupBeat(message) && message.beatLines) {
        for (const line of message.beatLines) {
          const name = line.speakerName.trim()
          if (name) present.add(this.normName(name))
        }
        break
      }
    }
    return present
  }

  private memoryLineVisibleTo(
    line: string,
    focus: string,
    cast: Set<string>,
  ): boolean {
    const lower = line.toLowerCase()
    const label = this.memoryLabelBody(lower)

    const knownBy = this.parseNameListAfter(lower, /\(known by\s*([^)]+)\)/i)
    if (knownBy.size > 0) {
      return knownBy.has(focus)
    }

    const witnesses = this.parseNameListAfter(
      lower,
      /\(witnesses?\s*:\s*([^)]+)\)/i,
    )
    if (witnesses.size > 0) {
      return witnesses.has(focus)
    }

    const onlyMatch = /\(([^)]+)\s+only\)/i.exec(lower)
    if (onlyMatch) {
      const onlyNames = this.splitNames(onlyMatch[1] ?? '')
      if (onlyNames.size > 0) {
        return onlyNames.has(focus)
      }
    }

    if (this.isPublicMemoryLabel(label)) {
      return true
    }

    const privatePrefixes = [
      'secret:',
      'event:',
      'relationship:',
      'injury:',
      'promise:',
      'change:',
      'thread:',
      'goal:',
    ]
    for (const prefix of privatePrefixes) {
      if (label.startsWith(prefix)) {
        const mentioned = new Set(
          [...cast].filter((name) => this.textContainsCastName(lower, name)),
        )
        if (mentioned.size === 0) return false
        return mentioned.has(focus)
      }
    }

    const mentioned = new Set(
      [...cast].filter((name) => this.textContainsCastName(lower, name)),
    )
    if (mentioned.size === 0) return false
    return mentioned.has(focus)
  }

  private memoryLabelBody(lower: string): string {
    let body = lower.trim()
    while (
      body.startsWith('- ') ||
      body.startsWith('* ') ||
      body.startsWith('• ')
    ) {
      body = body.substring(2).trim()
    }
    if (body.startsWith('[pin]')) {
      body = body.substring(5).trim()
    } else if (body.startsWith('[pinned]')) {
      body = body.substring(8).trim()
    }
    return body
  }

  private isMemorySectionHeader(line: string): boolean {
    let body = line.trim()
    if (body.startsWith('#')) {
      body = body.replace(/^#+\s*/, '')
    }
    body = body.replaceAll('*', '').replaceAll('_', '').trim()
    if (body.endsWith(':')) body = body.substring(0, body.length - 1).trim()
    const lower = body.toLowerCase()
    return (
      lower === 'scene' ||
      lower === 'current scene' ||
      lower === 'ledger' ||
      lower === 'facts' ||
      lower === 'durable' ||
      lower === 'memory ledger'
    )
  }

  private dropOrphanMemoryHeaders(body: string): string {
    const lines = body
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => line.trim())
    const kept: string[] = []
    for (let i = 0; i < lines.length; i++) {
      if (this.isMemorySectionHeader(lines[i]!)) {
        const hasBody =
          i + 1 < lines.length && !this.isMemorySectionHeader(lines[i + 1]!)
        if (!hasBody) continue
      }
      kept.push(lines[i]!)
    }
    return kept.join('\n')
  }

  private presentFromNarrator(
    narratorText: string,
    castNames: Set<string>,
    user: string,
    previousPresent: Set<string> = new Set(),
  ): Set<string> {
    return this.resolveNarratorScene({
      narratorText,
      castNames,
      user,
      previousPresent,
    }).present
  }

  /** Present + movement deltas for one narrator passage (public for tests / UI). */
  resolveNarratorScene(options: {
    narratorText: string
    castNames: Set<string>
    user: string
    previousPresent?: Set<string>
  }): NarratorSceneSnapshot {
    const { narratorText, castNames, user } = options
    const previousPresent = options.previousPresent ?? new Set<string>()
    const lower = narratorText.toLowerCase()

    for (const name of castNames) {
      if (!name || name === user) continue
      const alonePattern = new RegExp(
        String.raw`(?:alone|privately|just)\s+(?:with\s+)?[^.;\n]*\b` +
          escapeRegExp(name) +
          String.raw`\b`,
        'i',
      )
      if (alonePattern.test(lower)) {
        return new NarratorSceneSnapshot({
          present: new Set([user, name]),
          departed: new Set(),
          arriving: new Set(),
        })
      }
    }

    const departed = new Set<string>()
    const arriving = new Set<string>()
    for (const name of castNames) {
      if (!name) continue
      if (this.narratorCastDeparts(lower, name)) departed.add(name)
      if (this.narratorCastArrives(lower, name)) arriving.add(name)
    }

    const hasDelta = departed.size > 0 || arriving.size > 0
    const present =
      hasDelta && previousPresent.size > 0
        ? new Set(previousPresent)
        : new Set<string>(user ? [user] : [])

    if (!hasDelta) {
      this.addMentionedCast(narratorText, castNames, present)
    }

    const anyDepartedEquivalent = (name: string) =>
      [...departed].some((d) => this.namesEquivalent(d, name))

    for (const name of departed) {
      removeWhere(present, (p) => this.namesEquivalent(p, name))
    }
    if (user && anyDepartedEquivalent(user)) {
      removeWhere(present, (p) => this.namesEquivalent(p, user))
    }
    removeWhere(arriving, (name) => anyDepartedEquivalent(name))
    for (const name of arriving) present.add(name)

    if (this.narratorMeansEveryone(lower)) {
      for (const n of castNames) {
        if (n) present.add(n)
      }
      for (const name of departed) {
        removeWhere(present, (p) => this.namesEquivalent(p, name))
      }
      if (user && anyDepartedEquivalent(user)) {
        removeWhere(present, (p) => this.namesEquivalent(p, user))
      }
    }

    for (const name of castNames) {
      if (!name || name === user) continue
      if (this.narratorExcludesCast(lower, name)) {
        present.delete(name)
      }
    }

    return new NarratorSceneSnapshot({ present, departed, arriving })
  }

  private static readonly departureVerbs = String.raw`(?:leaves?|left|departs?|departed|walks?\s+out|walked\s+out|walking\s+out|went\s+out|heads?\s+out|headed\s+out|is\s+gone|exits?|exited|exiting|drives?\s+away|drove\s+away)`

  private static readonly arrivalVerbs = String.raw`(?:walks?|walked|walking|enters?|entered|entering|arrives?|arrived|arriving|comes?|came|coming|steps?|stepped|stepping|strolls?|strolled|strolling|appears?|appeared|appearing|returns?|returned|returning)`

  private narratorCastDeparts(lower: string, name: string): boolean {
    for (const token of this.nameMatchTokens(name)) {
      const escaped = escapeRegExp(token)
      if (
        new RegExp(
          `\\b${escaped}\\b[^.\\n]{0,20}\\b${PresenceService.departureVerbs}\\b`,
          'i',
        ).test(lower)
      ) {
        return true
      }
    }
    return false
  }

  private narratorCastArrives(lower: string, name: string): boolean {
    for (const token of this.nameMatchTokens(name)) {
      const escaped = escapeRegExp(token)
      if (
        new RegExp(
          `\\b${escaped}\\b[^.\\n]{0,20}\\b${PresenceService.arrivalVerbs}\\b`,
          'i',
        ).test(lower)
      ) {
        return true
      }
    }
    return false
  }

  private namesEquivalent(a: string, b: string): boolean {
    if (a === b) return true
    const aFirst = a.split(/\s+/)[0]!
    const bFirst = b.split(/\s+/)[0]!
    return aFirst.length >= 3 && aFirst === bFirst
  }

  private narratorMeansEveryone(lower: string): boolean {
    const phrases = [
      'everyone',
      'everybody',
      'whole family',
      'whole cast',
      'entire family',
      'entire cast',
      'all of them',
      'the full cast',
      'whole group',
      'entire group',
      'the whole group',
    ]
    return phrases.some((p) => lower.includes(p))
  }

  private narratorExcludesCast(lower: string, name: string): boolean {
    const patterns = [
      `without ${name}`,
      `leaving ${name}`,
      `${name} waits`,
      `${name} wait`,
      `${name} stay`,
      `${name} stays`,
      `${name} remain`,
      `${name} remains`,
      `${name} left behind`,
      `${name} stayed behind`,
    ]
    return patterns.some((p) => lower.includes(p))
  }

  private isPublicMemoryLabel(lower: string): boolean {
    const publicPrefixes = [
      'location:',
      'present:',
      'time:',
      'world:',
      'item:',
      'faction:',
      'rule:',
      'lore:',
      'setting:',
    ]
    return publicPrefixes.some((prefix) => lower.startsWith(prefix))
  }

  private parseNameListAfter(lower: string, pattern: RegExp): Set<string> {
    const match = pattern.exec(lower)
    if (!match) return new Set()
    return this.splitNames(match[1] ?? '')
  }

  private splitNames(raw: string): Set<string> {
    return new Set(
      raw
        .split(/[,;/]|\band\b/i)
        .map((part) => this.normName(part))
        .filter((name) => name.length > 0),
    )
  }

  private textContainsCastName(lower: string, name: string): boolean {
    if (!name) return false
    if (new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(lower)) {
      return true
    }
    // First-name match for multi-word cast ("Ashley" → Ashley Diamond).
    const parts = name.trim().split(/\s+/)
    if (parts.length > 1) {
      const first = parts[0]!.toLowerCase()
      if (
        first.length >= 3 &&
        new RegExp(`\\b${escapeRegExp(first)}\\b`, 'i').test(lower)
      ) {
        return true
      }
    }
    return false
  }

  private mentionedCastFromText(
    text: string,
    castNames: Set<string>,
  ): Set<string> {
    const lower = text.toLowerCase()
    const mentioned = new Set<string>()
    for (const name of castNames) {
      if (!name) continue
      if (this.textContainsCastName(lower, name)) mentioned.add(name)
    }
    return mentioned
  }

  private addMentionedCast(
    text: string,
    castNames: Set<string>,
    present: Set<string>,
  ): void {
    for (const name of this.mentionedCastFromText(text, castNames)) {
      present.add(name)
    }
  }

  private *nameMatchTokens(normalizedName: string): Generator<string> {
    if (!normalizedName) return
    yield normalizedName
    const parts = normalizedName.split(/\s+/)
    if (parts.length > 1) {
      const first = parts[0]!
      if (first.length >= 3) yield first
    }
  }

  private messageSpeakerName(
    message: ChatMessage,
    fallbackChar: string,
  ): string | null {
    if (isUser(message)) return null
    const named = message.speakerName?.trim()
    if (named) return named
    if (isAssistant(message)) return fallbackChar.trim()
    return null
  }

  private castNames(participants: Character[], userName: string): Set<string> {
    const names = new Set<string>()
    for (const c of participants) {
      if (c.name.trim().length > 0) names.add(this.normName(c.name))
    }
    const user = this.normName(userName)
    if (user) names.add(user)
    return names
  }

  private indexOfMessage(allMessages: ChatMessage[], target: ChatMessage): number {
    for (let i = 0; i < allMessages.length; i++) {
      if (allMessages[i]!.id === target.id) return i
    }
    return -1
  }

  private normName(value: string): string {
    return value.trim().toLowerCase()
  }

  private splitStagingSentences(text: string): string[] {
    const sentences: string[] = []
    let buffer = ''
    for (const ch of text) {
      buffer += ch
      if (ch === '.' || ch === '!' || ch === '?' || ch === '\n') {
        const sentence = buffer.trim()
        if (sentence) sentences.push(sentence)
        buffer = ''
      }
    }
    const tail = buffer.trim()
    if (tail) sentences.push(tail)
    return sentences
  }

  private dropStagingSentenceForCharacter(options: {
    sentence: string
    focus: string
    cast: Set<string>
  }): boolean {
    const { sentence, focus, cast } = options
    const lower = sentence.toLowerCase()

    if (/\b(?:neither|nor)\s+does\s+/i.test(lower)) {
      for (const name of cast) {
        if (name === focus && this.textContainsCastName(lower, name)) {
          return true
        }
      }
    }

    if (this.textContainsCastName(lower, focus)) {
      const oblivious = [
        'has no idea',
        'had no idea',
        "doesn't know",
        'does not know',
        'did not know',
        "didn't know",
        'never knew',
        'is unaware',
        'was unaware',
        "doesn't realize",
        'does not realize',
        "hasn't noticed",
        'had not noticed',
        'slept through',
        'was sleeping',
        'was asleep',
      ]
      for (const phrase of oblivious) {
        if (!lower.includes(phrase)) continue
        const pattern = new RegExp(
          `\\b${escapeRegExp(this.firstToken(focus))}\\b[^.!?\\n]{0,40}${phrase}`,
          'i',
        )
        if (pattern.test(lower)) return true
        if (
          this.namesEquivalent(this.firstToken(focus), focus) &&
          new RegExp(
            `\\b${escapeRegExp(focus)}\\b[^.!?\\n]{0,40}${phrase}`,
            'i',
          ).test(lower)
        ) {
          return true
        }
      }
    }

    const obliviousThat =
      /\b(?:has|had) no idea that\b|\b(?:doesn't|does not|didn't|did not|never) know that\b|\b(?:is|was) unaware that\b/i
    if (!obliviousThat.test(lower)) return false

    const thatIndex = lower.indexOf(' that ')
    if (thatIndex < 0) return true
    const secretClause = lower.substring(thatIndex + ' that '.length)
    if (this.textContainsCastName(secretClause, focus)) {
      return false
    }
    return true
  }

  private firstToken(name: string): string {
    const parts = name.trim().split(/\s+/)
    return parts.length === 0 ? name : parts[0]!.toLowerCase()
  }
}

export const presenceService = new PresenceService()
