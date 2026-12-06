export type NanoGptModelCapabilities = {
  vision: boolean
  reasoning: boolean
  toolCalling: boolean
  parallelToolCalls: boolean
  structuredOutput: boolean
  pdfUpload: boolean
  videoInput: boolean
  audioInput: boolean
}

export const emptyCapabilities = (): NanoGptModelCapabilities => ({
  vision: false,
  reasoning: false,
  toolCalling: false,
  parallelToolCalls: false,
  structuredOutput: false,
  pdfUpload: false,
  videoInput: false,
  audioInput: false,
})

export function parseCapabilities(
  map: Record<string, unknown> | null | undefined,
): NanoGptModelCapabilities {
  if (!map) return emptyCapabilities()
  return {
    vision: map.vision === true,
    reasoning: map.reasoning === true,
    toolCalling: map.tool_calling === true,
    parallelToolCalls: map.parallel_tool_calls === true,
    structuredOutput: map.structured_output === true,
    pdfUpload: map.pdf_upload === true,
    videoInput: map.video_input === true,
    audioInput: map.audio_input === true,
  }
}

export function capabilityLabels(caps: NanoGptModelCapabilities): string[] {
  const labels: string[] = []
  if (caps.vision) labels.push('Vision')
  if (caps.videoInput) labels.push('Video')
  if (caps.audioInput) labels.push('Audio')
  if (caps.reasoning) labels.push('Reasoning')
  if (caps.toolCalling) labels.push('Tools')
  if (caps.structuredOutput) labels.push('JSON')
  if (caps.pdfUpload) labels.push('PDF')
  return labels
}

export type NanoGptModelRuntimeStats = {
  tps?: number
  ttftMs?: number
  uptimePercent?: number
}

export type NanoGptModelInfo = {
  id: string
  ownedBy: string
  name: string
  contextLength?: number
  maxOutputTokens?: number
  category?: string
  description: string
  subscriptionIncluded: boolean
  capabilities: NanoGptModelCapabilities
  openWeights: boolean
  pricingPromptPerMillion?: number
  pricingCompletionPerMillion?: number
  costEstimateUsd?: number
  created?: number
  parameterSizeLabel?: string
}

export type NanoGptImageModelInfo = {
  id: string
  name: string
  ownedBy: string
  description: string
  subscriptionIncluded: boolean
  resolutions: string[]
  nsfw: boolean
  pricePerImageUsd?: number
}

/** Prefer a square size when the model lists one (Flutter parity). */
export function preferredSquareResolution(
  model: Pick<NanoGptImageModelInfo, 'resolutions'>,
): string | undefined {
  const resolutions = model.resolutions ?? []
  for (const value of resolutions) {
    const lower = value.toLowerCase()
    if (lower === '1024x1024' || lower === '1024*1024') return '1024x1024'
    if (lower === 'square' || lower === 'square_hd') return value
  }
  for (const value of resolutions) {
    const parts = value.toLowerCase().split(/[x*]/)
    if (parts.length === 2 && parts[0] === parts[1]) return value
  }
  return resolutions[0]
}

export function imageModelDisplayName(model: NanoGptImageModelInfo): string {
  const name = model.name.trim()
  return name || model.id
}

export type NanoGptUsageWindow = {
  used: number
  remaining: number
  limit: number
  resetAt?: string
}

export type NanoGptCreditUsage = {
  usdBalance?: number
  nanoBalance?: number
  balanceUnavailable: boolean
  subscriptionActive: boolean
  subscriptionState: string
  subscriptionUnavailable: boolean
  weeklyTokens?: NanoGptUsageWindow
  dailyTokens?: NanoGptUsageWindow
  dailyImages?: NanoGptUsageWindow
  monthlyUsage?: NanoGptUsageWindow
  currentPeriodEnd?: string
  /** One-line status for compact banners. */
  rawSummary: string
}

export type ChatMessageMap = {
  role: string
  content: string
}

export class NanoGptException extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NanoGptException'
  }
}

export class NanoGptCancelledException extends Error {
  constructor(message = 'Generation stopped.') {
    super(message)
    this.name = 'NanoGptCancelledException'
  }
}

export const AUTO_PROVIDER_LABEL = 'Auto'
export const UNCENSORED_NAME_HEURISTIC =
  /abliterat|uncensor|derestrict|de-restrict|unfiltered|unrestricted/i

