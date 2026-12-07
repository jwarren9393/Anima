import { useCallback, useEffect, useMemo, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import type { TrashItem, TrashKind } from '../db/schema'
import {
  archiveService,
  formatDeletedAt,
  trashKindLabel,
} from '../services/archiveService'

type FilterChip = 'all' | TrashKind

const CHIPS: { id: FilterChip; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'chat', label: 'Chats' },
  { id: 'message', label: 'Messages' },
  { id: 'character', label: 'Characters' },
  { id: 'persona', label: 'Personas' },
  { id: 'lorebook', label: 'Lorebooks' },
  { id: 'workshop', label: 'Workshops' },
]

export function ArchiveScreen() {
  const [chip, setChip] = useState<FilterChip>('all')
  const [items, setItems] = useState<TrashItem[]>([])
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [list, stats] = await Promise.all([
      archiveService.list(chip === 'all' ? undefined : chip),
      archiveService.stats(),
    ])
    setItems(list)
    setTotal(stats.total)
  }, [chip])

  useEffect(() => {
    void reload().catch((e) => {
      setError(e instanceof Error ? e.message : 'Could not load Archive')
    })
  }, [reload])

  const subtitle = useMemo(() => {
    if (total === 0) return 'Empty'
    if (chip === 'all') return `${total} item${total === 1 ? '' : 's'}`
    return `${items.length} of ${total}`
  }, [chip, items.length, total])

  const run = async (id: string, action: () => Promise<void>) => {
    setBusyId(id)
    setError('')
    setStatus('')
    try {
      await action()
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Archive action failed')
    } finally {
      setBusyId(null)
    }
  }

  const emptyCategory = async () => {
    const label = chip === 'all' ? 'everything in Archive' : trashKindLabel(chip)
    if (
      !window.confirm(
        `Permanently delete ${label}? This cannot be undone.`,
      )
    ) {
      return
    }
    setBusyId('empty')
    setError('')
    try {
      const n = await archiveService.empty(chip === 'all' ? undefined : chip)
      setStatus(
        n === 0
          ? 'Archive was already empty.'
          : `Deleted ${n} item${n === 1 ? '' : 's'} forever.`,
      )
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not empty Archive')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-4 pb-24">
      <StickyPageHeader>
        <header className="flex items-center gap-2">
          <SettingsBackLink />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-anima-text">Archive</h1>
            <p className="text-xs text-anima-muted">{subtitle}</p>
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-medium text-anima-danger hover:bg-anima-danger/10 disabled:opacity-40"
            disabled={busyId != null || (chip === 'all' ? total === 0 : items.length === 0)}
            onClick={() => void emptyCategory()}
          >
            {chip === 'all' ? 'Empty all' : 'Empty category'}
          </button>
        </header>
      </StickyPageHeader>

      <p className="text-xs leading-relaxed text-anima-muted">
        Deleted chats, messages, characters, personas, lorebooks, and workshops
        stay here until you restore them or delete forever. Included in local
        backups; never cloud-synced.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setChip(c.id)}
            className={
              chip === c.id
                ? 'rounded-lg bg-anima-gold/20 px-2.5 py-1 text-xs font-medium text-anima-gold'
                : 'rounded-lg bg-anima-surface px-2.5 py-1 text-xs text-anima-muted ring-1 ring-anima-border'
            }
          >
            {c.label}
          </button>
        ))}
      </div>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-muted">{status}</p> : null}

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-anima-border px-4 py-8 text-center text-sm text-anima-muted">
          Nothing in Archive
          {chip === 'all' ? '' : ` for ${trashKindLabel(chip).toLowerCase()}`}.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/80">
          {items.map((item) => (
            <li key={item.id} className="px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-anima-text">
                      {item.title}
                    </span>
                    <span className="rounded bg-anima-panel px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-anima-muted">
                      {item.kind}
                    </span>
                  </div>
                  {item.preview ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-anima-muted">
                      {item.preview}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-anima-muted">
                    Deleted {formatDeletedAt(item.deletedAt)}
                  </p>
                </div>
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className="rounded-lg bg-anima-gold/15 px-2.5 py-1.5 text-xs font-medium text-anima-gold disabled:opacity-40"
                  disabled={busyId != null}
                  onClick={() =>
                    void run(item.id, async () => {
                      const result = await archiveService.restore(item.id)
                      setStatus(
                        result.renamed
                          ? `Restored as a copy (${result.restoredId}).`
                          : 'Restored.',
                      )
                    })
                  }
                >
                  Restore
                </button>
                <button
                  type="button"
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-anima-danger hover:bg-anima-danger/10 disabled:opacity-40"
                  disabled={busyId != null}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Permanently delete “${item.title}”? This cannot be undone.`,
                      )
                    ) {
                      return
                    }
                    void run(item.id, async () => {
                      await archiveService.purge(item.id)
                      setStatus('Deleted forever.')
                    })
                  }}
                >
                  Delete forever
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
