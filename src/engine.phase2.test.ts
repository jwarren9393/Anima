import { describe, expect, it } from 'vitest'
import { autoWrapDialogue } from './utils/composerMarkup'
import {
  stripLeadingCastPrefix,
  stripLeadingSpeakerPrefix,
} from './utils/speakerPrefix'
import { ChatStyleRules } from './services/chatStyleRules'
import {
  EXPLICIT_VOCABULARY_RULE,
  needsVocabularyRule,
} from './models/explicitSceneGuidance'
import {
  finalizeMemorySummary,
  ledgerBulletTarget,
  parseMemorySummary,
  encodeMemorySummary,
} from './models/memorySummary'
import { LorebookService } from './services/lorebookService'
import { PromptBuilder } from './services/promptBuilder'
import { emptyCharacter } from './models/character'
import type { ChatMessage } from './models/chat'
import { RoadwayService } from './services/roadwayService'
import { PersonaGuideService } from './services/personaGuideService'
import { CharacterGuideService } from './services/characterGuideService'
import { DirectorService } from './services/directorService'
import { ChatContextService } from './services/chatContextService'
import { buildCatchUpBlock } from './services/catchUpBlock'
import { NarratorService } from './services/narratorService'

function msgs(texts: string[]): ChatMessage[] {
  return texts.map((text, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    text,
  }))
}

describe('autoWrapDialogue', () => {
  it('wraps plain speech between actions', () => {
    expect(
      autoWrapDialogue('*steps closer* what do you want *crosses arms*'),
    ).toBe('*steps closer* "what do you want" *crosses arms*')
  })
  it('wraps plain-only messages', () => {
    expect(autoWrapDialogue('hey there')).toBe('"hey there"')
  })
  it('leaves action-only unchanged', () => {
    expect(autoWrapDialogue('*internal thought only*')).toBe(
      '*internal thought only*',
    )
  })
})

describe('speaker prefix', () => {
  it('strips Name: and markdown forms', () => {
    expect(
      stripLeadingSpeakerPrefix(
        'Morwenna Blackwood: Nineteen. The perfect age.',
        'Morwenna Blackwood',
      ),
    ).toBe('Nineteen. The perfect age.')
    expect(
      stripLeadingSpeakerPrefix('**Elara Vance:** Softly…', 'Elara Vance'),
    ).toBe('Softly…')
    expect(
      stripLeadingSpeakerPrefix('Morwenna Blackwood:', 'Morwenna Blackwood'),
    ).toBe('')
  })
  it('strips any cast member', () => {
    expect(
      stripLeadingCastPrefix('Ashley: *steps forward*', ['Mira', 'Ashley']),
    ).toBe('*steps forward*')
  })
})

describe('ChatStyleRules', () => {
  const rules = new ChatStyleRules()
  it('names the speaker in first-person rule', () => {
    const block = rules.formatFirstPersonPerspectiveRule({
      speakerName: 'Mira',
    })
    expect(block).toContain('Write ONLY as Mira')
    expect(block).toContain('I/my/me')
  })
  it('falls back when blank', () => {
    expect(
      rules.formatFirstPersonPerspectiveRule({ speakerName: '  ' }),
    ).toContain('the speaker')
  })
})

describe('ExplicitSceneGuidance', () => {
  it('detects intimacy mood ids', () => {
    expect(needsVocabularyRule(['explicit'])).toBe(true)
    expect(needsVocabularyRule(['no_porn_script'])).toBe(true)
    expect(needsVocabularyRule(['romantic', 'tense'])).toBe(false)
  })
  it('vocabulary rule bans tropes', () => {
    expect(EXPLICIT_VOCABULARY_RULE).toContain('his member')
    expect(EXPLICIT_VOCABULARY_RULE).toContain('PORN-SCRIPT DIALOGUE LAW')
  })
})

