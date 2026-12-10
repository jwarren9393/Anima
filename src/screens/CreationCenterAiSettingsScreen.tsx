import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { SharedModalSheet } from '../components/SharedModalSheet'
import {
  PresetButton,
  PresetRow,
  PresetSheet,
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import {
  CONTEXT_SIZE_PRESETS,
  CREATION_CENTER_REPLY_PRESETS,
} from '../models/animaPresets'
import {
  DEFAULT_CREATION_CENTER_AI,
  settingsService,
  type CreationCenterAiSettings,
  type CreationCenterReplyLength,
} from '../services/settingsService'
import {
  buildCreationCenterSettingsContextLines,
  estimateWorkshopContext,
} from '../services/contextEstimateService'
import { workshopService } from '../services/workshopService'
import { readComposerDraft } from '../utils/composerDraft'
import { pushReturnNav } from '../utils/settingsNav'

export function CreationCenterAiSettingsScreen() {
  const location = useLocation()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [justSaved, setJustSaved] = useState(false)
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<CreationCenterAiSettings>(
    DEFAULT_CREATION_CENTER_AI,
  )
  const [replyOpen, setReplyOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [estimateSheet, setEstimateSheet] = useState<{
    title: string
    lines: string[]
  } | null>(null)

  useEffect(() => {
    void (async () => {
      setSettings(await settingsService.getCreationCenterAiSettings())
      setLoading(false)
    })()
  }, [])

  const patch = (partial: Partial<CreationCenterAiSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }))
  }

  const applyReplyPreset = (id: CreationCenterReplyLength) => {
    const preset = CREATION_CENTER_REPLY_PRESETS.find((p) => p.id === id)
    if (!preset) return
    patch({
      replyLength: preset.id,
      maxTokens: preset.maxTokens,
      temperature: preset.temperature,
      topP: preset.topP,
      frequencyPenalty: preset.frequencyPenalty,
      presencePenalty: preset.presencePenalty,
    })
    setReplyOpen(false)
    setStatus(`Applied ${preset.name} reply length.`)
  }

  const save = async () => {
    setError('')
    setStatus('')
    const max = settings.maxTokens
    if (
      !Number.isFinite(settings.temperature) ||
      !Number.isFinite(settings.topP) ||
      (max != null && (!Number.isFinite(max) || max < 64))
    ) {
      setError('Check temperature, top P, and max tokens.')
      return
    }
    setSaving(true)
    try {
      await settingsService.saveCreationCenterAiSettings({
        ...settings,
        temperature: Math.min(2, Math.max(0, settings.temperature)),
        topP: Math.min(1, Math.max(0, settings.topP)),
        maxTokens:
          max == null
            ? null
            : Math.min(8192, Math.max(64, Math.round(max))),
        frequencyPenalty: Math.min(
          2,
          Math.max(0, settings.frequencyPenalty),
        ),
        presencePenalty: Math.min(2, Math.max(0, settings.presencePenalty)),
        historyTokenBudget: Math.min(
          24576,
          Math.max(512, Math.round(settings.historyTokenBudget)),
        ),
        modelId: settings.modelId.trim(),
      })
      setStatus('Creation Center AI settings saved.')
      setJustSaved(true)
      window.setTimeout(() => setJustSaved(false), 2200)
    } finally {
      setSaving(false)
    }
  }

  const openContextEstimate = async () => {
    const lastId = await workshopService.getLastOpenedId()
    const ws = lastId ? await workshopService.getById(lastId) : null
    if (ws) {
      const draft = readComposerDraft(`anima:workshop_composer:${ws.id}`)
      const est = await estimateWorkshopContext(ws, draft)
      setEstimateSheet({
        title: `Context estimate · ${ws.title}`,
        lines: est.lines,
      })
      return
    }
    const fallback = await buildCreationCenterSettingsContextLines()
    setEstimateSheet({
      title: 'Context estimate',
      lines: fallback.lines,
    })
  }

  if (loading) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  const replyLabel =
    CREATION_CENTER_REPLY_PRESETS.find((p) => p.id === settings.replyLength)
      ?.name ?? 'Normal'

  return (
    <div className="space-y-5 pb-24">
      <StickyPageHeader>
        <header className="flex items-center gap-2">
          <SettingsBackLink />
          <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-anima-text">
            Creation Center AI
          </h1>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="shrink-0 rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {saving ? 'Saving…' : justSaved ? 'Saved ✓' : 'Save'}
          </button>
        </header>
        {status ? (
          <p className="mt-1.5 text-xs text-anima-gold">{status}</p>
        ) : null}
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        Dedicated model and sampling for Creation Center brainstorming — separate
        from main chat and from full card JSON builds. Per-workshop guidance and
        World Summary live inside each workshop menu.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      <h2 className="text-sm font-semibold text-anima-text">Model</h2>
      <SettingsToggle
        label="Use main chat model"
        subtitle="When off, the model id below is used for workshop brainstorm turns."
        checked={settings.useMainChatModel}
        onChange={(v) => patch({ useMainChatModel: v })}
      />
      <SettingsField
        label="Creation Center model id"
        value={settings.modelId}
        onChange={(v) => patch({ modelId: v })}
        placeholder="provider/model (when not using main)"
        disabled={settings.useMainChatModel}
      />
      <p className="text-xs text-anima-muted">
        Copy a model id from{' '}
        <Link
          to="/settings/api"
          className="text-anima-gold underline"
          state={pushReturnNav(location.state, '/settings/creation-center/ai')}
        >
          Settings → API &amp; connection
        </Link>
        .
      </p>

      <h2 className="text-sm font-semibold text-anima-text">Reply length</h2>
      <p className="text-xs text-anima-muted">
        Sets token ceiling and steers how long the collaborator writes.
        Current: <span className="text-anima-text">{replyLabel}</span>
      </p>
      <PresetButton
        label="Short / Normal / Long"
        onClick={() => setReplyOpen(true)}
      />

      <h2 className="text-sm font-semibold text-anima-text">Sampling</h2>
      <SettingsField
        label="Temperature"
        value={String(settings.temperature)}
        onChange={(v) => patch({ temperature: Number(v) })}
        inputMode="decimal"
      />
      <SettingsField
        label="Top P"
        value={String(settings.topP)}
        onChange={(v) => patch({ topP: Number(v) })}
        inputMode="decimal"
      />
      <SettingsField
        label="Max tokens"
        value={settings.maxTokens == null ? '' : String(settings.maxTokens)}
        onChange={(v) =>
          patch({
            maxTokens: v.trim() === '' ? null : Number(v),
          })
        }
        inputMode="numeric"
        placeholder="e.g. 700"
      />
      <SettingsField
        label="Frequency penalty"
        value={String(settings.frequencyPenalty)}
        onChange={(v) => patch({ frequencyPenalty: Number(v) })}
        inputMode="decimal"
      />
      <SettingsField
        label="Presence penalty"
        value={String(settings.presencePenalty)}
        onChange={(v) => patch({ presencePenalty: Number(v) })}
        inputMode="decimal"
      />

      <h2 className="text-sm font-semibold text-anima-text">Context limit</h2>
      <p className="text-xs text-anima-muted">
        How much workshop history is sent each turn (~
        {settings.historyTokenBudget} tokens). Older turns drop first.
      </p>
      <PresetButton
        label="Context size presets"
        onClick={() => setContextOpen(true)}
      />
      <SettingsField
        label="History token budget"
        value={String(settings.historyTokenBudget)}
        onChange={(v) => patch({ historyTokenBudget: Number(v) })}
        inputMode="numeric"
      />

      <h2 className="text-sm font-semibold text-anima-text">World Summary</h2>
      <SettingsToggle
        label="Inject World Summary into workshop turns"
        subtitle="When on, each brainstorm turn includes the workshop's World Summary in the system prompt. Edit or generate the summary from a workshop → ⋮ → World summary…"
        checked={settings.injectWorldSummary}
        onChange={(v) => patch({ injectWorldSummary: v })}
      />
      <SettingsToggle
        label="Auto-update World Summary on overflow"
        subtitle="When older messages fall outside the history budget, automatically fold them into World Summary in the background."
        checked={settings.autoUpdateWorldSummary}
        onChange={(v) => patch({ autoUpdateWorldSummary: v })}
      />

      <h2 className="text-sm font-semibold text-anima-text">Workshop guidance</h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        Each workshop has its own guidance note (
        <code className="text-anima-text">workshopGuidanceNote</code>
        ). Open a workshop → ⋮ → Workshop guidance… to edit it. That note is
        separate from Settings → AI collaborator (field wands / Paths /
        Narrator).
      </p>

      <h2 className="text-sm font-semibold text-anima-text">
        Context estimate
      </h2>
      <button
        type="button"
        onClick={() => void openContextEstimate()}
        className="block w-full rounded-xl border border-anima-border px-3 py-2.5 text-left text-sm text-anima-gold hover:bg-white/[0.03]"
      >
        View Creation Center context estimate →
      </button>

      <h2 className="text-sm font-semibold text-anima-text">
        Related worldbuilding
      </h2>
      <div className="space-y-2">
        <Link
          to="/settings/character-builds"
          state={pushReturnNav(location.state, '/settings/creation-center/ai')}
          className="block rounded-xl border border-anima-border px-3 py-2.5 text-sm text-anima-gold hover:bg-white/[0.03]"
        >
          Character &amp; persona builds →
        </Link>
        <Link
          to="/settings/lore"
          state={pushReturnNav(location.state, '/settings/creation-center/ai')}
          className="block rounded-xl border border-anima-border px-3 py-2.5 text-sm text-anima-gold hover:bg-white/[0.03]"
        >
          World Info &amp; lore →
        </Link>
        <Link
          to="/settings/creation-center"
          state={pushReturnNav(location.state, '/settings/creation-center/ai')}
          className="block rounded-xl border border-anima-border px-3 py-2.5 text-sm text-anima-gold hover:bg-white/[0.03]"
        >
          Workshop list →
        </Link>
      </div>

      {estimateSheet ? (
        <SharedModalSheet
          title={estimateSheet.title}
          onClose={() => setEstimateSheet(null)}
          size="md"
        >
          <ul className="space-y-2 px-1 py-1 text-sm text-anima-text">
            {estimateSheet.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </SharedModalSheet>
      ) : null}

      {replyOpen ? (
        <PresetSheet
          title="Reply length"
          subtitle="Applies token ceiling and prompt guidance."
          onClose={() => setReplyOpen(false)}
        >
          {CREATION_CENTER_REPLY_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => applyReplyPreset(p.id)}
            />
          ))}
        </PresetSheet>
      ) : null}

      {contextOpen ? (
        <PresetSheet
          title="Context size"
          onClose={() => setContextOpen(false)}
        >
          {CONTEXT_SIZE_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                patch({ historyTokenBudget: p.historyTokenBudget })
                setContextOpen(false)
                setStatus(`Context budget set to ${p.historyTokenBudget}.`)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}
    </div>
  )
}
