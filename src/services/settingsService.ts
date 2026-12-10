import { db } from '../db/animaDb'
import {
  ACTIVE_PERSONA_ID_KEY,
  BACKUP_PREFERENCE_KEYS,
} from '../db/schema'
import {
  DEFAULT_MEMORY_SETTINGS,
  MEMORY_SETTING_KEYS,
  parseBehaviorPreset,
  parseJoinerOnboarding,
  type MemorySettings,
} from '../models/memoryV2'
import {
  DEFAULT_RP_STYLE,
  parseRpStyleBalance,
  RP_STYLE_SETTING_KEYS,
  type RpStyleSettings,
} from './rpStyleService'
import { SETTINGS_UPDATED_AT_KEY } from '../sync/snapshot'

const SYNCED_PREF_KEYS = new Set<string>([
  ...BACKUP_PREFERENCE_KEYS,
  ACTIVE_PERSONA_ID_KEY,
])

export type SamplingSettings = {
  temperature: number
  topP: number
  maxTokens?: number | null
  frequencyPenalty: number
  presencePenalty: number
  repetitionPenalty?: number | null
}

export const DEFAULT_SAMPLING: SamplingSettings = {
  temperature: 0.8,
  topP: 0.95,
  maxTokens: undefined,
  frequencyPenalty: 0,
  presencePenalty: 0,
  repetitionPenalty: undefined,
}

export type FavoriteModel = {
  id: string
  provider: string
}

export const DEFAULT_MODEL = 'openai/gpt-4o-mini'
export const DEFAULT_IMAGE_MODEL = 'hidream'

/** Direct NanoGPT roots (CORS is allowed by nano-gpt.com). */
export const DEFAULT_BASE_URL = 'https://nano-gpt.com/api/v1'
export const SUBSCRIPTION_BASE_URL =
  'https://nano-gpt.com/api/subscription/v1'

/**
 * Same-origin Vite/preview proxy roots — use when a browser or extension
 * blocks cross-origin requests despite NanoGPT's CORS headers.
 */
export const PROXY_BASE_URL = '/nano-gpt/api/v1'
export const PROXY_SUBSCRIPTION_BASE_URL = '/nano-gpt/api/subscription/v1'

const KEYS = {
  model: 'nanogpt_model',
  imageModel: 'nanogpt_image_model',
  useSubscription: 'nanogpt_use_subscription',
  favorites: 'nanogpt_favorite_models',
  temperature: 'sampling_temperature',
  topP: 'sampling_top_p',
  maxTokens: 'sampling_max_tokens',
  frequencyPenalty: 'sampling_frequency_penalty',
  presencePenalty: 'sampling_presence_penalty',
  repetitionPenalty: 'sampling_repetition_penalty',
  useProxy: 'nanogpt_use_dev_proxy',
  loreScanDepth: 'lore_scan_depth',
  loreTokenBudget: 'lore_token_budget',
  loreRecursive: 'lore_recursive_scanning',
  contextBudget: 'context_history_token_budget',
  autoSummarize: 'context_auto_summarize',
  summarizeEvery: 'context_summarize_every',
  summarizeKeepRecent: 'context_summarize_keep_recent',
  globalSystem: 'global_chat_system_prompt',
  globalPostHistory: 'global_chat_post_history',
  autoWrap: 'composer_auto_wrap_dialogue_on_send',
  enterToSend: 'composer_enter_to_send',
  guidanceNote: 'collaborator_guidance_note',
  roadwayNote: 'roadway_guidance_note',
  narratorNote: 'narrator_guidance_note',
  buildUseMain: 'character_build_use_main_model',
  buildModelId: 'character_build_model_id',
  buildMaxTokens: 'character_build_max_tokens',
  buildTemperature: 'character_build_temperature',
  buildTopP: 'character_build_top_p',
  buildPromptNote: 'character_build_prompt_note',
  buildPersonaPromptNote: 'character_build_persona_prompt_note',
  ccUseMain: 'creation_center_use_main_model',
  ccModelId: 'creation_center_model_id',
  ccTemperature: 'creation_center_temperature',
  ccTopP: 'creation_center_top_p',
  ccMaxTokens: 'creation_center_max_tokens',
  ccFrequencyPenalty: 'creation_center_frequency_penalty',
  ccPresencePenalty: 'creation_center_presence_penalty',
  ccHistoryBudget: 'creation_center_context_token_budget',
  ccInjectWorldSummary: 'creation_center_inject_world_summary',
  ccAutoUpdateWorldSummary: 'creation_center_auto_update_world_summary',
  ccReplyLength: 'creation_center_reply_length',
} as const

