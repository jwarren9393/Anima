import { apiKeyService, type ApiKeyService } from './apiKeyService'
import {
  settingsService,
  type SamplingSettings,
  type SettingsService,
  DEFAULT_SAMPLING,
} from './settingsService'
import {
  AUTO_PROVIDER_LABEL,
  NanoGptCancelledException,
  NanoGptException,
  parseModelInfo,
  parseRuntimeStats,
  type ChatMessageMap,
  type NanoGptCreditUsage,
  type NanoGptImageModelInfo,
  type NanoGptModelInfo,
  type NanoGptModelRuntimeStats,
  type NanoGptUsageWindow,
} from '../types/nanogpt'

export {
  NanoGptCancelledException,
  NanoGptException,
  type ChatMessageMap,
} from '../types/nanogpt'

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function shortBody(body: string, max = 280): string {
  const t = body.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max)}…`
}

function parseSseContentPiece(data: string): string | null {
  try {
    const decoded = JSON.parse(data) as {
      choices?: Array<{ delta?: { content?: unknown }; text?: unknown }>
    }
    const choices = decoded.choices
    if (!Array.isArray(choices) || choices.length === 0) return null
    const first = choices[0]
    if (!first || typeof first !== 'object') return null
    const delta = first.delta
    if (delta && typeof delta === 'object' && 'content' in delta) {
      const content = delta.content
      return typeof content === 'string' ? content : null
    }
    if (typeof first.text === 'string') return first.text
    return null
  } catch {
    return null
  }
}

const MODEL_CTX_CACHE_KEY = 'anima:model_context_lengths'
let memoryModelCtxCache: Record<string, number> | null = null

function readModelCtxCache(): Record<string, number> {
  if (memoryModelCtxCache) return memoryModelCtxCache
  if (typeof localStorage === 'undefined') {
    memoryModelCtxCache = {}
    return memoryModelCtxCache
  }
  try {
    const raw = localStorage.getItem(MODEL_CTX_CACHE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    if (parsed && typeof parsed === 'object') {
      memoryModelCtxCache = parsed as Record<string, number>
      return memoryModelCtxCache
    }
  } catch {
    // Ignore storage errors
  }
  memoryModelCtxCache = {}
  return memoryModelCtxCache
}

function writeModelCtxCache(models: NanoGptModelInfo[]): void {
  const next: Record<string, number> = { ...readModelCtxCache() }
  for (const m of models) {
    if (m.contextLength && m.contextLength > 0) {
      next[m.id] = m.contextLength
    }
  }
  memoryModelCtxCache = next
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(MODEL_CTX_CACHE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedModelContextLength(modelId: string): number | null {
  const id = modelId.trim()
  if (!id) return null
  const val = readModelCtxCache()[id]
  return typeof val === 'number' && val > 0 ? val : null
}

export class NanoGptService {
  private abortController: AbortController | null = null
  private cancelRequested = false
  private runtimeCache = new Map<string, NanoGptModelRuntimeStats>()
  private readonly keys: ApiKeyService
  private readonly settings: SettingsService

  constructor(
    keys: ApiKeyService = apiKeyService,
    settings: SettingsService = settingsService,
  ) {
    this.keys = keys
    this.settings = settings
  }

  cancelActiveStream(): void {
    this.cancelRequested = true
    this.abortController?.abort()
    this.abortController = null
  }

  private async requireApiKey(): Promise<string> {
    const apiKey = await this.keys.getApiKey()
    if (!apiKey) {
      throw new NanoGptException(
        'No NanoGPT API key saved yet. Open Settings and paste your key first.',
      )
    }
    return apiKey
  }

  private async resolveBaseUrl(baseUrl?: string): Promise<string> {
    if (baseUrl?.trim()) return trimSlash(baseUrl)
    return trimSlash(await this.settings.getChatBaseUrl())
  }

  private mapHttpError(status: number, body: string): NanoGptException {
    if (status === 401) {
      return new NanoGptException(
        'NanoGPT rejected the API key. Open Settings and check that it is correct.',
      )
    }
    if (status === 402) {
      return new NanoGptException(
        'NanoGPT says payment is needed. Check your NanoGPT account balance or plan.',
      )
    }
    if (status === 429) {
      return new NanoGptException(
        'Too many requests right now. Wait a moment and try again.',
      )
    }
    return new NanoGptException(
      `NanoGPT returned an error (${status}). If this keeps happening, try a different model name in Settings.\n\n${shortBody(body)}`,
    )
  }

  /** Async generator — yields text chunks; Stop keeps whatever was already received. */
  async *streamCompletion(options: {
    model: string
    messages: ChatMessageMap[]
    baseUrl?: string
    sampling?: SamplingSettings
  }): AsyncGenerator<string, void, unknown> {
    const { model, messages, baseUrl, sampling = DEFAULT_SAMPLING } = options
    if (messages.length === 0) {
      throw new NanoGptException('Nothing to send to NanoGPT yet.')
    }
    const apiKey = await this.requireApiKey()
    const root = await this.resolveBaseUrl(baseUrl)
    const uri = `${root}/chat/completions`

    this.cancelActiveStream()
    this.cancelRequested = false
    const controller = new AbortController()
    this.abortController = controller

    let response: Response
    try {
      response = await fetch(uri, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          ...this.settings.samplingToApiBody(sampling),
        }),
        signal: controller.signal,
      })
    } catch (error) {
      this.abortController = null
      if (this.cancelRequested || (error as Error).name === 'AbortError') {
        throw new NanoGptCancelledException()
      }
      throw new NanoGptException(
        'Could not reach NanoGPT. Check your internet connection and try again.',
      )
    }

    if (this.cancelRequested) {
      this.abortController = null
      throw new NanoGptCancelledException()
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => '')
      this.abortController = null
      throw this.mapHttpError(response.status, errBody)
    }

    if (!response.body) {
      this.abortController = null
      throw new NanoGptException('NanoGPT returned an empty reply. Try again.')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let produced = false

    try {
      while (true) {
        if (this.cancelRequested) throw new NanoGptCancelledException()
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        while (true) {
          const sep = buffer.indexOf('\n')
          if (sep < 0) break
          let line = buffer.slice(0, sep)
          buffer = buffer.slice(sep + 1)
          if (line.endsWith('\r')) line = line.slice(0, -1)
          if (!line || !line.startsWith('data:')) continue
          const data = line.slice(5).trimStart()
          if (data === '[DONE]') return
          const piece = parseSseContentPiece(data)
          if (piece) {
            produced = true
            yield piece
          }
        }
      }

      const trailing = buffer.trim()
      if (trailing.startsWith('data:')) {
        const data = trailing.slice(5).trimStart()
        if (data !== '[DONE]') {
          const piece = parseSseContentPiece(data)
          if (piece) {
            produced = true
            yield piece
          }
        }
      }
    } catch (error) {
      if (
        this.cancelRequested ||
        error instanceof NanoGptCancelledException ||
        (error as Error).name === 'AbortError'
      ) {
        throw new NanoGptCancelledException()
      }
      throw error
    } finally {
      try {
        reader.releaseLock()
      } catch {
        /* ignore */
      }
      if (this.abortController === controller) this.abortController = null
    }

    if (this.cancelRequested) throw new NanoGptCancelledException()
    if (!produced) {
      throw new NanoGptException('NanoGPT returned an empty reply. Try again.')
    }
  }

  /** Collect a full stream into one string (Stop still keeps partial via callback). */
  async streamToString(
    options: {
      model: string
      messages: ChatMessageMap[]
      baseUrl?: string
      sampling?: SamplingSettings
    },
    onChunk?: (fullText: string) => void,
  ): Promise<string> {
    let full = ''
    try {
      for await (const piece of this.streamCompletion(options)) {
        full += piece
        onChunk?.(full)
      }
      return full
    } catch (error) {
      if (error instanceof NanoGptCancelledException) {
        return full
      }
      throw error
    }
  }

  async complete(options: {
    model: string
    messages: ChatMessageMap[]
    baseUrl?: string
    sampling?: SamplingSettings
    timeoutMs?: number
  }): Promise<string> {
    const {
      model,
      messages,
      baseUrl,
      sampling = DEFAULT_SAMPLING,
      timeoutMs = 120_000,
    } = options
    if (messages.length === 0) {
      throw new NanoGptException('Nothing to send to NanoGPT yet.')
    }
    const apiKey = await this.requireApiKey()
    const root = await this.resolveBaseUrl(baseUrl)
    const uri = `${root}/chat/completions`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    let response: Response
    try {
      response = await fetch(uri, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          ...this.settings.samplingToApiBody(sampling),
        }),
        signal: controller.signal,
      })
    } catch (error) {
      clearTimeout(timer)
      if ((error as Error).name === 'AbortError') {
        throw new NanoGptException(
          'NanoGPT took too long to reply. Try again in a moment.',
        )
      }
      throw new NanoGptException(
        'Could not reach NanoGPT. Check your internet connection and try again.',
      )
    } finally {
      clearTimeout(timer)
    }

    const bodyText = await response.text()
    if (!response.ok) throw this.mapHttpError(response.status, bodyText)

    try {
      const decoded = JSON.parse(bodyText) as {
        choices?: Array<{ message?: { content?: unknown }; text?: unknown }>
      }
      const choices = decoded.choices
      if (!Array.isArray(choices) || choices.length === 0) {
        throw new NanoGptException('NanoGPT returned an empty reply. Try again.')
      }
      const first = choices[0]
      const message = first?.message
      if (message && typeof message === 'object') {
        const content = message.content
        if (typeof content === 'string' && content.length > 0) return content
        if (Array.isArray(content)) {
          const parts = content
            .map((p) =>
              typeof p === 'string'
                ? p
                : typeof p === 'object' && p && 'text' in p
                  ? String((p as { text: unknown }).text ?? '')
                  : '',
            )
            .join('')
          if (parts) return parts
        }
      }
      if (typeof first?.text === 'string' && first.text) return first.text
      throw new NanoGptException('NanoGPT returned an empty reply. Try again.')
    } catch (error) {
      if (error instanceof NanoGptException) throw error
      throw new NanoGptException(
        'NanoGPT returned an unexpected reply. Try again.',
      )
    }
  }

  async listModels(baseUrl?: string): Promise<NanoGptModelInfo[]> {
    const root = await this.resolveBaseUrl(baseUrl)
    const uri = `${root}/models?detailed=true`
    const headers: Record<string, string> = { Accept: 'application/json' }
    const apiKey = await this.keys.getApiKey()
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    let response: Response
    try {
      response = await fetch(uri, { headers })
    } catch {
      throw new NanoGptException(
        'Could not reach NanoGPT to load models. Check your internet and try again.',
      )
    }

    const bodyText = await response.text()
    if (response.status === 401) {
      throw new NanoGptException(
        'NanoGPT rejected the API key while loading models. Check Settings.',
      )
    }
    if (!response.ok) {
      throw new NanoGptException(
        `Could not load NanoGPT models (${response.status}). ${shortBody(bodyText)}`,
      )
    }

    try {
      const decoded = JSON.parse(bodyText) as { data?: unknown }
      if (!Array.isArray(decoded.data)) {
        throw new NanoGptException('NanoGPT returned an unexpected models list.')
      }
      const models: NanoGptModelInfo[] = []
      const seen = new Set<string>()
      for (const item of decoded.data) {
        if (!item || typeof item !== 'object') continue
        const parsed = parseModelInfo(item as Record<string, unknown>)
        if (!parsed || seen.has(parsed.id)) continue
        seen.add(parsed.id)
        models.push(parsed)
      }
      this.runtimeCache.clear()
      writeModelCtxCache(models)
      models.sort((a, b) => {
        const aAuto = a.ownedBy === AUTO_PROVIDER_LABEL ? 0 : 1
        const bAuto = b.ownedBy === AUTO_PROVIDER_LABEL ? 0 : 1
        if (aAuto !== bAuto) return aAuto - bAuto
        const byProvider = a.ownedBy
          .toLowerCase()
          .localeCompare(b.ownedBy.toLowerCase())
        if (byProvider !== 0) return byProvider
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      })
      return models
    } catch (error) {
      if (error instanceof NanoGptException) throw error
      throw new NanoGptException('NanoGPT returned an unexpected models list.')
    }
  }

  cachedRuntimeStats(modelId: string): NanoGptModelRuntimeStats {
    return this.runtimeCache.get(modelId.trim()) ?? {}
  }

  async fetchModelRuntimeStats(
    modelId: string,
  ): Promise<NanoGptModelRuntimeStats> {
    const id = modelId.trim()
    if (!id) return {}
    const cached = this.runtimeCache.get(id)
    if (cached) return cached

    const headers: Record<string, string> = { Accept: 'application/json' }
    const apiKey = await this.keys.getApiKey()
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    const useProxy = await this.settings.getUseDevProxy()
    const root = useProxy ? '/nano-gpt' : 'https://nano-gpt.com'
    try {
      const response = await fetch(
        `${root}/api/models/${encodeURIComponent(id)}/providers`,
        { headers },
      )
      if (!response.ok) {
        this.runtimeCache.set(id, {})
        return {}
      }
      const map = (await response.json()) as Record<string, unknown>
      const stats = parseRuntimeStats(map)
      this.runtimeCache.set(id, stats)
      return stats
    } catch {
      this.runtimeCache.set(id, {})
      return {}
    }
  }

  /** Loads routing stats for many models with modest concurrency. */
  async prefetchModelRuntimeStats(
    modelIds: string[],
    maxConcurrent = 6,
  ): Promise<void> {
    const pending: string[] = []
    for (const raw of modelIds) {
      const id = raw.trim()
      if (!id || this.runtimeCache.has(id)) continue
      pending.push(id)
    }
    if (!pending.length) return

    let index = 0
    const worker = async () => {
      while (index < pending.length) {
        const current = pending[index]!
        index += 1
        await this.fetchModelRuntimeStats(current)
      }
    }
    const count = Math.min(12, Math.max(1, maxConcurrent))
    await Promise.all(Array.from({ length: count }, () => worker()))
  }

  async listImageModels(options?: {
    subscriptionOnly?: boolean
    baseUrl?: string
  }): Promise<NanoGptImageModelInfo[]> {
    const subscriptionOnly = options?.subscriptionOnly ?? false
    const useProxy = await this.settings.getUseDevProxy()
    const root = useProxy ? '/nano-gpt' : 'https://nano-gpt.com'
    const path = subscriptionOnly
      ? `${root}/api/subscription/v1/image-models`
      : `${root}/api/v1/image-models`

    const headers: Record<string, string> = { Accept: 'application/json' }
    const apiKey = await this.keys.getApiKey()
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    let response: Response
    try {
      response = await fetch(path, { headers })
    } catch {
      throw new NanoGptException(
        'Could not reach NanoGPT to load image models.',
      )
    }
    const bodyText = await response.text()
    if (!response.ok) {
      throw new NanoGptException(
        `Could not load image models (${response.status}). ${shortBody(bodyText)}`,
      )
    }

    try {
      const decoded = JSON.parse(bodyText) as { data?: unknown } | unknown[]
      const data = Array.isArray(decoded)
        ? decoded
        : Array.isArray((decoded as { data?: unknown }).data)
          ? (decoded as { data: unknown[] }).data
          : []
      const out: NanoGptImageModelInfo[] = []
      const seen = new Set<string>()
      for (const item of data) {
        if (!item || typeof item !== 'object') continue
        const map = item as Record<string, unknown>
        const id = String(map.id ?? map.model ?? '').trim()
        if (!id || seen.has(id)) continue
        seen.add(id)
        const caps =
          map.capabilities && typeof map.capabilities === 'object'
            ? (map.capabilities as Record<string, unknown>)
            : {}
        const paramMap =
          map.parameters && typeof map.parameters === 'object'
            ? (map.parameters as Record<string, unknown>)
            : map
        const resolutions = collectImageResolutions(paramMap)
        out.push({
          id,
          name: String(map.name ?? id).trim() || id,
          ownedBy: String(map.owned_by ?? 'other').trim() || 'other',
          description: String(map.description ?? '').trim(),
          subscriptionIncluded: subscriptionOnly,
          resolutions,
          nsfw: caps.nsfw === true,
          pricePerImageUsd: cheapestImagePriceUsd(map.pricing),
        })
      }
      out.sort((a, b) => {
        if (a.subscriptionIncluded !== b.subscriptionIncluded) {
          return a.subscriptionIncluded ? -1 : 1
        }
        const byOwner = a.ownedBy
          .toLowerCase()
          .localeCompare(b.ownedBy.toLowerCase())
        if (byOwner !== 0) return byOwner
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      })
      return out
    } catch {
      throw new NanoGptException('NanoGPT returned an unexpected image model list.')
    }
  }

  async generateImage(options: {
    prompt: string
    model?: string
    size?: string
    resolution?: string
    subscriptionOnly?: boolean
  }): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const apiKey = await this.requireApiKey()
    const model =
      options.model?.trim() || (await this.settings.getImageModel())
    if (!model.trim()) {
      throw new NanoGptException(
        'Choose an image model in Settings → API & connection.',
      )
    }
    const subscriptionOnly =
      options.subscriptionOnly ??
      (await this.settings.getUseSubscriptionApi())
    if (subscriptionOnly) {
      const included = await this.listImageModels({ subscriptionOnly: true })
      if (!included.some((m) => m.id === model.trim())) {
        throw new NanoGptException(
          `“${model.trim()}” is not on NanoGPT’s subscription image list. ` +
            'Turn off Use subscription API, or pick a subscription image model.',
        )
      }
    }
    const root = await this.resolveBaseUrl()
    // Image endpoint is sibling of chat: …/v1/images
    const uri = `${root.replace(/\/chat\/completions$/, '')}/images`
    const size =
      options.resolution?.trim() ||
      options.size?.trim() ||
      '1024x1024'

    let response: Response
    try {
      response = await fetch(uri, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          prompt: options.prompt,
          n: 1,
          size,
          resolution: size,
          response_format: 'b64_json',
        }),
      })
    } catch {
      throw new NanoGptException(
        'Could not reach NanoGPT to generate an image.',
      )
    }

    const bodyText = await response.text()
    if (!response.ok) throw this.mapHttpError(response.status, bodyText)

    try {
      const decoded = JSON.parse(bodyText) as {
        data?: Array<{ b64_json?: string; url?: string }>
      }
      const first = decoded.data?.[0]
      if (first?.b64_json) {
        const binary = atob(first.b64_json)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        return { bytes, mimeType: 'image/png' }
      }
      if (first?.url) {
        const img = await fetch(first.url)
        if (!img.ok) {
          throw new NanoGptException(
            'Could not download the generated image from NanoGPT.',
          )
        }
        const buf = new Uint8Array(await img.arrayBuffer())
        const mime =
          img.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png'
        return { bytes: buf, mimeType: mime }
      }
      throw new NanoGptException('NanoGPT returned no image data.')
    } catch (error) {
      if (error instanceof NanoGptException) throw error
      throw new NanoGptException('NanoGPT returned an unexpected image reply.')
    }
  }

  async fetchCreditUsage(): Promise<NanoGptCreditUsage> {
    const apiKey = await this.requireApiKey()
    const useProxy = await this.settings.getUseDevProxy()
    const root = useProxy ? '/nano-gpt' : 'https://nano-gpt.com'
    // Match Flutter NanoGptService.getCredits — POST + x-api-key.
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'x-api-key': apiKey,
      Accept: 'application/json',
    }

    const [balanceRes, subRes] = await Promise.all([
      fetch(`${root}/api/check-balance`, {
        method: 'POST',
        headers,
      }).catch(() => null),
      fetch(`${root}/api/subscription/v1/usage`, {
        method: 'GET',
        headers,
      }).catch(() => null),
    ])

    if (balanceRes?.status === 401 || subRes?.status === 401) {
      throw new NanoGptException(
        'NanoGPT rejected the API key. Open Settings and check that it is correct.',
      )
    }

    let balance: Record<string, unknown> | null = null
    let subscription: Record<string, unknown> | null = null
    if (balanceRes && balanceRes.status >= 200 && balanceRes.status < 300) {
      try {
        balance = (await balanceRes.json()) as Record<string, unknown>
      } catch {
        balance = null
      }
    }
    if (subRes && subRes.status >= 200 && subRes.status < 300) {
      try {
        subscription = (await subRes.json()) as Record<string, unknown>
      } catch {
        subscription = null
      }
    }

    if (!balance && !subscription) {
      throw new NanoGptException(
        'NanoGPT could not return credit information right now.',
      )
    }

    const limits =
      subscription &&
      typeof subscription.limits === 'object' &&
      subscription.limits != null
        ? (subscription.limits as Record<string, unknown>)
        : null

    const usdBalance = numberAt(balance, 'usd_balance')
    const nanoBalance = numberAt(balance, 'nano_balance')
    const subscriptionActive = subscription?.active === true
    const subscriptionState = String(subscription?.state ?? '').trim()
    const weeklyTokens = usageWindow(subscription, 'weeklyInputTokens', {
      limit: numberAt(limits, 'weeklyInputTokens'),
    })
    const dailyTokens =
      usageWindow(subscription, 'dailyInputTokens', {
        limit: numberAt(limits, 'dailyInputTokens'),
      }) ??
      usageWindow(subscription, 'daily', {
        limit: numberAt(limits, 'daily'),
      })
    const dailyImages = usageWindow(subscription, 'dailyImages', {
      limit: numberAt(limits, 'dailyImages'),
    })
    const monthlyUsage = usageWindow(subscription, 'monthly', {
      limit: numberAt(limits, 'monthly'),
    })
    const period =
      subscription &&
      typeof subscription.period === 'object' &&
      subscription.period != null
        ? (subscription.period as Record<string, unknown>)
        : null
    const currentPeriodEnd = dateValue(period?.currentPeriodEnd)

    const parts: string[] = []
    if (balance == null) {
      parts.push('Wallet unavailable')
    } else if (usdBalance != null) {
      parts.push(`Wallet $${usdBalance.toFixed(2)}`)
    } else {
      parts.push('USD balance unavailable')
    }
    if (nanoBalance != null) {
      parts.push(`${formatCompact(nanoBalance)} NANO`)
    }
    if (subscription == null) {
      parts.push('Subscription usage unavailable')
    } else if (subscriptionActive) {
      parts.push('Subscription active')
    } else if (subscriptionState) {
      parts.push(`Subscription: ${subscriptionState}`)
    } else {
      parts.push('Subscription not active')
    }
    const pushWindow = (label: string, window?: NanoGptUsageWindow) => {
      if (!window) return
      parts.push(
        `${label} ${formatWhole(window.remaining)} left / ${formatWhole(window.limit)}`,
      )
    }
    pushWindow('Weekly', weeklyTokens)
    pushWindow('Daily', dailyTokens)
    pushWindow('Images', dailyImages)
    pushWindow('Monthly', monthlyUsage)

    return {
      usdBalance,
      nanoBalance,
      balanceUnavailable: balance == null,
      subscriptionActive,
      subscriptionState,
      subscriptionUnavailable: subscription == null,
      weeklyTokens,
      dailyTokens,
      dailyImages,
      monthlyUsage,
      currentPeriodEnd,
      rawSummary: parts.join(' · '),
    }
  }

  /** Providers present in a catalog, Auto first then A–Z. */
  static providersFrom(models: NanoGptModelInfo[]): string[] {
    const set = new Set<string>()
    for (const m of models) {
      const p = m.ownedBy.trim() || 'other'
      set.add(p)
    }
    return [...set].sort((a, b) => {
      if (a === AUTO_PROVIDER_LABEL && b !== AUTO_PROVIDER_LABEL) return -1
      if (b === AUTO_PROVIDER_LABEL && a !== AUTO_PROVIDER_LABEL) return 1
      return a.toLowerCase().localeCompare(b.toLowerCase())
    })
  }
}

export const nanoGptService = new NanoGptService()

function numberAt(
  source: Record<string, unknown> | null | undefined,
  key: string,
): number | undefined {
  if (!source) return undefined
  const value = source[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const n = Number.parseFloat(value)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}

function mapAt(
  source: Record<string, unknown> | null | undefined,
  key: string,
): Record<string, unknown> | null {
  const value = source?.[key]
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return null
}

function dateValue(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString()
  }
  const raw = String(value ?? '').trim()
  if (!raw) return undefined
  const epoch = Number.parseInt(raw, 10)
  if (Number.isFinite(epoch) && String(epoch) === raw) {
    return new Date(epoch).toISOString()
  }
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
}

function usageWindow(
  source: Record<string, unknown> | null | undefined,
  key: string,
  opts?: { limit?: number },
): NanoGptUsageWindow | undefined {
  const window = mapAt(source, key)
  if (!window) return undefined
  const used = numberAt(window, 'used') ?? 0
  const explicitRemaining = numberAt(window, 'remaining')
  const explicitLimit = numberAt(window, 'limit') ?? opts?.limit
  const resolvedLimit =
    explicitLimit ??
    (explicitRemaining == null ? 0 : used + explicitRemaining)
  const remaining =
    explicitRemaining ?? Math.max(0, resolvedLimit - used)
  return {
    used,
    remaining,
    limit: resolvedLimit,
    resetAt: dateValue(window.resetAt),
  }
}

function formatWhole(n: number): string {
  return Math.round(n).toLocaleString()
}

function formatCompact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(2)}K`
  return n.toFixed(2)
}

