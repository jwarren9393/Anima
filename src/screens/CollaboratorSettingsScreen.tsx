import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import {
  PresetButton,
  PresetRow,
  PresetSheet,
  SettingsToggle,
} from '../components/PresetPicker'
import { TextArea } from '../components/FormFields'
import { COLLABORATOR_GUIDANCE_PRESETS } from '../models/animaPresets'
import {
  DEFAULT_GUIDANCE_NOTE,
  DEFAULT_NARRATOR_NOTE,
  DEFAULT_ROADWAY_NOTE,
  settingsService,
} from '../services/settingsService'

export function CollaboratorSettingsScreen() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [guidance, setGuidance] = useState(DEFAULT_GUIDANCE_NOTE)
  const [roadway, setRoadway] = useState(DEFAULT_ROADWAY_NOTE)
  const [narrator, setNarrator] = useState(DEFAULT_NARRATOR_NOTE)
  const [enterToSend, setEnterToSend] = useState(true)
  const [autoWrap, setAutoWrap] = useState(true)
  const [presetOpen, setPresetOpen] = useState(false)

  useEffect(() => {
    void (async () => {
      const c = await settingsService.getCollaboratorSettings()
      setGuidance(c.guidanceNote)
      setRoadway(c.roadwayNote)
      setNarrator(c.narratorNote)
      setEnterToSend(await settingsService.getEnterToSend())
      setAutoWrap(await settingsService.getAutoWrapDialogueOnSend())
      setLoading(false)
    })()
  }, [])

  const save = async () => {
    setSaving(true)
    setStatus('')
    try {
      await settingsService.saveCollaboratorSettings({
        guidanceNote: guidance,
        roadwayNote: roadway,
        narratorNote: narrator,
      })
      await settingsService.saveEnterToSend(enterToSend)
      await settingsService.saveAutoWrapDialogueOnSend(autoWrap)
      setStatus('AI collaborator settings saved.')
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
          AI collaborator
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



      <h2 className="text-sm font-semibold text-anima-text">
        Wand guidance note
      </h2>
      <p className="text-xs leading-relaxed text-anima-muted">
        Sent with per-field sparkle wands on character, persona, and World Info
        editors — one field at a time, not full card builds. Creation Center
        brainstorming uses Settings → Creation Center AI (and each workshop&apos;s
        own guidance note). Full character and persona JSON builds use Settings →
        Character &amp; persona builds.
      </p>
      <PresetButton
        label="Guidance presets"
        onClick={() => setPresetOpen(true)}
      />
      <TextArea
        value={guidance}
        onChange={setGuidance}
        rows={6}
        minHeight={140}
        placeholder="How the wand should write…"
      />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() => setGuidance(DEFAULT_GUIDANCE_NOTE)}
      >
        Reset wand note to default
      </button>

      <h2 className="text-sm font-semibold text-anima-text">Chat composer</h2>
      <p className="text-xs text-anima-muted">
        On desktop, Enter can send your message (Shift+Enter for a new line). On
        phone with a hardware keyboard, the same toggle applies.
      </p>
      <SettingsToggle
        label="Enter to send"
        subtitle="Off = Enter always starts a new line. On = Enter sends when typed, or Continue when empty."
        checked={enterToSend}
        onChange={setEnterToSend}
      />
      <SettingsToggle
        label="Auto-wrap dialogue on send"
        subtitle='Wraps plain text in "quotes" on send — *actions* stay as asterisks. No AI, no extra taps.'
        checked={autoWrap}
        onChange={setAutoWrap}
      />
      <p className="text-xs text-anima-muted">
        Always on send: <code className="text-anima-text">--</code> becomes an
        em dash (—), and <code className="text-anima-text">...</code> becomes an
        ellipsis (…). Same rules apply when you edit a message or post a Narrator
        card.
      </p>

      <h2 className="text-sm font-semibold text-anima-text">Roadway / Paths</h2>
      <p className="text-xs text-anima-muted">
        Used by Paths in chat. Asks the AI for several “what could {'{{user}}'}{' '}
        do next?” options you can tap into the composer.
      </p>
      <TextArea
        value={roadway}
        onChange={setRoadway}
        rows={5}
        minHeight={120}
        placeholder="How Paths should brainstorm…"
      />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() => setRoadway(DEFAULT_ROADWAY_NOTE)}
      >
        Reset Roadway note to default
      </button>

      <h2 className="text-sm font-semibold text-anima-text">Narrator</h2>
      <p className="text-xs text-anima-muted">
        Used when you tap Narrator in chat (not Creation Center). Steers
        AI-generated omniscient scene lines.
      </p>
      <TextArea
        value={narrator}
        onChange={setNarrator}
        rows={5}
        minHeight={120}
        placeholder="How the Narrator should write…"
      />
      <button
        type="button"
        className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
        onClick={() => setNarrator(DEFAULT_NARRATOR_NOTE)}
      >
        Reset Narrator note to default
      </button>

      <p className="text-xs text-anima-muted">
        Wand, Paths, and Narrator use your main chat model and generation
        parameters from Settings → Generation parameters. Workshop brainstorming
        is configured under Settings → Creation Center AI.
      </p>

      {presetOpen ? (
        <PresetSheet
          title="Guidance presets"
          onClose={() => setPresetOpen(false)}
        >
          {COLLABORATOR_GUIDANCE_PRESETS.map((p) => (
            <PresetRow
              key={p.id}
              name={p.name}
              description={p.description}
              onClick={() => {
                setGuidance(p.text)
                setPresetOpen(false)
              }}
            />
          ))}
        </PresetSheet>
      ) : null}
    </div>
  )
}
