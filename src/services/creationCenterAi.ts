/**
 * Creation Center brainstorm helpers — resolve CC AI profile + trim history.
 */

import {
  isAssistant,
  isUser,
  messageDisplayText,
  type ChatMessage,
} from '../models/chat'
import {
  CREATION_CENTER_REPLY_PRESETS,
} from '../models/animaPresets'
import {
  workshopCollaboratorSystemPrompt,
  type WorldWorkshop,
} from '../models/workshop'
import { estimateTokens } from '../utils/tokenEstimate'
import { nanoGptService } from './nanogptService'
import {
  settingsService,
  type CreationCenterAiSettings,
  type SamplingSettings,
} from './settingsService'

export function replyLengthGuidanceFor(
  replyLength: CreationCenterAiSettings['replyLength'],
): string {
  return (
    CREATION_CENTER_REPLY_PRESETS.find((p) => p.id === replyLength)
      ?.promptGuidance ?? ''
  )
}

/** Keep newest messages within the CC history token budget. */
export function trimWorkshopHistoryMessages(
  messages: ChatMessage[],
  historyTokenBudget: number,
): Array<{ role: string; content: string }> {
  const rows = messages
    .filter((m) => isUser(m) || isAssistant(m))
    .map((m) => ({
      role: isUser(m) ? 'user' : 'assistant',
      content: messageDisplayText(m),
    }))
    .filter((m) => m.content.trim())

  const budget = Math.max(512, historyTokenBudget)
  const kept: Array<{ role: string; content: string }> = []
  let used = 0
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    const tokens = estimateTokens(row.content)
    if (kept.length > 0 && used + tokens > budget) break
    kept.push(row)
    used += tokens
  }
  return kept.reverse()
}

export async function buildWorkshopStreamContext(
  workshop: WorldWorkshop,
  options?: {
    /** When streaming onto an empty assistant stub, omit the last empty assistant. */
    dropTrailingEmptyAssistant?: boolean
  },
): Promise<{
  model: string
  sampling: SamplingSettings
  system: string
  history: Array<{ role: string; content: string }>
  settings: CreationCenterAiSettings
}> {
  const settings = await settingsService.getCreationCenterAiSettings()
  const { model, sampling } =
    await settingsService.resolveCreationCenterRun(settings)
  const system = workshopCollaboratorSystemPrompt(workshop, {
    injectWorldSummary: settings.injectWorldSummary,
    replyLengthGuidance: replyLengthGuidanceFor(settings.replyLength),
  })

  let messages = workshop.messages
  if (options?.dropTrailingEmptyAssistant) {
    const last = messages[messages.length - 1]
    if (last && isAssistant(last) && !messageDisplayText(last).trim()) {
      messages = messages.slice(0, -1)
    }
  }

  const history = trimWorkshopHistoryMessages(
    messages,
    settings.historyTokenBudget,
  )
  return { model, sampling, system, history, settings }
}

const WORLD_SUMMARY_SYSTEM = `You are Anima's Creation Center summarizer.
Write a concise World Summary for this workshop brainstorm — the folded context
the collaborator will re-read each turn.

Rules:
- 1–3 short paragraphs OR tight bullets.
- Capture setting, tone, major factions/places, systems/rules, character foundations, and locked decisions.
- Focus on worldbuilding architecture; do not invent story arcs or plots the user never asked for.
- Output ONLY the summary text — no titles, fences, or preamble.`

/** On-demand AI world summary using the Creation Center model. */
export async function generateWorkshopWorldSummary(options: {
  workshop: WorldWorkshop
  complete?: (args: {
    model: string
    messages: Array<{ role: string; content: string }>
    sampling: SamplingSettings
  }) => Promise<string>
}): Promise<string> {
  const { model, sampling } = await settingsService.resolveCreationCenterRun()
  const recent = options.workshop.messages.slice(-48)
  const transcript = recent
    .filter((m) => isUser(m) || isAssistant(m))
    .map((m) => {
      const who = isUser(m) ? 'User' : 'Collaborator'
      return `${who}: ${messageDisplayText(m)}`
    })
    .filter((line) => line.trim().length > `${'User'}: `.length)
    .join('\n\n')

  const current = options.workshop.worldSummary?.trim() || '(empty)'
  const userPayload = [
    'Workshop title:',
    options.workshop.title,
    '',
    'Current World Summary:',
    current,
    '',
    'Recent brainstorm transcript (oldest → newest):',
    transcript || '(no messages yet — invent a short placeholder from the title only)',
    '',
    'Write an updated World Summary now.',
  ].join('\n')

  const complete =
    options.complete ??
    ((args) =>
      nanoGptService.complete({
        model: args.model,
        messages: args.messages,
        sampling: args.sampling,
      }))

  const raw = await complete({
    model,
    sampling: {
      ...sampling,
      maxTokens: Math.min(sampling.maxTokens ?? 700, 800),
      temperature: Math.min(sampling.temperature, 0.7),
    },
    messages: [
      { role: 'system', content: WORLD_SUMMARY_SYSTEM },
      { role: 'user', content: userPayload },
    ],
  })
  return raw.trim()
}
