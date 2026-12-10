import { useCallback, useEffect, useState } from 'react'
import { Settings } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { UiIcon } from '../components/UiIcon'
import { archiveService } from '../services/archiveService'
import { pushReturnNav } from '../utils/settingsNav'
import {
  workshopService,
  type WorldWorkshopSummary,
} from '../services/workshopService'

function formatStamp(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${mm}/${dd}`
}

export function CreationCenterScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const [workshops, setWorkshops] = useState<WorldWorkshopSummary[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setWorkshops(await workshopService.loadWorkshops())
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const title = window.prompt('Workshop title', 'New workshop')?.trim()
      if (!title) {
        setBusy(false)
        return
      }
      const ws = await workshopService.create(title)
      navigate(`/settings/creation-center/${ws.id}`, {
        state: pushReturnNav(location.state, '/settings/creation-center'),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create workshop')
      setBusy(false)
    }
  }

  const remove = async (id: string, title: string) => {
    if (
      !window.confirm(
        `Delete workshop “${title}”? It will move to Archive.`,
      )
    )
      return
    await archiveService.archiveWorkshop(id)
    await reload()
  }

  return (
    <div className="space-y-4 pb-8">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <SettingsBackLink />
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          Creation Center
        </h1>
        <Link
          to="/settings/creation-center/ai"
          state={pushReturnNav(location.state, '/settings/creation-center')}
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Creation Center AI settings"
          title="Creation Center AI"
        >
          <UiIcon icon={Settings} size={18} />
        </Link>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-3 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          onClick={() => void create()}
        >
          + New
        </button>
      </header>
      </StickyPageHeader>

      <p className="text-xs text-anima-muted">
        Brainstorm worlds with the AI collaborator. Lorebook / character export
        buttons from Flutter arrive next — chat + world summary work now.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      {workshops.length === 0 ? (
        <p className="text-sm text-anima-muted">
          No workshops yet. Start one to invent a setting together.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border/80 overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/60">
          {workshops.map((w) => (
            <li key={w.id} className="flex items-stretch">
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-col gap-0.5 px-3 py-3 text-left hover:bg-white/[0.03]"
                onClick={() =>
                  navigate(`/settings/creation-center/${w.id}`, {
                    state: pushReturnNav(
                      location.state,
                      '/settings/creation-center',
                    ),
                  })
                }
              >
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-anima-text">
                    {w.title}
                  </span>
                  {w.pinned ? (
                    <span className="text-[10px] text-anima-gold">pinned</span>
                  ) : null}
                </div>
                <div className="text-xs text-anima-muted">
                  {w.messageCount} messages
                  {w.updatedAt ? ` · ${formatStamp(w.updatedAt)}` : ''}
                  {w.exportedLorebookId ? ' · lore linked' : ''}
                </div>
              </button>
              <button
                type="button"
                className="shrink-0 px-3 text-xs text-anima-danger hover:bg-anima-danger/10"
                onClick={() => void remove(w.id, w.title)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