export function isAutoModelId(id: string): boolean {
  const lower = id.trim().toLowerCase()
  return lower === 'auto-model' || lower.startsWith('auto-model-')
}

export function isUncensoredFriendly(model: NanoGptModelInfo): boolean {
  const cat = model.category?.trim().toLowerCase() ?? ''
  if (cat.includes('uncensor')) return true
  return UNCENSORED_NAME_HEURISTIC.test(
    `${model.id} ${model.name} ${model.description}`,
  )
}

export function formatTokenCount(tokens: number): string {
  const n = tokens < 0 ? 0 : tokens
  if (n < 1000) return `${n}`
  if (n < 10000) {
    const k = n / 1000
    const text = k === Math.round(k) ? `${Math.round(k)}` : k.toFixed(1)
    return `${text}K`
  }
  if (n < 1_000_000) return `${Math.round(n / 1000)}K`
  const m = n / 1_000_000
  const text = m === Math.round(m) ? `${Math.round(m)}` : m.toFixed(1)
  return `${text}M`
}

export function contextLabel(model: NanoGptModelInfo): string | null {
  const n = model.contextLength
  if (n == null || n <= 0) return null
  return `${formatTokenCount(n)} ctx`
}

export const CATEGORY_ALL = '__all__'
export const CATEGORY_UNCENSORED = '__uncensored_friendly__'

export function categoryFilterIds(models: NanoGptModelInfo[]): string[] {
  const categories = new Set<string>()
  for (const model of models) {
    const cat = model.category?.trim()
    if (cat) categories.add(cat)
  }
  const sorted = [...categories].sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  )
  return [CATEGORY_ALL, CATEGORY_UNCENSORED, ...sorted]
}

export function labelForCategoryFilter(filterId: string): string {
  if (filterId === CATEGORY_ALL) return 'All categories'
  if (filterId === CATEGORY_UNCENSORED) {
    return 'Uncensored & derestricted (broad)'
  }
  return filterId
}

export function applyCategoryFilter(
  models: NanoGptModelInfo[],
  filterId: string,
): NanoGptModelInfo[] {
  if (filterId === CATEGORY_ALL) return models
  if (filterId === CATEGORY_UNCENSORED) {
    return models.filter(isUncensoredFriendly)
  }
  return models.filter((m) => m.category?.trim() === filterId)
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value)
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value.trim(), 10)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return undefined
}

function positiveDouble(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim())
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return undefined
}

const PARAMETER_SIZE_PATTERN = /(\d+(?:\.\d+)?)\s*([BMK])\b/gi

export function inferParameterSizeLabel(
  id: string,
  name: string,
  description = '',
): string | undefined {
  const sizes: { amount: number; unit: string; label: string }[] = []
  const scan = (text: string) => {
    for (const match of text.matchAll(PARAMETER_SIZE_PATTERN)) {
      const amount = Number.parseFloat(match[1] ?? '')
      if (!Number.isFinite(amount) || amount <= 0) continue
      const unit = (match[2] ?? 'B').toUpperCase()
      sizes.push({ amount, unit, label: `${amount}${unit}` })
    }
  }
  scan(name)
  scan(id)
  scan(description)
  if (sizes.length === 0) return undefined
  sizes.sort((a, b) => {
    const unitRank = (u: string) => (u === 'B' ? 3 : u === 'M' ? 2 : 1)
    const diff = unitRank(b.unit) - unitRank(a.unit)
    if (diff !== 0) return diff
    return b.amount - a.amount
  })
  return sizes[0]?.label
}

