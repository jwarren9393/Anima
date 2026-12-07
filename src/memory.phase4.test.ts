import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { BACKUP_PREFERENCE_KEYS } from './db/schema'
import { db } from './db/animaDb'
import type { ChatMessage } from './models/chat'
import {
  applyMemoryBehaviorPreset,
  DEFAULT_MEMORY_SETTINGS,
  MEMORY_BACKUP_PREFERENCE_KEYS,
  MEMORY_BEHAVIOR_PRESET_META,
  MEMORY_SETTING_KEYS,
  type MemorySettings,
} from './models/memoryV2'
import {
  resolveMemorySyncDividerMessageId,
} from './services/memoryCursor'
import { settingsService } from './services/settingsService'
import { MemorySettingsScreen } from './screens/MemorySettingsScreen'

function msg(id: string): ChatMessage {
  return { id, role: 'assistant', text: id }
}

describe('Phase 4 — memory settings persistence + backup keys', () => {
  beforeEach(async () => {
    await Promise.all([
      db.trash.clear(),
      db.documents.clear(),
      db.kv.clear(),
      db.blobs.clear(),
    ])
  })

  it('persists all MEMORY_SETTING_KEYS via get/saveMemorySettings', async () => {
    const custom: MemorySettings = {
      memoryModelId: 'test/memory-model',
      temperature: 0.42,
      maxTokens: 1536,
      topP: 0.88,
      foldEvery: 24,
      keepRecent: 12,
      autoFoldOnNarratorSceneOrTimeJump: false,
      autoFadeAfterFolds: 11,
      canonTokenBudget: 700,
      episodeTokenBudget: 450,
      behaviorPreset: 'strict_intrigue',
      customInstructions: 'Keep dates exact.',
      lorebookScansMemory: true,
      joinerOnboarding: 'none',
    }
    await settingsService.saveMemorySettings(custom)
    const loaded = await settingsService.getMemorySettings()
    expect(loaded).toEqual(custom)

    for (const key of Object.values(MEMORY_SETTING_KEYS)) {
      expect(BACKUP_PREFERENCE_KEYS).toContain(key)
    }
    for (const key of MEMORY_BACKUP_PREFERENCE_KEYS) {
      expect(BACKUP_PREFERENCE_KEYS).toContain(key)
    }
  })

  it('maps legacy context summarize_* into foldEvery/keepRecent on first read', async () => {
    await settingsService.saveContextSettings({
      historyTokenBudget: 4096,
      autoSummarize: true,
      summarizeEvery: 33,
      summarizeKeepRecent: 14,
    })
    const loaded = await settingsService.getMemorySettings()
    expect(loaded.foldEvery).toBe(33)
    expect(loaded.keepRecent).toBe(14)
  })
})

describe('Phase 4 — behavior presets (non-destructive model)', () => {
  it('ships three presets with documentation', () => {
    expect(MEMORY_BEHAVIOR_PRESET_META.map((p) => p.id)).toEqual([
      'balanced_chronicle',
      'strict_intrigue',
      'light_adventure',
    ])
    for (const p of MEMORY_BEHAVIOR_PRESET_META) {
      expect(p.name.length).toBeGreaterThan(0)
      expect(p.description.length).toBeGreaterThan(10)
      expect(p.defaults).not.toHaveProperty('memoryModelId')
    }
  })

  it('applyMemoryBehaviorPreset never clobbers memoryModelId', () => {
    const current: MemorySettings = {
      ...DEFAULT_MEMORY_SETTINGS,
      memoryModelId: 'keep/this-model',
      behaviorPreset: 'balanced_chronicle',
      autoFadeAfterFolds: 8,
      customInstructions: 'User note',
    }
    const next = applyMemoryBehaviorPreset(current, 'strict_intrigue')
    expect(next.memoryModelId).toBe('keep/this-model')
    expect(next.behaviorPreset).toBe('strict_intrigue')
    expect(next.autoFadeAfterFolds).toBe(12)
    expect(next.customInstructions).toBe('User note')

    const light = applyMemoryBehaviorPreset(next, 'light_adventure')
    expect(light.memoryModelId).toBe('keep/this-model')
    expect(light.behaviorPreset).toBe('light_adventure')
    expect(light.autoFadeAfterFolds).toBe(5)
  })

  it('Reset defaults is the only path that clears memoryModelId', () => {
    const current: MemorySettings = {
      ...DEFAULT_MEMORY_SETTINGS,
      memoryModelId: 'keep/this-model',
    }
    const presetOnly = applyMemoryBehaviorPreset(current, 'light_adventure')
    expect(presetOnly.memoryModelId).toBe('keep/this-model')
    const reset = { ...DEFAULT_MEMORY_SETTINGS }
    expect(reset.memoryModelId).toBeNull()
  })
})

describe('Phase 4 — sync divider by message id', () => {
  it('places divider on exact coveredThroughMessageId when present', () => {
    const messages = [msg('msg_1'), msg('msg_2'), msg('msg_3')]
    expect(resolveMemorySyncDividerMessageId(messages, 'msg_2')).toBe('msg_2')
  })

  it('resolves to latest surviving message before a missing covered tip', () => {
    const messages = [
      msg('msg_1000_a'),
      msg('msg_2000_b'),
      msg('msg_4000_d'),
    ]
    // Covered tip msg_3000_c was deleted; latest surviving before it is msg_2000_b.
    expect(
      resolveMemorySyncDividerMessageId(messages, 'msg_3000_c'),
    ).toBe('msg_2000_b')
  })

  it('omits divider cleanly when covered tip is missing and nothing precedes it', () => {
    const messages = [msg('msg_5000_x'), msg('msg_6000_y')]
    expect(
      resolveMemorySyncDividerMessageId(messages, 'msg_1000_gone'),
    ).toBeNull()
  })

  it('omits divider when covered is null/empty without throwing', () => {
    expect(resolveMemorySyncDividerMessageId([msg('msg_1')], null)).toBeNull()
    expect(resolveMemorySyncDividerMessageId([], 'msg_1')).toBeNull()
    expect(
      resolveMemorySyncDividerMessageId([msg('msg_1')], 'not-a-timestamp-id'),
    ).toBeNull()
  })
})

describe('Phase 4 — route + sampling cleanup', () => {
  it('exports MemorySettingsScreen and registers /settings/memory', () => {
    expect(typeof MemorySettingsScreen).toBe('function')
    const appSrc = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8')
    expect(appSrc).toContain('settings/memory')
    expect(appSrc).toContain('MemorySettingsScreen')
  })

  it('sampling screen links to Memory engine and drops auto-summarize controls', () => {
    const samplingSrc = readFileSync(
      resolve(__dirname, 'screens/SamplingSettingsScreen.tsx'),
      'utf8',
    )
    expect(samplingSrc).toContain('Memory engine')
    expect(samplingSrc).toContain('/settings/memory')
    expect(samplingSrc).not.toContain('Auto-summarize long chats')
    expect(samplingSrc).not.toContain('Summarize every N messages')
    expect(samplingSrc).not.toContain('Keep recent raw messages')
  })
})
