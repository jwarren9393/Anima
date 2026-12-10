import { useMemo, useState } from 'react'
import type { AiFieldChange } from '../services/aiFieldChanges'
import { SharedModalSheet } from './SharedModalSheet'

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
      <SharedModalSheet
        title={title}
        onClose={onCancel}
        size="lg"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black"
              onClick={onCancel}
            >
              Close
            </button>
          </div>
        }
      >
        <p className="text-sm text-anima-muted">No field changes to review.</p>
      </SharedModalSheet>
    )
  }

  return (
    <SharedModalSheet
      title={title}
      subtitle="Choose which fields to apply to the editor. Nothing is saved until you tap Save."
      onClose={busy ? undefined : onCancel}
      size="lg"
      closeOnBackdrop={!busy}
      showCloseButton={!busy}
      footer={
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
      }
    >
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
      <ul className="space-y-2">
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
    </SharedModalSheet>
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
    <SharedModalSheet
      title="Consistency check"
      onClose={busy ? undefined : onClose}
      size="lg"
      closeOnBackdrop={!busy}
      showCloseButton={!busy}
      footer={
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
      }
    >
      <pre className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-anima-border/60 bg-black/20 p-3 text-sm text-anima-text">
        {report}
      </pre>
    </SharedModalSheet>
  )
}