export function parseModelInfo(
  map: Record<string, unknown>,
): NanoGptModelInfo | null {
  const id = String(map.id ?? '').trim()
  if (!id) return null
  const rawOwner = String(map.owned_by ?? 'other').trim()
  const name = String(map.name ?? '').trim()
  const description = String(map.description ?? '').trim()
  const ownedBy = isAutoModelId(id)
    ? AUTO_PROVIDER_LABEL
    : rawOwner || 'other'
  const displayName = name || id
  const sub = map.subscription
  const subscriptionIncluded =
    typeof sub === 'object' &&
    sub != null &&
    (sub as { included?: unknown }).included === true

  const pricing =
    typeof map.pricing === 'object' && map.pricing != null
      ? (map.pricing as Record<string, unknown>)
      : null

  return {
    id,
    ownedBy,
    name: displayName,
    contextLength: positiveInt(
      map.context_length ??
        map.contextLength ??
        map.max_context ??
        map.maxContext ??
        map.context_window ??
        map.contextWindow,
    ),
    maxOutputTokens: positiveInt(
      map.max_output_tokens ??
        map.maxOutputTokens ??
        map.max_tokens ??
        map.maxTokens,
    ),
    category: (() => {
      const raw = String(map.category ?? '').trim()
      return raw || undefined
    })(),
    description,
    subscriptionIncluded,
    capabilities: parseCapabilities(
      typeof map.capabilities === 'object' && map.capabilities != null
        ? (map.capabilities as Record<string, unknown>)
        : null,
    ),
    openWeights: map.open_weights === true,
    pricingPromptPerMillion: pricing
      ? positiveDouble(pricing.prompt)
      : undefined,
    pricingCompletionPerMillion: pricing
      ? positiveDouble(pricing.completion)
      : undefined,
    costEstimateUsd: positiveDouble(map.cost_estimate),
    created: positiveInt(map.created),
    parameterSizeLabel: inferParameterSizeLabel(id, displayName, description),
  }
}

export function parseRuntimeStats(
  map: Record<string, unknown>,
): NanoGptModelRuntimeStats {
  const tps = positiveDouble(map.autoTps)
  const ttftMs = positiveDouble(map.autoTtftMs)
  let uptimePercent: number | undefined
  const providers = map.providers
  if (Array.isArray(providers) && providers.length > 0) {
    let available = 0
    for (const item of providers) {
      if (
        typeof item === 'object' &&
        item != null &&
        (item as { available?: unknown }).available === true
      ) {
        available++
      }
    }
    uptimePercent = Math.round((available / providers.length) * 100)
  }
  return { tps, ttftMs, uptimePercent }
}

export function formatUsd(value: number): string {
  if (value >= 0.01) return `$${value.toFixed(2)}`
  return `$${value.toFixed(4)}`
}

export function maxOutputLabel(model: NanoGptModelInfo): string | null {
  const n = model.maxOutputTokens
  if (n == null || n <= 0) return null
  return `${formatTokenCount(n)} out`
}

export function tpsLabel(stats: NanoGptModelRuntimeStats): string | null {
  if (stats.tps == null || !Number.isFinite(stats.tps)) return null
  return `${Math.round(stats.tps)} TPS`
}

export function ttftLabel(stats: NanoGptModelRuntimeStats): string | null {
  if (stats.ttftMs == null || !Number.isFinite(stats.ttftMs)) return null
  const ms = stats.ttftMs
  if (ms < 1000) return `${Math.round(ms)}ms TTFT`
  return `${(ms / 1000).toFixed(1)}s TTFT`
}

export function uptimeLabel(stats: NanoGptModelRuntimeStats): string | null {
  if (stats.uptimePercent == null) return null
  return `${Math.round(stats.uptimePercent)}% up`
}

/** Chip line for summary cards / browse rows (Flutter `statChipLine`). */
export function modelStatChipLine(
  model: NanoGptModelInfo,
  runtime?: NanoGptModelRuntimeStats,
): string[] {
  const parts: string[] = []
  const ctx = contextLabel(model)
  if (ctx) parts.push(ctx)
  const out = maxOutputLabel(model)
  if (out) parts.push(out)
  if (model.parameterSizeLabel) parts.push(model.parameterSizeLabel)
  if (runtime) {
    const tps = tpsLabel(runtime)
    if (tps) parts.push(tps)
    const ttft = ttftLabel(runtime)
    if (ttft) parts.push(ttft)
    const up = uptimeLabel(runtime)
    if (up) parts.push(up)
  }
  if (model.subscriptionIncluded) parts.push('Included')
  if (model.category?.trim()) parts.push(model.category.trim())
  return parts
}

export function modelPricingLine(model: NanoGptModelInfo): string | null {
  if (model.subscriptionIncluded) return 'Included in subscription'
  const prompt = model.pricingPromptPerMillion
  const completion = model.pricingCompletionPerMillion
  if (prompt != null && completion != null) {
    return `Input ${formatUsd(prompt)} · Output ${formatUsd(completion)} per 1M tokens`
  }
  if (model.costEstimateUsd != null) {
    return `Est. ${formatUsd(model.costEstimateUsd)} / message`
  }
  return null
}
