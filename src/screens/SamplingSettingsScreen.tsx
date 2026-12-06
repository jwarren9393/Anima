import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link } from 'react-router-dom'
import {
  PresetButton,
  PresetRow,
  PresetSheet,
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import {
  CONTEXT_SIZE_PRESETS,
  FIELD_HELP,
  SAMPLING_PRESETS,
} from '../models/animaPresets'
import {
  settingsService,
  type ContextSettings,
  type SamplingSettings,
} from '../services/settingsService'

export function SamplingSettingsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [presetOpen, setPresetOpen] = useState(false)
  const [contextPresetOpen, setContextPresetOpen] = useState(false)
  const [activePreset, setActivePreset] = useState<string | null>(null)
  const [activeContextPreset, setActiveContextPreset] = useState<string | null>(
    null,
  )

  const [temperature, setTemperature] = useState('0.8')
  const [topP, setTopP] = useState('0.95')
  const [maxTokens, setMaxTokens] = useState('')
  const [frequencyPenalty, setFrequencyPenalty] = useState('0')
  const [presencePenalty, setPresencePenalty] = useState('0')
  const [repetitionPenalty, setRepetitionPenalty] = useState('')
  const [historyBudget, setHistoryBudget] = useState('4096')
  const [autoSummarize, setAutoSummarize] = useState(false)
  const [summarizeEvery, setSummarizeEvery] = useState('20')
  const [keepRecent, setKeepRecent] = useState('10')

  const applySampling = (s: SamplingSettings) => {
    setTemperature(String(s.temperature))
    setTopP(String(s.topP))
    setMaxTokens(s.maxTokens == null ? '' : String(s.maxTokens))
    setFrequencyPenalty(String(s.frequencyPenalty))
    setPresencePenalty(String(s.presencePenalty))
    setRepetitionPenalty(
      s.repetitionPenalty == null ? '' : String(s.repetitionPenalty),
    )
  }

  const applyContext = (c: ContextSettings) => {
    setHistoryBudget(String(c.historyTokenBudget))
    setAutoSummarize(c.autoSummarize)
    setSummarizeEvery(String(c.summarizeEvery))
    setKeepRecent(String(c.summarizeKeepRecent))
  }

  useEffect(() => {
    void (async () => {
      applySampling(await settingsService.getSampling())
      applyContext(await settingsService.getContextSettings())
      setLoading(false)
    })()
  }, [])

  const save = async () => {
    setError('')
    setStatus('')
    const temp = Number(temperature)
    const tp = Number(topP)
    const freq = Number(frequencyPenalty)
    const pres = Number(presencePenalty)
    const maxRaw = maxTokens.trim()
    const maxParsed = maxRaw === '' ? undefined : Number(maxRaw)
    if (maxRaw && (!Number.isFinite(maxParsed) || (maxParsed ?? 0) <= 0)) {
      setError('Max tokens must be a positive number, or blank.')
      return
    }
    const repRaw = repetitionPenalty.trim()
    const repParsed = repRaw === '' ? undefined : Number(repRaw)
    if (repRaw && (!Number.isFinite(repParsed) || (repParsed ?? 0) < -2 || (repParsed ?? 0) > 2)) {
      setError('Repetition penalty must be between -2 and 2, or blank.')
      return
    }
    const history = Number(historyBudget)
    if (!Number.isFinite(history) || history < 512 || history > 32000) {
      setError('Context tokens must be between 512 and 32000.')
      return
    }
    const every = Number(summarizeEvery)
    if (!Number.isFinite(every) || every < 5 || every > 100) {
      setError('Summarize every must be between 5 and 100 messages.')
      return
    }
    const keep = Number(keepRecent)
    if (!Number.isFinite(keep) || keep < 4 || keep > 40) {
      setError('Keep recent must be between 4 and 40 messages.')
      return
    }

    setSaving(true)
    try {
      await settingsService.saveSampling({
        temperature: Math.min(2, Math.max(0, Number.isFinite(temp) ? temp : 0.8)),
        topP: Math.min(1, Math.max(0, Number.isFinite(tp) ? tp : 0.95)),
        maxTokens: maxParsed,
        frequencyPenalty: Math.min(
          2,
          Math.max(-2, Number.isFinite(freq) ? freq : 0),
        ),
        presencePenalty: Math.min(
          2,
          Math.max(-2, Number.isFinite(pres) ? pres : 0),
        ),
        repetitionPenalty: repParsed,
      })
      await settingsService.saveContextSettings({
        historyTokenBudget: history,
        autoSummarize,
        summarizeEvery: every,
        summarizeKeepRecent: keep,
      })
      setStatus('Generation & context settings saved.')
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
        <Link
          to="/settings"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          Generation parameters
        </h1>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        These knobs shape how NanoGPT writes in every chat. Start with a preset,
        then tweak one number at a time. Context size and summarization are
        global too — they apply to all chats.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <PresetButton
        label="Load a generation preset"
        onClick={() => setPresetOpen(true)}
      />
      {activePreset ? (
        <p className="text-xs text-anima-muted">
          Last loaded: {activePreset} (save to keep)
        </p>
      ) : null}

      <h2 className="text-sm font-semibold text-anima-text">Core</h2>
      <SettingsField
        label="Temperature (0–2)"
        value={temperature}
        onChange={setTemperature}
        help={FIELD_HELP.temperature}
      />
      <SettingsField
        label="Top P (0–1)"
        value={topP}
        onChange={setTopP}
        help={FIELD_HELP.topP}
      />
      <SettingsField
        label="Max tokens (optional)"
        value={maxTokens}
        onChange={setMaxTokens}
        help={FIELD_HELP.maxTokens}
      />

      <h2 className="text-sm font-semibold text-anima-text">Penalties</h2>
      <SettingsField
        label="Frequency penalty (-2–2)"
        value={frequencyPenalty}
        onChange={setFrequencyPenalty}
        help={FIELD_HELP.frequencyPenalty}
      />
      <SettingsField
        label="Presence penalty (-2–2)"
        value={presencePenalty}
        onChange={setPresencePenalty}
        help={FIELD_HELP.presencePenalty}
      />
      <SettingsField
        label="Repetition penalty (optional)"
        value={repetitionPenalty}
        onChange={setRepetitionPenalty}
        help={FIELD_HELP.repetitionPenalty}
      />

      <h2 className="text-sm font-semibold text-anima-text">
        Context size (tokens)
      </h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        {FIELD_HELP.contextMaxHistory}
      </p>
      <PresetButton
        label="Context size presets"
        onClick={() => setContextPresetOpen(true)}
      />
      {activeContextPreset ? (
        <p className="text-xs text-anima-muted">
          Last loaded: {activeContextPreset} (save to keep)
        </p>
      ) : null}
      <SettingsField
        label="History token budget (512–32000)"
        value={historyBudget}
        onChange={setHistoryBudget}
        help="Exact token budget for recent chat history. Presets fill this for you (2K / 4K / 8K / 16K)."
      />

      <h2 className="text-sm font-semibold text-anima-text">
        Memory summarization
      </h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        {FIELD_HELP.autoSummarize}
      </p>
      <SettingsToggle
        label="Auto-summarize long chats"
        subtitle="Updates each chat’s Memory summary after enough new messages"
        checked={autoSummarize}
        onChange={setAutoSummarize}
      />
      <SettingsField
        label="Summarize every N messages (5–100)"
        value={summarizeEvery}
        onChange={setSummarizeEvery}
        help={FIELD_HELP.summarizeEvery}
      />
      <SettingsField
        label="Keep recent raw messages (4–40)"
        value={keepRecent}
        onChange={setKeepRecent}
        help={FIELD_HELP.summarizeKeepRecent}
      />

      {presetOpen ? (
        <PresetSheet
          title="Generation presets"
          subtitle="Load all knobs at once"
          onClose={() => setPresetOpen(false)}
        >
          {SAMPLING_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                applySampling(p.settings)
                setActivePreset(p.name)
                setPresetOpen(false)
                setStatus(`Loaded “${p.name}”. Tap Save to keep it.`)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}

      {contextPresetOpen ? (
        <PresetSheet
          title="Context size presets"
          onClose={() => setContextPresetOpen(false)}
        >
          {CONTEXT_SIZE_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                setHistoryBudget(String(p.historyTokenBudget))
                setActiveContextPreset(p.name)
                setContextPresetOpen(false)
                setStatus(`Context set to “${p.name}”. Tap Save to keep it.`)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}
    </div>
  )
}
