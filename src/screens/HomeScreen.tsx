import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Settings, Users } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link, useNavigate } from 'react-router-dom'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { UiIcon } from '../components/UiIcon'
import { AuthorsNoteComposer } from '../services/authorsNoteComposer'
import { characterService } from '../services/characterService'
import { archiveService } from '../services/archiveService'
import { ChatService, chatService } from '../services/chatService'
import {
  workshopService,
  type WorldWorkshopSummary,
} from '../services/workshopService'
import {
  isGroupSession,
  messageDisplayText,
  type ChatSession,
} from '../models/chat'
import type { Character } from '../models/character'

function formatStamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${mm}/${dd} ${hh}:${min}`
}

function previewText(session: ChatSession): string {
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const text = messageDisplayText(session.messages[i]!).trim()
    if (text) return text.length > 80 ? `${text.slice(0, 80)}…` : text
  }
  const note = AuthorsNoteComposer.hasEffectiveNote({
    manualAuthorsNote: session.authorsNote ?? '',
    activeSceneMoodIds: session.activeSceneMoodIds ?? [],
  })
  return `${session.messages.length} messages · ${formatStamp(session.updatedAt)}${note ? ' · Note' : ''}`
}

export function HomeScreen() {
  const navigate = useNavigate()
  const [chats, setChats] = useState<ChatSession[]>([])
  const [characters, setCharacters] = useState<Character[]>([])
  const [workshops, setWorkshops] = useState<WorldWorkshopSummary[]>([])
  const [lastWorkshopId, setLastWorkshopId] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setLoading(true)
    const [chatList, chars, shops, lastId] = await Promise.all([
      chatService.listAllChats(),
      characterService.loadCharacters(),
      workshopService.loadWorkshops(),
      workshopService.getLastOpenedId(),
    ])
    setChats(chatList)
    setCharacters(chars)
    setWorkshops(shops)
    setLastWorkshopId(lastId)
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const charMap = useMemo(
    () => new Map(characters.map((c) => [c.id, c])),
    [characters],
  )

  const workshopTiles = useMemo(() => {
    if (!workshops.length) return []
    const last =
      workshops.find((w) => w.id === lastWorkshopId) ?? workshops[0]!
    const rest = workshops.filter((w) => w.id !== last.id).slice(0, 3)
    return [last, ...rest]
  }, [workshops, lastWorkshopId])

  const chatTitle = (session: ChatSession) => {
    if (isGroupSession(session)) return ChatService.displayTitle(session)
    const char = charMap.get(session.characterId)
    return char?.name || session.title || 'Chat'
  }

  return (
    <div className="relative flex min-h-[calc(100vh-1rem)] flex-col pb-24">
      <StickyPageHeader>
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-wide text-anima-text">
            Anima
          </h1>
          <Link
            to="/settings"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            aria-label="Settings"
            title="Settings"
          >
            <UiIcon icon={Settings} size={20} />
          </Link>
        </header>
      </StickyPageHeader>

      {workshopTiles.length > 0 ? (
        <section className="mb-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium text-anima-muted">
              Creation Center
            </h2>
            <Link
              to="/settings/creation-center"
              className="text-sm text-anima-gold hover:underline"
            >
              All worlds
            </Link>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {workshopTiles.map((w, index) => {
              const isContinue = index === 0
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() =>
                    navigate(`/settings/creation-center/${w.id}`)
                  }
                  className="h-24 min-w-[220px] shrink-0 rounded-2xl border border-anima-border bg-gradient-to-br from-anima-panel to-anima-bg p-3 text-left"
                >
                  {isContinue ? (
                    <div className="mb-1 text-xs font-medium text-anima-gold">
                      Continue
                    </div>
                  ) : null}
                  <div className="truncate text-sm font-medium text-anima-text">
                    {w.title}
                  </div>
                  <div className="mt-1 text-xs text-anima-muted">
                    {isContinue ? 'continue · ' : ''}
                    {w.exportedLorebookId ? 'lore · ' : ''}
                    {w.linkedCharacterIds.length} cast
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      ) : null}

      <section className="flex-1">
        {loading ? (
          <p className="text-sm text-anima-muted">Loading chats…</p>
        ) : chats.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-anima-border p-8 text-center">
            <p className="text-sm text-anima-muted">
              No chats yet. Tap <span className="text-anima-gold">New</span> to
              start Solo or Group.
            </p>
            <p className="mt-2 text-xs text-anima-muted">
              Or restore an{' '}
              <Link className="text-anima-gold underline" to="/settings/backup">
                .anima-backup
              </Link>{' '}
              first.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-anima-border/80">
            {chats.map((session) => {
              const group = isGroupSession(session)
              const char = charMap.get(session.characterId)
              return (
                <li key={session.id}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-3 py-3 text-left hover:bg-white/[0.02]"
                    onClick={() => navigate(`/chat/${session.id}`)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      if (
                        window.confirm(
                          `Delete “${chatTitle(session)}”? It will move to Archive.`,
                        )
                      ) {
                        void archiveService
                          .archiveChat(session.characterId, session.id)
                          .then(reload)
                      }
                    }}
                  >
                    {group ? (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--anima-avatar-radius,22%)] bg-anima-gold/10 text-anima-gold ring-1 ring-anima-border/60">
                        <UiIcon icon={Users} size={18} />
                      </div>
                    ) : (
                      <AnimaAvatar
                        fileName={char?.avatarFileName}
                        name={char?.name || session.title}
                        interactive={false}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-anima-text">
                        {chatTitle(session)}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs italic text-anima-muted">
                        {previewText(session)}
                      </div>
                    </div>
                    <div className="shrink-0 text-[11px] text-anima-muted">
                      {formatStamp(session.updatedAt)}
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <button
        type="button"
        onClick={() => setNewOpen(true)}
        className="fixed bottom-6 right-6 z-20 flex items-center gap-2 rounded-2xl bg-anima-gold px-5 py-3 text-sm font-semibold text-black shadow-lg shadow-anima-gold/20 hover:bg-anima-gold-soft"
      >
        <UiIcon icon={Plus} size={16} className="text-black" /> New
      </button>

      {newOpen ? (
        <div
          className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-4 sm:items-center"
          onClick={() => setNewOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-anima-border bg-anima-surface p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="w-full rounded-xl px-4 py-3 text-left text-sm text-anima-text hover:bg-white/5"
              onClick={() => {
                setNewOpen(false)
                navigate('/new/solo')
              }}
            >
              Solo chat
            </button>
            <button
              type="button"
              className="w-full rounded-xl px-4 py-3 text-left text-sm text-anima-text hover:bg-white/5"
              onClick={() => {
                setNewOpen(false)
                navigate('/new/group')
              }}
            >
              Group chat
            </button>
            <button
              type="button"
              className="w-full rounded-xl px-4 py-3 text-left text-sm text-anima-muted hover:bg-white/5"
              onClick={() => {
                setNewOpen(false)
                void (async () => {
                  const title =
                    window.prompt('Workshop title', 'New workshop')?.trim() ||
                    'New workshop'
                  const ws = await workshopService.create(title)
                  navigate(`/settings/creation-center/${ws.id}`)
                })()
              }}
            >
              New workshop
            </button>
            <button
              type="button"
              className="w-full rounded-xl px-4 py-3 text-left text-sm text-anima-muted"
              onClick={() => setNewOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
