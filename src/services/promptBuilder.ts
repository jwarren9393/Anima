import type { Character } from '../models/character'
import type { LorebookInjection } from './lorebookService'
import { PresenceService } from './presenceService'
import {
  buildRpStylePostHistoryBlock,
  mergePostHistoryParts,
  type RpStyleSettings,
} from './rpStyleService'

export type PromptMode = 'normal' | 'continueScene' | 'impersonate'

export const DEFAULT_SYSTEM_SEED =
  "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}. " +
  'Stay in FIRST PERSON as {{char}}: *actions* use I/my/me; speech in "quotes". ' +
  'Do not speak for {{user}}.'

/** Port of `lib/services/prompt_builder.dart`. */
export class PromptBuilder {
  private readonly presence = new PresenceService()

  applyMacros(
    input: string,
    options: { charName: string; userName: string },
  ): string {
    let text = input
    const pairs: Array<[RegExp, string]> = [
      [/\{\{user\}\}/gi, options.userName],
      [/\{\{char\}\}/gi, options.charName],
      [/<USER>/gi, options.userName],
      [/<BOT>/gi, options.charName],
      [/\{\{User\}\}/g, options.userName],
      [/\{\{Char\}\}/g, options.charName],
    ]
    for (const [pattern, value] of pairs) {
      text = text.replace(pattern, value)
    }
    return text
  }

  buildSystemPrompt(options: {
    character: Character
    userName: string
    userPersona?: string
    lore?: LorebookInjection
    others?: Character[]
    mode?: PromptMode
    globalSystemPrompt?: string
    /** When true, frame static card/persona/lore sections as Baseline / Origin Reference. */
    hasLivingMemory?: boolean
  }): string {
    const mode = options.mode ?? 'normal'
    const lore = options.lore ?? {
      beforeChar: '',
      afterChar: '',
      matchedCount: 0,
      triggeredLabels: [],
      droppedByBudgetLabels: [],
    }
    const others = options.others ?? []
    const charName = options.character.name.trim() || 'Character'
    const safeUser = options.userName.trim() || 'User'
    const impersonating = mode === 'impersonate'

    let seed: string
    switch (mode) {
      case 'impersonate':
        seed =
          "Write {{user}}'s next message in a fictional chat between {{char}} and {{user}}. " +
          'You are writing ONLY as {{user}} (the player) — never as {{char}}. ' +
          'FIRST PERSON only: *actions* and thoughts use I/my/me ' +
          '(e.g. *I look at her*); speech in "double quotes". ' +
          "Do not write {{char}}'s lines, narration, or reactions."
        break
      case 'continueScene':
        seed =
          'Continue the scene as {{char}}. Write {{char}}\'s next reply only. ' +
          'FIRST PERSON as {{char}}: *actions* use I/my/me, speech in "quotes". ' +
          'Do not speak for {{user}}.'
        break
      default: {
        const card = options.character.systemPrompt?.trim() ?? ''
        seed = !card
          ? DEFAULT_SYSTEM_SEED
          : card.replace(/\{\{original\}\}/gi, DEFAULT_SYSTEM_SEED)
      }
    }

    const chunks: string[] = [seed]

    if (others.length) {
      const names = others
        .map((c) => c.name.trim())
        .filter(Boolean)
        .join(', ')
      if (impersonating) {
        chunks.push(
          `This is a group chat. Other people present: ${names}. ` +
            `Right now you are only writing as ${safeUser} (the player). ` +
            'Card summaries below are identity reference for people in the scene — ' +
            'not your voice. ' +
            `Do not start your reply with "${safeUser}:" or your name — ` +
            'the app already labels who is speaking.',
        )
      } else {
        chunks.push(
          `This is a group chat. Other people present: ${names}. ` +
            `Right now you are only writing as ${charName}. ` +
            'Card summaries below are identity reference only — not what you know ' +
            'they did in scenes you missed. ' +
            `Do not start your reply with "${charName}:" or your name — ` +
            'the app already labels who is speaking.',
        )
      }
      for (const other of others) {
        const summary = this.shortCard(other)
        if (summary) chunks.push(`About ${other.name.trim()}:\n${summary}`)
      }
    }

    if (options.hasLivingMemory) {
      chunks.push(
        '[Baseline / Origin Reference — Character cards, Personas, Scenario, and Static World Info below describe starting traits and world defaults. Wherever Current Evolving Canon (Living Memory) or live scene events show the story has moved past them, Current Evolving Canon supersedes these baseline details.]',
      )
    }

    if (lore.beforeChar.trim()) {
      chunks.push(`World info:\n${lore.beforeChar.trim()}`)
    }

    const description = options.character.description?.trim() ?? ''
    if (description) {
      chunks.push(
        impersonating
          ? `About ${charName} (other person in the scene — not your voice):\n${description}`
          : `Description:\n${description}`,
      )
    }
    const personality = options.character.personality?.trim() ?? ''
    if (personality) {
      chunks.push(
        impersonating
          ? `${charName}'s personality (reference only):\n${personality}`
          : `Personality:\n${personality}`,
      )
    }
    const scenario = options.character.scenario?.trim() ?? ''
    if (scenario) chunks.push(`Scenario:\n${scenario}`)
    const mesExample = options.character.mesExample?.trim() ?? ''
    if (mesExample && !impersonating) {
      chunks.push(`Example dialogue:\n${mesExample}`)
    }

    if (lore.afterChar.trim()) {
      chunks.push(`World info:\n${lore.afterChar.trim()}`)
    }

    const userPersona = options.userPersona?.trim() ?? ''
    if (userPersona) {
      chunks.push(
        impersonating
          ? `You are ${safeUser}. Write in this persona's voice:\n${userPersona}`
          : `The user is ${safeUser}.\nPersona:\n${userPersona}`,
      )
    } else {
      chunks.push(
        impersonating
          ? `You are writing as ${safeUser}.`
          : `The user is called ${safeUser}.`,
      )
    }

    const global = options.globalSystemPrompt?.trim() ?? ''
    if (global) {
      chunks.push(
        this.applyMacros(global, { charName, userName: safeUser }),
      )
    }

    chunks.push(
      impersonating
        ? this.presence.formatPlayerPerspectiveBoundary({
            charName,
            userName: safeUser,
          })
        : this.presence.formatKnowledgeBoundary({
            charName,
            userName: safeUser,
          }),
    )

    return this.applyMacros(chunks.join('\n\n'), {
      charName,
      userName: safeUser,
    })
  }

