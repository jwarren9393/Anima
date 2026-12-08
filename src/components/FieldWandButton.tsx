import { useState, type ReactNode } from 'react'
import { LoaderCircle, Sparkles } from 'lucide-react'
import {
  FIELD_WAND_EXPANSIONS,
  type FieldWandChoice,
  type FieldWandExpansion,
} from '../models/fieldWandOptions'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { UiIcon } from './UiIcon'

/** Sparkle button that opens the AI wand menu for a field. */
export function FieldWandButton({
  busy,
  disabled,
  onClick,
  title = 'AI wand — choose how to fill this field',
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
      {busy ? (
        <UiIcon icon={LoaderCircle} size={16} className="animate-spin" />
      ) : (
        <UiIcon icon={Sparkles} size={16} />
      )}
    </button>
  )
}

export function FieldWandMenuSheet({
  fieldLabel,
  onClose,
  onChoose,
}: {
  fieldLabel: string
  onClose: () => void
  onChoose: (choice: FieldWandChoice) => void
}) {
  const [custom, setCustom] = useState('')

  const pick = (expansion: FieldWandExpansion, guidance?: string) => {
    onChoose({
      expansion,
      customGuidance: guidance?.trim() || undefined,
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-anima-border px-4 py-3">
          <h2 className="text-sm font-semibold text-anima-text">
            AI wand — {fieldLabel}
          </h2>
          <p className="mt-1 text-xs text-anima-muted">
            Pick how much to add, or write your own direction. New text is
            appended under what is already in the field.
          </p>
        </div>
        <div className="space-y-1 p-2">
          {FIELD_WAND_EXPANSIONS.map((level) => (
            <button
              key={level.id}
              type="button"
              className="w-full rounded-xl px-3 py-2.5 text-left hover:bg-white/5"
              onClick={() => pick(level.id)}
            >
              <div className="text-sm font-medium text-anima-text">
                {level.title}
              </div>
              <div className="mt-0.5 text-xs text-anima-muted">
                {level.subtitle}
              </div>
            </button>
          ))}
        </div>
        <div className="border-t border-anima-border px-4 py-3">
          <label className="block text-xs font-medium text-anima-muted">
            Custom guidance
          </label>
          <AutoGrowTextarea
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            minRows={3}
            maxRows={10}
            placeholder="e.g. Focus on politics and trade routes; keep it concise…"
            className="mt-1.5 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
          />
          <button
            type="button"
            disabled={!custom.trim()}
            className="mt-2 w-full rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-40"
            onClick={() => pick('medium', custom)}
          >
            Apply guidance
          </button>
        </div>
        <button
          type="button"
          className="w-full border-t border-anima-border py-3 text-sm text-anima-muted"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </div>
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
  /** Opens the wand menu, then runs with the chosen preset / guidance. */
  onWand?: (choice: FieldWandChoice) => void
  children: ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-anima-muted">
          {label}
          {hint ? (
            <span className="ml-1 font-normal text-anima-muted/70">
              · {hint}
            </span>
          ) : null}
        </label>
        {onWand ? (
          <FieldWandButton
            busy={busy}
            onClick={() => setMenuOpen(true)}
          />
        ) : null}
      </div>
      {children}
      {menuOpen && onWand ? (
        <FieldWandMenuSheet
          fieldLabel={label}
          onClose={() => setMenuOpen(false)}
          onChoose={(choice) => {
            setMenuOpen(false)
            onWand(choice)
          }}
        />
      ) : null}
    </div>
  )
}
