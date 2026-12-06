import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link } from 'react-router-dom'
import {
  PresetButton,
  PresetRow,
  PresetSheet,
} from '../components/PresetPicker'
import { TextArea } from '../components/FormFields'
import {
  POST_HISTORY_PRESETS,
  SYSTEM_PROMPT_PRESETS,
} from '../models/animaPresets'
import { settingsService } from '../services/settingsService'

export function GlobalChatPromptsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [postHistory, setPostHistory] = useState('')
  const [systemPresetOpen, setSystemPresetOpen] = useState(false)
  const [postPresetOpen, setPostPresetOpen] = useState(false)

  useEffect(() => {
    void (async () => {
      const s = await settingsService.getGlobalChatPromptSettings()
      setSystemPrompt(s.systemPrompt)
      setPostHistory(s.postHistoryInstructions)
      setLoading(false)
    })()
  }, [])

  const save = async () => {
    setSaving(true)
    setStatus('')
    try {
      await settingsService.saveGlobalChatPromptSettings({
        systemPrompt,
        postHistoryInstructions: postHistory,
      })
      setStatus('Global chat prompts saved.')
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
          Global chat prompts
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
        These apply to every chat and merge with each character card. Card fields
        are kept — global text is added on top. Per-chat Author&apos;s Note still
        applies too. Supports {'{{user}}'} and {'{{char}}'}.
      </p>

      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <h2 className="text-sm font-semibold text-anima-text">
        Global system prompt
      </h2>
      <p className="text-xs text-anima-muted">
        Added to the system message on every reply (after the card and your
        persona). Same role as a card&apos;s System prompt field.
      </p>
      <PresetButton
        label="System prompt presets"
        onClick={() => setSystemPresetOpen(true)}
      />
      <TextArea
        value={systemPrompt}
        onChange={setSystemPrompt}
        rows={6}
        placeholder="Formatting rules, roleplay style, etc."
        minHeight={140}
      />

      <h2 className="text-sm font-semibold text-anima-text">
        Global post-history
      </h2>
      <p className="text-xs text-anima-muted">
        Injected after chat history each turn — before the card&apos;s
        Post-history instructions and this chat&apos;s Author&apos;s Note.
      </p>
      <PresetButton
        label="Post-history presets"
        onClick={() => setPostPresetOpen(true)}
      />
      <TextArea
        value={postHistory}
        onChange={setPostHistory}
        rows={6}
        placeholder="Reminders after history…"
        minHeight={140}
      />

      <button
        type="button"
        className="w-full rounded-xl border border-anima-border py-2.5 text-sm text-anima-muted hover:bg-white/5"
        onClick={() => {
          setSystemPrompt('')
          setPostHistory('')
        }}
      >
        Clear both fields
      </button>

      {systemPresetOpen ? (
        <PresetSheet
          title="System prompt presets"
          onClose={() => setSystemPresetOpen(false)}
        >
          {SYSTEM_PROMPT_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                setSystemPrompt(p.text)
                setSystemPresetOpen(false)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}

      {postPresetOpen ? (
        <PresetSheet
          title="Post-history presets"
          onClose={() => setPostPresetOpen(false)}
        >
          {POST_HISTORY_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                setPostHistory(p.text)
                setPostPresetOpen(false)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}
    </div>
  )
}