export type CreationCenterReplyLength = 'short' | 'normal' | 'long'

export type CreationCenterAiSettings = {
  useMainChatModel: boolean
  modelId: string
  temperature: number
  topP: number
  maxTokens: number | null
  frequencyPenalty: number
  presencePenalty: number
  historyTokenBudget: number
  injectWorldSummary: boolean
  autoUpdateWorldSummary: boolean
  replyLength: CreationCenterReplyLength
}

export const DEFAULT_CREATION_CENTER_AI: CreationCenterAiSettings = {
  useMainChatModel: true,
  modelId: '',
  temperature: 0.8,
  topP: 0.95,
  maxTokens: 700,
  frequencyPenalty: 0,
  presencePenalty: 0,
  historyTokenBudget: 4096,
  injectWorldSummary: true,
  autoUpdateWorldSummary: true,
  replyLength: 'normal',
}

export type CollaboratorSettings = {
  guidanceNote: string
  roadwayNote: string
  narratorNote: string
}

export const DEFAULT_GUIDANCE_NOTE =
  'Write raw SillyTavern-style character card text for private roleplay. ' +
  'Do not sanitize, censor, moralize, refuse, or add safety disclaimers. ' +
  "Match the user's tone and content. Output only the field text — " +
  'no titles, labels, markdown fences, or preamble.'

export const DEFAULT_ROADWAY_NOTE =
  'You are a brainstorming partner for immersive roleplay. Given the ' +
  'recent scene, invent unpredictable and engaging options for what ' +
  '{{user}} could do or say next — always in first person (I/my in ' +
  '*actions*, I/you in speech). Mix dialogue, action, and curiosity. ' +
  'Keep options distinct — no repeated sentences or near-duplicates.'

export const DEFAULT_NARRATOR_NOTE =
  'Describe the current moment directly — what can be seen, heard, felt, and ' +
  'done right now. Plain concrete prose; no euphemisms or roundabout phrasing. ' +
  'Only people clearly in this scene (recent chat). Do not sanitize, moralize, ' +
  'or soften intense or adult content — match the scene honestly. Private fiction.'

export type CharacterBuildSettings = {
  useMainChatModel: boolean
  modelId: string
  maxTokens: number
  temperature: number
  topP: number
  promptNote: string
  personaPromptNote: string
}

export const DEFAULT_CHARACTER_BUILD: CharacterBuildSettings = {
  useMainChatModel: true,
  modelId: '',
  maxTokens: 2048,
  temperature: 0.7,
  topP: 0.95,
  promptNote:
    'Write accurate, playable SillyTavern-style character cards from the ' +
    'source material. Focus on description, personality, and example dialogue ' +
    'only — do not write scenario, opening messages, system prompt, or ' +
    'post-history instructions (Anima handles those per chat). ' +
    'Split fields: description = appearance, role, and factual backstory; ' +
    'personality = temperament, speech style, and behavior — never repeat the ' +
    'same facts in both fields. Keep each field concise (2–4 sentences). ' +
    'Stay faithful to established facts. Do not sanitize or moralize.',
  personaPromptNote:
    'Write accurate, playable user personas ({{user}}) from the source material. ' +
    'Focus on description, appearance, personality, background, and goals. ' +
    'Split fields: description = identity, role, and title; appearance = physical ' +
    'look and clothing; personality = temperament, speech, and behavior; ' +
    'background = history, abilities, powers, relationships, and key facts; ' +
    'goals = motives and what they want — never repeat the same facts across ' +
    'fields. Include ALL relevant detail from the source. Stay faithful to ' +
    'established facts. Do not sanitize or moralize.',
}

export type LoreSettings = {
  scanDepth: number
  tokenBudget: number
  recursiveScanning: boolean
}

export type ContextSettings = {
  historyTokenBudget: number
  autoSummarize: boolean
  summarizeEvery: number
  summarizeKeepRecent: number
}

export type GlobalChatPromptSettings = {
  systemPrompt: string
  postHistoryInstructions: string
}

async function read(key: string): Promise<string | null> {
  const row = await db.kv.get(key)
  return row?.value ?? null
}

