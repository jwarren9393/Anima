import { messageDisplayText, type ChatMessage } from '../models/chat'
import type { WorldWorkshop } from '../models/workshop'
import { estimateTokens } from '../utils/tokenEstimate'
import { buildWorkshopStreamContext } from './creationCenterAi'
import { getCachedModelContextLength } from './nanogptService'
import { settingsService } from './settingsService'

export type WorkshopContextEstimate = {
  model: string
  modelContextLength: number | null
  historyBudget: number
  systemTokens: number
  sentHistoryTokens: number
  sentHistoryCount: number
  draftTokens: number
  estimatedNextReplyTokens: number
  totalChatTokens: number
  totalMessageCount: number
  lines: string[]
}

export function sumMessagesTokens(messages: ChatMessage[]): number {
  let total = 0
  for (const m of messages) {
    total += estimateTokens(messageDisplayText(m))
  }
  return total
}

export async function estimateWorkshopContext(
  workshop: WorldWorkshop,
  draftText = '',
): Promise<WorkshopContextEstimate> {
  const ctx = await buildWorkshopStreamContext(workshop)
  const systemTokens = estimateTokens(ctx.system)
  let sentHistoryTokens = 0
  for (const h of ctx.history) {
    sentHistoryTokens += estimateTokens(h.content)
  }
  const draftTokens = draftText.trim() ? estimateTokens(draftText.trim()) : 0
  const estimatedNextReplyTokens =
    systemTokens + sentHistoryTokens + draftTokens
  const totalChatTokens = sumMessagesTokens(workshop.messages)
  const modelContextLength = getCachedModelContextLength(ctx.model)

  const lines = [
    `Estimated to send on next reply: ~${estimatedNextReplyTokens.toLocaleString()} tokens`,
    `Total tokens for entire chat: ~${totalChatTokens.toLocaleString()} tokens (${workshop.messages.length} messages)`,
    `System + summary + guidance: ~${systemTokens.toLocaleString()} tokens`,
    `History included next reply: ~${sentHistoryTokens.toLocaleString()} tokens (${ctx.history.length} of ${workshop.messages.length} messages · budget ${ctx.settings.historyTokenBudget.toLocaleString()})`,
  ]
  if (draftTokens > 0) {
    lines.push(`Current draft in composer: ~${draftTokens.toLocaleString()} tokens`)
  }
  lines.push(
    modelContextLength
      ? `Selected model (${ctx.model}): ${modelContextLength.toLocaleString()} token context`
      : `Selected model: ${ctx.model} (open API & connection to cache model context size)`,
  )

  return {
    model: ctx.model,
    modelContextLength,
    historyBudget: ctx.settings.historyTokenBudget,
    systemTokens,
    sentHistoryTokens,
    sentHistoryCount: ctx.history.length,
    draftTokens,
    estimatedNextReplyTokens,
    totalChatTokens,
    totalMessageCount: workshop.messages.length,
    lines,
  }
}

export async function buildCreationCenterSettingsContextLines(): Promise<{
  lines: string[]
  workshopTitle: string | null
}> {
  const settings = await settingsService.getCreationCenterAiSettings()
  const { model } = await settingsService.resolveCreationCenterRun(settings)
  const modelContextLength = getCachedModelContextLength(model)
  const lines = [
    `Selected model: ${model}`,
    modelContextLength
      ? `Model context window: ${modelContextLength.toLocaleString()} tokens`
      : 'Model context window: unknown (open API & connection to refresh)',
    `History context budget: ${settings.historyTokenBudget.toLocaleString()} tokens`,
    `Inject World Summary: ${settings.injectWorldSummary ? 'On' : 'Off'}`,
  ]
  return { lines, workshopTitle: null }
}
