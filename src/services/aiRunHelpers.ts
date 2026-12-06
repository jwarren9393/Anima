import {
  DEFAULT_SAMPLING,
  settingsService,
  type SamplingSettings,
} from './settingsService'
import { nanoGptService, type ChatMessageMap } from './nanogptService'

/** Main chat model + sampling — field wands, keyword suggest, Paths. */
export async function runCollaboratorCompletion(
  messages: ChatMessageMap[],
  overrides?: Partial<SamplingSettings>,
): Promise<string> {
  const model = await settingsService.getModel()
  const sampling = {
    ...(await settingsService.getSampling()),
    ...overrides,
  }
  return nanoGptService.complete({ model, messages, sampling })
}

/** Character & persona build model + sampling — full JSON card drafts. */
export async function runBuildCompletion(
  messages: ChatMessageMap[],
  options?: { minMaxTokens?: number },
): Promise<string> {
  const build = await settingsService.getCharacterBuildSettings()
  const main = await settingsService.getModel()
  const model =
    build.useMainChatModel || !build.modelId.trim()
      ? main
      : build.modelId.trim()
  const floor = options?.minMaxTokens ?? 0
  const sampling: SamplingSettings = {
    ...DEFAULT_SAMPLING,
    temperature: build.temperature,
    topP: build.topP,
    maxTokens: Math.max(build.maxTokens, floor),
  }
  return nanoGptService.complete({ model, messages, sampling })
}
