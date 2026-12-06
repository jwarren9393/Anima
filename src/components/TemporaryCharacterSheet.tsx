import { useState } from 'react'
import type { Character } from '../models/character'
import { characterService } from '../services/characterService'
import { AutoGrowTextarea } from './AutoGrowTextarea'

/** Quick-create a lightweight NPC for the current scene. */
export function TemporaryCharacterSheet({
  onCreated,
  onClose,
}: {
  onCreated: (character: Character) => void | Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Name is required.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await characterService.createTemporary(trimmed, note)
      await onCreated(created)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create character')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-2xl border border-anima-border bg-anima-surface p-4 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-anima-text">
          Temporary character
        </h2>
        <p className="mt-1 text-xs text-anima-muted">
          Quick NPC for this story. Saved with a Temporary badge — promote to a
          full card anytime from Characters.
        </p>
        {error ? (
          <p className="mt-2 text-sm text-anima-danger">{error}</p>
        ) : null}
        <label className="mt-3 block text-xs text-anima-muted">Name</label>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Tavern keeper"
          className="mt-1 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
        />
        <label className="mt-3 block text-xs text-anima-muted">
          Quick note (optional)
        </label>
        <AutoGrowTextarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          minRows={3}
          maxRows={10}
          placeholder="Gruff dockhand, knows the harbor routes…"
          className="mt-1 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
        />
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {busy ? 'Saving…' : 'Add temporary character'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl py-2 text-sm text-anima-muted hover:bg-white/5"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