describe('MemorySummaryDocument', () => {
  it('parses unlabeled Location/Present into Scene', () => {
    const doc = parseMemorySummary(`
- Location: The tower
- Present: Jay, Edric
- Thread: Find the hidden key
- Promise: Edric will wait at dawn
`)
    expect(doc.scene.map((f) => f.text.toLowerCase()).join(' ')).toMatch(
      /location/,
    )
    expect(doc.ledger.map((f) => f.text.toLowerCase()).join(' ')).toMatch(
      /thread/,
    )
  })

  it('restores pins the model dropped', () => {
    const out = finalizeMemorySummary({
      existing: `## Scene
- Location: Inn

## Ledger
- [pin] Thread: Go back for Mira
- Event (witnesses: Jay): They paid the innkeep
`,
      generated: `## Scene
- Location: Road north

## Ledger
- Event (witnesses: Jay): They paid the innkeep
- Item: A spare lantern
`,
    })
    expect(out).toContain('[pin] Thread: Go back for Mira')
    expect(out).toContain('spare lantern')
    expect(out).toContain('Road north')
    expect(out).not.toContain('Location: Inn')
  })

  it('re-applies pin marker when model dropped it', () => {
    const out = finalizeMemorySummary({
      existing: `## Ledger\n- [pin] Promise: Edric will wait\n`,
      generated: `## Ledger\n- Promise: Edric will wait\n`,
    })
    expect(out).toContain('[pin] Promise: Edric will wait')
  })

  it('keeps existing on empty model output', () => {
    const out = finalizeMemorySummary({
      existing: `## Ledger\n- Thread: Open plot\n`,
      generated: '   ',
    })
    expect(out).toContain('Open plot')
  })

  it('grows ledger target with covered messages', () => {
    expect(ledgerBulletTarget(0)).toBe(35)
    expect(ledgerBulletTarget(80)).toBe(45)
    expect(ledgerBulletTarget(500)).toBe(90)
  })

  it('round-trips sections and pins', () => {
    const encoded = encodeMemorySummary(
      parseMemorySummary(`## Scene
- Location: Harbor
- Present: Jay, Mira

## Ledger
- [pin] Promise: Mira keeps the letter
- Thread: Return to the vault
`),
    )
    const again = parseMemorySummary(encoded)
    expect(again.scene).toHaveLength(2)
    expect(again.ledger).toHaveLength(2)
    expect(again.ledger[0]?.pinned).toBe(true)
  })
})

describe('LorebookService + PromptBuilder', () => {
  const lore = new LorebookService()
  const prompts = new PromptBuilder()

  it('fires keyword entry before character defs', () => {
    const character = emptyCharacter({
      id: 'c1',
      name: 'Aiko',
      description: 'A barista.',
      characterBook: {
        scan_depth: 4,
        token_budget: 500,
        entries: [
          {
            keys: ['sword', 'blade'],
            content: 'The blade is named Dawncutter.',
            insertion_order: 100,
            position: 'before_char',
          },
        ],
      },
    })
    const injection = lore.buildInjection({
      character,
      messages: msgs(['I draw my sword carefully.']),
    })
    expect(injection.matchedCount).toBe(1)
    expect(injection.beforeChar).toContain('Dawncutter')
    const system = prompts.buildSystemPrompt({
      character,
      userName: 'Alex',
      lore: injection,
    })
    expect(system).toContain('World info:')
    expect(system.indexOf('Dawncutter')).toBeLessThan(
      system.indexOf('Description:'),
    )
  })

  it('always-on entry fires without keywords', () => {
    const injection = lore.buildInjection({
      character: emptyCharacter({
        id: 'c1',
        name: 'Aiko',
        characterBook: {
          entries: [
            {
              constant: true,
              content: 'Magic is illegal in the city.',
              keys: [],
            },
          ],
        },
      }),
      messages: msgs(['Hello there.']),
    })
    expect(injection.matchedCount).toBe(1)
    expect(injection.beforeChar).toContain('Magic is illegal')
  })

  it('selective entry needs both key lists', () => {
    const character = emptyCharacter({
      id: 'c1',
      name: 'Aiko',
      characterBook: {
        entries: [
          {
            keys: ['dragon'],
            secondary_keys: ['hoard'],
            selective: true,
            content: 'The dragon hoard is cursed.',
          },
        ],
      },
    })
    expect(
      lore.buildInjection({
        character,
        messages: msgs(['I saw a dragon in the sky.']),
      }).matchedCount,
    ).toBe(0)
    expect(
      lore.buildInjection({
        character,
        messages: msgs(['I found the dragon hoard.']),
      }).matchedCount,
    ).toBe(1)
  })

  it('impersonate mode uses player seed and skips card post-history', () => {
    const character = emptyCharacter({
      id: 'c1',
      name: 'Mira',
      systemPrompt: 'You are Mira.',
      postHistoryInstructions: 'Always end with a wink as Mira.',
    })
    const system = prompts.buildSystemPrompt({
      character,
      userName: 'Jay',
      mode: 'impersonate',
    })
    expect(system).toContain("writing ONLY as Jay")
    expect(system).toContain('Player perspective')
    const post = prompts.buildPostHistory({
      character,
      userName: 'Jay',
      mode: 'impersonate',
    })
    expect(post).not.toContain('Always end with a wink')
    expect(post).toContain('Write ONLY as Jay')
  })
})

