import { useEffect, useState } from 'react'
import { AnimaAvatar } from './AnimaAvatar'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { TemporaryCharacterSheet } from './TemporaryCharacterSheet'
import type { Character } from '../models/character'
import type { ChatSession } from '../models/chat'
import { chatService } from '../services/chatService'
import {
  worldInfoService,
  type GlobalLorebook,
} from '../services/worldInfoService'
import { LorePicker } from '../screens/SoloNewChatScreen'
import {
  RP_STYLE_BALANCE_META,
  type RpStyleBalance,
} from '../services/rpStyleService'

export function ManageCastSheet({
  session,
  participants,
  library,
  onSaved,
  onClose,
  onError,
}: {
  session: ChatSession
  participants: Character[]
  library: Character[]
  onSaved: (next: ChatSession, members: Character[]) => void | Promise<void>
  onClose: () => void
  onError: (message: string) => void
}) {
  const [ordered, setOrdered] = useState<Character[]>(participants)
  const [all, setAll] = useState<Character[]>(library)
  const [autoReply, setAutoReply] = useState(session.autoReply === true)
  const [loreIds, setLoreIds] = useState<string[]>(
    () => session.lorebookIds ?? [],
  )
  const [title, setTitle] = useState(session.title ?? '')
  const [authorsNote, setAuthorsNote] = useState(session.authorsNote ?? '')
  const [rpBalance, setRpBalance] = useState<RpStyleBalance | ''>(
    session.rpStyleBalance ?? '',
  )
  const [rpAntiOoc, setRpAntiOoc] = useState<'inherit' | 'on' | 'off'>(() => {
    if (session.rpStyleStrictAntiOoc == null) return 'inherit'
    return session.rpStyleStrictAntiOoc ? 'on' : 'off'
  })
  const [books, setBooks] = useState<GlobalLorebook[]>([])
  const [showLore, setShowLore] = useState(false)
  const [showNote, setShowNote] = useState(false)
  const [showTemp, setShowTemp] = useState(false)
  const [busy, setBusy] = useState(false)
  const noteFilled = authorsNote.trim().length > 0
  const saveLabel =
    ordered.length === 0
      ? 'Pick at least 1 character'
      : ordered.length === 1
        ? 'Save cast (solo)'
        : `Save cast (${ordered.length})`

  useEffect(() => {
    void worldInfoService.loadBooks().then(setBooks)
  }, [])

  const move = (index: number, dir: -1 | 1) => {
    setOrdered((prev) => {
      const next = [...prev]
      const j = index + dir
      if (j < 0 || j >= next.length) return prev
      ;[next[index], next[j]] = [next[j]!, next[index]!]
      return next
    })
  }

  const remove = (id: string) => {
    if (ordered.length <= 1) {
      onError('A chat needs at least one character.')
      return
    }
    setOrdered((prev) => prev.filter((c) => c.id !== id))
  }

  const add = (c: Character) => {
    setOrdered((prev) =>
      prev.some((x) => x.id === c.id) ? prev : [...prev, c],
    )
  }

  const save = async () => {
    if (ordered.length === 0) {
      onError('A chat needs at least one character.')
      return
    }
    setBusy(true)
    try {
      const next = await chatService.updateSessionCast(session, ordered, {
        autoReply,
        lorebookIds: loreIds,
        authorsNote,
        title,
        rpStyleBalance: rpBalance === '' ? null : rpBalance,
        rpStyleStrictAntiOoc:
          rpAntiOoc === 'inherit' ? null : rpAntiOoc === 'on',
      })
      await onSaved(next, ordered)
      onClose()
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not update cast')
    } finally {
      setBusy(false)
    }
  }

  const available = all.filter((c) => !ordered.some((p) => p.id === c.id))

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
        onClick={onClose}
      >
        <div
          className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="border-b border-anima-border px-4 py-3">
            <h2 className="text-sm font-semibold text-anima-text">
              Manage cast
            </h2>
            <p className="mt-1 text-xs text-anima-muted">
              Reorder speakers, add library cards or a temporary NPC, then save.
              Solo ↔ group moves the chat bucket automatically.
            </p>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            <label className="block text-xs text-anima-muted">Chat name</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                ordered.length >= 2
                  ? `Group chat (${ordered.length})`
                  : ordered[0]?.name || 'Chat'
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
                {noteFilled ? 'Note' : 'Add note'}
              </button>
              <button
                type="button"
                className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
                onClick={() => setAutoReply((v) => !v)}
              >
                Auto-reply: {autoReply ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                className="rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold"
                onClick={() => setShowTemp(true)}
              >
                + Temporary
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-anima-border/80 bg-anima-panel/40 p-3">
              <div className="text-xs font-medium uppercase tracking-wide text-anima-muted">
                RP style (this chat)
              </div>
              <label className="block text-xs text-anima-muted">
                Dialogue vs narration
              </label>
              <select
                className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
                value={rpBalance}
                onChange={(e) =>
                  setRpBalance(
                    (e.target.value || '') as RpStyleBalance | '',
                  )
                }
              >
                <option value="">Use global default</option>
                {RP_STYLE_BALANCE_META.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <label className="block text-xs text-anima-muted">
                Strict anti-OOC
              </label>
              <select
                className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
                value={rpAntiOoc}
                onChange={(e) =>
                  setRpAntiOoc(e.target.value as 'inherit' | 'on' | 'off')
                }
              >
                <option value="inherit">Use global default</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </div>

            <div className="text-xs font-medium uppercase tracking-wide text-anima-muted">
              In this chat
            </div>
            <ul className="space-y-2">
              {ordered.map((c, i) => (
                <li
                  key={c.id}
                  className="flex items-center gap-2 rounded-xl border border-anima-border bg-anima-panel/60 px-2 py-1.5"
                >
                  <AnimaAvatar
                    fileName={c.avatarFileName}
                    name={c.name}
                    size={32}
                    interactive={false}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-anima-text">
                      {c.name}
                    </div>
                    {c.temporary ? (
                      <span className="text-[10px] font-medium uppercase tracking-wide text-anima-gold/80">
                        Temporary
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="px-2 text-anima-muted disabled:opacity-30"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label="Move up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="px-2 text-anima-muted disabled:opacity-30"
                    onClick={() => move(i, 1)}
                    disabled={i === ordered.length - 1}
                    aria-label="Move down"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="px-2 text-xs text-anima-danger"
                    onClick={() => remove(c.id)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>

            <div className="border-t border-anima-border/80 pt-2 text-xs font-medium uppercase tracking-wide text-anima-muted">
              Add from library
            </div>
            {available.length === 0 ? (
              <p className="text-sm text-anima-muted">
                Everyone in your library is already in the cast.
              </p>
            ) : (
              <ul className="space-y-1">
                {available.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-white/[0.03]"
                      onClick={() => add(c)}
                    >
                      <AnimaAvatar
                        fileName={c.avatarFileName}
                        name={c.name}
                        size={28}
                        interactive={false}
                      />
                      <span className="flex-1 text-sm text-anima-text">
                        {c.name}
                      </span>
                      {c.temporary ? (
                        <span className="text-[10px] uppercase text-anima-muted">
                          Temp
                        </span>
                      ) : null}
                      <span className="text-xs text-anima-gold">Add</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex gap-2 border-t border-anima-border p-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl py-2.5 text-sm text-anima-muted hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || ordered.length === 0}
              onClick={() => void save()}
              className="flex-1 rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
            >
              {busy ? 'Saving…' : saveLabel}
            </button>
          </div>
        </div>
      </div>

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
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-4 sm:items-center"
          onClick={() => setShowNote(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl border border-anima-border bg-anima-surface p-4 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-2 text-sm font-medium text-anima-text">
              Author&apos;s Note
            </h3>
            <p className="mb-2 text-xs text-anima-muted">
              Extra instructions for this chat only.
            </p>
            <AutoGrowTextarea
              className="w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed text-anima-text"
              value={authorsNote}
              onChange={(e) => setAuthorsNote(e.target.value)}
              placeholder="e.g. Keep replies short. Stay in character."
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
            setAll((prev) =>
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
    </>
  )
}
