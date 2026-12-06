import type { ReactNode } from 'react'
import { AutoGrowTextarea } from './AutoGrowTextarea'

export function FieldLabel({
  children,
  hint,
}: {
  children: ReactNode
  hint?: string
}) {
  return (
    <div className="mb-1 flex items-baseline justify-between gap-2">
      <label className="text-xs font-medium uppercase tracking-wide text-anima-muted">
        {children}
      </label>
      {hint ? <span className="text-[10px] text-anima-muted">{hint}</span> : null}
    </div>
  )
}

export function TextInput({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  return (
    <input
      type="text"
      value={value}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold/60"
    />
  )
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 4,
  minHeight,
  maxRows,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  rows?: number
  minHeight?: number
  /** Grow cap; defaults to a few× the starting rows. */
  maxRows?: number
}) {
  return (
    <AutoGrowTextarea
      value={value}
      minRows={rows}
      maxRows={maxRows ?? Math.max(rows * 3, 12)}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={minHeight ? { minHeight } : undefined}
      className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
    />
  )
}

export function FieldBlock({ children }: { children: ReactNode }) {
  return <div className="space-y-1.5">{children}</div>
}

export function ToggleRow({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  hint?: string
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-anima-border bg-anima-surface/60 px-3 py-2.5 text-left"
    >
      <div>
        <div className="text-sm text-anima-text">{label}</div>
        {hint ? (
          <div className="text-xs text-anima-muted">{hint}</div>
        ) : null}
      </div>
      <span
        className={
          checked
            ? 'rounded-full bg-anima-gold px-2 py-0.5 text-[10px] font-semibold text-black'
            : 'rounded-full border border-anima-border px-2 py-0.5 text-[10px] text-anima-muted'
        }
      >
        {checked ? 'On' : 'Off'}
      </span>
    </button>
  )
}