  buildPostHistory(options: {
    character: Character
    userName: string
    authorsNote?: string
    globalPostHistory?: string
    mode?: PromptMode
    /** Phase 6 — resolved global + chat RP style. */
    rpStyle?: RpStyleSettings
  }): string {
    const mode = options.mode ?? 'normal'
    const charName = options.character.name.trim() || 'Character'
    const safeUser = options.userName.trim() || 'User'
    const speakerName = mode === 'impersonate' ? safeUser : charName
    const parts: string[] = []

    const global = options.globalPostHistory?.trim() ?? ''
    if (global) {
      parts.push(this.applyMacros(global, { charName, userName: safeUser }))
    }

    const cardNote = options.character.postHistoryInstructions?.trim() ?? ''
    if (cardNote && mode !== 'impersonate') {
      parts.push(this.applyMacros(cardNote, { charName, userName: safeUser }))
    }

    const note = options.authorsNote?.trim() ?? ''
    if (note) {
      parts.push(
        this.applyMacros(`Author's note:\n${note}`, {
          charName,
          userName: safeUser,
        }),
      )
    }

    // §19.2 — one consolidated style block (deduped vs global/authors copies).
    const style =
      options.rpStyle ??
      ({ balance: 'balanced', strictAntiOoc: true } as RpStyleSettings)
    parts.push(
      buildRpStylePostHistoryBlock({
        style,
        speakerName,
        charName,
        userName: safeUser,
      }),
    )

    return mergePostHistoryParts(parts)
  }

  expandGreeting(options: {
    greeting: string
    character: Character
    userName: string
  }): string {
    return this.applyMacros(options.greeting, {
      charName: options.character.name.trim() || 'Character',
      userName: options.userName.trim() || 'User',
    })
  }

  characterSummary(character: Character): string {
    return this.shortCard(character)
  }

  private shortCard(character: Character): string {
    const bits = [
      character.description?.trim(),
      character.personality?.trim(),
    ].filter(Boolean) as string[]
    if (!bits.length) return ''
    const joined = bits.join(' ')
    if (joined.length <= 280) return joined
    return `${joined.slice(0, 280)}…`
  }
}

export const promptBuilder = new PromptBuilder()
