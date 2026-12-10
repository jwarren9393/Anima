import type { HTMLAttributes, ReactNode } from 'react'
import { Menu } from 'lucide-react'
import { SharedModalSheet } from './SharedModalSheet'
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
    <SharedModalSheet
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      size="lg"
      padded={false}
      footer={
        <button
          type="button"
          className="w-full rounded-xl py-2.5 text-sm text-anima-muted hover:bg-white/5"
          onClick={onClose}
        >
          Cancel
        </button>
      }
    >
      <div className="py-1">{children}</div>
    </SharedModalSheet>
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
  disabled,
  inputMode,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  help?: string
  placeholder?: string
  disabled?: boolean
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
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
        disabled={disabled}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-anima-gold/35 bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold disabled:opacity-50"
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
