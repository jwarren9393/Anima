import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { UiIcon } from '../components/UiIcon'
import { allGreetings, type Character } from '../models/character'
import { PLAIN_USER_PERSONA, type Persona } from '../models/persona'
import { characterService } from '../services/characterService'
import { chatService } from '../services/chatService'
import { personaService } from '../services/personaService'
import { worldInfoService, type GlobalLorebook } from '../services/worldInfoService'

export type WorkshopStartState = {
  sourceWorkshopId?: string
  authorsNote?: string
  preselectIds?: string[]
  autoReply?: boolean
}

export function SoloNewChatScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const workshopStart = (location.state as WorkshopStartState | null) ?? null
  const [characters, setCharacters] = useState<Character[]>([])
  const [personas, setPersonas] = useState<Persona[]>([])
  const [persona, setPersona] = useState<Persona>(PLAIN_USER_PERSONA)
  const [books, setBooks] = useState<GlobalLorebook[]>([])
  const [loreIds, setLoreIds] = useState<string[]>([])
  const [showLore, setShowLore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void (async () => {
      const [chars, pers, lore] = await Promise.all([
        characterService.loadCharacters(),
        personaService.loadPersonas(),
        worldInfoService.loadBooks(),
      ])
      setCharacters(chars)
      setPersonas(pers)
      setBooks(lore)
      setPersona(await personaService.resolveDefault())
    })()
  }, [])

  const start = async (character: Character) => {
    setBusy(true)
    setError('')
    try {
      const greetings = allGreetings(character)
      let greetingIndex = 0
      if (greetings.length > 1) {
        const pick = window.prompt(
          `Opening greeting (0–${greetings.length - 1}):\n\n` +
            greetings
              .map((g, i) => `${i}: ${g.slice(0, 80)}${g.length > 80 ? '…' : ''}`)
              .join('\n\n'),
          '0',
        )
        greetingIndex = Math.min(
          Math.max(Number(pick) || 0, 0),
          greetings.length - 1,
        )
      }
      let session = await chatService.startNewChat(character, {
        userName: persona.name,
        personaId: persona.id === PLAIN_USER_PERSONA.id ? null : persona.id,
        greetingIndex,
        lorebookIds: loreIds,
        sourceWorkshopId: workshopStart?.sourceWorkshopId ?? null,
      })
      const note = workshopStart?.authorsNote?.trim()
      if (note) {
        session = await chatService.saveChat({
          ...session,
          authorsNote: note,
        })
      }
      navigate(`/chat/${session.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start chat')
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 pb-8">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <Link
          to="/"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          <UiIcon icon={ArrowLeft} size={18} />
        </Link>
        <h1 className="text-xl font-semibold text-anima-text">Solo chat</h1>
      </header>
      </StickyPageHeader>

      <div className="rounded-2xl border border-anima-border bg-anima-surface/80 p-3">
        <div className="mb-2 text-xs uppercase tracking-wide text-anima-muted">
          Persona
        </div>
        <div className="flex flex-wrap gap-2">
          <PersonaChip
            persona={PLAIN_USER_PERSONA}
            selected={persona.id === PLAIN_USER_PERSONA.id}
            onSelect={() => setPersona(PLAIN_USER_PERSONA)}
          />
          {personas.map((p) => (
            <PersonaChip
              key={p.id}
              persona={p}
              selected={persona.id === p.id}
              onSelect={() => setPersona(p)}
            />
          ))}
        </div>
      </div>

      {books.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
            onClick={() => setShowLore(true)}
          >
            Lore ({loreIds.length})
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="text-sm text-anima-danger">{error}</p>
      ) : null}

      {characters.length === 0 ? (
        <p className="text-sm text-anima-muted">
          No characters yet.{' '}
          <Link className="text-anima-gold underline" to="/settings/characters">
            Create one
          </Link>{' '}
          or restore a backup.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border/80">
          {characters.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={busy}
                className="flex w-full items-center gap-3 py-3 text-left hover:bg-white/[0.02] disabled:opacity-50"
                onClick={() => void start(c)}
              >
                <AnimaAvatar
                  fileName={c.avatarFileName}
                  name={c.name}
                  interactive={false}
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-anima-text">
                    {c.name}
                  </div>
                  <div className="truncate text-xs text-anima-muted">
                    {c.description || c.personality || 'Character card'}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {showLore ? (
        <LorePicker
          books={books}
          selected={loreIds}
          onClose={() => setShowLore(false)}
          onSave={(ids) => {
            setLoreIds(ids)
            setShowLore(false)
          }}
        />
      ) : null}
    </div>
  )
}

function PersonaChip({
  persona,
  selected,
  onSelect,
}: {
  persona: Persona
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={
        selected
          ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-medium text-black'
          : 'rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold'
      }
    >
      {persona.name}
    </button>
  )
}

export function LorePicker({
  books,
  selected,
  onClose,
  onSave,
}: {
  books: GlobalLorebook[]
  selected: string[]
  onClose: () => void
  onSave: (ids: string[]) => void
}) {
  const [ids, setIds] = useState(selected)
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[80vh] w-full max-w-md overflow-auto rounded-2xl border border-anima-border bg-anima-surface p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-3 text-sm font-medium text-anima-text">
          Lorebooks for this chat
        </h2>
        <ul className="space-y-2">
          {books.map((b) => {
            const on = ids.includes(b.id)
            return (
              <li key={b.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-anima-border px-3 py-2">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setIds((prev) =>
                        on ? prev.filter((x) => x !== b.id) : [...prev, b.id],
                      )
                    }
                  />
                  <span className="text-sm text-anima-text">
                    {b.book.name || b.id}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-xl px-3 py-2 text-sm text-anima-muted"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-xl bg-anima-gold px-4 py-2 text-sm font-medium text-black"
            onClick={() => onSave(ids)}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
