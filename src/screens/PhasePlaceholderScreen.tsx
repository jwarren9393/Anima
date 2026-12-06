import { Link, useLocation } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'

/** Stub for Settings tiles that land in Phase 4 / 5. */
export function PhasePlaceholderScreen({
  title,
  phase = 4,
}: {
  title: string
  phase?: number
}) {
  const { pathname } = useLocation()
  return (
    <div className="space-y-4">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <Link
          to="/settings"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <h1 className="text-xl font-semibold text-anima-text">{title}</h1>
      </header>
      </StickyPageHeader>
      <div className="rounded-2xl border border-anima-border bg-anima-surface/80 p-6">
        <p className="text-sm text-anima-muted">
          <code className="text-anima-gold">{pathname}</code> opens in Phase{' '}
          {phase}. Chat works now — restore a backup, then open a chat from Home.
        </p>
      </div>
    </div>
  )
}