describe('RoadwayService', () => {
  const service = new RoadwayService()
  it('steers paths when direction is set', () => {
    const system = service.buildMessages({
      userName: 'Jay',
      characterName: 'Mira',
      recentMessages: [],
      direction: 'ways to leave politely',
    })[0]!.content
    expect(system).toContain('The player asked for paths like this:')
    expect(system).toContain('ways to leave politely')
  })
  it('parses numbered options and normalizes name leaks', () => {
    const options = service.parseOptions(
      `1. *Jay looks closer*\n2) Ask about the ruins.`,
      { userName: 'Jay' },
    )
    expect(options[0]).toContain('*I ')
    expect(options[1]).toContain('ruins')
  })
  it('combine needs two selections', () => {
    expect(
      service.buildCombineMessages({
        userName: 'Alex',
        characterName: 'Mira',
        recentMessages: [],
        selectedOptions: ['Only one'],
      }),
    ).toEqual([])
  })
})

describe('Guides + Director', () => {
  it('formats persona and character guides', () => {
    const persona = new PersonaGuideService().formatPlayerDirection({
      instruction: 'Hug her.',
      userName: 'Jay',
      characterName: 'Mira',
    })
    expect(persona).toContain('PLAYER GUIDE')
    expect(persona).toContain('Hug her.')
    const guide = new CharacterGuideService().formatGuideInstruction({
      instruction: 'Blush.',
      characterName: 'Mira',
      userName: 'Jay',
    })
    expect(guide).toContain('CHARACTER GUIDE')
    expect(guide).toContain('Blush.')
  })

  it('formats director instruction', () => {
    const text = new DirectorService().formatActiveInstruction({
      text: 'Kiss her.',
      charName: 'Mira',
      userName: 'Jay',
    })
    expect(text).toContain('PLAYER DIRECTOR INSTRUCTION')
    expect(text).toContain('Kiss her.')
  })
})

describe('ChatContextService', () => {
  const ctx = new ChatContextService()
  it('selects recent history within budget', () => {
    const messages = msgs([
      'one',
      'two',
      'three long message '.repeat(40),
    ])
    const picked = ctx.selectHistory({
      messages,
      endExclusive: messages.length,
      memoryCoveredCount: 0,
      historyTokenBudget: 80,
    })
    expect(picked.length).toBeGreaterThan(0)
    expect(picked.at(-1)?.text).toContain('three long message')
  })

  it('auto-summarize threshold', () => {
    expect(
      ctx.shouldAutoSummarize({
        messageCount: 25,
        memoryCoveredCount: 0,
        context: {
          autoSummarize: true,
          summarizeEveryMessages: 20,
          summarizeKeepRecent: 10,
        },
      }),
    ).toBe(true)
  })

  it('wraps memory for prompt', () => {
    const wrapped = ChatContextService.formatMemoryForPrompt(
      '## Scene\n- Location: Inn',
    )
    expect(wrapped).toContain('Memory index')
    expect(wrapped).toContain('Location: Inn')
  })
})

describe('catch-up + narrator', () => {
  it('builds mid-chat catch-up block', () => {
    const messages: ChatMessage[] = [
      { id: 'n1', role: 'narrator', text: 'Rain on the roof.' },
      { id: 'u1', role: 'user', text: 'Come in.' },
      { id: 'a1', role: 'assistant', text: 'Okay.', speakerName: 'Mira' },
      { id: 'u2', role: 'user', text: 'Ashley joins.' },
    ]
    const block = buildCatchUpBlock({
      messages,
      joinIndex: 3,
      userName: 'Jay',
    })
    expect(block).toContain('You just entered the scene')
    expect(block).toContain('[Setting: Rain on the roof.]')
    expect(block).toContain('Jay: Come in.')
  })

  it('formats narrator scene law', () => {
    const law = new NarratorService().formatActiveSceneLaw({
      text: 'The hall is empty except for Mira.',
      userName: 'Jay',
      charName: 'Mira',
    })
    expect(law).toContain('PLAYER NARRATOR — SCENE LAW')
    expect(law).toContain('The hall is empty')
  })
})
