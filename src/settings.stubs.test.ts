import { describe, expect, it } from 'vitest'
import {
  CONTEXT_SIZE_PRESETS,
  FIELD_HELP,
  SAMPLING_PRESETS,
  SYSTEM_PROMPT_PRESETS,
  POST_HISTORY_PRESETS,
  COLLABORATOR_GUIDANCE_PRESETS,
} from './models/animaPresets'
import {
  DEFAULT_CHARACTER_BUILD,
  DEFAULT_GUIDANCE_NOTE,
  DEFAULT_NARRATOR_NOTE,
  DEFAULT_ROADWAY_NOTE,
  DEFAULT_SAMPLING,
  settingsService,
} from './services/settingsService'

describe('Settings stubs (presets + API body)', () => {
  it('ships sampling presets with full knob sets', () => {
    expect(SAMPLING_PRESETS.length).toBeGreaterThan(3)
    expect(DEFAULT_SAMPLING.temperature).toBe(0.8)
    for (const p of SAMPLING_PRESETS) {
      expect(p.settings.temperature).toBeGreaterThanOrEqual(0)
      expect(p.settings.topP).toBeGreaterThan(0)
      expect(p.name.length).toBeGreaterThan(0)
    }
  })

  it('ships context size presets covering 1K–24K', () => {
    const budgets = CONTEXT_SIZE_PRESETS.map((p) => p.historyTokenBudget)
    expect(budgets).toContain(1024)
    expect(budgets).toContain(4096)
    expect(budgets).toContain(24576)
  })

  it('ships text presets for global + collaborator screens', () => {
    expect(SYSTEM_PROMPT_PRESETS.length).toBeGreaterThan(1)
    expect(POST_HISTORY_PRESETS.length).toBeGreaterThan(1)
    expect(COLLABORATOR_GUIDANCE_PRESETS.length).toBeGreaterThan(1)
    expect(FIELD_HELP.temperature.length).toBeGreaterThan(40)
    expect(DEFAULT_GUIDANCE_NOTE.length).toBeGreaterThan(20)
    expect(DEFAULT_ROADWAY_NOTE.length).toBeGreaterThan(20)
    expect(DEFAULT_NARRATOR_NOTE.length).toBeGreaterThan(20)
    expect(DEFAULT_CHARACTER_BUILD.maxTokens).toBeGreaterThan(0)
  })

  it('maps sampling settings into NanoGPT body fields', () => {
    const body = settingsService.samplingToApiBody({
      temperature: 0.9,
      topP: 0.92,
      maxTokens: 500,
      frequencyPenalty: 0.2,
      presencePenalty: 0.1,
      repetitionPenalty: 1.05,
    })
    expect(body).toMatchObject({
      temperature: 0.9,
      top_p: 0.92,
      max_tokens: 500,
      frequency_penalty: 0.2,
      presence_penalty: 0.1,
      repetition_penalty: 1.05,
    })

    const sparse = settingsService.samplingToApiBody({
      ...DEFAULT_SAMPLING,
      maxTokens: undefined,
      repetitionPenalty: undefined,
    })
    expect(sparse.max_tokens).toBeUndefined()
    expect(sparse.repetition_penalty).toBeUndefined()
    expect(sparse.frequency_penalty).toBeUndefined()
  })
})
