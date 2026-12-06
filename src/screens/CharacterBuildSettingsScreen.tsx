import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link } from 'react-router-dom'
import { TextArea } from '../components/FormFields'
import {
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import {
  DEFAULT_CHARACTER_BUILD,
  settingsService,
} from '../services/settingsService'

export function CharacterBuildSettingsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [useMain, setUseMain] = useState(true)
  const [modelId, setModelId] = useState('')
  const [maxTokens, setMaxTokens] = useState(
    String(DEFAULT_CHARACTER_BUILD.maxTokens),
  )
  const [temperature, setTemperature] = useState(
    String(DEFAULT_CHARACTER_BUILD.temperature),
  )
  const [topP, setTopP] = useState(String(DEFAULT_CHARACTER_BUILD.topP))
  const [promptNote, setPromptNote] = useState(
    DEFAULT_CHARACTER_BUILD.promptNote,
  )
  const [personaPromptNote, setPersonaPromptNote] = useState(
    DEFAULT_CHARACTER_BUILD.personaPromptNote,
  )

  useEffect(() => {
    void (async () => {
      const s = await settingsService.getCharacterBuildSettings()
      setUseMain(s.useMainChatModel)
      setModelId(s.modelId)
      setMaxTokens(String(s.maxTokens))
      setTemperature(String(s.temperature))
      setTopP(String(s.topP))
      setPromptNote(s.promptNote)
      setPersonaPromptNote(s.personaPromptNote)
      setLoading(false)
    })()
  }, [])

  const save = async () => {
    setError('')
    setStatus('')
    const max = Number(maxTokens)
    const temp = Number(temperature)
    const tp = Number(topP)
    if (!Number.isFinite(max) || !Number.isFinite(temp) || !Number.isFinite(tp)) {
      setError('Check max tokens, temperature, and top P are numbers.')
      return
    }
    setSaving(true)
    try {
      await settingsService.saveCharacterBuildSettings({
        useMainChatModel: useMain,
        modelId,
        maxTokens: Math.min(8192, Math.max(256, Math.round(max))),
        temperature: Math.min(2, Math.max(0, temp)),
        topP: Math.min(1, Math.max(0, tp)),
        promptNote,
        personaPromptNote,
      })
      setStatus('Character & persona build settings saved.')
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
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold text-anima-text">
          Character &amp; persona builds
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
        One place for full JSON card generation: character cards and user
        personas from Creation Center, chat import, and the AI builders on the
        character/persona editors. Field wands use Settings → AI collaborator
        instead.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <h2 className="text-sm font-semibold text-anima-text">Model</h2>
      <p className="text-xs text-anima-muted">
        Shared by character and persona builds — separate from your main chat
        model. Copy a model id from Settings → API &amp; connection.
      </p>
      <SettingsToggle
        label="Use main chat model"
        subtitle="When off, the model id below is used for all card builds."
        checked={useMain}
        onChange={setUseMain}
      />
      <SettingsField
        label="Build model id"
        value={modelId}
        onChange={setModelId}
        placeholder="e.g. openai/gpt-4o-mini"
      />
      {useMain ? (
        <p className="text-xs text-anima-muted">
          Currently using the main chat model (field above ignored until you
          turn the toggle off).
        </p>
      ) : null}

      <h2 className="text-sm font-semibold text-anima-text">
        Generation parameters
      </h2>
      <p className="text-xs text-anima-muted">
        Shared max tokens, temperature, and top P for character and persona JSON
        builds — not normal chat, wands, or Paths.
      </p>
      <SettingsField
        label="Max tokens"
        value={maxTokens}
        onChange={setMaxTokens}
      />
      <SettingsField
        label="Temperature"
        value={temperature}
        onChange={setTemperature}
      />
      <SettingsField label="Top P" value={topP} onChange={setTopP} />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() => {
          setMaxTokens(String(DEFAULT_CHARACTER_BUILD.maxTokens))
          setTemperature(String(DEFAULT_CHARACTER_BUILD.temperature))
          setTopP(String(DEFAULT_CHARACTER_BUILD.topP))
        }}
      >
        Reset sampling to defaults
      </button>

      <h2 className="text-sm font-semibold text-anima-text">
        Character build prompt
      </h2>
      <p className="text-xs text-anima-muted">
        Extra instructions for full character card JSON generation.
      </p>
      <TextArea
        value={promptNote}
        onChange={setPromptNote}
        rows={8}
        minHeight={160}
      />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() => setPromptNote(DEFAULT_CHARACTER_BUILD.promptNote)}
      >
        Reset character prompt to default
      </button>

      <h2 className="text-sm font-semibold text-anima-text">
        Persona build prompt
      </h2>
      <p className="text-xs text-anima-muted">
        Extra instructions for full persona JSON generation.
      </p>
      <TextArea
        value={personaPromptNote}
        onChange={setPersonaPromptNote}
        rows={8}
        minHeight={160}
      />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() =>
          setPersonaPromptNote(DEFAULT_CHARACTER_BUILD.personaPromptNote)
        }
      >
        Reset persona prompt to default
      </button>
    </div>
  )
}
