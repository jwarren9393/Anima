import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { TextArea } from '../components/FormFields'
import {
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import { SharedModalSheet } from '../components/SharedModalSheet'
import { TextModelBrowseSheet } from '../components/TextModelCatalog'
import { UiIcon } from '../components/UiIcon'
import {
  applyMemoryProfilePreset,
  DEFAULT_MEMORY_SETTINGS,
  detectActiveMemoryProfile,
  MEMORY_PROFILE_PRESETS,
  type MemoryProfilePresetId,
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

const cardClass =
  'rounded-2xl border border-anima-border/80 bg-anima-panel/35 p-4 space-y-3'

export function MemorySettingsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<MemorySettings>(DEFAULT_MEMORY_SETTINGS)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  const [browseOpen, setBrowseOpen] = useState(false)
  const [models, setModels] = useState<NanoGptModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const [favorites, setFavorites] = useState<FavoriteModel[]>([])

  const favoriteIds = useMemo(
    () => new Set(favorites.map((f) => f.id)),
    [favorites],
  )

  const activeProfile = useMemo(
    () => detectActiveMemoryProfile(settings),
    [settings],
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

  const selectProfile = (profileId: MemoryProfilePresetId) => {
    setSettings((prev) => applyMemoryProfilePreset(prev, profileId))
    const name =
      MEMORY_PROFILE_PRESETS.find((p) => p.id === profileId)?.name ?? profileId
    setStatus(
      `Loaded “${name}” profile (your memory model stayed the same). Tap Save to keep it.`,
    )
  }

  const resetDefaults = () => {
    setSettings({ ...DEFAULT_MEMORY_SETTINGS })
    setStatus(
      'Restored all defaults (including clearing the custom memory model). Tap Save to keep.',
    )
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
      setError('Please check that all numeric settings contain valid numbers.')
      return
    }
    if (foldEvery < 4 || foldEvery > 200) {
      setError('Update interval must be between 4 and 200 messages.')
      return
    }
    if (keepRecent < 2 || keepRecent > 80) {
      setError('Recent verbatim messages must be between 2 and 80.')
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
      setStatus('Living Memory settings saved.')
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
        {status ? (
          <p className="mt-1.5 text-xs text-anima-gold">{status}</p>
        ) : null}
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        Choose which AI model tracks your story’s memory and how much detail it
        keeps. Memory updates run quietly in the background while you chat.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      {/* 1. Memory Model */}
      <section className={cardClass}>
        <div>
          <h2 className="text-sm font-semibold text-anima-text">
            Memory model
          </h2>
          <p className="mt-0.5 text-xs text-anima-muted">
            Optional separate model used only for summarizing and organizing
            story memory. Leave blank to use your main chat model.
          </p>
        </div>
        <SettingsField
          label="Selected model ID"
          value={settings.memoryModelId ?? ''}
          onChange={(v) => patch({ memoryModelId: v.trim() ? v.trim() : null })}
          placeholder="Leave blank to use main chat model"
        />
        <button
          type="button"
          onClick={() => void openBrowse()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-anima-gold/50 py-2.5 text-sm font-medium text-anima-gold hover:bg-anima-gold/10"
        >
          Browse Models
        </button>
        {modelsError ? (
          <p className="text-xs text-anima-danger">{modelsError}</p>
        ) : null}
      </section>

      {/* 2. One-tap Memory Profile presets */}
      <section className={cardClass}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-anima-text">
              Memory profile
            </h2>
            <p className="mt-0.5 text-xs text-anima-muted">
              One-tap presets tune update speed, memory size, and how long
              minor details stay around—without changing your chosen model.
            </p>
          </div>
          {activeProfile === 'custom' ? (
            <span className="shrink-0 rounded-full border border-anima-border px-2 py-0.5 text-[11px] text-anima-muted">
              Custom
            </span>
          ) : null}
        </div>

        <div className="space-y-2">
          {MEMORY_PROFILE_PRESETS.map((profile) => {
            const isSelected = activeProfile === profile.id
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => selectProfile(profile.id)}
                className={[
                  'w-full rounded-xl border p-3 text-left transition-colors',
                  isSelected
                    ? 'border-anima-gold/70 bg-anima-gold/10'
                    : 'border-anima-border bg-anima-bg/60 hover:border-anima-border/90',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-anima-text">
                      {profile.name}
                    </span>
                    {profile.badge ? (
                      <span className="rounded-full bg-anima-gold/20 px-2 py-0.5 text-[10px] font-medium text-anima-gold">
                        {profile.badge}
                      </span>
                    ) : null}
                  </div>
                  {isSelected ? (
                    <span className="rounded-full bg-anima-gold px-2 py-0.5 text-[10px] font-semibold text-black">
                      Active
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-anima-muted">
                  {profile.description}
                </p>
                <p className="mt-1.5 text-[11px] text-anima-text/80">
                  {profile.summary}
                </p>
              </button>
            )
          })}
        </div>
      </section>

      {/* 3. High-level Story Behavior */}
      <section className={cardClass}>
        <h2 className="text-sm font-semibold text-anima-text">
          Story behavior
        </h2>

        <SettingsToggle
          label="Auto-summarize on Narrator scene or time jumps"
          subtitle="Automatically wraps up the current chapter whenever the Narrator moves characters to a new location or skips forward in time."
          checked={settings.autoFoldOnNarratorSceneOrTimeJump}
          onChange={(v) => patch({ autoFoldOnNarratorSceneOrTimeJump: v })}
        />

        <label className="block space-y-1.5 pt-1">
          <span className="block text-sm text-anima-text">
            What new characters know when joining mid-story
          </span>
          <span className="block text-xs text-anima-muted">
            Decide whether characters added partway through a chat can recall
            earlier public events. Private secrets stay hidden either way.
          </span>
          <select
            aria-label="What new characters know when joining mid-story"
            className={selectClass}
            value={settings.joinerOnboarding}
            onChange={(e) =>
              patch({
                joinerOnboarding: e.target
                  .value as MemorySettings['joinerOnboarding'],
              })
            }
          >
            <option value="public">
              Public story so far — share general events & scenes (secrets stay private)
            </option>
            <option value="none">
              Fresh start — only know what happens after they arrive
            </option>
            <option value="custom">
              Same as public story so far (default fallback)
            </option>
          </select>
        </label>

        <SettingsToggle
          label="Let World Info / Lorebooks trigger from saved memory"
          subtitle="Allows your Lorebook keywords to match against the current scene and public memories (never private secrets)."
          checked={settings.lorebookScansMemory}
          onChange={(v) => patch({ lorebookScansMemory: v })}
        />
      </section>

      {/* 4. Collapsible Advanced Engine Tuning */}
      <section className="rounded-2xl border border-anima-border/80 bg-anima-panel/25">
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 p-4 text-left"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold text-anima-text">
              Advanced engine tuning
            </div>
            <div className="mt-0.5 text-xs text-anima-muted">
              Fine-tune update timing, memory space limits, AI sampling, and
              custom instructions.
            </div>
          </div>
          <span className="shrink-0 text-anima-muted">
            <UiIcon icon={advancedOpen ? ChevronDown : ChevronRight} size={18} />
          </span>
        </button>

        {advancedOpen ? (
          <div className="space-y-5 border-t border-anima-border/70 p-4">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-anima-muted">
                Update timing & retention
              </h3>
              <SettingsField
                label="Update memory every (messages)"
                value={String(settings.foldEvery)}
                onChange={(v) => patch({ foldEvery: Number(v) })}
                help="How many new messages accumulate before Anima runs an automatic memory update (4–200)."
              />
              <SettingsField
                label="Keep recent messages verbatim"
                value={String(settings.keepRecent)}
                onChange={(v) => patch({ keepRecent: Number(v) })}
                help="Number of the newest messages kept word-for-word in chat so recent banter never loses nuance (2–80)."
              />
              <SettingsField
                label="Fade forgotten minor facts after (updates)"
                value={String(settings.autoFadeAfterFolds)}
                onChange={(v) => patch({ autoFadeAfterFolds: Number(v) })}
                help="Low-priority facts that haven’t come up for this many memory updates are gently retired."
              />
            </div>

            <div className="space-y-3 border-t border-anima-border/50 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-anima-muted">
                Memory space limits
              </h3>
              <SettingsField
                label="Facts & secrets budget (tokens)"
                value={String(settings.canonTokenBudget)}
                onChange={(v) => patch({ canonTokenBudget: Number(v) })}
                help="Maximum space reserved for saved facts, promises, and secrets in each prompt."
              />
              <SettingsField
                label="Episode summaries budget (tokens)"
                value={String(settings.episodeTokenBudget)}
                onChange={(v) => patch({ episodeTokenBudget: Number(v) })}
                help="Maximum space reserved for past chapter summaries in each prompt."
              />
            </div>

            <div className="space-y-3 border-t border-anima-border/50 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-anima-muted">
                Memory AI sampling
              </h3>
              <SettingsField
                label="Creativity / randomness (Temperature, 0–2)"
                value={String(settings.temperature)}
                onChange={(v) => patch({ temperature: Number(v) })}
                help="Lower values keep memory summaries accurate and consistent (0.3 recommended)."
              />
              <SettingsField
                label="Word variety (Top P, 0–1)"
                value={String(settings.topP)}
                onChange={(v) => patch({ topP: Number(v) })}
                help="Limits word choices to the most likely options (0.95 recommended)."
              />
              <SettingsField
                label="Max output length (tokens)"
                value={String(settings.maxTokens)}
                onChange={(v) => patch({ maxTokens: Number(v) })}
                help="Maximum length allowed for a single background memory update."
              />
            </div>

            <div className="space-y-2 border-t border-anima-border/50 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-anima-muted">
                Custom instructions
              </h3>
              <p className="text-xs text-anima-muted">
                Optional extra guidance included whenever Anima reads new
                messages and updates saved story memory.
              </p>
              <TextArea
                value={settings.customInstructions}
                onChange={(v) => patch({ customInstructions: v })}
                rows={5}
                minHeight={110}
                placeholder="e.g. Always track exact dates, injuries, and currency…"
              />
            </div>
          </div>
        ) : null}
      </section>

      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold hover:bg-anima-gold/10"
        onClick={resetDefaults}
      >
        Reset all memory settings to defaults
      </button>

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
