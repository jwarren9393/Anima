import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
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
import {
  DEFAULT_RP_STYLE,
  promptStackSummaryPlainEnglish,
  RP_STYLE_BALANCE_META,
  type RpStyleBalance,
  type RpStyleSettings,
} from '../services/rpStyleService'

const selectClass =
  'w-full rounded-xl border border-anima-gold/35 bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold'

export function GlobalChatPromptsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [postHistory, setPostHistory] = useState('')
  const [rpStyle, setRpStyle] = useState<RpStyleSettings>(DEFAULT_RP_STYLE)
  const [systemPresetOpen, setSystemPresetOpen] = useState(false)
  const [postPresetOpen, setPostPresetOpen] = useState(false)

  useEffect(() => {
    void (async () => {
      const [s, style] = await Promise.all([
        settingsService.getGlobalChatPromptSettings(),
        settingsService.getRpStyleSettings(),
      ])
      setSystemPrompt(s.systemPrompt)
      setPostHistory(s.postHistoryInstructions)
      setRpStyle(style)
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
      await settingsService.saveRpStyleSettings(rpStyle)
      setStatus('Global chat prompts & RP style saved.')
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
      {status ? (
        <p className="mt-1.5 text-xs text-anima-gold">{status}</p>
      ) : null}
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        These apply to every chat and merge with each character card. Card fields
        are kept — global text is added on top. Per-chat Author&apos;s Note and
        Manage cast RP style overrides still apply. Supports {'{{user}}'} and{' '}
        {'{{char}}'}.
      </p>



      <h2 className="text-sm font-semibold text-anima-text">
        Prompt stack (plain English)
      </h2>
      <pre className="whitespace-pre-wrap rounded-xl border border-anima-border bg-anima-panel/60 p-3 text-xs leading-relaxed text-anima-muted">
        {promptStackSummaryPlainEnglish()}
      </pre>

      <h2 className="text-sm font-semibold text-anima-text">RP style defaults</h2>
      <p className="text-xs text-anima-muted">
        One consolidated style block is injected in post-history (dialogue balance
        + anti-OOC). Chats can override these in Manage cast.
      </p>
      <label className="block text-xs text-anima-muted">
        Dialogue vs narration
      </label>
      <select
        className={selectClass}
        value={rpStyle.balance}
        onChange={(e) =>
          setRpStyle((prev) => ({
            ...prev,
            balance: e.target.value as RpStyleBalance,
          }))
        }
      >
        {RP_STYLE_BALANCE_META.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} — {m.description}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-sm text-anima-text">
        <input
          type="checkbox"
          checked={rpStyle.strictAntiOoc}
          onChange={(e) =>
            setRpStyle((prev) => ({
              ...prev,
              strictAntiOoc: e.target.checked,
            }))
          }
          className="rounded border-anima-border"
        />
        Strict anti-OOC (stay in fiction; no AI lectures)
      </label>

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
        Competing RULE/LAW style copies are deduped against the built-in RP
        style block.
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
          setRpStyle(DEFAULT_RP_STYLE)
        }}
      >
        Clear prompts & reset RP style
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
