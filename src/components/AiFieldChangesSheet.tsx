import { useMemo, useState } from 'react'
import type { AiFieldChange } from '../services/aiFieldChanges'

export function AiFieldChangesSheet({
  title,
  changes,
  busy,
  onCancel,
  onApply,
}: {
  title: string
  changes: AiFieldChange[]
  busy?: boolean
  onCancel: () => void
  onApply: (selected: AiFieldChange[]) => void
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    for (const c of changes) init[c.label] = true
    return init
  })
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const chosen = useMemo(
    () => changes.filter((c) => selected[c.label]),
    [changes, selected],
  )

  if (!changes.length) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
        <div className="w-full max-w-lg rounded-2xl border border-anima-border bg-anima-surface p-4">
          <h2 className="mb-2 text-lg font-semibold text-anima-text">{title}</h2>
          <p className="mb-4 text-sm text-anima-muted">
            No field changes to review.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black"
              onClick={onCancel}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-anima-border bg-anima-surface p-4">
        <h2 className="mb-1 text-lg font-semibold text-anima-text">{title}</h2>
        <p className="mb-3 text-xs text-anima-muted">
          Choose which fields to apply to the editor. Nothing is saved until you
          tap Save.
        </p>
        <div className="mb-3 flex gap-2 text-xs">
          <button
            type="button"
            className="rounded-full border border-anima-border px-2.5 py-1 text-anima-muted"
            onClick={() => {
              const next: Record<string, boolean> = {}
              for (const c of changes) next[c.label] = true
              setSelected(next)
            }}
          >
            All
          </button>
          <button
            type="button"
            className="rounded-full border border-anima-border px-2.5 py-1 text-anima-muted"
            onClick={() => {
              const next: Record<string, boolean> = {}
              for (const c of changes) next[c.label] = false
              setSelected(next)
            }}
          >
            None
          </button>
        </div>
        <ul className="mb-4 space-y-2">
          {changes.map((c) => {
            const open = !!expanded[c.label]
            return (
              <li
                key={c.label}
                className="rounded-xl border border-anima-border/70 px-2.5 py-2"
              >
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!selected[c.label]}
                    disabled={busy}
                    onChange={(e) =>
                      setSelected((prev) => ({
                        ...prev,
                        [c.label]: e.target.checked,
                      }))
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-anima-text">{c.label}</span>
                    <button
                      type="button"
                      className="ml-2 text-[11px] text-anima-gold"
                      onClick={(e) => {
                        e.preventDefault()
                        setExpanded((prev) => ({
                          ...prev,
                          [c.label]: !prev[c.label],
                        }))
                      }}
                    >
                      {open ? 'Hide' : 'Show'} before/after
                    </button>
                    {open ? (
                      <div className="mt-2 space-y-2 text-xs text-anima-muted">
                        <div>
                          <div className="uppercase tracking-wide">Before</div>
                          <pre className="mt-0.5 whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-anima-text">
                            {c.before || '(empty)'}
                          </pre>
                        </div>
                        <div>
                          <div className="uppercase tracking-wide">After</div>
                          <pre className="mt-0.5 whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-anima-text">
                            {c.after || '(empty)'}
                          </pre>
                        </div>
                      </div>
                    ) : (
                      <span className="mt-0.5 block truncate text-xs text-anima-muted">
                        {c.after.slice(0, 120) || '(empty)'}
                        {c.after.length > 120 ? '…' : ''}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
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
            onClick={() => onApply(chosen)}
          >
            Apply {chosen.length || ''}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ConsistencyReportSheet({
  report,
  busy,
  onClose,
  onFix,
}: {
  report: string
  busy?: boolean
  onClose: () => void
  onFix: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-anima-border bg-anima-surface p-4">
        <h2 className="mb-2 text-lg font-semibold text-anima-text">
          Consistency check
        </h2>
        <pre className="mb-4 max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-anima-border/60 bg-black/20 p-3 text-sm text-anima-text">
          {report}
        </pre>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            className="rounded-full px-4 py-2 text-sm text-anima-muted"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
            onClick={onFix}
          >
            Fix inconsistencies
          </button>
        </div>
      </div>
    </div>
  )
}
