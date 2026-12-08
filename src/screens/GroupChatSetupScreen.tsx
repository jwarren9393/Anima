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
import { AutoGrowTextarea } from '../components/AutoGrowTextarea'
import { TemporaryCharacterSheet } from '../components/TemporaryCharacterSheet'
import { LorePicker, type WorkshopStartState } from './SoloNewChatScreen'

export function GroupChatSetupScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const workshopStart = (location.state as WorkshopStartState | null) ?? null
  const [characters, setCharacters] = useState<Character[]>([])
  const [personas, setPersonas] = useState<Persona[]>([])
  const [persona, setPersona] = useState<Persona>(PLAIN_USER_PERSONA)
  const [ordered, setOrdered] = useState<Character[]>([])
  const [books, setBooks] = useState<GlobalLorebook[]>([])
  const [loreIds, setLoreIds] = useState<string[]>([])
  const [authorsNote, setAuthorsNote] = useState(
    () => workshopStart?.authorsNote ?? '',
  )
  const [title, setTitle] = useState('')
  const [autoReply, setAutoReply] = useState(
    () => workshopStart?.autoReply === true,
  )
  const [showLore, setShowLore] = useState(false)
  const [showNote, setShowNote] = useState(false)
  const [showTemp, setShowTemp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sourceWorkshopId] = useState(
    () => workshopStart?.sourceWorkshopId ?? null,
  )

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
      const pre = workshopStart?.preselectIds ?? []
      if (pre.length) {
        const map = new Map(chars.map((c) => [c.id, c]))
        setOrdered(pre.map((id) => map.get(id)).filter((c): c is Character => !!c))
      }
    })()
  }, [workshopStart?.preselectIds])

  const toggle = (c: Character) => {
    setOrdered((prev) => {
      if (prev.some((x) => x.id === c.id)) {
        return prev.filter((x) => x.id !== c.id)
      }
      return [...prev, c]
    })
  }

  const move = (index: number, dir: -1 | 1) => {
    setOrdered((prev) => {
      const next = [...prev]
      const j = index + dir
      if (j < 0 || j >= next.length) return prev
      ;[next[index], next[j]] = [next[j]!, next[index]!]
      return next
    })
  }

  const create = async () => {
    if (ordered.length < 2) {
      setError('Pick at least two characters.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const greetings = allGreetings(ordered[0]!)
      let greetingIndex = 0
      if (greetings.length > 1) {
        const pick = window.prompt(
          `Opening greeting for ${ordered[0]!.name} (0–${greetings.length - 1})`,
          '0',
        )
        greetingIndex = Math.min(
          Math.max(Number(pick) || 0, 0),
          greetings.length - 1,
        )
      }
      const session = await chatService.startGroupChat(ordered, {
        userName: persona.name,
        personaId: persona.id === PLAIN_USER_PERSONA.id ? null : persona.id,
        authorsNote,
        autoReply,
        lorebookIds: loreIds,
        greetingIndex,
        title,
        sourceWorkshopId,
      })
      navigate(`/chat/${session.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start group')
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
        <h1 className="text-xl font-semibold text-anima-text">Group chat</h1>
      </header>
      </StickyPageHeader>

      <div className="rounded-2xl border border-anima-border bg-anima-surface/80 p-3">
        <div className="mb-2 text-xs uppercase tracking-wide text-anima-muted">
          Persona
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPersona(PLAIN_USER_PERSONA)}
            className={
              persona.id === PLAIN_USER_PERSONA.id
                ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-medium text-black'
                : 'rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold'
            }
          >
            Plain User
          </button>
          {personas.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPersona(p)}
              className={
                persona.id === p.id
                  ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-medium text-black'
                  : 'rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold'
              }
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <label className="block text-xs text-anima-muted">Chat name</label>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={
          ordered.length >= 2
            ? `Group chat (${ordered.length})`
            : 'Optional group name'
        }
        className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
          onClick={() => setShowLore(true)}
          disabled={books.length === 0}
        >
          Lore ({loreIds.length})
        </button>
        <button
          type="button"
          className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
          onClick={() => setShowNote(true)}
        >
          {authorsNote.trim() ? 'Note' : 'Add note'}
        </button>
        <button
          type="button"
          className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
          onClick={() => setAutoReply((v) => !v)}
        >
          {autoReply ? 'Auto-reply' : 'Manual'}
        </button>
        <button
          type="button"
          className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
          onClick={() => setShowTemp(true)}
        >
          + Temporary
        </button>
      </div>

      {ordered.length >= 2 ? (
        <div className="rounded-2xl border border-anima-border p-3">
          <div className="mb-2 text-xs text-anima-muted">Cast order</div>
          <ul className="space-y-2">
            {ordered.map((c, i) => (
              <li
                key={c.id}
                className="flex items-center gap-2 rounded-xl bg-anima-panel/60 px-2 py-1.5"
              >
                <AnimaAvatar
                  fileName={c.avatarFileName}
                  name={c.name}
                  size={32}
                  interactive={false}
                />
                <div className="min-w-0 flex-1">
                  <span className="text-sm text-anima-text">{c.name}</span>
                  {c.temporary ? (
                    <span className="ml-2 text-[10px] font-medium uppercase tracking-wide text-anima-gold/80">
                      Temporary
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="px-2 text-anima-muted"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="px-2 text-anima-muted"
                  onClick={() => move(i, 1)}
                  disabled={i === ordered.length - 1}
                >
                  ↓
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="divide-y divide-anima-border/80">
        {characters.map((c) => {
          const on = ordered.some((x) => x.id === c.id)
          return (
            <li key={c.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 py-3 text-left hover:bg-white/[0.02]"
                onClick={() => toggle(c)}
              >
                <input type="checkbox" readOnly checked={on} />
                <AnimaAvatar
                  fileName={c.avatarFileName}
                  name={c.name}
                  interactive={false}
                />
                <span className="flex-1 text-sm text-anima-text">{c.name}</span>
                {c.temporary ? (
                  <span className="text-[10px] uppercase text-anima-muted">
                    Temp
                  </span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ul>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      <button
        type="button"
        disabled={busy || ordered.length < 2}
        onClick={() => void create()}
        className="w-full rounded-2xl bg-anima-gold py-3 text-sm font-semibold text-black disabled:opacity-40"
      >
        Start group chat
      </button>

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

      {showNote ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center"
          onClick={() => setShowNote(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-anima-border bg-anima-surface p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-2 text-sm font-medium text-anima-text">
              Author&apos;s Note
            </h2>
            <AutoGrowTextarea
              className="w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed text-anima-text"
              value={authorsNote}
              onChange={(e) => setAuthorsNote(e.target.value)}
              placeholder="Chat-level instructions…"
              minRows={4}
              maxRows={14}
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                className="rounded-xl bg-anima-gold px-4 py-2 text-sm font-medium text-black"
                onClick={() => setShowNote(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showTemp ? (
        <TemporaryCharacterSheet
          onClose={() => setShowTemp(false)}
          onCreated={(created) => {
            setCharacters((prev) =>
              prev.some((c) => c.id === created.id)
                ? prev
                : [created, ...prev],
            )
            setOrdered((prev) =>
              prev.some((c) => c.id === created.id)
                ? prev
                : [...prev, created],
            )
          }}
        />
      ) : null}
    </div>
  )
}
