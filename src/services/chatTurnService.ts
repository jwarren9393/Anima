/**
 * Assembles NanoGPT messages for one chat turn — port of chat_screen
 * `_buildApiMessages` core path (presence, lore, memory, narrator/director,
 * guides, catch-up, authors note / moods).
 */

import type { Character } from '../models/character'
import {
  isAssistant,
  isDirector,
  isGroupBeat,
  isNarrator,
  isUser,
  joinMessageCountFor,
  messageDisplayText,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'
import { personaPromptText, type Persona } from '../models/persona'
import { AuthorsNoteComposer } from './authorsNoteComposer'
import { buildCatchUpBlock } from './catchUpBlock'
import { CharacterGuideService } from './characterGuideService'
import { ChatContextService } from './chatContextService'
import { DirectorService } from './directorService'
import { LorebookService } from './lorebookService'
import { NarratorService } from './narratorService'
import { PersonaGuideService } from './personaGuideService'
import { PresenceService } from './presenceService'
import { PromptBuilder, type PromptMode } from './promptBuilder'
import {
  settingsService,
  type SamplingSettings,
} from './settingsService'
import { worldInfoService } from './worldInfoService'
import { stripLeadingSpeakerPrefix } from '../utils/speakerPrefix'

export type ApiChatMessage = { role: string; content: string }

export type BuildTurnOptions = {
  session: ChatSession
  participants: Character[]
  speakingAs: Character
  persona: Persona
  mode?: PromptMode
  excludeLastAssistant?: boolean
  historyEndExclusive?: number
  playerGuideNote?: string
  characterGuideNote?: string
  allowGreetingNudge?: boolean
  onLoreTriggered?: (labels: string[]) => void
}

export class ChatTurnService {
  private readonly promptBuilder = new PromptBuilder()
  private readonly presence = new PresenceService()
  private readonly lorebookService = new LorebookService()
  private readonly contextService = new ChatContextService()
  private readonly narrator = new NarratorService()
  private readonly director = new DirectorService()
  private readonly personaGuide = new PersonaGuideService()
  private readonly characterGuide = new CharacterGuideService()

  effectiveAuthorsNote(session: ChatSession): string {
    return AuthorsNoteComposer.effectiveNote({
      manualAuthorsNote: session.authorsNote ?? '',
      activeSceneMoodIds: session.activeSceneMoodIds ?? [],
    })
  }

  async buildApiMessages(options: BuildTurnOptions): Promise<{
    messages: ApiChatMessage[]
    sampling: SamplingSettings
  }> {
    const mode = options.mode ?? 'normal'
    const impersonating = mode === 'impersonate'
    const character = options.speakingAs
    const userName = options.persona.name.trim() || 'User'
    const personaText = personaPromptText(options.persona)
    const messages = options.session.messages
    const isGroup = (options.participants.length ?? 0) > 1

    const end =
      options.historyEndExclusive ??
      (options.excludeLastAssistant ? messages.length - 1 : messages.length)

    const joinIndex = joinMessageCountFor(options.session, character.id)

    const rawHistoryForScan = messages.slice(0, end)
    // Impersonate writes the player's line — do not strip history through a
    // cast member's presence filter (that made group Impersonate look empty
    // when participants[0] / the resolved speaker missed recent beats).
    const historyForScan = impersonating
      ? rawHistoryForScan
      : this.presence.ensureLastUserMessageIncluded({
          visibleHistory: this.presence.filterHistoryForCharacter({
            history: rawHistoryForScan,
            allMessages: messages,
            focusCharacter: character,
            participants: options.participants,
            userName,
            joinedAtMessageCount: joinIndex,
          }),
          allMessages: messages,
          endExclusive: end,
        })

    const loreSettings = await settingsService.getLoreSettings()
    const extraBooks = await worldInfoService.booksForChatIds(
      options.session.lorebookIds,
    )
    const lore = this.lorebookService.buildInjection({
      character,
      messages: historyForScan,
      extraBooks,
      scanDepthOverride: loreSettings.scanDepth,
      tokenBudgetOverride: loreSettings.tokenBudget,
      recursiveScanningOverride: loreSettings.recursiveScanning,
      onTriggered: options.onLoreTriggered,
    })

    const others = options.participants.filter((c) => c.id !== character.id)
    const globalPrompts = await settingsService.getGlobalChatPromptSettings()
    const system = this.promptBuilder.buildSystemPrompt({
      character,
      userName,
      userPersona: personaText,
      lore,
      others,
      mode,
      globalSystemPrompt: globalPrompts.systemPrompt,
    })
    const postHistory = this.promptBuilder.buildPostHistory({
      character,
      userName,
      authorsNote: this.effectiveAuthorsNote(options.session),
      globalPostHistory: globalPrompts.postHistoryInstructions,
      mode,
    })

    const msgs: ApiChatMessage[] = [{ role: 'system', content: system }]

    const memory = (options.session.memorySummary ?? '').trim()
    if (memory) {
      const filtered = impersonating
        ? memory
        : this.presence.filterMemoryForCharacter({
            memory,
            characterName: character.name,
            userName,
            castNames: options.participants.map((c) => c.name),
            joinedAtMessageCount: joinIndex,
          })
      const block = this.presence.formatFilteredMemoryForPrompt({
        filteredMemory: filtered,
        charName: impersonating ? userName : character.name,
      })
      if (block) msgs.push({ role: 'system', content: block })
    }

    if (!impersonating && joinIndex > 0) {
      const catchUp = buildCatchUpBlock({
        messages,
        joinIndex,
        userName,
      })
      if (catchUp) msgs.push({ role: 'system', content: catchUp })
    }

    const contextSettings = await settingsService.getContextSettings()
    const history = this.contextService.selectHistory({
      messages,
      endExclusive: end,
      memoryCoveredCount: options.session.memoryCoveredCount ?? 0,
      historyTokenBudget: contextSettings.historyTokenBudget,
      isGroup,
    })

    const visibleHistory = impersonating
      ? history
      : this.presence.ensureLastUserMessageIncluded({
          visibleHistory: this.presence.filterHistoryForCharacter({
            history,
            allMessages: messages,
            focusCharacter: character,
            participants: options.participants,
            userName,
            joinedAtMessageCount: joinIndex,
          }),
          allMessages: messages,
          endExclusive: end,
        })

    const pendingDirectorId = options.session.pendingDirectorMessageId
    const activeNarratorId = this.narrator.latestNarratorId(messages, {
      endExclusive: end,
    })

    const castNames = [
      userName,
      ...options.participants.map((c) => c.name),
    ]

    for (const message of visibleHistory) {
      if (isNarrator(message)) {
        // Older narrator cards omitted — active law injected later.
        if (message.id === activeNarratorId) continue
        continue
      }
      const directorHistory = this.director.historyBlockFor({
        message,
        pendingDirectorId,
      })
      if (directorHistory) {
        msgs.push(directorHistory as ApiChatMessage)
        continue
      }
      if (isDirector(message)) continue
      if (isGroupBeat(message) && message.beatLines) {
        const block = message.beatLines
          .map((l) => `${l.speakerName}: ${l.text}`)
          .join('\n')
        if (block) msgs.push({ role: 'system', content: block })
        continue
      }
      if (
        !isUser(message) &&
        message.speakerName?.trim() &&
        isGroup
      ) {
        const body = this.historyBodyForMessage(
          message,
          character,
          impersonating,
        )
        msgs.push({
          role: 'assistant',
          content: `${message.speakerName}: ${body}`,
        })
      } else {
        const body = this.historyBodyForMessage(
          message,
          character,
          impersonating,
        )
        if (isUser(message)) {
          msgs.push({ role: 'user', content: body })
        } else if (isAssistant(message)) {
          msgs.push({ role: 'assistant', content: body })
        } else {
          msgs.push({ role: 'system', content: body })
        }
      }
    }

    if (options.allowGreetingNudge && msgs.length <= 1) {
      msgs.push({
        role: 'user',
        content:
          '(Write an alternate opening greeting in character. Stay in first person as the character.)',
      })
    }
    if (mode === 'continueScene') {
      msgs.push({
        role: 'user',
        content:
          `(Continue. Write only the next reply as ${character.name} in ` +
          'first person — *I* actions, "dialogue".)',
      })
    }
    if (impersonating) {
      msgs.push({
        role: 'user',
        content:
          `(Write ONLY ${userName}'s next message as ${userName} — first person ` +
          `*I* actions and "dialogue". Do not write ${character.name}'s lines.)`,
      })
    }

    if (postHistory.trim()) {
      msgs.push({ role: 'system', content: postHistory })
    }

    const sceneSnapshot = this.presence.sceneSnapshotFromLatestNarrator({
      messages,
      participants: options.participants,
      userName,
      endExclusive: end,
    })
    // During Impersonate address scene law to the player, not {{char}}.
    const sceneLawFocus = impersonating ? userName : character.name
    const sceneLaw = this.narrator.activeSceneLawBlock({
      messages,
      activeNarratorId,
      userName,
      charName: character.name,
      isGroup,
      speakingAsName: sceneLawFocus,
      physicallyPresent: sceneSnapshot.present,
      departedPresent: sceneSnapshot.departed,
      narratorBeatFor: sceneSnapshot.arriving,
      endExclusive: end,
      castNames,
    })
    if (sceneLaw) msgs.push({ role: 'system', content: sceneLaw })

    const directorText = this.director.pendingText(options.session)
    if (directorText && !impersonating) {
      msgs.push({
        role: 'system',
        content: this.director.formatActiveInstruction({
          text: this.presence.sanitizeStagingTextForCharacter({
            text: directorText,
            focusCharacterName: character.name,
            castNames,
          }),
          charName: character.name,
          userName,
          isGroup,
        }),
      })
    }

    if (options.characterGuideNote?.trim() && !impersonating) {
      msgs.push({
        role: 'system',
        content: this.characterGuide.formatGuideInstruction({
          instruction: options.characterGuideNote,
          characterName: character.name,
          userName,
        }),
      })
    }

    // Final Impersonate lock after every other late block (build 75 parity).
    if (impersonating) {
      const playerGuide = options.playerGuideNote?.trim() ?? ''
      if (playerGuide) {
        msgs.push({
          role: 'system',
          content: this.personaGuide.formatPlayerDirection({
            instruction: playerGuide,
            userName,
            characterName: character.name,
          }),
        })
      }
      msgs.push({
        role: 'user',
        content:
          `(Final reminder: output ONLY ${userName}'s next message in first ` +
          `person — *I* actions, "dialogue". Never write as ${character.name}.)`,
      })
    }

    const sampling = await settingsService.getSampling()
    return { messages: msgs, sampling }
  }

  private historyBodyForMessage(
    message: ChatMessage,
    observer: Character,
    impersonating = false,
  ): string {
    const text = messageDisplayText(message)
    if (isUser(message) || impersonating) {
      const speaker = message.speakerName?.trim() || ''
      return speaker
        ? stripLeadingSpeakerPrefix(text, speaker)
        : text
    }
    const speaker = message.speakerName?.trim() || ''
    const filtered = this.presence.observableMessageTextForCharacter({
      text,
      messageSpeakerName: speaker,
      observerCharacterName: observer.name,
    })
    return stripLeadingSpeakerPrefix(filtered, speaker)
  }
}

export const chatTurnService = new ChatTurnService()
