/**
 * Assembles NanoGPT messages for one chat turn — port of chat_screen
 * `_buildApiMessages` core path (presence, lore, memory, narrator/director,
 * guides, catch-up, authors note / moods).
 *
 * Phase 3: Living Memory prompt injection per docs/memory-system.md §14.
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
import { isMemoryV2Empty, USER_ENTITY_ID } from '../models/memoryV2'
import { personaPromptText, type Persona } from '../models/persona'
import { AuthorsNoteComposer } from './authorsNoteComposer'
import { buildCatchUpBlock } from './catchUpBlock'
import { CharacterGuideService } from './characterGuideService'
import { ChatContextService } from './chatContextService'
import { DirectorService } from './directorService'
import { LorebookService } from './lorebookService'
import {
  buildJoinerOnboardingBlock,
  buildLivingMemoryPrompt,
  buildLoreMemoryHaystack,
  LIVING_MEMORY_PRECEDENCE,
  NOW_CHECKPOINT_HEADER,
  resolveTurnSpeakerId,
  type MemoryPromptSpeakerMode,
} from './memoryPromptService'
import { NarratorService } from './narratorService'
import { PersonaGuideService } from './personaGuideService'
import { PresenceService } from './presenceService'
import { PromptBuilder, type PromptMode } from './promptBuilder'
import type { PromptXrayDraft } from './promptXrayService'
import {
  resolveRpStyle,
  type RpStyleSettings,
} from './rpStyleService'
import {
  settingsService,
  type SamplingSettings,
} from './settingsService'
import { worldInfoService } from './worldInfoService'
import { stripLeadingSpeakerPrefix } from '../utils/speakerPrefix'
import { estimateTokens } from '../utils/tokenEstimate'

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
  /**
   * Group react: when set, history uses union visibility across these
   * speakers and Living Memory uses intersection (no private leaks).
   */
  groupBeatSpeakers?: Character[]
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
    /** Phase 6 — RAM-only draft; ChatScreen records against reply message id. */
    xrayDraft: PromptXrayDraft
  }> {
    const mode = options.mode ?? 'normal'
    const impersonating = mode === 'impersonate'
    const character = options.speakingAs
    const userName = options.persona.name.trim() || 'User'
    const personaText = personaPromptText(options.persona)
    const messages = options.session.messages
    const isGroup = (options.participants.length ?? 0) > 1
    const beatSpeakers = options.groupBeatSpeakers?.filter((c) => c.name.trim())
    const multiBeat = Boolean(beatSpeakers && beatSpeakers.length >= 2)

    const end =
      options.historyEndExclusive ??
      (options.excludeLastAssistant ? messages.length - 1 : messages.length)

    const joinIndex = joinMessageCountFor(options.session, character.id)
    const isMidChatJoiner = !impersonating && !multiBeat && joinIndex > 0

    const rawHistoryForScan = messages.slice(0, end)
    // Impersonate writes the player's line — do not strip history through a
    // cast member's presence filter (that made group Impersonate look empty
    // when participants[0] / the resolved speaker missed recent beats).
    let historyForScan: ChatMessage[]
    if (impersonating) {
      historyForScan = rawHistoryForScan
    } else if (multiBeat && beatSpeakers) {
      historyForScan = this.presence.filterHistoryForSpeakers({
        history: rawHistoryForScan,
        allMessages: messages,
        speakers: beatSpeakers,
        participants: options.participants,
        userName,
      })
    } else {
      historyForScan = this.presence.ensureLastUserMessageIncluded({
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
    }

    const memorySettings = await settingsService.getMemorySettings()
    const hasMemoryV2 =
      options.session.memoryV2 != null &&
      !isMemoryV2Empty(options.session.memoryV2)

    const loreSettings = await settingsService.getLoreSettings()
    const extraBooks = await worldInfoService.booksForChatIds(
      options.session.lorebookIds,
    )
    const loreExtraHay =
      hasMemoryV2 && memorySettings.lorebookScansMemory
        ? buildLoreMemoryHaystack(options.session.memoryV2!)
        : ''
    const lore = this.lorebookService.buildInjection({
      character,
      messages: historyForScan,
      extraBooks,
      scanDepthOverride: loreSettings.scanDepth,
      tokenBudgetOverride: loreSettings.tokenBudget,
      recursiveScanningOverride: loreSettings.recursiveScanning,
      extraScanHaystack: loreExtraHay || undefined,
      onTriggered: options.onLoreTriggered,
    })

    const others = options.participants.filter((c) => c.id !== character.id)
    const globalPrompts = await settingsService.getGlobalChatPromptSettings()
    const globalRpStyle = await settingsService.getRpStyleSettings()
    const rpStyle: RpStyleSettings = resolveRpStyle({
      global: globalRpStyle,
      chatBalance: options.session.rpStyleBalance,
      chatStrictAntiOoc: options.session.rpStyleStrictAntiOoc,
    })
    let system = this.promptBuilder.buildSystemPrompt({
      character,
      userName,
      userPersona: personaText,
      lore,
      others,
      mode,
      globalSystemPrompt: globalPrompts.systemPrompt,
    })
    // B8: lore stays in system prompt but Living Memory precedence is stated
    // when lore triggered or memoryV2 is active.
    if (
      hasMemoryV2 &&
      (lore.matchedCount > 0 || lore.beforeChar.trim() || lore.afterChar.trim())
    ) {
      system = `${system}\n\n${LIVING_MEMORY_PRECEDENCE}`
    }

    const authorsNoteText = this.effectiveAuthorsNote(options.session)
    const postHistory = this.promptBuilder.buildPostHistory({
      character,
      userName,
      authorsNote: authorsNoteText,
      globalPostHistory: globalPrompts.postHistoryInstructions,
      mode,
      rpStyle,
    })

    const msgs: ApiChatMessage[] = [{ role: 'system', content: system }]

    // --- Living Memory block (§14 step 2) or legacy markdown fallback ---
    let livingMemoryInjected = false
    let memoryXray: PromptXrayDraft['memory'] = null
    if (hasMemoryV2) {
      const speakerMode: MemoryPromptSpeakerMode = multiBeat && beatSpeakers
        ? {
            kind: 'group',
            speakerIds: beatSpeakers.map((c) => c.id),
            displayName: beatSpeakers.map((c) => c.name.trim()).join(', '),
          }
        : {
            kind: 'single',
            speakerId: resolveTurnSpeakerId({ impersonating, character }),
            displayName: impersonating ? userName : character.name,
          }

      const presentEntityIds = this.presentEntityIdsFromScene({
        messages,
        participants: options.participants,
        userName,
        endExclusive: end,
      })

      const living = buildLivingMemoryPrompt({
        memory: options.session.memoryV2!,
        speaker: speakerMode,
        settings: memorySettings,
        presentEntityIds,
        isMidChatJoiner,
      })
      memoryXray = {
        nowInjected: Boolean(options.session.memoryV2!.now),
        injectedCanonCount: living.injectedCanonIds.length,
        injectedEpisodeCount: living.injectedEpisodeIds.length,
        withheldFadedOrSuperseded: living.withheldFadedOrSuperseded,
        withheldKnownBy: living.withheldKnownBy,
        withheldEpisodeVisibility: living.withheldEpisodeVisibility,
        withheldBudget: living.withheldBudget,
        tokens: estimateTokens(living.block),
        intersectionSpeakerIds:
          speakerMode.kind === 'group' ? speakerMode.speakerIds : undefined,
      }
      if (living.block) {
        msgs.push({ role: 'system', content: living.block })
        livingMemoryInjected = true
      }
    } else {
      const memory = (options.session.memorySummary ?? '').trim()
      if (memory) {
        const filtered = impersonating
          ? memory
          : multiBeat && beatSpeakers
            ? this.presence.filterMemoryForSpeakers({
                memory,
                speakers: beatSpeakers,
                userName,
                castNames: options.participants.map((c) => c.name),
              })
            : this.presence.filterMemoryForCharacter({
                memory,
                characterName: character.name,
                userName,
                castNames: options.participants.map((c) => c.name),
                joinedAtMessageCount: joinIndex,
              })
        const block = this.presence.formatFilteredMemoryForPrompt({
          filteredMemory: filtered,
          charName: impersonating
            ? userName
            : multiBeat && beatSpeakers
              ? beatSpeakers.map((c) => c.name).join(', ')
              : character.name,
        })
        if (block) msgs.push({ role: 'system', content: block })
      }
    }

    // --- Catch-up / joiner onboarding (§14 step 3) ---
    if (isMidChatJoiner) {
      if (hasMemoryV2) {
        if (memorySettings.joinerOnboarding === 'none') {
          // Presence filter only — no onboarding pack.
        } else if (livingMemoryInjected) {
          // Avoid duplicating public Canon already in the Living Memory block.
          msgs.push({
            role: 'system',
            content:
              `You just entered the scene. Rely on Living Memory above and what you ` +
              `witness from here — you do NOT know private conversations or secrets ` +
              `from before you joined.`,
          })
        } else {
          const onboarding = buildJoinerOnboardingBlock({
            memory: options.session.memoryV2!,
            joinerOnboarding: memorySettings.joinerOnboarding,
            characterName: character.name,
          })
          if (onboarding) msgs.push({ role: 'system', content: onboarding })
        }
      } else {
        const catchUp = buildCatchUpBlock({
          messages,
          joinIndex,
          userName,
        })
        if (catchUp) msgs.push({ role: 'system', content: catchUp })
      }
    }

    const contextSettings = await settingsService.getContextSettings()
    const history = this.contextService.selectHistory({
      messages,
      endExclusive: end,
      memoryCoveredCount: options.session.memoryCoveredCount ?? 0,
      historyTokenBudget: contextSettings.historyTokenBudget,
      isGroup,
      coveredThroughMessageId: hasMemoryV2
        ? options.session.memoryV2!.coveredThroughMessageId
        : undefined,
    })

    let visibleHistory: ChatMessage[]
    if (impersonating) {
      visibleHistory = history
    } else if (multiBeat && beatSpeakers) {
      // B7: union visibility across beat speakers (not only speakers[0]).
      visibleHistory = this.presence.filterHistoryForSpeakers({
        history,
        allMessages: messages,
        speakers: beatSpeakers,
        participants: options.participants,
        userName,
      })
    } else {
      visibleHistory = this.presence.ensureLastUserMessageIncluded({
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
    }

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

    // --- Prompt X-Ray draft (§19.1) — RAM only; never persisted ---
    const sections: PromptXrayDraft['sections'] = []
    let totalTokens = 0
    for (const m of msgs) {
      const tokens = estimateTokens(m.content)
      totalTokens += tokens
      const name =
        m === msgs[0]
          ? 'system'
          : m.role === 'system' &&
              (m.content.includes(NOW_CHECKPOINT_HEADER) ||
                m.content.includes('Canon (facts'))
            ? 'living_memory'
            : m.role === 'system' && m.content.includes('SCENE LAW')
              ? 'scene_law'
              : m.role === 'system' && m.content === postHistory
                ? 'post_history'
                : m.role
      // Aggregate by coarse bucket for the breakdown UI.
      const existing = sections.find((s) => s.name === name)
      if (existing) existing.tokens += tokens
      else sections.push({ name, tokens })
    }

    const loreTokens =
      estimateTokens(lore.beforeChar) + estimateTokens(lore.afterChar)
    const sceneLawTokens = sceneLaw ? estimateTokens(sceneLaw) : 0
    const directorBlock = directorText && !impersonating ? directorText : ''
    const directorTokens = directorBlock
      ? estimateTokens(directorBlock)
      : 0
    const authorsNoteTokens = estimateTokens(authorsNoteText)

    const xrayDraft: PromptXrayDraft = {
      chatId: options.session.id,
      speakerId: impersonating
        ? USER_ENTITY_ID
        : multiBeat && beatSpeakers
          ? beatSpeakers.map((c) => c.id).join(',')
          : character.id,
      speakerName: impersonating
        ? userName
        : multiBeat && beatSpeakers
          ? beatSpeakers.map((c) => c.name.trim()).join(', ')
          : character.name,
      personaId: options.persona.id ?? null,
      personaName: userName,
      mode,
      isGroupBeat: multiBeat,
      lore: {
        triggered: lore.triggeredLabels,
        droppedByBudget: lore.droppedByBudgetLabels ?? [],
        tokens: loreTokens,
      },
      memory: memoryXray,
      lateLaw: {
        sceneLawPresent: Boolean(sceneLaw),
        directorPresent: Boolean(directorText && !impersonating),
        authorsNotePresent: Boolean(authorsNoteText.trim()),
        moodIds: [...(options.session.activeSceneMoodIds ?? [])],
        sceneLawTokens,
        directorTokens,
        authorsNoteTokens,
      },
      sections,
      totalTokens,
      historyTokenBudget: contextSettings.historyTokenBudget,
    }

    return { messages: msgs, sampling, xrayDraft }
  }

  /** Map scene snapshot display names → EntityIds via participants + user. */
  private presentEntityIdsFromScene(options: {
    messages: ChatMessage[]
    participants: Character[]
    userName: string
    endExclusive: number
  }): string[] {
    const snapshot = this.presence.sceneSnapshotFromLatestNarrator({
      messages: options.messages,
      participants: options.participants,
      userName: options.userName,
      endExclusive: options.endExclusive,
    })
    const ids: string[] = []
    const presentLower = new Set(
      [...snapshot.present].map((n) => n.trim().toLowerCase()),
    )
    if (
      presentLower.has(options.userName.trim().toLowerCase()) ||
      presentLower.has('user')
    ) {
      ids.push(USER_ENTITY_ID)
    }
    for (const c of options.participants) {
      if (presentLower.has(c.name.trim().toLowerCase())) ids.push(c.id)
    }
    return ids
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
