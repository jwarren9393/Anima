import { useCallback, useEffect, useRef, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link, useNavigate } from 'react-router-dom'
import { TokenBadge } from '../components/TokenBadge'
import { entryDisplayLabel } from '../models/lorebook'
import {
  worldInfoService,
  type GlobalLorebook,
} from '../services/worldInfoService'
import { estimateTokens } from '../utils/tokenEstimate'

function bookTokens(book: GlobalLorebook): number {
  return estimateTokens(
    book.book.entries
      .filter((e) => e.enabled)
      .map((e) => e.content)
      .join('\n'),
  )
}

export function LorebooksScreen() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [books, setBooks] = useState<GlobalLorebook[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setBooks(await worldInfoService.loadBooks())
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const book = await worldInfoService.create()
      navigate(`/settings/lore/${book.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create lorebook')
    } finally {
      setBusy(false)
    }
  }

  const onImportFile = async (file: File) => {
    setError('')
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as unknown
      const book = worldInfoService.importFromJson(parsed, file.name)
      await worldInfoService.upsert(book)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed')
    }
  }

  const toggleEnabled = async (book: GlobalLorebook) => {
    await worldInfoService.upsert({ ...book, enabled: !book.enabled })
    await reload()
  }

  return (
    <div className="space-y-4 pb-8">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <Link
          to="/settings/lore"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          Global lorebooks
        </h1>
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-sm text-anima-gold hover:bg-anima-gold/10"
          onClick={() => fileRef.current?.click()}
        >
          Import
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-3 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          onClick={() => void create()}
        >
          + New
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void onImportFile(f)
          }}
        />
      </header>
      </StickyPageHeader>

      <p className="text-xs text-anima-muted">
        Global lorebooks are keyword-triggered World Info. Pick them when you
        start a solo or group chat (or Manage cast later) — they are not auto-on
        for every chat.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      {books.length === 0 ? (
        <p className="text-sm text-anima-muted">
          No lorebooks yet. Create one or import SillyTavern World Info JSON.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border/80 overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/60">
          {books.map((b) => {
            const preview =
              b.book.entries
                .slice(0, 3)
                .map((e) => entryDisplayLabel(e))
                .join(' · ') || 'Empty book'
            return (
              <li key={b.id} className="flex items-stretch">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 flex-col gap-1 px-3 py-3 text-left hover:bg-white/[0.03]"
                  onClick={() => navigate(`/settings/lore/${b.id}`)}
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-anima-text">
                      {b.book.name || 'Untitled lorebook'}
                    </span>
                    <TokenBadge tokens={bookTokens(b)} />
                    <span className="text-[10px] text-anima-muted">
                      {b.book.entries.length} entries
                    </span>
                  </div>
                  <div className="truncate text-xs text-anima-muted">
                    {preview}
                  </div>
                </button>
                <button
                  type="button"
                  className="shrink-0 px-3 text-xs text-anima-muted hover:bg-white/[0.03]"
                  title="Library flag only — chats still pick books explicitly"
                  onClick={() => void toggleEnabled(b)}
                >
                  {b.enabled ? 'Listed' : 'Hidden'}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
