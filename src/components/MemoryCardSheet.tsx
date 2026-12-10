/**
 * Living Memory Card UI — Phase 5 (§17).
 * Replaces the raw markdown Memory sheet in chat.
 */

import { useEffect, useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { SharedModalSheet } from './SharedModalSheet'
import { UiIcon } from './UiIcon'
import type { Character } from '../models/character'
import type { ChatSession } from '../models/chat'
import {
  upsertEntityLabel,
  USER_ENTITY_ID,
  type CanonFact,
  type CanonFactType,
  type ChatMemoryState,
  type EntityId,
  type MemoryEpisode,
} from '../models/memoryV2'
import type { Persona } from '../models/persona'
import {
  addKnownByEntity,
  addPresentEntity,
  applyNowEdit,
  blankMemoryState,
  buildNewFact,
  canRemoveKnownByEntity,
  collectEntityOptions,
  ensureMemoryStateForManualEdit,
  entityLabel,
  filterCanonByCast,
  filterOpenThreads,
  filterSecrets,
  isCardMutationLocked,
  promoteFactToPublic,
  removeKnownByEntity,
  removePresentEntity,
  setFactImportance,
  setFactStatus,
  shouldShowMigrateBanner,
  toggleFactBoost,
  upsertFactInState,
  withUpdatedMemoryV2,
  type CastFilterId,
} from '../services/memoryCardService'
import {
  memoryFoldService,
  subscribeLiveFoldStatus,
} from '../services/memoryFoldService'
import { memorySchedulerService } from '../services/memorySchedulerService'
import { chatService } from '../services/chatService'

const CANON_TYPES: CanonFactType[] = [
  'relationship',
  'event',
  'secret',
  'promise',
  'thread',
  'goal',
  'injury',
  'item',
  'world',
  'rule',
  'other',
]

const chipClass =
  'inline-flex items-center gap-1 rounded-lg border border-anima-border bg-anima-panel px-2 py-0.5 text-[11px] text-anima-text'
const chipActiveClass =
  'inline-flex items-center gap-1 rounded-lg border border-anima-gold/50 bg-anima-gold/10 px-2 py-0.5 text-[11px] text-anima-gold'
const sectionClass = 'mb-4 rounded-xl border border-anima-border/80 bg-anima-panel/40 p-3'
const mutedBtn =
  'rounded-lg border border-anima-border px-2.5 py-1.5 text-xs text-anima-text disabled:opacity-40'
const primaryBtn =
  'rounded-lg border border-anima-gold/40 bg-anima-gold/10 px-2.5 py-1.5 text-xs text-anima-gold disabled:opacity-40'
const inputClass =
  'w-full rounded-lg border border-anima-border bg-anima-bg px-2.5 py-1.5 text-sm text-anima-text outline-none focus:border-anima-gold/50'

export function MemoryCardSheet({
  session,
  cast,
  persona,
  onSessionChange,
  onClose,
  onJumpToMessage,
}: {
  session: ChatSession
  cast: Character[]
  persona: Persona
  onSessionChange: (next: ChatSession) => void
  onClose: () => void
  onJumpToMessage: (messageId: string) => void
}) {
  const [folding, setFolding] = useState(() => isCardMutationLocked(session.id))
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [inlineNote, setInlineNote] = useState('')
  const [showLastErrorDetail, setShowLastErrorDetail] = useState(false)
  const [castFilter, setCastFilter] = useState<CastFilterId>('all')
  const [showResolvedFaded, setShowResolvedFaded] = useState(false)
  const [addingFact, setAddingFact] = useState(false)
  const [newFactText, setNewFactText] = useState('')
  const [newFactType, setNewFactType] = useState<CanonFactType>('event')
  const [newFactPrivate, setNewFactPrivate] = useState(false)

  const migrateNeeded = shouldShowMigrateBanner(session)
  const memory = session.memoryV2
  const locked = folding || busyAction != null

  useEffect(() => {
    const chatId = session.id
    setFolding(isCardMutationLocked(chatId))
    return subscribeLiveFoldStatus((id, status) => {
      if (id !== chatId) return
      setFolding(
        status != null || memorySchedulerService.isFolding(chatId),
      )
      if (status == null) {
        void chatService.findChatById(chatId).then((fresh) => {
          if (fresh) onSessionChange(fresh)
        })
        setInlineNote('')
      }
    })
  }, [session.id, onSessionChange])

  const entityOptions = useMemo(
    () =>
      collectEntityOptions({
        state: memory,
        cast,
        personaName: persona.name,
      }),
    [memory, cast, persona.name],
  )

  const openThreads = useMemo(
    () => (memory ? filterOpenThreads(memory.canon) : []),
    [memory],
  )
  const secrets = useMemo(
    () => (memory ? filterSecrets(memory.canon) : []),
    [memory],
  )
  const filteredCanon = useMemo(
    () =>
      memory
        ? filterCanonByCast(memory.canon, castFilter, {
            includeResolvedFaded: showResolvedFaded,
          })
        : [],
    [memory, castFilter, showResolvedFaded],
  )
  const episodes = memory?.episodes ?? []
  const hasSnapshot = !!memory?.lastFoldSnapshot

  const persistMemory = async (nextState: ChatMemoryState) => {
    const next = withUpdatedMemoryV2(session, nextState)
    const saved = await chatService.saveChat(next)
    onSessionChange(saved)
    return saved
  }

  const withWritableState = (): ChatMemoryState =>
    ensureMemoryStateForManualEdit({
      session,
      cast,
      personaName: persona.name,
    })

  const runMutate = async (
    note: string,
    mutate: (state: ChatMemoryState) => ChatMemoryState,
  ) => {
    if (isCardMutationLocked(session.id)) {
      setInlineNote('Fold in progress — edits pause until it finishes.')
      return
    }
    setInlineNote('')
    const base = withWritableState()
    const next = mutate(base)
    await persistMemory(next)
    if (note) setInlineNote(note)
  }

  const onSummarize = async () => {
    if (locked) return
    setBusyAction('summarize')
    setInlineNote('')
    try {
      const result = await memorySchedulerService.summarizeNow({
        chatId: session.id,
        cast,
        persona,
        session,
      })
      if (result.ok && result.skipped && result.reason === 'nothing_to_fold') {
        setInlineNote('Nothing new to summarize yet.')
      } else if (result.ok && !result.skipped) {
        onSessionChange(result.session)
      } else if (!result.ok) {
        setInlineNote(result.error || 'Summarize failed')
      }
    } finally {
      setBusyAction(null)
      setFolding(isCardMutationLocked(session.id))
    }
  }

  const onUndo = async () => {
    if (locked || !hasSnapshot) return
    setBusyAction('undo')
    setInlineNote('')
    try {
      const result = await memoryFoldService.undoLastFold({
        chatId: session.id,
      })
      if (result.ok) {
        onSessionChange(result.session)
        setInlineNote('Last fold undone.')
      } else {
        setInlineNote(result.error || 'Nothing to undo')
      }
    } finally {
      setBusyAction(null)
    }
  }

  const onRerun = async () => {
    if (locked || !hasSnapshot) return
    setBusyAction('rerun')
    setInlineNote('')
    try {
      const result = await memoryFoldService.rerunLastFold({
        chatId: session.id,
        cast,
        persona,
      })
      if (result.ok) {
        onSessionChange(result.session)
      } else {
        setInlineNote(result.error || 'Re-run failed')
      }
    } finally {
      setBusyAction(null)
      setFolding(isCardMutationLocked(session.id))
    }
  }

  const onMigrate = async () => {
    if (locked) return
    setBusyAction('migrate')
    setInlineNote('')
    try {
      const next = await memoryFoldService.migrateLegacyMemory({
        session,
        cast,
        persona,
        llmAssist: false,
      })
      onSessionChange(next)
      setInlineNote('Legacy memory migrated.')
    } catch (e) {
      setInlineNote(e instanceof Error ? e.message : 'Migrate failed')
    } finally {
      setBusyAction(null)
    }
  }

  const patchFact = async (
    factId: string,
    patch: (fact: CanonFact) => CanonFact | null,
  ) => {
    await runMutate('', (state) => {
      const fact = state.canon.find((f) => f.id === factId)
      if (!fact) return state
      const nextFact = patch(fact)
      if (!nextFact) return state
      return upsertFactInState(state, nextFact)
    })
  }

  const onAddFact = async () => {
    const text = newFactText.trim()
    if (!text) return
    await runMutate('', (state) => {
      let next = state
      const knownBy: 'public' | EntityId[] = newFactPrivate
        ? [USER_ENTITY_ID]
        : 'public'
      if (newFactPrivate) {
        next = ensureMemoryStateForManualEdit({
          session: { ...session, memoryV2: next },
          cast,
          personaName: persona.name,
        })
      }
      const fact = buildNewFact({
        text,
        type: newFactType,
        knownBy,
        entities: newFactPrivate ? [USER_ENTITY_ID] : [],
      })
      return upsertFactInState(next, fact)
    })
    setNewFactText('')
    setAddingFact(false)
  }

  return (
    <SharedModalSheet title="Living Memory" onClose={onClose} size="md">
        {/* Header actions */}
        <div className="mb-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={primaryBtn}
            disabled={locked}
            onClick={() => void onSummarize()}
          >
            {busyAction === 'summarize' || folding
              ? 'Summarizing…'
              : 'Summarize Now'}
          </button>
          <button
            type="button"
            className={mutedBtn}
            disabled={locked || !hasSnapshot}
            onClick={() => void onUndo()}
          >
            Undo Last Fold
          </button>
          <button
            type="button"
            className={mutedBtn}
            disabled={locked || !hasSnapshot}
            onClick={() => void onRerun()}
          >
            Re-run Last Fold
          </button>
        </div>

        {folding ? (
          <p className="mb-3 text-xs text-anima-muted">
            Fold in progress — card edits pause until it finishes.
          </p>
        ) : null}
        {inlineNote ? (
          <p className="mb-3 text-xs text-anima-muted">{inlineNote}</p>
        ) : null}

        {memory?.lastRun?.state === 'error' ? (
          <div className="mb-4 rounded-xl border border-anima-danger/30 bg-anima-danger/5 p-3">
            <p className="text-xs font-medium text-anima-text">Last fold error</p>
            <p className="mt-1 text-xs text-anima-muted">
              {memory.lastRun.message}
            </p>
            {memory.lastRun.detail &&
            memory.lastRun.detail !== memory.lastRun.message ? (
              <div className="mt-2">
                <button
                  type="button"
                  className="text-[11px] text-anima-gold underline"
                  onClick={() => setShowLastErrorDetail((v) => !v)}
                >
                  {showLastErrorDetail ? 'Hide details' : 'Show details'}
                </button>
                {showLastErrorDetail ? (
                  <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-black/20 p-2 text-[10px] text-anima-muted">
                    {memory.lastRun.detail}
                  </pre>
                ) : null}
              </div>
            ) : null}
            {memory.lastRun.retryable ? (
              <button
                type="button"
                className={`${primaryBtn} mt-2`}
                disabled={locked}
                onClick={() => void onSummarize()}
              >
                Retry fold
              </button>
            ) : null}
          </div>
        ) : null}

        {migrateNeeded ? (
          <div className="mb-4 rounded-xl border border-anima-gold/40 bg-anima-gold/10 p-3">
            <p className="mb-2 text-sm text-anima-text">
              Migrate Legacy Memory
            </p>
            <p className="mb-3 text-xs text-anima-muted">
              This chat still has the old Scene / Ledger summary. Migrate to
              Living Memory (Canon / Episodes / Now). The original text is kept
              as a read-only fallback.
            </p>
            <button
              type="button"
              className={primaryBtn}
              disabled={locked}
              onClick={() => void onMigrate()}
            >
              {busyAction === 'migrate' ? 'Migrating…' : 'Migrate now'}
            </button>
            <div className="mt-3">
              <p className="mb-1 text-[11px] uppercase tracking-wide text-anima-muted">
                Legacy summary (read-only)
              </p>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-anima-border bg-anima-bg p-2 text-xs text-anima-muted">
                {(session.memorySummary ?? '').trim() || '(empty)'}
              </pre>
            </div>
          </div>
        ) : null}

        {!memory && !migrateNeeded ? (
          <div className={sectionClass}>
            <p className="mb-2 text-sm text-anima-text">No Living Memory yet</p>
            <p className="mb-3 text-xs text-anima-muted">
              Summarize Now folds recent chat into Canon / Episodes / Now, or add
              a fact manually.
            </p>
            <button
              type="button"
              className={mutedBtn}
              disabled={locked}
              onClick={() => {
                void (async () => {
                  const seed = blankMemoryState(cast, persona.name)
                  await persistMemory(seed)
                  setAddingFact(true)
                })()
              }}
            >
              Start blank + Add Fact
            </button>
          </div>
        ) : null}

        {memory && !migrateNeeded ? (
          <>
            <NowSection
              memory={memory}
              entityOptions={entityOptions}
              locked={locked}
              onChangeLocation={(location) =>
                void runMutate('', (s) =>
                  applyNowEdit(s, { location }, {
                    messageFallbackId: session.messages.at(-1)?.id,
                  }),
                )
              }
              onChangeTime={(timeLabel) =>
                void runMutate('', (s) =>
                  applyNowEdit(s, { timeLabel }, {
                    messageFallbackId: session.messages.at(-1)?.id,
                  }),
                )
              }
              onChangeSummary={(sceneSummary) =>
                void runMutate('', (s) =>
                  applyNowEdit(s, { sceneSummary }, {
                    messageFallbackId: session.messages.at(-1)?.id,
                  }),
                )
              }
              onAddPresent={(id, label) =>
                void runMutate('', (s) =>
                  addPresentEntity(s, id, label, {
                    messageFallbackId: session.messages.at(-1)?.id,
                  }),
                )
              }
              onRemovePresent={(id) =>
                void runMutate('', (s) => removePresentEntity(s, id))
              }
            />

            <ThreadsSection
              facts={openThreads}
              memory={memory}
              locked={locked}
              onResolve={(id) =>
                void patchFact(id, (f) => setFactStatus(f, 'resolved'))
              }
              onFade={(id) =>
                void patchFact(id, (f) => setFactStatus(f, 'faded'))
              }
              onStar={(id) => void patchFact(id, toggleFactBoost)}
              onImportance={(id, n) =>
                void patchFact(id, (f) => setFactImportance(f, n))
              }
            />

            <SecretsSection
              facts={secrets}
              memory={memory}
              entityOptions={entityOptions}
              locked={locked}
              onRemoveKnownBy={(factId, entityId) =>
                void patchFact(factId, (f) => {
                  const result = removeKnownByEntity(f, entityId)
                  if (!result.ok) {
                    setInlineNote(result.message)
                    return null
                  }
                  return result.fact
                })
              }
              onAddKnownBy={(factId, entityId, label) =>
                void runMutate('', (state) => {
                  let next = ensureMemoryStateForManualEdit({
                    session: { ...session, memoryV2: state },
                    cast,
                    personaName: persona.name,
                  })
                  const opt = entityOptions.find((o) => o.id === entityId)
                  next = upsertEntityLabel(
                    next,
                    entityId,
                    label || opt?.label || entityId,
                  )
                  const fact = next.canon.find((f) => f.id === factId)
                  if (!fact) return next
                  return upsertFactInState(
                    next,
                    addKnownByEntity(fact, entityId),
                  )
                })
              }
              onPromote={(id) =>
                void patchFact(id, promoteFactToPublic)
              }
            />

            <AllCanonSection
              facts={filteredCanon}
              memory={memory}
              castFilter={castFilter}
              entityOptions={entityOptions}
              showResolvedFaded={showResolvedFaded}
              locked={locked}
              addingFact={addingFact}
              newFactText={newFactText}
              newFactType={newFactType}
              newFactPrivate={newFactPrivate}
              onCastFilter={setCastFilter}
              onToggleResolvedFaded={() =>
                setShowResolvedFaded((v) => !v)
              }
              onStartAdd={() => setAddingFact(true)}
              onCancelAdd={() => {
                setAddingFact(false)
                setNewFactText('')
              }}
              onNewFactText={setNewFactText}
              onNewFactType={setNewFactType}
              onNewFactPrivate={setNewFactPrivate}
              onSubmitAdd={() => void onAddFact()}
              onEditText={(id, text) =>
                void patchFact(id, (f) => ({
                  ...f,
                  text: text.trim() || f.text,
                  updatedAt: new Date().toISOString(),
                }))
              }
              onBoost={(id) => void patchFact(id, toggleFactBoost)}
              onStatus={(id, status) =>
                void patchFact(id, (f) => setFactStatus(f, status))
              }
              onImportance={(id, n) =>
                void patchFact(id, (f) => setFactImportance(f, n))
              }
              onRemoveKnownBy={(factId, entityId) =>
                void patchFact(factId, (f) => {
                  const result = removeKnownByEntity(f, entityId)
                  if (!result.ok) {
                    setInlineNote(result.message)
                    return null
                  }
                  return result.fact
                })
              }
              onAddKnownBy={(factId, entityId, label) =>
                void runMutate('', (state) => {
                  let next = ensureMemoryStateForManualEdit({
                    session: { ...session, memoryV2: state },
                    cast,
                    personaName: persona.name,
                  })
                  next = upsertEntityLabel(next, entityId, label || entityId)
                  const fact = next.canon.find((f) => f.id === factId)
                  if (!fact) return next
                  return upsertFactInState(
                    next,
                    addKnownByEntity(fact, entityId),
                  )
                })
              }
              onPromote={(id) =>
                void patchFact(id, promoteFactToPublic)
              }
            />

            <EpisodesSection
              episodes={episodes}
              memory={memory}
              onJump={(messageId) => {
                onJumpToMessage(messageId)
                onClose()
              }}
            />
          </>
        ) : null}
    </SharedModalSheet>
  )
}

function NowSection({
  memory,
  entityOptions,
  locked,
  onChangeLocation,
  onChangeTime,
  onChangeSummary,
  onAddPresent,
  onRemovePresent,
}: {
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  onChangeLocation: (v: string) => void
  onChangeTime: (v: string) => void
  onChangeSummary: (v: string) => void
  onAddPresent: (id: EntityId, label: string) => void
  onRemovePresent: (id: EntityId) => void
}) {
  const now = memory.now
  const [loc, setLoc] = useState(now?.location ?? '')
  const [time, setTime] = useState(now?.timeLabel ?? '')
  const [summary, setSummary] = useState(now?.sceneSummary ?? '')

  useEffect(() => {
    setLoc(now?.location ?? '')
    setTime(now?.timeLabel ?? '')
    setSummary(now?.sceneSummary ?? '')
  }, [now?.location, now?.timeLabel, now?.sceneSummary, now?.updatedAt])

  const present = now?.presentEntityIds ?? []
  const addable = entityOptions.filter((o) => !present.includes(o.id))

  return (
    <section className={sectionClass}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Now
      </h3>
      <label className="mb-2 block text-[11px] text-anima-muted">
        Location
        <input
          className={`${inputClass} mt-1`}
          value={loc}
          disabled={locked}
          onChange={(e) => setLoc(e.target.value)}
          onBlur={() => {
            if (loc !== (now?.location ?? '')) onChangeLocation(loc)
          }}
        />
      </label>
      <label className="mb-2 block text-[11px] text-anima-muted">
        Time
        <input
          className={`${inputClass} mt-1`}
          value={time}
          disabled={locked}
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => {
            if (time !== (now?.timeLabel ?? '')) onChangeTime(time)
          }}
        />
      </label>
      <div className="mb-2">
        <div className="mb-1 text-[11px] text-anima-muted">Present</div>
        <div className="flex flex-wrap gap-1.5">
          {present.map((id) => (
            <span key={id} className={chipClass}>
              {entityLabel(memory, id)}
              <button
                type="button"
                className="text-anima-muted"
                disabled={locked}
                aria-label={`Remove ${entityLabel(memory, id)}`}
                onClick={() => onRemovePresent(id)}
              >
                ×
              </button>
            </span>
          ))}
          {addable.length ? (
            <select
              className="rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] text-anima-text disabled:opacity-40"
              disabled={locked}
              defaultValue=""
              onChange={(e) => {
                const id = e.target.value
                e.target.value = ''
                if (!id) return
                const opt = entityOptions.find((o) => o.id === id)
                onAddPresent(id, opt?.label ?? id)
              }}
            >
              <option value="">+ present</option>
              {addable.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>
      <label className="block text-[11px] text-anima-muted">
        Summary
        <AutoGrowTextarea
          className={`${inputClass} mt-1`}
          value={summary}
          disabled={locked}
          minRows={2}
          maxRows={6}
          onChange={(e) => setSummary(e.target.value)}
          onBlur={() => {
            if (summary !== (now?.sceneSummary ?? '')) onChangeSummary(summary)
          }}
        />
      </label>
      {now?.asOfMessageId ? (
        <p className="mt-1 text-[10px] text-anima-muted/80">
          Checkpoint as of {now.asOfMessageId}
        </p>
      ) : (
        <p className="mt-1 text-[10px] text-anima-muted/80">
          No checkpoint yet — edit fields or Summarize Now.
        </p>
      )}
    </section>
  )
}

function ThreadsSection({
  facts,
  memory,
  locked,
  onResolve,
  onFade,
  onStar,
  onImportance,
}: {
  facts: CanonFact[]
  memory: ChatMemoryState
  locked: boolean
  onResolve: (id: string) => void
  onFade: (id: string) => void
  onStar: (id: string) => void
  onImportance: (id: string, n: 1 | 2 | 3 | 4 | 5) => void
}) {
  return (
    <section className={sectionClass}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Open Threads & Promises
      </h3>
      {!facts.length ? (
        <p className="text-xs text-anima-muted">No open promises, threads, or goals.</p>
      ) : (
        <ul className="space-y-2">
          {facts.map((f) => (
            <li
              key={f.id}
              className="rounded-lg border border-anima-border/60 bg-anima-bg/60 p-2"
            >
              <div className="mb-1 flex items-center gap-2">
                <span className={chipClass}>{f.type}</span>
                <button
                  type="button"
                  className={
                    f.userBoosted
                      ? 'text-anima-gold'
                      : 'text-anima-muted'
                  }
                  disabled={locked}
                  aria-label="Toggle importance star"
                  onClick={() => onStar(f.id)}
                >
                  <UiIcon
                    icon={Star}
                    size={14}
                    className={
                      f.userBoosted ? 'fill-anima-gold text-anima-gold' : ''
                    }
                  />
                </button>
                <select
                  className="ml-auto rounded border border-anima-border bg-anima-bg px-1 text-[11px] disabled:opacity-40"
                  disabled={locked}
                  value={f.importance}
                  onChange={(e) =>
                    onImportance(
                      f.id,
                      Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
                    )
                  }
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mb-2 text-sm text-anima-text">{f.text}</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={mutedBtn}
                  disabled={locked}
                  onClick={() => onResolve(f.id)}
                >
                  Resolve
                </button>
                <button
                  type="button"
                  className={mutedBtn}
                  disabled={locked}
                  onClick={() => onFade(f.id)}
                >
                  Fade
                </button>
              </div>
              <p className="mt-1 text-[10px] text-anima-muted">
                {f.knownBy === 'public'
                  ? 'public'
                  : f.knownBy.map((id) => entityLabel(memory, id)).join(', ')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function SecretsSection({
  facts,
  memory,
  entityOptions,
  locked,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
}: {
  facts: CanonFact[]
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
}) {
  return (
    <section className={sectionClass}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Secrets
      </h3>
      {!facts.length ? (
        <p className="text-xs text-anima-muted">No private facts.</p>
      ) : (
        <ul className="space-y-2">
          {facts.map((f) => (
            <SecretFactRow
              key={f.id}
              fact={f}
              memory={memory}
              entityOptions={entityOptions}
              locked={locked}
              onRemoveKnownBy={onRemoveKnownBy}
              onAddKnownBy={onAddKnownBy}
              onPromote={onPromote}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function SecretFactRow({
  fact,
  memory,
  entityOptions,
  locked,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
}: {
  fact: CanonFact
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
}) {
  const known =
    fact.knownBy === 'public' ? ([] as EntityId[]) : fact.knownBy
  const addable = entityOptions.filter((o) => !known.includes(o.id))

  return (
    <li className="rounded-lg border border-anima-border/60 bg-anima-bg/60 p-2">
      <div className="mb-1 flex items-center gap-2">
        <span className={chipClass}>{fact.type}</span>
        <span className="text-[10px] text-anima-muted">{fact.status}</span>
      </div>
      <p className="mb-2 text-sm text-anima-text">{fact.text}</p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {known.map((id) => {
          const canRemove = canRemoveKnownByEntity(fact, id)
          return (
            <span key={id} className={chipClass} title={
              canRemove
                ? undefined
                : 'Cannot remove last knownBy — promote, add another, or fade/resolve'
            }>
              {entityLabel(memory, id)}
              <button
                type="button"
                className="text-anima-muted disabled:opacity-30"
                disabled={locked || !canRemove}
                aria-label={`Remove ${entityLabel(memory, id)} from knownBy`}
                onClick={() => onRemoveKnownBy(fact.id, id)}
              >
                ×
              </button>
            </span>
          )
        })}
        {addable.length ? (
          <select
            className="rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] disabled:opacity-40"
            disabled={locked}
            defaultValue=""
            onChange={(e) => {
              const id = e.target.value
              e.target.value = ''
              if (!id) return
              const opt = entityOptions.find((o) => o.id === id)
              onAddKnownBy(fact.id, id, opt?.label ?? id)
            }}
          >
            <option value="">+ knownBy</option>
            {addable.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <button
        type="button"
        className={mutedBtn}
        disabled={locked}
        onClick={() => onPromote(fact.id)}
      >
        Promote to public
      </button>
    </li>
  )
}

function AllCanonSection({
  facts,
  memory,
  castFilter,
  entityOptions,
  showResolvedFaded,
  locked,
  addingFact,
  newFactText,
  newFactType,
  newFactPrivate,
  onCastFilter,
  onToggleResolvedFaded,
  onStartAdd,
  onCancelAdd,
  onNewFactText,
  onNewFactType,
  onNewFactPrivate,
  onSubmitAdd,
  onEditText,
  onBoost,
  onStatus,
  onImportance,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
}: {
  facts: CanonFact[]
  memory: ChatMemoryState
  castFilter: CastFilterId
  entityOptions: Array<{ id: EntityId; label: string }>
  showResolvedFaded: boolean
  locked: boolean
  addingFact: boolean
  newFactText: string
  newFactType: CanonFactType
  newFactPrivate: boolean
  onCastFilter: (f: CastFilterId) => void
  onToggleResolvedFaded: () => void
  onStartAdd: () => void
  onCancelAdd: () => void
  onNewFactText: (v: string) => void
  onNewFactType: (v: CanonFactType) => void
  onNewFactPrivate: (v: boolean) => void
  onSubmitAdd: () => void
  onEditText: (id: string, text: string) => void
  onBoost: (id: string) => void
  onStatus: (id: string, status: CanonFact['status']) => void
  onImportance: (id: string, n: 1 | 2 | 3 | 4 | 5) => void
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
}) {
  const filters: Array<{ id: CastFilterId; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'public', label: 'Public' },
    ...entityOptions.map((o) => ({ id: o.id as CastFilterId, label: o.label })),
  ]

  return (
    <section className={sectionClass}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-anima-muted">
          All Canon
        </h3>
        <button
          type="button"
          className={primaryBtn}
          disabled={locked}
          onClick={onStartAdd}
        >
          + Add Fact
        </button>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={String(f.id)}
            type="button"
            className={castFilter === f.id ? chipActiveClass : chipClass}
            onClick={() => onCastFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="mb-2 text-[11px] text-anima-muted underline"
        onClick={onToggleResolvedFaded}
      >
        {showResolvedFaded
          ? 'Hide resolved / faded'
          : 'Show resolved / faded'}
      </button>

      {addingFact ? (
        <div className="mb-3 rounded-lg border border-anima-gold/30 bg-anima-bg p-2">
          <select
            className={`${inputClass} mb-2`}
            value={newFactType}
            disabled={locked}
            onChange={(e) =>
              onNewFactType(e.target.value as CanonFactType)
            }
          >
            {CANON_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <AutoGrowTextarea
            className={`${inputClass} mb-2`}
            value={newFactText}
            disabled={locked}
            minRows={2}
            maxRows={6}
            placeholder="Fact text…"
            onChange={(e) => onNewFactText(e.target.value)}
          />
          <label className="mb-2 flex items-center gap-2 text-xs text-anima-muted">
            <input
              type="checkbox"
              checked={newFactPrivate}
              disabled={locked}
              onChange={(e) => onNewFactPrivate(e.target.checked)}
            />
            Private to you (knownBy: user)
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className={primaryBtn}
              disabled={locked || !newFactText.trim()}
              onClick={onSubmitAdd}
            >
              Save fact
            </button>
            <button
              type="button"
              className={mutedBtn}
              disabled={locked}
              onClick={onCancelAdd}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {!facts.length ? (
        <p className="text-xs text-anima-muted">No facts for this filter.</p>
      ) : (
        <ul className="space-y-2">
          {facts.map((f) => (
            <CanonFactRow
              key={f.id}
              fact={f}
              memory={memory}
              entityOptions={entityOptions}
              locked={locked}
              onEditText={onEditText}
              onBoost={onBoost}
              onStatus={onStatus}
              onImportance={onImportance}
              onRemoveKnownBy={onRemoveKnownBy}
              onAddKnownBy={onAddKnownBy}
              onPromote={onPromote}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function CanonFactRow({
  fact,
  memory,
  entityOptions,
  locked,
  onEditText,
  onBoost,
  onStatus,
  onImportance,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
}: {
  fact: CanonFact
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  onEditText: (id: string, text: string) => void
  onBoost: (id: string) => void
  onStatus: (id: string, status: CanonFact['status']) => void
  onImportance: (id: string, n: 1 | 2 | 3 | 4 | 5) => void
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
}) {
  const [draft, setDraft] = useState(fact.text)
  useEffect(() => {
    setDraft(fact.text)
  }, [fact.text, fact.updatedAt])

  const known =
    fact.knownBy === 'public' ? null : fact.knownBy
  const addable = known
    ? entityOptions.filter((o) => !known.includes(o.id))
    : []

  return (
    <li className="rounded-lg border border-anima-border/60 bg-anima-bg/60 p-2">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className={chipClass}>{fact.type}</span>
        <button
          type="button"
          className={fact.userBoosted ? 'text-anima-gold' : 'text-anima-muted'}
          disabled={locked}
          onClick={() => onBoost(fact.id)}
        >
          <UiIcon
            icon={Star}
            size={14}
            className={
              fact.userBoosted ? 'fill-anima-gold text-anima-gold' : ''
            }
          />
        </button>
        <select
          className="rounded border border-anima-border bg-anima-bg px-1 text-[11px] disabled:opacity-40"
          disabled={locked}
          value={fact.status}
          onChange={(e) =>
            onStatus(fact.id, e.target.value as CanonFact['status'])
          }
        >
          {(['open', 'resolved', 'faded', 'superseded'] as const).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className="rounded border border-anima-border bg-anima-bg px-1 text-[11px] disabled:opacity-40"
          disabled={locked}
          value={fact.importance}
          onChange={(e) =>
            onImportance(
              fact.id,
              Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
            )
          }
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              imp {n}
            </option>
          ))}
        </select>
      </div>
      <AutoGrowTextarea
        className={`${inputClass} mb-2`}
        value={draft}
        disabled={locked}
        minRows={1}
        maxRows={6}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft.trim() !== fact.text) onEditText(fact.id, draft)
        }}
      />
      <div className="mb-1 flex flex-wrap gap-1.5">
        {fact.knownBy === 'public' ? (
          <span className={chipClass}>public</span>
        ) : (
          known!.map((id) => {
            const canRemove = canRemoveKnownByEntity(fact, id)
            return (
              <span key={id} className={chipClass}>
                {entityLabel(memory, id)}
                <button
                  type="button"
                  className="text-anima-muted disabled:opacity-30"
                  disabled={locked || !canRemove}
                  onClick={() => onRemoveKnownBy(fact.id, id)}
                >
                  ×
                </button>
              </span>
            )
          })
        )}
        {known && addable.length ? (
          <select
            className="rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] disabled:opacity-40"
            disabled={locked}
            defaultValue=""
            onChange={(e) => {
              const id = e.target.value
              e.target.value = ''
              if (!id) return
              const opt = entityOptions.find((o) => o.id === id)
              onAddKnownBy(fact.id, id, opt?.label ?? id)
            }}
          >
            <option value="">+ knownBy</option>
            {addable.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {fact.knownBy !== 'public' ? (
        <button
          type="button"
          className={`${mutedBtn} mt-1`}
          disabled={locked}
          onClick={() => onPromote(fact.id)}
        >
          Promote to public
        </button>
      ) : null}
    </li>
  )
}

function EpisodesSection({
  episodes,
  memory,
  onJump,
}: {
  episodes: MemoryEpisode[]
  memory: ChatMemoryState
  onJump: (messageId: string) => void
}) {
  const ordered = [...episodes].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  )

  return (
    <section className={sectionClass}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Episodes Timeline
      </h3>
      {!ordered.length ? (
        <p className="text-xs text-anima-muted">No episodes yet.</p>
      ) : (
        <ul className="space-y-2">
          {ordered.map((ep) => (
            <li
              key={ep.id}
              className="rounded-lg border border-anima-border/60 bg-anima-bg/60 p-2"
            >
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <span className="text-sm text-anima-text">{ep.title}</span>
                <span className={chipClass}>{ep.visibility}</span>
              </div>
              {ep.synopsis ? (
                <p className="mb-2 text-xs text-anima-muted">{ep.synopsis}</p>
              ) : null}
              <div className="mb-2 flex flex-wrap gap-1">
                {ep.presentEntityIds.map((id) => (
                  <span key={id} className={chipClass}>
                    {entityLabel(memory, id)}
                  </span>
                ))}
                {ep.entities
                  .filter((id) => !ep.presentEntityIds.includes(id))
                  .map((id) => (
                    <span
                      key={`e-${id}`}
                      className={`${chipClass} opacity-70`}
                    >
                      about: {entityLabel(memory, id)}
                    </span>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {ep.startMessageId ? (
                  <button
                    type="button"
                    className={mutedBtn}
                    onClick={() => onJump(ep.startMessageId)}
                  >
                    Jump to start
                  </button>
                ) : null}
                {ep.endMessageId && ep.endMessageId !== ep.startMessageId ? (
                  <button
                    type="button"
                    className={mutedBtn}
                    onClick={() => onJump(ep.endMessageId)}
                  >
                    Jump to end
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
