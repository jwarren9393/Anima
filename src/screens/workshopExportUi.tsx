import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { entryDisplayLabel, type Lorebook } from '../models/lorebook'
import type { Character } from '../models/character'
import type { WorkshopCharacterCandidate } from '../services/worldWorkshopBuilder'
import { UiIcon } from '../components/UiIcon'

export function ModalShell({
  title,
  children,
  onClose,
}: {
  title: string
  children: ReactNode
  onClose?: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-anima-border bg-anima-surface p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold text-anima-text">{title}</h2>
          {onClose ? (
            <button
              type="button"
              className="rounded-full px-2 py-1 text-sm text-anima-muted hover:text-anima-text"
              onClick={onClose}
              aria-label="Close"
            >
              <UiIcon icon={X} size={16} />
            </button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  )
}

export function LorebookReviewSheet({
  book,
  isUpdate,
  busy,
  onCancel,
  onConfirm,
}: {
  book: Lorebook
  isUpdate: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <ModalShell
      title={isUpdate ? 'Review lorebook update' : 'Review new lorebook'}
      onClose={busy ? undefined : onCancel}
    >
      <p className="mb-2 text-sm text-anima-text">
        <span className="font-medium">{book.name || 'Workshop lorebook'}</span>
        {book.description?.trim() ? (
          <span className="text-anima-muted"> — {book.description.trim()}</span>
        ) : null}
      </p>
      <p className="mb-3 text-xs text-anima-muted">
        {book.entries.length} entries · save only if this looks right
      </p>
      <ul className="mb-4 max-h-56 space-y-1.5 overflow-y-auto text-sm text-anima-text">
        {book.entries.map((entry, i) => (
          <li
            key={`${entry.id ?? i}-${entryDisplayLabel(entry)}`}
            className="rounded-lg border border-anima-border/70 px-2.5 py-1.5"
          >
            <div className="font-medium">{entryDisplayLabel(entry)}</div>
            <div className="text-[11px] text-anima-muted">
              {entry.keys.slice(0, 4).join(', ') || 'no keys'}
              {entry.constant ? ' · always-on' : ''}
            </div>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-full px-4 py-2 text-sm text-anima-muted disabled:opacity-40"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={onConfirm}
        >
          {busy ? 'Saving…' : isUpdate ? 'Save update' : 'Save lorebook'}
        </button>
      </div>
    </ModalShell>
  )
}

export function CharacterPickSheet({
  candidates,
  libraryNames,
  busy,
  onCancel,
  onContinue,
}: {
  candidates: WorkshopCharacterCandidate[]
  libraryNames: Set<string>
  busy: boolean
  onCancel: () => void
  onContinue: (
    selected: WorkshopCharacterCandidate[],
    depth: 'standard' | 'enrich',
  ) => void
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    for (const c of candidates) {
      const key = c.name.toLowerCase()
      init[key] = !libraryNames.has(key)
    }
    return init
  })
  const [depth, setDepth] = useState<'standard' | 'enrich'>('standard')

  const chosen = candidates.filter((c) => selected[c.name.toLowerCase()])

  return (
    <ModalShell title="Create AI characters" onClose={busy ? undefined : onCancel}>
      <p className="mb-3 text-xs text-anima-muted">
        Names already in your library start unchecked — selecting one creates a
        new card (never overwrites).
      </p>
      <ul className="mb-3 max-h-52 space-y-2 overflow-y-auto">
        {candidates.map((c) => {
          const key = c.name.toLowerCase()
          const inLib = libraryNames.has(key)
          return (
            <li key={key}>
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-anima-border/70 px-2.5 py-2 text-sm hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!!selected[key]}
                  disabled={busy}
                  onChange={(e) =>
                    setSelected((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                />
                <span>
                  <span className="font-medium text-anima-text">{c.name}</span>
                  {inLib ? (
                    <span className="ml-1 text-[10px] text-anima-muted">
                      (library)
                    </span>
                  ) : null}
                  {c.summary ? (
                    <span className="mt-0.5 block text-xs text-anima-muted">
                      {c.summary}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <div className="mb-4 space-y-1 text-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-anima-muted">
          Detail
        </p>
        <label className="flex items-center gap-2 text-anima-text">
          <input
            type="radio"
            name="mergeDepth"
            checked={depth === 'standard'}
            onChange={() => setDepth('standard')}
            disabled={busy}
          />
          Standard
        </label>
        <label className="flex items-center gap-2 text-anima-text">
          <input
            type="radio"
            name="mergeDepth"
            checked={depth === 'enrich'}
            onChange={() => setDepth('enrich')}
            disabled={busy}
          />
          Add more workshop details
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-full px-4 py-2 text-sm text-anima-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !chosen.length}
          className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={() => onContinue(chosen, depth)}
        >
          Generate {chosen.length || ''}
        </button>
      </div>
    </ModalShell>
  )
}

export function CharacterReviewSheet({
  character,
  index,
  total,
  busy,
  onSkip,
  onSave,
}: {
  character: Character
  index: number
  total: number
  busy: boolean
  onSkip: () => void
  onSave: () => void
}) {
  return (
    <ModalShell
      title={`Review character ${index + 1} of ${total}`}
      onClose={busy ? undefined : onSkip}
    >
      <h3 className="mb-1 text-base font-semibold text-anima-gold">
        {character.name}
      </h3>
      <div className="mb-4 max-h-64 space-y-2 overflow-y-auto text-sm text-anima-text">
        {character.description?.trim() ? (
          <p>
            <span className="text-xs uppercase text-anima-muted">Description</span>
            <br />
            {character.description}
          </p>
        ) : null}
        {character.personality?.trim() ? (
          <p>
            <span className="text-xs uppercase text-anima-muted">Personality</span>
            <br />
            {character.personality}
          </p>
        ) : null}
        {character.mesExample?.trim() ? (
          <p className="whitespace-pre-wrap">
            <span className="text-xs uppercase text-anima-muted">Example</span>
            <br />
            {character.mesExample}
          </p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-full px-4 py-2 text-sm text-anima-muted"
          onClick={onSkip}
        >
          Skip
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={onSave}
        >
          {busy ? 'Saving…' : 'Save card'}
        </button>
      </div>
    </ModalShell>
  )
}
