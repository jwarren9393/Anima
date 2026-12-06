import type { ReactNode } from 'react'

/** Sparkle button that expands a creative field via NanoGPT (append). */
export function FieldWandButton({
  busy,
  disabled,
  onClick,
  title = 'Expand with AI',
}: {
  busy?: boolean
  disabled?: boolean
  onClick: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled || busy}
      onClick={onClick}
      className="rounded-lg p-1.5 text-anima-gold hover:bg-anima-gold/10 disabled:opacity-40"
      aria-label={title}
    >
      {busy ? '…' : '✨'}
    </button>
  )
}

export function FieldWithWand({
  label,
  hint,
  busy,
  onWand,
  children,
}: {
  label: string
  hint?: string
  busy?: boolean
  onWand?: () => void
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-anima-muted">
          {label}
          {hint ? (
            <span className="ml-1 font-normal text-anima-muted/70">· {hint}</span>
          ) : null}
        </label>
        {onWand ? (
          <FieldWandButton busy={busy} onClick={onWand} />
        ) : null}
      </div>
      {children}
    </div>
  )
}
