import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { RpRichText } from '../components/RpRichText'
import { FieldBlock, FieldLabel, TextArea } from '../components/FormFields'
import {
  isAssistant,
  isUser,
  messageDisplayText,
  newMessageId,
  type ChatMessage,
} from '../models/chat'
import {
  workshopCollaboratorSystemPrompt,
  type WorldWorkshop,
} from '../models/workshop'
import {
  NanoGptCancelledException,
  nanoGptService,
} from '../services/nanogptService'
import { settingsService } from '../services/settingsService'
import { workshopService } from '../services/workshopService'

export function WorkshopChatScreen() {
  const { workshopId } = useParams<{ workshopId: string }>()
  const navigate = useNavigate()
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const [workshop, setWorkshop] = useState<WorldWorkshop | null>(null)
  const [composer, setComposer] = useState('')
  const [error, setError] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const reload = useCallback(async () => {
    if (!workshopId) return
    const found = await workshopService.getById(workshopId)
    if (!found) {
      setError('Workshop not found.')
      return
    }
    setWorkshop(found)
    await workshopService.setLastOpenedId(found.id)
  }, [workshopId])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    }
  }, [workshop?.messages])

  const persist = async (next: WorldWorkshop) => {
    const saved = await workshopService.upsert(next)
    setWorkshop(saved)
    return saved
  }

  const send = async () => {
    if (!workshop || streaming) return
    const text = composer.trim()
    if (!text) return
    setError('')
    setComposer('')
    stickRef.current = true

    const userMsg: ChatMessage = {
      id: newMessageId(),
      role: 'user',
      text,
    }
    const assistantMsg: ChatMessage = {
      id: newMessageId(),
      role: 'assistant',
      text: '',
    }
    let next: WorldWorkshop = {
      ...workshop,
      messages: [...workshop.messages, userMsg, assistantMsg],
    }
    setWorkshop(next)
    setStreaming(true)

    try {
      const model = await settingsService.getModel()
      const sampling = await settingsService.getSampling()
      const system = workshopCollaboratorSystemPrompt(next)
      const history = next.messages
        .slice(0, -1)
        .filter((m) => isUser(m) || isAssistant(m))
        .map((m) => ({
          role: isUser(m) ? 'user' : 'assistant',
          content: messageDisplayText(m),
        }))
        .filter((m) => m.content.trim())

      let assembled = ''
      for await (const chunk of nanoGptService.streamCompletion({
        model,
        sampling,
        messages: [{ role: 'system', content: system }, ...history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        const last = messages[messages.length - 1]!
        messages[messages.length - 1] = { ...last, text: assembled }
        next = { ...next, messages }
        setWorkshop(next)
        if (stickRef.current) {
          bottomRef.current?.scrollIntoView({ behavior: 'auto' })
        }
      }
      await persist(next)
    } catch (e) {
      if (e instanceof NanoGptCancelledException) {
        if (next.messages[next.messages.length - 1]?.text.trim()) {
          await persist(next)
        } else {
          const trimmed = {
            ...next,
            messages: next.messages.slice(0, -1),
          }
          await persist(trimmed)
        }
      } else {
        setError(e instanceof Error ? e.message : 'Workshop reply failed')
        const rolled = {
          ...workshop,
          messages: [...workshop.messages, userMsg],
        }
        await persist(rolled)
      }
    } finally {
      setStreaming(false)
    }
  }

  const continueReply = async () => {
    if (!workshop || streaming) return
    const last = workshop.messages[workshop.messages.length - 1]
    if (!last || !isUser(last)) return
    setComposer('')
    // reuse send path with empty user — nudge continue
    const assistantMsg: ChatMessage = {
      id: newMessageId(),
      role: 'assistant',
      text: '',
    }
    let next: WorldWorkshop = {
      ...workshop,
      messages: [...workshop.messages, assistantMsg],
    }
    setWorkshop(next)
    setStreaming(true)
    setError('')
    stickRef.current = true
    try {
      const model = await settingsService.getModel()
      const sampling = await settingsService.getSampling()
      const system = workshopCollaboratorSystemPrompt(next)
      const history = next.messages
        .slice(0, -1)
        .filter((m) => isUser(m) || isAssistant(m))
        .map((m) => ({
          role: isUser(m) ? 'user' : 'assistant',
          content: messageDisplayText(m),
        }))
        .filter((m) => m.content.trim())
      history.push({
        role: 'user',
        content: 'Continue from where you left off. Short delta preferred.',
      })
      let assembled = ''
      for await (const chunk of nanoGptService.streamCompletion({
        model,
        sampling,
        messages: [{ role: 'system', content: system }, ...history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        const lastMsg = messages[messages.length - 1]!
        messages[messages.length - 1] = { ...lastMsg, text: assembled }
        next = { ...next, messages }
        setWorkshop(next)
      }
      await persist(next)
    } catch (e) {
      if (!(e instanceof NanoGptCancelledException)) {
        setError(e instanceof Error ? e.message : 'Continue failed')
      }
      await persist(workshop)
    } finally {
      setStreaming(false)
    }
  }

  /** Rewrite the latest assistant bubble in place from a short fix note (Flutter Fix last). */
  const fixLast = async () => {
    if (!workshop || streaming) return
    let lastAssistantIndex = -1
    for (let i = workshop.messages.length - 1; i >= 0; i--) {
      if (isAssistant(workshop.messages[i]!)) {
        lastAssistantIndex = i
        break
      }
    }
    if (lastAssistantIndex < 0) {
      setError('No AI reply to fix yet.')
      return
    }
    const note = window
      .prompt(
        'Fix last — short correction note (rewrites that reply in place):',
        '',
      )
      ?.trim()
    if (!note) return

    const target = workshop.messages[lastAssistantIndex]!
    setStreaming(true)
    setError('')
    stickRef.current = true
    try {
      const model = await settingsService.getModel()
      const sampling = await settingsService.getSampling()
      const system = workshopCollaboratorSystemPrompt(workshop)
      const history = workshop.messages
        .slice(0, lastAssistantIndex)
        .filter((m) => isUser(m) || isAssistant(m))
        .map((m) => ({
          role: isUser(m) ? 'user' : 'assistant',
          content: messageDisplayText(m),
        }))
        .filter((m) => m.content.trim())
      history.push({
        role: 'assistant',
        content: messageDisplayText(target),
      })
      history.push({
        role: 'user',
        content:
          `Apply this correction to your previous reply. Rewrite the whole reply in place — ` +
          `do not add a new message or preamble. Correction: ${note}`,
      })

      let assembled = ''
      let next = workshop
      for await (const chunk of nanoGptService.streamCompletion({
        model,
        sampling,
        messages: [{ role: 'system', content: system }, ...history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        messages[lastAssistantIndex] = { ...target, text: assembled }
        next = { ...next, messages }
        setWorkshop(next)
      }
      await persist(next)
    } catch (e) {
      if (!(e instanceof NanoGptCancelledException)) {
        setError(e instanceof Error ? e.message : 'Fix last failed')
      }
    } finally {
      setStreaming(false)
    }
  }

  const rename = async () => {
    if (!workshop) return
    const title = window.prompt('Workshop title', workshop.title)?.trim()
    if (!title) return
    await persist({ ...workshop, title })
  }

  const saveSummary = async (summary: string) => {
    if (!workshop) return
    await persist({ ...workshop, worldSummary: summary })
    setShowSummary(false)
  }

  if (!workshop && !error) {
    return <p className="px-4 text-sm text-anima-muted">Loading…</p>
  }
  if (!workshop) {
    return (
      <div className="space-y-3 px-4">
        <Link to="/settings/creation-center" className="text-anima-gold">
          ← Creation Center
        </Link>
        <p className="text-sm text-anima-danger">{error}</p>
      </div>
    )
  }

  const lastIsUser =
    workshop.messages.length > 0 &&
    isUser(workshop.messages[workshop.messages.length - 1]!)

  return (
    <div className="flex min-h-[calc(100vh-2rem)] flex-col">
      <header className="mb-2 flex items-center gap-2 border-b border-anima-border pb-2">
        <Link
          to="/settings/creation-center"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => void rename()}
        >
          <h1 className="truncate text-lg font-semibold text-anima-text">
            {workshop.title}
          </h1>
          <p className="text-[10px] text-anima-muted">
            Creation Center · tap title to rename
          </p>
        </button>
        <button
          type="button"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Menu"
        >
          ⋮
        </button>
      </header>

      {menuOpen ? (
        <div className="mb-2 overflow-hidden rounded-xl border border-anima-border bg-anima-surface">
          <Link
            to="/settings/api"
            state={{ returnTo: `/settings/creation-center/${workshop.id}` }}
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
            onClick={() => setMenuOpen(false)}
          >
            API &amp; connection
          </Link>
          <button
            type="button"
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
            onClick={() => {
              setMenuOpen(false)
              setShowSummary(true)
            }}
          >
            World summary…
          </button>
          <button
            type="button"
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
            onClick={() => {
              setMenuOpen(false)
              void persist({ ...workshop, pinned: !workshop.pinned })
            }}
          >
            {workshop.pinned ? 'Unpin workshop' : 'Pin workshop'}
          </button>
          <p className="border-t border-anima-border px-3 py-2 text-[11px] text-anima-muted">
            Create/Update lorebook, AI characters, and Start roleplay export
            tools still expand next — use Settings editors for now.
          </p>
          <button
            type="button"
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-danger hover:bg-anima-danger/10"
            onClick={() => {
              setMenuOpen(false)
              if (window.confirm(`Delete “${workshop.title}”?`)) {
                void workshopService.delete(workshop.id).then(() =>
                  navigate('/settings/creation-center', { replace: true }),
                )
              }
            }}
          >
            Delete workshop
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="mb-2 text-sm text-anima-danger">{error}</p>
      ) : null}

      <div
        className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-4"
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {workshop.messages.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-anima-border p-4 text-sm text-anima-muted">
            Start brainstorming — setting, cast, tone, hooks. The AI cannot save
            lorebooks or cards from chat; use editors in Settings for that (export
            tools expand next).
          </p>
        ) : null}
        {workshop.messages.map((m) => {
          const mine = isUser(m)
          return (
            <div
              key={m.id}
              className={mine ? 'flex justify-end' : 'flex justify-start'}
            >
              <div
                className={
                  mine
                    ? 'max-w-[92%] rounded-2xl bg-anima-gold px-3 py-2 text-sm text-black'
                    : 'max-w-[92%] rounded-2xl bg-anima-panel px-3 py-2 text-sm text-anima-text'
                }
              >
                <RpRichText text={messageDisplayText(m)} onGold={mine} />
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-0 space-y-2 border-t border-anima-border bg-anima-bg pt-2">
        {streaming ? (
          <p className="text-xs text-anima-muted">
            Generating… tap Stop to keep the partial reply
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <button
            type="button"
            disabled={streaming}
            className="rounded-full border border-anima-border px-2.5 py-2 text-xs text-anima-muted hover:text-anima-gold disabled:opacity-40"
            title="Fix last AI reply in place"
            onClick={() => void fixLast()}
          >
            Fix last
          </button>
          {lastIsUser && !streaming ? (
            <button
              type="button"
              className="rounded-full border border-anima-gold/50 px-3 py-2 text-sm text-anima-gold"
              onClick={() => void continueReply()}
              title="Continue"
            >
              ▶
            </button>
          ) : null}
          <textarea
            value={composer}
            rows={2}
            placeholder="Describe your world…"
            disabled={streaming}
            onChange={(e) => setComposer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
            className="min-h-[44px] flex-1 resize-y rounded-2xl border border-anima-border bg-anima-surface px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold/60"
          />
          {streaming ? (
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-anima-danger text-white"
              onClick={() => nanoGptService.cancelActiveStream()}
              aria-label="Stop"
            >
              ■
            </button>
          ) : (
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-anima-gold text-black disabled:opacity-40"
              disabled={!composer.trim()}
              onClick={() => void send()}
              aria-label="Send"
            >
              ↑
            </button>
          )}
        </div>
      </div>

      {showSummary ? (
        <SummarySheet
          initial={workshop.worldSummary ?? ''}
          onClose={() => setShowSummary(false)}
          onSave={(v) => void saveSummary(v)}
        />
      ) : null}
    </div>
  )
}

function SummarySheet({
  initial,
  onClose,
  onSave,
}: {
  initial: string
  onClose: () => void
  onSave: (v: string) => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="w-full max-w-lg space-y-3 rounded-2xl border border-anima-border bg-anima-surface p-4">
        <h2 className="text-lg font-semibold text-anima-text">World summary</h2>
        <p className="text-xs text-anima-muted">
          Folded context sent with every collaborator turn. Keep it short.
        </p>
        <FieldBlock>
          <FieldLabel>Summary</FieldLabel>
          <TextArea
            value={value}
            onChange={setValue}
            rows={10}
            minHeight={200}
          />
        </FieldBlock>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm text-anima-muted"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black"
            onClick={() => onSave(value)}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