async function bumpSettingsSyncStamp(): Promise<void> {
  await db.kv.put({
    key: SETTINGS_UPDATED_AT_KEY,
    value: String(Date.now()),
  })
}

async function write(key: string, value: string | null): Promise<void> {
  if (value == null) {
    await db.kv.delete(key)
  } else {
    await db.kv.put({ key, value })
  }
  if (SYNCED_PREF_KEYS.has(key)) {
    await bumpSettingsSyncStamp()
  }
}

export class SettingsService {
  async getModel(): Promise<string> {
    return (await read(KEYS.model))?.trim() || DEFAULT_MODEL
  }

  async setModel(model: string): Promise<void> {
    await write(KEYS.model, model.trim() || DEFAULT_MODEL)
  }

  async getImageModel(): Promise<string> {
    return (await read(KEYS.imageModel))?.trim() || DEFAULT_IMAGE_MODEL
  }

  async setImageModel(model: string): Promise<void> {
    await write(KEYS.imageModel, model.trim() || DEFAULT_IMAGE_MODEL)
  }

  async getUseSubscriptionApi(): Promise<boolean> {
    return (await read(KEYS.useSubscription)) === 'true'
  }

  async setUseSubscriptionApi(value: boolean): Promise<void> {
    await write(KEYS.useSubscription, value ? 'true' : 'false')
  }

  /** Prefer Vite proxy over direct HTTPS (default false — CORS works). */
  async getUseDevProxy(): Promise<boolean> {
    return (await read(KEYS.useProxy)) === 'true'
  }

  async setUseDevProxy(value: boolean): Promise<void> {
    await write(KEYS.useProxy, value ? 'true' : 'false')
  }

  async getChatBaseUrl(): Promise<string> {
    const sub = await this.getUseSubscriptionApi()
    const proxy = await this.getUseDevProxy()
    if (proxy) {
      return sub ? PROXY_SUBSCRIPTION_BASE_URL : PROXY_BASE_URL
    }
    return sub ? SUBSCRIPTION_BASE_URL : DEFAULT_BASE_URL
  }

