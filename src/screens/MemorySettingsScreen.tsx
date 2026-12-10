import { useEffect, useMemo, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { TextArea } from '../components/FormFields'
import {
  PresetButton,
  PresetRow,
  PresetSheet,
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import { SharedModalSheet } from '../components/SharedModalSheet'
import { TextModelBrowseSheet } from '../components/TextModelCatalog'
import {
  applyMemoryBehaviorPreset,
  DEFAULT_MEMORY_SETTINGS,
  MEMORY_BEHAVIOR_PRESET_META,
  type MemoryBehaviorPresetId,
  type MemorySettings,
} from '../models/memoryV2'
import {
  settingsService,
  type FavoriteModel,
} from '../services/settingsService'
import { nanoGptService } from '../services/nanogptService'
import type { NanoGptModelInfo } from '../types/nanogpt'

const selectClass =
  'w-full rounded-xl border border-anima-gold/35 bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold'

export function MemorySettingsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<MemorySettings>(DEFAULT_MEMORY_SETTINGS)
  const [presetOpen, setPresetOpen] = useState(false)

  const [browseOpen, setBrowseOpen] = useState(false)
  const [models, setModels] = useState<NanoGptModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const [favorites, setFavorites] = useState<FavoriteModel[]>([])

  const favoriteIds = useMemo(
    () => new Set(favorites.map((f) => f.id)),
    [favorites],
  )

  const activePresetMeta = MEMORY_BEHAVIOR_PRESET_META.find(
    (p) => p.id === settings.behaviorPreset,
  )

  useEffect(() => {
    void (async () => {
      const [mem, favs] = await Promise.all([
        settingsService.getMemorySettings(),
        settingsService.getFavoriteModels(),
      ])
      setSettings(mem)
      setFavorites(favs)
      setLoading(false)
    })()
  }, [])

  const patch = (partial: Partial<MemorySettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }))
    setStatus('')
  }

  const openBrowse = async () => {
    setBrowseOpen(true)
    if (models.length) return
    setLoadingModels(true)
    setModelsError('')
    try {
      setModels(await nanoGptService.listModels())
    } catch (e) {
      setModelsError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoadingModels(false)
    }
  }

  const applyPreset = (presetId: MemoryBehaviorPresetId) => {
    setSettings((prev) => applyMemoryBehaviorPreset(prev, presetId))
    setPresetOpen(false)
    const name =
      MEMORY_BEHAVIOR_PRESET_META.find((p) => p.id === presetId)?.name ??
      presetId
    setStatus(`Loaded “${name}” (model unchanged). Tap Save to keep it.`)
  }

  const resetDefaults = () => {
    setSettings({ ...DEFAULT_MEMORY_SETTINGS })
    setStatus('Defaults restored (including memory model). Tap Save to keep.')
  }

  const save = async () => {
    setError('')
    setStatus('')
    const temperature = Number(settings.temperature)
    const maxTokens = Number(settings.maxTokens)
    const topP = Number(settings.topP)
    const foldEvery = Number(settings.foldEvery)
    const keepRecent = Number(settings.keepRecent)
    const autoFadeAfterFolds = Number(settings.autoFadeAfterFolds)
    const canonTokenBudget = Number(settings.canonTokenBudget)
    const episodeTokenBudget = Number(settings.episodeTokenBudget)

    if (
      ![
        temperature,
        maxTokens,
        topP,
        foldEvery,
        keepRecent,
        autoFadeAfterFolds,
        canonTokenBudget,
        episodeTokenBudget,
      ].every(Number.isFinite)
    ) {
      setError('Check that all numeric fields are valid numbers.')
      return
    }
    if (foldEvery < 4 || foldEvery > 200) {
      setError('Fold every must be between 4 and 200 messages.')
      return
    }
    if (keepRecent < 2 || keepRecent > 80) {
      setError('Keep recent must be between 2 and 80 messages.')
      return
    }

    setSaving(true)
    try {
      const next: MemorySettings = {
        memoryModelId: settings.memoryModelId?.trim() || null,
        temperature: Math.min(2, Math.max(0, temperature)),
        maxTokens: Math.min(8192, Math.max(256, Math.round(maxTokens))),
        topP: Math.min(1, Math.max(0, topP)),
        foldEvery: Math.round(foldEvery),
        keepRecent: Math.round(keepRecent),
        autoFoldOnNarratorSceneOrTimeJump:
          settings.autoFoldOnNarratorSceneOrTimeJump,
        autoFadeAfterFolds: Math.max(1, Math.round(autoFadeAfterFolds)),
        canonTokenBudget: Math.max(100, Math.round(canonTokenBudget)),
        episodeTokenBudget: Math.max(100, Math.round(episodeTokenBudget)),
        behaviorPreset: settings.behaviorPreset,
        customInstructions: settings.customInstructions,
        lorebookScansMemory: settings.lorebookScansMemory,
        joinerOnboarding: settings.joinerOnboarding,
      }
      await settingsService.saveMemorySettings(next)
      setSettings(next)
      setStatus('Memory engine settings saved.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  return (
    <div className="space-y-5 pb-24">
      <StickyPageHeader>
        <header className="flex items-center gap-2">
          <SettingsBackLink />
          <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-anima-text">
            Memory engine
          </h1>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="shrink-0 rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </header>
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        Dedicated Living Memory fold model, cadence, budgets, and joiner
        behavior. Folds run quietly in the background — chat stays responsive.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <h2 className="text-sm font-semibold text-anima-text">Memory model</h2>
      <p className="text-xs text-anima-muted">
        Separate from your main chat model. Leave blank to fall back to the chat
        model for folds.
      </p>
      <SettingsField
        label="Memory model id"
        value={settings.memoryModelId ?? ''}
        onChange={(v) => patch({ memoryModelId: v.trim() ? v.trim() : null })}
        placeholder="e.g. openai/gpt-4o-mini"
      />
      <button
        type="button"
        onClick={() => void openBrowse()}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold"
      >
        Browse Models
      </button>
      {modelsError ? (
        <p className="text-xs text-anima-danger">{modelsError}</p>
      ) : null}

      <h2 className="text-sm font-semibold text-anima-text">
        Fold sampling
      </h2>
      <SettingsField
        label="Temperature (0–2)"
        value={String(settings.temperature)}
        onChange={(v) => patch({ temperature: Number(v) })}
      />
      <SettingsField
        label="Max tokens"
        value={String(settings.maxTokens)}
        onChange={(v) => patch({ maxTokens: Number(v) })}
      />
      <SettingsField
        label="Top P (0–1)"
        value={String(settings.topP)}
        onChange={(v) => patch({ topP: Number(v) })}
      />

      <h2 className="text-sm font-semibold text-anima-text">Cadence</h2>
      <SettingsField
        label="Fold every N messages"
        value={String(settings.foldEvery)}
        onChange={(v) => patch({ foldEvery: Number(v) })}
        help="Uncovered messages (excluding the live keep-recent tail) before an auto fold."
      />
      <SettingsField
        label="Keep recent raw messages"
        value={String(settings.keepRecent)}
        onChange={(v) => patch({ keepRecent: Number(v) })}
        help="Live window left unfolded so the model still sees exact recent prose."
      />
      <SettingsToggle
        label="Auto-fold on Narrator scene / time jump"
        subtitle="Closes the prior stretch when Narrator moves the camera or skips time."
        checked={settings.autoFoldOnNarratorSceneOrTimeJump}
        onChange={(v) => patch({ autoFoldOnNarratorSceneOrTimeJump: v })}
      />
      <SettingsField
        label="Auto-fade after N folds"
        value={String(settings.autoFadeAfterFolds)}
        onChange={(v) => patch({ autoFadeAfterFolds: Number(v) })}
        help="Low-importance open facts unmentioned for this many folds become faded."
      />

      <h2 className="text-sm font-semibold text-anima-text">
        Prompt token budgets
      </h2>
      <SettingsField
        label="Canon token budget"
        value={String(settings.canonTokenBudget)}
        onChange={(v) => patch({ canonTokenBudget: Number(v) })}
      />
      <SettingsField
        label="Episode token budget"
        value={String(settings.episodeTokenBudget)}
        onChange={(v) => patch({ episodeTokenBudget: Number(v) })}
      />

      <h2 className="text-sm font-semibold text-anima-text">Behavior</h2>
      <PresetButton
        label="Behavior preset"
        onClick={() => setPresetOpen(true)}
      />
      {activePresetMeta ? (
        <p className="text-xs text-anima-muted">
          Active: {activePresetMeta.name} — {activePresetMeta.description}
        </p>
      ) : null}
      <p className="text-xs text-anima-muted">
        Changing a preset updates guidance defaults only. Your memory model id
        stays put unless you Reset to defaults.
      </p>

      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-anima-muted">
          Joiner onboarding
        </span>
        <select
          className={selectClass}
          value={settings.joinerOnboarding}
          onChange={(e) =>
            patch({
              joinerOnboarding: e.target.value as MemorySettings['joinerOnboarding'],
            })
          }
        >
          <option value="none">None — presence filter only</option>
          <option value="public">Public — public Canon / Episodes + notice</option>
          <option value="custom">Custom — same as public in v1</option>
        </select>
      </label>

      <SettingsToggle
        label="Lorebook scans memory"
        subtitle="Append Now + public Canon into the lore keyword haystack (never private facts)."
        checked={settings.lorebookScansMemory}
        onChange={(v) => patch({ lorebookScansMemory: v })}
      />

      <h2 className="text-sm font-semibold text-anima-text">
        Custom instructions
      </h2>
      <p className="text-xs text-anima-muted">
        Extra system text for Pass 1 / Pass 2 folds.
      </p>
      <TextArea
        value={settings.customInstructions}
        onChange={(v) => patch({ customInstructions: v })}
        rows={6}
        minHeight={120}
      />

      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={resetDefaults}
      >
        Reset to defaults
      </button>

      {presetOpen ? (
        <PresetSheet
          title="Memory behavior presets"
          subtitle="Does not change your memory model id"
          onClose={() => setPresetOpen(false)}
        >
          {MEMORY_BEHAVIOR_PRESET_META.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => applyPreset(p.id)}
            />
          ))}
        </PresetSheet>
      ) : null}

      {browseOpen ? (
        loadingModels && !models.length ? (
          <SharedModalSheet
            title="Browse models"
            showCloseButton={false}
            closeOnBackdrop={false}
          >
            <p className="text-sm text-anima-text">Loading models…</p>
          </SharedModalSheet>
        ) : (
          <TextModelBrowseSheet
            models={models}
            selectedId={settings.memoryModelId ?? ''}
            favoriteIds={favoriteIds}
            onToggleFavorite={(model) => {
              void settingsService
                .toggleFavoriteModel(model.id, model.ownedBy ?? '')
                .then(setFavorites)
            }}
            onPick={(id) => {
              patch({ memoryModelId: id })
              setBrowseOpen(false)
              setStatus(`Selected memory model “${id}”. Tap Save to keep.`)
            }}
            onClose={() => setBrowseOpen(false)}
          />
        )
      ) : null}
    </div>
  )
}
