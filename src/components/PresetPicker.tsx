import type { ReactNode } from 'react'
import { Menu } from 'lucide-react'
import { UiIcon } from './UiIcon'

/** Flutter PresetButton — gold text link that opens a preset sheet. */
export function PresetButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-2 flex items-center gap-2 text-sm font-medium text-anima-gold hover:underline"
    >
      <UiIcon icon={Menu} size={16} />
      {label}
    </button>
  )
}

export function PresetSheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-anima-border px-4 py-3">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
          <h2 className="text-sm font-semibold text-anima-text">{title}</h2>
          {subtitle ? (
            <p className="mt-1 text-xs text-anima-muted">{subtitle}</p>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">{children}</div>
        <div className="border-t border-anima-border p-2">
          <button
            type="button"
            className="w-full rounded-xl py-2.5 text-sm text-anima-muted hover:bg-white/5"
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

export function PresetRow({
  name,
  description,
  onClick,
}: {
  name: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full px-4 py-3 text-left hover:bg-white/[0.04]"
    >
      <div className="text-sm font-semibold text-anima-text">{name}</div>
      <div className="mt-0.5 text-xs leading-relaxed text-anima-muted">
        {description}
      </div>
    </button>
  )
}

export function SettingsField({
  label,
  value,
  onChange,
  help,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  help?: string
  placeholder?: string
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-anima-muted">
        {label}
      </label>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-anima-gold/35 bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold"
      />
      {help ? (
        <p className="text-xs leading-relaxed text-anima-muted">{help}</p>
      ) : null}
    </div>
  )
}

export function SettingsToggle({
  label,
  subtitle,
  checked,
  onChange,
}: {
  label: string
  subtitle?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 py-2 text-left"
    >
      <div className="min-w-0">
        <div className="text-sm text-anima-text">{label}</div>
        {subtitle ? (
          <div className="text-xs text-anima-muted">{subtitle}</div>
        ) : null}
      </div>
      <span
        className={
          checked
            ? 'relative h-7 w-12 shrink-0 rounded-full bg-anima-gold'
            : 'relative h-7 w-12 shrink-0 rounded-full bg-anima-border'
        }
      >
        <span
          className={
            checked
              ? 'absolute top-0.5 left-6 h-6 w-6 rounded-full bg-black'
              : 'absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-anima-muted'
          }
        />
      </span>
    </button>
  )
}
