import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { SettingsNavState } from '../utils/settingsNav'
import { UiIcon } from './UiIcon'

export function SettingsSection({
  title,
  children,
}: {
  title?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-1">
      {title ? (
        <h2 className="px-1 pt-4 text-xs font-semibold uppercase tracking-wide text-anima-gold">
          {title}
        </h2>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/70">
        {children}
      </div>
    </section>
  )
}

export function SettingsTile({
  to,
  icon,
  title,
  subtitle,
  onClick,
  state,
}: {
  to?: string
  icon: ReactNode
  title: string
  subtitle?: string
  onClick?: () => void
  state?: SettingsNavState
}) {
  const body = (
    <>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center text-anima-gold">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-anima-text">{title}</span>
        {subtitle ? (
          <span className="mt-0.5 block text-xs text-anima-muted">{subtitle}</span>
        ) : null}
      </span>
      <UiIcon
        icon={ChevronRight}
        size={16}
        className="shrink-0 text-anima-gold/80"
      />
    </>
  )

  const className =
    'flex w-full items-center gap-3 border-b border-anima-border/70 px-4 py-3.5 text-left last:border-b-0 hover:bg-white/[0.03]'

  if (to) {
    return (
      <Link to={to} state={state} className={className}>
        {body}
      </Link>
    )
  }
  return (
    <button type="button" className={className} onClick={onClick}>
      {body}
    </button>
  )
}