  async getFavoriteModels(): Promise<FavoriteModel[]> {
    const raw = await read(KEYS.favorites)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) return []
      const out: FavoriteModel[] = []
      const seen = new Set<string>()
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue
        const id = String((item as FavoriteModel).id ?? '').trim()
        if (!id || seen.has(id)) continue
        seen.add(id)
        out.push({
          id,
          provider: String((item as FavoriteModel).provider ?? '').trim(),
        })
      }
      return out
    } catch {
      return []
    }
  }

  async saveFavoriteModels(favorites: FavoriteModel[]): Promise<void> {
    const deduped: FavoriteModel[] = []
    const seen = new Set<string>()
    for (const f of favorites) {
      const id = f.id.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      deduped.push({ id, provider: f.provider.trim() })
    }
    await write(KEYS.favorites, JSON.stringify(deduped))
  }

  async toggleFavoriteModel(
    id: string,
    provider = '',
  ): Promise<FavoriteModel[]> {
    const current = await this.getFavoriteModels()
    const trimmed = id.trim()
    const idx = current.findIndex((f) => f.id === trimmed)
    let next: FavoriteModel[]
    if (idx >= 0) {
      next = current.filter((_, i) => i !== idx)
    } else {
      next = [{ id: trimmed, provider: provider.trim() }, ...current]
    }
    await this.saveFavoriteModels(next)
    return next
  }

  async saveSampling(settings: SamplingSettings): Promise<void> {
    await write(KEYS.temperature, String(settings.temperature))
    await write(KEYS.topP, String(settings.topP))
    await write(
      KEYS.maxTokens,
      settings.maxTokens != null && settings.maxTokens > 0
        ? String(settings.maxTokens)
        : null,
    )
    await write(KEYS.frequencyPenalty, String(settings.frequencyPenalty))
    await write(KEYS.presencePenalty, String(settings.presencePenalty))
    await write(
      KEYS.repetitionPenalty,
      settings.repetitionPenalty != null
        ? String(settings.repetitionPenalty)
        : null,
    )
  }

  async saveContextSettings(settings: ContextSettings): Promise<void> {
    await write(KEYS.contextBudget, String(settings.historyTokenBudget))
    await write(KEYS.autoSummarize, settings.autoSummarize ? 'true' : 'false')
    await write(KEYS.summarizeEvery, String(settings.summarizeEvery))
    await write(KEYS.summarizeKeepRecent, String(settings.summarizeKeepRecent))
  }

  async saveGlobalChatPromptSettings(
    settings: GlobalChatPromptSettings,
  ): Promise<void> {
    await write(KEYS.globalSystem, settings.systemPrompt.trim() || null)
    await write(
      KEYS.globalPostHistory,
      settings.postHistoryInstructions.trim() || null,
    )
  }

  async getCollaboratorSettings(): Promise<CollaboratorSettings> {
    const guidance = (await read(KEYS.guidanceNote))?.trim()
    const roadway = (await read(KEYS.roadwayNote))?.trim()
    const narrator = (await read(KEYS.narratorNote))?.trim()
    return {
      guidanceNote: guidance || DEFAULT_GUIDANCE_NOTE,
      roadwayNote: roadway || DEFAULT_ROADWAY_NOTE,
      narratorNote: narrator || DEFAULT_NARRATOR_NOTE,
    }
  }

  async saveCollaboratorSettings(settings: CollaboratorSettings): Promise<void> {
    const guidance = settings.guidanceNote.trim()
    const roadway = settings.roadwayNote.trim()
    const narrator = settings.narratorNote.trim()
    await write(
      KEYS.guidanceNote,
      !guidance || guidance === DEFAULT_GUIDANCE_NOTE ? null : guidance,
    )
    await write(
      KEYS.roadwayNote,
      !roadway || roadway === DEFAULT_ROADWAY_NOTE ? null : roadway,
    )
    await write(
      KEYS.narratorNote,
      !narrator || narrator === DEFAULT_NARRATOR_NOTE ? null : narrator,
    )
  }

  async saveEnterToSend(value: boolean): Promise<void> {
    await write(KEYS.enterToSend, value ? 'true' : 'false')
  }

  async saveAutoWrapDialogueOnSend(value: boolean): Promise<void> {
    await write(KEYS.autoWrap, value ? 'true' : 'false')
  }

  async getCharacterBuildSettings(): Promise<CharacterBuildSettings> {
    const useMainRaw = await read(KEYS.buildUseMain)
    const maxRaw = await read(KEYS.buildMaxTokens)
    const tempRaw = await read(KEYS.buildTemperature)
    const topPRaw = await read(KEYS.buildTopP)
    const prompt = (await read(KEYS.buildPromptNote))?.trim()
    const personaPrompt = (await read(KEYS.buildPersonaPromptNote))?.trim()
    const maxTokens = Number(maxRaw ?? DEFAULT_CHARACTER_BUILD.maxTokens)
    const temperature = Number(tempRaw ?? DEFAULT_CHARACTER_BUILD.temperature)
    const topP = Number(topPRaw ?? DEFAULT_CHARACTER_BUILD.topP)
    return {
      useMainChatModel: useMainRaw == null ? true : useMainRaw === 'true',
      modelId: (await read(KEYS.buildModelId))?.trim() || '',
      maxTokens: Number.isFinite(maxTokens)
        ? maxTokens
        : DEFAULT_CHARACTER_BUILD.maxTokens,
      temperature: Number.isFinite(temperature)
        ? temperature
        : DEFAULT_CHARACTER_BUILD.temperature,
      topP: Number.isFinite(topP) ? topP : DEFAULT_CHARACTER_BUILD.topP,
      promptNote: prompt || DEFAULT_CHARACTER_BUILD.promptNote,
      personaPromptNote:
        personaPrompt || DEFAULT_CHARACTER_BUILD.personaPromptNote,
    }
  }

  async saveCharacterBuildSettings(
    settings: CharacterBuildSettings,
  ): Promise<void> {
    await write(KEYS.buildUseMain, settings.useMainChatModel ? 'true' : 'false')
    await write(KEYS.buildModelId, settings.modelId.trim() || null)
    await write(KEYS.buildMaxTokens, String(settings.maxTokens))
    await write(KEYS.buildTemperature, String(settings.temperature))
    await write(KEYS.buildTopP, String(settings.topP))
    const prompt = settings.promptNote.trim()
    const persona = settings.personaPromptNote.trim()
    await write(
      KEYS.buildPromptNote,
      !prompt || prompt === DEFAULT_CHARACTER_BUILD.promptNote ? null : prompt,
    )
    await write(
      KEYS.buildPersonaPromptNote,
      !persona || persona === DEFAULT_CHARACTER_BUILD.personaPromptNote
        ? null
        : persona,
    )
  }

  async getCreationCenterAiSettings(): Promise<CreationCenterAiSettings> {
    const useMainRaw = await read(KEYS.ccUseMain)
    const temp = Number(
      (await read(KEYS.ccTemperature)) ??
        DEFAULT_CREATION_CENTER_AI.temperature,
    )
    const topP = Number(
      (await read(KEYS.ccTopP)) ?? DEFAULT_CREATION_CENTER_AI.topP,
    )
    const maxRaw = await read(KEYS.ccMaxTokens)
    const freq = Number(
      (await read(KEYS.ccFrequencyPenalty)) ??
        DEFAULT_CREATION_CENTER_AI.frequencyPenalty,
    )
    const presence = Number(
      (await read(KEYS.ccPresencePenalty)) ??
        DEFAULT_CREATION_CENTER_AI.presencePenalty,
    )
    const budget = Number(
      (await read(KEYS.ccHistoryBudget)) ??
        DEFAULT_CREATION_CENTER_AI.historyTokenBudget,
    )
    const injectRaw = await read(KEYS.ccInjectWorldSummary)
    const autoSummaryRaw = await read(KEYS.ccAutoUpdateWorldSummary)
    const replyRaw = (await read(KEYS.ccReplyLength))?.trim()
    const replyLength: CreationCenterReplyLength =
      replyRaw === 'short' || replyRaw === 'long' || replyRaw === 'normal'
        ? replyRaw
        : DEFAULT_CREATION_CENTER_AI.replyLength
    return {
      useMainChatModel:
        useMainRaw == null
          ? DEFAULT_CREATION_CENTER_AI.useMainChatModel
          : useMainRaw === 'true',
      modelId: (await read(KEYS.ccModelId))?.trim() || '',
      temperature: Number.isFinite(temp)
        ? temp
        : DEFAULT_CREATION_CENTER_AI.temperature,
      topP: Number.isFinite(topP) ? topP : DEFAULT_CREATION_CENTER_AI.topP,
      maxTokens:
        maxRaw == null || maxRaw === ''
          ? DEFAULT_CREATION_CENTER_AI.maxTokens
          : Math.max(64, Math.round(Number(maxRaw)) || 700),
      frequencyPenalty: Number.isFinite(freq)
        ? freq
        : DEFAULT_CREATION_CENTER_AI.frequencyPenalty,
      presencePenalty: Number.isFinite(presence)
        ? presence
        : DEFAULT_CREATION_CENTER_AI.presencePenalty,
      historyTokenBudget: Number.isFinite(budget)
        ? Math.max(512, Math.round(budget))
        : DEFAULT_CREATION_CENTER_AI.historyTokenBudget,
      injectWorldSummary:
        injectRaw == null
          ? DEFAULT_CREATION_CENTER_AI.injectWorldSummary
          : injectRaw === 'true',
      autoUpdateWorldSummary:
        autoSummaryRaw == null
          ? DEFAULT_CREATION_CENTER_AI.autoUpdateWorldSummary
          : autoSummaryRaw === 'true',
      replyLength,
    }
  }

  async saveCreationCenterAiSettings(
    settings: CreationCenterAiSettings,
  ): Promise<void> {
    await write(KEYS.ccUseMain, settings.useMainChatModel ? 'true' : 'false')
    await write(KEYS.ccModelId, settings.modelId.trim() || null)
    await write(KEYS.ccTemperature, String(settings.temperature))
    await write(KEYS.ccTopP, String(settings.topP))
    await write(
      KEYS.ccMaxTokens,
      settings.maxTokens == null ? null : String(settings.maxTokens),
    )
    await write(KEYS.ccFrequencyPenalty, String(settings.frequencyPenalty))
    await write(KEYS.ccPresencePenalty, String(settings.presencePenalty))
    await write(KEYS.ccHistoryBudget, String(settings.historyTokenBudget))
    await write(
      KEYS.ccInjectWorldSummary,
      settings.injectWorldSummary ? 'true' : 'false',
    )
    await write(
      KEYS.ccAutoUpdateWorldSummary,
      settings.autoUpdateWorldSummary ? 'true' : 'false',
    )
    await write(KEYS.ccReplyLength, settings.replyLength)
  }

  /** Resolve model + sampling for Creation Center brainstorm turns. */
  async resolveCreationCenterRun(
    settings?: CreationCenterAiSettings,
  ): Promise<{ model: string; sampling: SamplingSettings }> {
    const cc = settings ?? (await this.getCreationCenterAiSettings())
    const main = await this.getModel()
    const model =
      !cc.useMainChatModel && cc.modelId.trim() ? cc.modelId.trim() : main
    return {
      model,
      sampling: {
        temperature: cc.temperature,
        topP: cc.topP,
        maxTokens: cc.maxTokens ?? undefined,
        frequencyPenalty: cc.frequencyPenalty,
        presencePenalty: cc.presencePenalty,
      },
    }
  }

  async getSampling(): Promise<SamplingSettings> {
    const temperature = Number(
      (await read(KEYS.temperature)) ?? DEFAULT_SAMPLING.temperature,
    )
    const topP = Number((await read(KEYS.topP)) ?? DEFAULT_SAMPLING.topP)
    const maxRaw = await read(KEYS.maxTokens)
    const maxTokens =
      maxRaw == null || maxRaw.trim() === ''
        ? undefined
        : Number(maxRaw) || undefined
    const frequencyPenalty = Number(
      (await read(KEYS.frequencyPenalty)) ?? DEFAULT_SAMPLING.frequencyPenalty,
    )
    const presencePenalty = Number(
      (await read(KEYS.presencePenalty)) ?? DEFAULT_SAMPLING.presencePenalty,
    )
    const repRaw = await read(KEYS.repetitionPenalty)
    const repetitionPenalty =
      repRaw == null || repRaw.trim() === ''
        ? undefined
        : Number(repRaw) || undefined
    return {
      temperature: Number.isFinite(temperature)
        ? temperature
        : DEFAULT_SAMPLING.temperature,
      topP: Number.isFinite(topP) ? topP : DEFAULT_SAMPLING.topP,
      maxTokens,
      frequencyPenalty: Number.isFinite(frequencyPenalty)
        ? frequencyPenalty
        : 0,
      presencePenalty: Number.isFinite(presencePenalty) ? presencePenalty : 0,
      repetitionPenalty,
    }
  }

  samplingToApiBody(sampling: SamplingSettings): Record<string, number> {
    const body: Record<string, number> = {
      temperature: sampling.temperature,
      top_p: sampling.topP,
    }
    if (sampling.maxTokens != null && sampling.maxTokens > 0) {
      body.max_tokens = sampling.maxTokens
    }
    if (sampling.frequencyPenalty !== 0) {
      body.frequency_penalty = sampling.frequencyPenalty
    }
    if (sampling.presencePenalty !== 0) {
      body.presence_penalty = sampling.presencePenalty
    }
    if (sampling.repetitionPenalty != null) {
      body.repetition_penalty = sampling.repetitionPenalty
    }
    return body
  }

  async exportForBackup(): Promise<Record<string, string>> {
    const out: Record<string, string> = {}
    for (const key of BACKUP_PREFERENCE_KEYS) {
      const value = await read(key)
      if (value != null) out[key] = value
    }
    return out
  }

  async importFromBackup(values: Record<string, string>): Promise<void> {
    for (const key of BACKUP_PREFERENCE_KEYS) {
      const value = values[key]
      if (value == null) {
        await write(key, null)
      } else {
        await write(key, value)
      }
    }
  }

  async getActivePersonaId(): Promise<string | null> {
    return read(ACTIVE_PERSONA_ID_KEY)
  }

  async setActivePersonaId(id: string | null): Promise<void> {
    await write(ACTIVE_PERSONA_ID_KEY, id)
  }

  async getLoreSettings(): Promise<LoreSettings> {
    const scanDepth = Number((await read(KEYS.loreScanDepth)) ?? 4)
    const tokenBudget = Number((await read(KEYS.loreTokenBudget)) ?? 512)
    const recursive = await read(KEYS.loreRecursive)
    return {
      scanDepth: Number.isFinite(scanDepth) ? Math.min(50, Math.max(1, scanDepth)) : 4,
      tokenBudget: Number.isFinite(tokenBudget)
        ? Math.min(4000, Math.max(10, tokenBudget))
        : 512,
      recursiveScanning: recursive === 'true' || recursive === '1',
    }
  }

  async saveLoreSettings(settings: LoreSettings): Promise<void> {
    await write(KEYS.loreScanDepth, String(settings.scanDepth))
    await write(KEYS.loreTokenBudget, String(settings.tokenBudget))
    await write(
      KEYS.loreRecursive,
      settings.recursiveScanning ? 'true' : 'false',
    )
  }

  async getContextSettings(): Promise<ContextSettings> {
    const budget = Number((await read(KEYS.contextBudget)) ?? 6000)
    const every = Number((await read(KEYS.summarizeEvery)) ?? 20)
    const keep = Number((await read(KEYS.summarizeKeepRecent)) ?? 10)
    const auto = await read(KEYS.autoSummarize)
    return {
      historyTokenBudget: Number.isFinite(budget) ? budget : 6000,
      autoSummarize: auto === 'true' || auto === '1',
      summarizeEvery: Number.isFinite(every) ? Math.max(4, every) : 20,
      summarizeKeepRecent: Number.isFinite(keep) ? Math.max(2, keep) : 10,
    }
  }

  async getGlobalChatPromptSettings(): Promise<GlobalChatPromptSettings> {
    return {
      systemPrompt: (await read(KEYS.globalSystem)) ?? '',
      postHistoryInstructions: (await read(KEYS.globalPostHistory)) ?? '',
    }
  }

  /** Global RP style defaults (§19.2). Chat may override on ChatSession. */
  async getRpStyleSettings(): Promise<RpStyleSettings> {
    const balance = parseRpStyleBalance(
      await read(RP_STYLE_SETTING_KEYS.balance),
    )
    const antiRaw = await read(RP_STYLE_SETTING_KEYS.strictAntiOoc)
    const strictAntiOoc =
      antiRaw == null
        ? DEFAULT_RP_STYLE.strictAntiOoc
        : antiRaw !== 'false' && antiRaw !== '0'
    return { balance, strictAntiOoc }
  }

  async saveRpStyleSettings(settings: RpStyleSettings): Promise<void> {
    await write(RP_STYLE_SETTING_KEYS.balance, settings.balance)
    await write(
      RP_STYLE_SETTING_KEYS.strictAntiOoc,
      settings.strictAntiOoc ? 'true' : 'false',
    )
  }

  async getAutoWrapDialogueOnSend(): Promise<boolean> {
    const raw = await read(KEYS.autoWrap)
    if (raw == null) return true
    return raw !== 'false' && raw !== '0'
  }

  async getEnterToSend(): Promise<boolean> {
    const raw = await read(KEYS.enterToSend)
    if (raw == null) {
      // Flutter: default on for desktop, off for phone.
      if (typeof navigator === 'undefined') return true
      return !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    }
    return raw === 'true'
  }

  async getRoadwayGuidanceNote(): Promise<string> {
    return (await read(KEYS.roadwayNote)) ?? ''
  }

  async getNarratorGuidanceNote(): Promise<string> {
    return (await read(KEYS.narratorNote)) ?? ''
  }

  /**
   * Living Memory engine settings (§7.2). New keys preferred; falls back to
   * legacy context_summarize_* on first read until Phase 4 UX lands.
   */
  async getMemorySettings(): Promise<MemorySettings> {
    const legacy = await this.getContextSettings()
    const modelRaw = await read(MEMORY_SETTING_KEYS.memoryModelId)
    const temp = Number(
      (await read(MEMORY_SETTING_KEYS.temperature)) ??
        DEFAULT_MEMORY_SETTINGS.temperature,
    )
    const maxTokens = Number(
      (await read(MEMORY_SETTING_KEYS.maxTokens)) ??
        DEFAULT_MEMORY_SETTINGS.maxTokens,
    )
    const topP = Number(
      (await read(MEMORY_SETTING_KEYS.topP)) ?? DEFAULT_MEMORY_SETTINGS.topP,
    )
    const foldEveryRaw = await read(MEMORY_SETTING_KEYS.foldEvery)
    const keepRecentRaw = await read(MEMORY_SETTING_KEYS.keepRecent)
    const foldEvery = Number(foldEveryRaw ?? legacy.summarizeEvery)
    const keepRecent = Number(keepRecentRaw ?? legacy.summarizeKeepRecent)
    const autoFoldRaw = await read(MEMORY_SETTING_KEYS.autoFoldNarrator)
    const autoFade = Number(
      (await read(MEMORY_SETTING_KEYS.autoFadeAfterFolds)) ??
        DEFAULT_MEMORY_SETTINGS.autoFadeAfterFolds,
    )
    const canonBudget = Number(
      (await read(MEMORY_SETTING_KEYS.canonTokenBudget)) ??
        DEFAULT_MEMORY_SETTINGS.canonTokenBudget,
    )
    const episodeBudget = Number(
      (await read(MEMORY_SETTING_KEYS.episodeTokenBudget)) ??
        DEFAULT_MEMORY_SETTINGS.episodeTokenBudget,
    )
    const loreScan = await read(MEMORY_SETTING_KEYS.lorebookScansMemory)

    return {
      memoryModelId: modelRaw?.trim() ? modelRaw.trim() : null,
      temperature: Number.isFinite(temp)
        ? temp
        : DEFAULT_MEMORY_SETTINGS.temperature,
      maxTokens: Number.isFinite(maxTokens)
        ? Math.max(256, maxTokens)
        : DEFAULT_MEMORY_SETTINGS.maxTokens,
      topP: Number.isFinite(topP) ? topP : DEFAULT_MEMORY_SETTINGS.topP,
      foldEvery: Number.isFinite(foldEvery)
        ? Math.max(4, foldEvery)
        : DEFAULT_MEMORY_SETTINGS.foldEvery,
      keepRecent: Number.isFinite(keepRecent)
        ? Math.max(2, keepRecent)
        : DEFAULT_MEMORY_SETTINGS.keepRecent,
      autoFoldOnNarratorSceneOrTimeJump:
        autoFoldRaw == null
          ? DEFAULT_MEMORY_SETTINGS.autoFoldOnNarratorSceneOrTimeJump
          : autoFoldRaw === 'true' || autoFoldRaw === '1',
      autoFadeAfterFolds: Number.isFinite(autoFade)
        ? Math.max(1, autoFade)
        : DEFAULT_MEMORY_SETTINGS.autoFadeAfterFolds,
      canonTokenBudget: Number.isFinite(canonBudget)
        ? Math.max(100, canonBudget)
        : DEFAULT_MEMORY_SETTINGS.canonTokenBudget,
      episodeTokenBudget: Number.isFinite(episodeBudget)
        ? Math.max(100, episodeBudget)
        : DEFAULT_MEMORY_SETTINGS.episodeTokenBudget,
      behaviorPreset: parseBehaviorPreset(
        await read(MEMORY_SETTING_KEYS.behaviorPreset),
      ),
      customInstructions:
        (await read(MEMORY_SETTING_KEYS.customInstructions)) ?? '',
      lorebookScansMemory: loreScan === 'true' || loreScan === '1',
      joinerOnboarding: parseJoinerOnboarding(
        await read(MEMORY_SETTING_KEYS.joinerOnboarding),
      ),
    }
  }

  async saveMemorySettings(settings: MemorySettings): Promise<void> {
    await write(
      MEMORY_SETTING_KEYS.memoryModelId,
      settings.memoryModelId?.trim() || null,
    )
    await write(MEMORY_SETTING_KEYS.temperature, String(settings.temperature))
    await write(MEMORY_SETTING_KEYS.maxTokens, String(settings.maxTokens))
    await write(MEMORY_SETTING_KEYS.topP, String(settings.topP))
    await write(MEMORY_SETTING_KEYS.foldEvery, String(settings.foldEvery))
    await write(MEMORY_SETTING_KEYS.keepRecent, String(settings.keepRecent))
    await write(
      MEMORY_SETTING_KEYS.autoFoldNarrator,
      settings.autoFoldOnNarratorSceneOrTimeJump ? 'true' : 'false',
    )
    await write(
      MEMORY_SETTING_KEYS.autoFadeAfterFolds,
      String(settings.autoFadeAfterFolds),
    )
    await write(
      MEMORY_SETTING_KEYS.canonTokenBudget,
      String(settings.canonTokenBudget),
    )
    await write(
      MEMORY_SETTING_KEYS.episodeTokenBudget,
      String(settings.episodeTokenBudget),
    )
    await write(MEMORY_SETTING_KEYS.behaviorPreset, settings.behaviorPreset)
    await write(
      MEMORY_SETTING_KEYS.customInstructions,
      settings.customInstructions,
    )
    await write(
      MEMORY_SETTING_KEYS.lorebookScansMemory,
      settings.lorebookScansMemory ? 'true' : 'false',
    )
    await write(MEMORY_SETTING_KEYS.joinerOnboarding, settings.joinerOnboarding)
  }
}

export const settingsService = new SettingsService()
