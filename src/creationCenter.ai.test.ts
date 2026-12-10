import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db/animaDb'
import { BACKUP_PREFERENCE_KEYS } from './db/schema'
import { CREATION_CENTER_REPLY_PRESETS } from './models/animaPresets'
import { emptyWorkshop, workshopCollaboratorSystemPrompt } from './models/workshop'
import {
  maybeAutoUpdateWorkshopSummary,
  replyLengthGuidanceFor,
  trimWorkshopHistoryMessages,
} from './services/creationCenterAi'
import {
  DEFAULT_CREATION_CENTER_AI,
  settingsService,
} from './services/settingsService'

describe('Creation Center AI settings', () => {
  beforeEach(async () => {
    await Promise.all([
      db.kv.clear(),
      db.documents.clear(),
      db.blobs.clear(),
      db.trash.clear(),
    ])
  })

  it('defaults and round-trips Creation Center AI settings', async () => {
    const defaults = await settingsService.getCreationCenterAiSettings()
    expect(defaults).toMatchObject({
      useMainChatModel: true,
      replyLength: 'normal',
      injectWorldSummary: true,
      historyTokenBudget: 4096,
    })

    await settingsService.saveCreationCenterAiSettings({
      ...DEFAULT_CREATION_CENTER_AI,
      useMainChatModel: false,
      modelId: 'test/cc-model',
      replyLength: 'short',
      maxTokens: 350,
      injectWorldSummary: false,
      historyTokenBudget: 2048,
    })
    const loaded = await settingsService.getCreationCenterAiSettings()
    expect(loaded.useMainChatModel).toBe(false)
    expect(loaded.modelId).toBe('test/cc-model')
    expect(loaded.replyLength).toBe('short')
    expect(loaded.maxTokens).toBe(350)
    expect(loaded.injectWorldSummary).toBe(false)
    expect(loaded.historyTokenBudget).toBe(2048)

    const run = await settingsService.resolveCreationCenterRun(loaded)
    expect(run.model).toBe('test/cc-model')
    expect(run.sampling.maxTokens).toBe(350)
  })

  it('inherits main chat model when useMainChatModel is true', async () => {
    await settingsService.setModel('main/chat-model')
    const run = await settingsService.resolveCreationCenterRun({
      ...DEFAULT_CREATION_CENTER_AI,
      useMainChatModel: true,
      modelId: 'ignored/model',
    })
    expect(run.model).toBe('main/chat-model')
  })

  it('backs up Creation Center preference keys', () => {
    const keys = [
      'creation_center_use_main_model',
      'creation_center_model_id',
      'creation_center_temperature',
      'creation_center_top_p',
      'creation_center_max_tokens',
      'creation_center_frequency_penalty',
      'creation_center_presence_penalty',
      'creation_center_context_token_budget',
      'creation_center_inject_world_summary',
      'creation_center_auto_update_world_summary',
      'creation_center_reply_length',
    ]
    for (const key of keys) {
      expect(BACKUP_PREFERENCE_KEYS).toContain(key)
    }
  })

  it('ships Short / Normal / Long reply presets with guidance', () => {
    expect(CREATION_CENTER_REPLY_PRESETS.map((p) => p.id)).toEqual([
      'short',
      'normal',
      'long',
    ])
    for (const p of CREATION_CENTER_REPLY_PRESETS) {
      expect(p.maxTokens).toBeGreaterThan(0)
      expect(p.promptGuidance.length).toBeGreaterThan(20)
    }
  })
})

describe('Creation Center prompt + history helpers', () => {
  it('omits World Summary when injectWorldSummary is false', () => {
    const ws = emptyWorkshop('Harbor')
    ws.worldSummary = 'Foggy docks and brass keys.'
    ws.workshopGuidanceNote = 'Keep it noir.'
    const withSummary = workshopCollaboratorSystemPrompt(ws, {
      injectWorldSummary: true,
    })
    const without = workshopCollaboratorSystemPrompt(ws, {
      injectWorldSummary: false,
      replyLengthGuidance: replyLengthGuidanceFor('short'),
    })
    expect(withSummary).toMatch(/WORLD SUMMARY/)
    expect(withSummary).toMatch(/Foggy docks/)
    expect(withSummary).toMatch(/Keep it noir/)
    expect(without).not.toMatch(/WORLD SUMMARY/)
    expect(without).toMatch(/REPLY LENGTH/)
    expect(without).toMatch(/Keep it noir/)
  })

  it('trims workshop history to the token budget (keeps newest)', () => {
    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`,
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      text: 'x'.repeat(400), // ~100 tokens each
    }))
    const trimmed = trimWorkshopHistoryMessages(messages, 350)
    expect(trimmed.length).toBeGreaterThan(0)
    expect(trimmed.length).toBeLessThan(messages.length)
    expect(trimmed[trimmed.length - 1]?.content).toBe(messages[19]!.text)
  })

  it('auto-folds newly dropped messages into World Summary when over budget', async () => {
    const ws = emptyWorkshop('Iron Docks')
    ws.messages = Array.from({ length: 12 }, (_, i) => ({
      id: `m${i}`,
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      text: `Turn ${i}: ` + 'x'.repeat(400),
    }))
    await settingsService.setModel('main/chat-model')
    let capturedPrompt = ''
    const res = await maybeAutoUpdateWorkshopSummary({
      workshop: ws,
      settings: {
        ...DEFAULT_CREATION_CENTER_AI,
        historyTokenBudget: 512,
        autoUpdateWorldSummary: true,
      },
      complete: async ({ messages }) => {
        capturedPrompt = messages[1]?.content ?? ''
        return 'Folded iron docks summary.'
      },
    })
    expect(res).not.toBeNull()
    expect(res!.worldSummary).toBe('Folded iron docks summary.')
    expect(res!.worldSummaryUpdatedAtMessageCount).toBeGreaterThan(0)
    expect(capturedPrompt).toContain('Turn 0:')

    // Re-running with no additional dropped messages is a no-op.
    const second = await maybeAutoUpdateWorkshopSummary({
      workshop: {
        ...ws,
        worldSummary: res!.worldSummary,
        worldSummaryUpdatedAtMessageCount:
          res!.worldSummaryUpdatedAtMessageCount,
      },
      settings: {
        ...DEFAULT_CREATION_CENTER_AI,
        historyTokenBudget: 512,
        autoUpdateWorldSummary: true,
      },
      complete: async () => 'Should not run',
    })
    expect(second).toBeNull()
  })
})