function collectImageResolutions(
  paramMap: Record<string, unknown>,
): string[] {
  const resolutions: string[] = []
  const add = (raw: unknown) => {
    if (Array.isArray(raw)) {
      for (const value of raw) {
        const text = String(value ?? '').trim()
        if (text) resolutions.push(text)
      }
    } else if (raw && typeof raw === 'object') {
      const values = (raw as { values?: unknown }).values
      if (Array.isArray(values)) {
        for (const value of values) {
          const text = String(value ?? '').trim()
          if (text) resolutions.push(text)
        }
      }
    } else if (typeof raw === 'string' && raw.trim()) {
      resolutions.push(raw.trim())
    }
  }
  add(paramMap.resolutions)
  add(paramMap.resolution)
  return resolutions
}

function cheapestImagePriceUsd(pricing: unknown): number | undefined {
  if (!pricing || typeof pricing !== 'object') return undefined
  const nums: number[] = []
  const walk = (value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      nums.push(value)
      return
    }
    if (typeof value === 'string') {
      const n = Number.parseFloat(value)
      if (Number.isFinite(n) && n > 0) nums.push(n)
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value as Record<string, unknown>)) {
        walk(item)
      }
    }
  }
  walk(pricing)
  if (!nums.length) return undefined
  return Math.min(...nums)
}
