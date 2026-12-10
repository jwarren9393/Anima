/**
 * Living Memory Card UI — Phase 5 (§17) + UX Overhaul.
 * Tabbed, searchable, sortable Memory drawer with per-chat scroll/view persistence.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Info, Search, Star, Trash2, X } from 'lucide-react'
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
  computeMemoryTabCounts,
  deleteEpisodeFromState,
  deleteFactFromState,
  ensureMemoryStateForManualEdit,
  entityLabel,
  FACT_STATUS_LABELS,
  FACT_TYPE_LABELS,
  filterMemoryEpisodes,
  filterMemoryFacts,
  formatPriorityOption,
  isCardMutationLocked,
  nowMatchesFilters,
  promoteFactToPublic,
  removeKnownByEntity,
  removePresentEntity,
  restoreDeletedMemoryEntry,
  setFactImportance,
  setFactStatus,
  shouldShowMigrateBanner,
  SORT_MODE_LABELS,
  sortMemoryEpisodes,
  sortMemoryFacts,
  toggleFactBoost,
  upsertFactInState,
  withUpdatedMemoryV2,
  type CastFilterId,
  type DeletedMemoryEntry,
  type MemoryCardTab,
  type MemorySortMode,
} from '../services/memoryCardService'
import {
  getEffectiveTabSort,
  getMemoryCardUiState,
  patchMemoryCardUiState,
  type MemoryCardUiState,
} from '../services/memoryCardUiState'
import {
  memoryFoldService,
  subscribeLiveFoldStatus,
} from '../services/memoryFoldService'
import { memorySchedulerService } from '../services/memorySchedulerService'
import { chatService } from '../services/chatService'

const CANON_TYPES: CanonFactType[] = [
  'event',
  'relationship',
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

const PRIORITY_LEVELS: Array<1 | 2 | 3 | 4 | 5> = [5, 4, 3, 2, 1]

const SORT_MODES: MemorySortMode[] = [
  'newest',
  'chronological',
  'importance',
  'character',
]

const TABS: Array<{ id: MemoryCardTab; label: string }> = [
  { id: 'now', label: 'Now' },
  { id: 'threads', label: 'Threads' },
  { id: 'facts', label: 'Facts & Secrets' },
  { id: 'episodes', label: 'Episodes' },
]

const chipClass =
  'inline-flex items-center gap-1 rounded-lg border border-anima-border bg-anima-panel px-2 py-0.5 text-[11px] text-anima-text'
const chipActiveClass =
  'inline-flex items-center gap-1 rounded-lg border border-anima-gold/50 bg-anima-gold/15 px-2 py-0.5 text-[11px] font-medium text-anima-gold'
const sectionClass =
  'rounded-xl border border-anima-border/80 bg-anima-panel/40 p-3'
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
  const [lastDeleted, setLastDeleted] = useState<DeletedMemoryEntry | null>(null)
  const [showLastErrorDetail, setShowLastErrorDetail] = useState(false)

  const [uiState, setUiState] = useState<MemoryCardUiState>(() =>
    getMemoryCardUiState(session.id),
  )

  const [addingFact, setAddingFact] = useState(false)
  const [newFactText, setNewFactText] = useState('')
  const [newFactType, setNewFactType] = useState<CanonFactType>('event')
  const [newFactPrivate, setNewFactPrivate] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [showBackToTop, setShowBackToTop] = useState(false)

  const migrateNeeded = shouldShowMigrateBanner(session)
  const memory = session.memoryV2
  const locked = folding || busyAction != null

  // Sync persisted view state when switching chats.
  useEffect(() => {
    setUiState(getMemoryCardUiState(session.id))
    setLastDeleted(null)
  }, [session.id])

  // Restore scroll position for the active tab on open or tab switch.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const targetTop = uiState.scrollTopByTab[uiState.activeTab] ?? 0
    const raf = window.requestAnimationFrame(() => {
      if (!scrollRef.current) return
      scrollRef.current.scrollTop = targetTop
      setShowBackToTop(scrollRef.current.scrollTop > 160)
    })
    return () => window.cancelAnimationFrame(raf)
    // Only re-run when opening/switching chat or switching tabs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, uiState.activeTab, migrateNeeded, Boolean(memory)])

  const updateUi = useCallback(
    (
      patch: Parameters<typeof patchMemoryCardUiState>[1],
      options: { resetScroll?: boolean } = {},
    ) => {
      const nextPatch = { ...patch }
      if (options.resetScroll) {
        const tab = patch.activeTab ?? uiState.activeTab
        nextPatch.scrollTopByTab = {
          ...(patch.scrollTopByTab ?? {}),
          [tab]: 0,
        }
        if (scrollRef.current) {
          scrollRef.current.scrollTop = 0
          setShowBackToTop(false)
        }
      }
      const saved = patchMemoryCardUiState(session.id, nextPatch)
      setUiState(saved)
    },
    [session.id, uiState.activeTab],
  )

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollTop
    setShowBackToTop(top > 160)
    patchMemoryCardUiState(session.id, {
      scrollTopByTab: { [uiState.activeTab]: top },
    })
  }

  const scrollToTop = () => {
    const el = scrollRef.current
    if (!el) return
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      el.scrollTop = 0
    }
  }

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

  const filterOptions = useMemo(
    () => ({
      query: uiState.searchQuery,
      castFilter: uiState.castFilter,
      showResolvedFaded: uiState.showResolvedFaded,
      secretsOnly: uiState.secretsOnly,
    }),
    [
      uiState.searchQuery,
      uiState.castFilter,
      uiState.showResolvedFaded,
      uiState.secretsOnly,
    ],
  )

  const tabCounts = useMemo(
    () => computeMemoryTabCounts(memory, filterOptions),
    [memory, filterOptions],
  )

  const activeSort = getEffectiveTabSort(uiState, uiState.activeTab)

  const visibleThreads = useMemo(() => {
    if (!memory) return []
    const filtered = filterMemoryFacts(memory.canon, memory, {
      ...filterOptions,
      threadsOnly: true,
    })
    return sortMemoryFacts(
      filtered,
      getEffectiveTabSort(uiState, 'threads'),
      memory,
    )
  }, [memory, filterOptions, uiState])

  const visibleFacts = useMemo(() => {
    if (!memory) return []
    const filtered = filterMemoryFacts(memory.canon, memory, filterOptions)
    return sortMemoryFacts(
      filtered,
      getEffectiveTabSort(uiState, 'facts'),
      memory,
    )
  }, [memory, filterOptions, uiState])

  const visibleEpisodes = useMemo(() => {
    if (!memory) return []
    const filtered = filterMemoryEpisodes(memory.episodes, memory, filterOptions)
    return sortMemoryEpisodes(
      filtered,
      getEffectiveTabSort(uiState, 'episodes'),
      memory,
    )
  }, [memory, filterOptions, uiState])

  const nowMatches = useMemo(
    () => nowMatchesFilters(memory, filterOptions),
    [memory, filterOptions],
  )

  const hasActiveFilters = Boolean(
    uiState.searchQuery.trim() ||
      uiState.castFilter !== 'all' ||
      uiState.showResolvedFaded ||
      uiState.secretsOnly,
  )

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

  const onDeleteFact = async (factId: string) => {
    await runMutate('', (state) => {
      const res = deleteFactFromState(state, factId)
      if (res.deleted) setLastDeleted(res.deleted)
      return res.state
    })
  }

  const onDeleteEpisode = async (episodeId: string) => {
    await runMutate('', (state) => {
      const res = deleteEpisodeFromState(state, episodeId)
      if (res.deleted) setLastDeleted(res.deleted)
      return res.state
    })
  }

  const onUndoDelete = async () => {
    if (!lastDeleted || locked) return
    const pending = lastDeleted
    setLastDeleted(null)
    await runMutate('Entry restored.', (state) =>
      restoreDeletedMemoryEntry(state, pending),
    )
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

  const clearAllFilters = () => {
    updateUi(
      {
        searchQuery: '',
        castFilter: 'all',
        showResolvedFaded: false,
        secretsOnly: false,
      },
      { resetScroll: true },
    )
  }

  return (
    <SharedModalSheet
      title="Living Memory"
      onClose={onClose}
      size="lg"
      fillHeight
      flexBody
      padded={false}
    >
      {/* Sticky header chrome: fold controls + search + tabs + filters/sort */}
      <div className="shrink-0 border-b border-anima-border/80 bg-anima-surface px-3 pt-2.5 pb-2.5 sm:px-4">
        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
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
          <p className="mt-2 text-xs text-anima-muted">
            Fold in progress — card edits pause until it finishes.
          </p>
        ) : null}
        {inlineNote ? (
          <p className="mt-2 text-xs text-anima-gold">{inlineNote}</p>
        ) : null}
        {lastDeleted ? (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-anima-gold/40 bg-anima-gold/10 px-2.5 py-1.5 text-xs">
            <span className="min-w-0 truncate text-anima-text">
              Removed{' '}
              {lastDeleted.kind === 'fact'
                ? `“${lastDeleted.fact.text}”`
                : `episode “${lastDeleted.episode.title}”`}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={locked}
                onClick={() => void onUndoDelete()}
                className="font-semibold text-anima-gold underline disabled:opacity-40"
              >
                Undo
              </button>
              <button
                type="button"
                aria-label="Dismiss undo notice"
                onClick={() => setLastDeleted(null)}
                className="text-anima-muted hover:text-anima-text"
              >
                <UiIcon icon={X} size={12} />
              </button>
            </div>
          </div>
        ) : null}

        {memory && !migrateNeeded ? (
          <div className="mt-2.5 space-y-2">
            {/* Search bar */}
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-2.5 text-anima-muted">
                <UiIcon icon={Search} size={14} />
              </span>
              <input
                type="search"
                value={uiState.searchQuery}
                onChange={(e) =>
                  updateUi(
                    { searchQuery: e.target.value },
                    { resetScroll: true },
                  )
                }
                placeholder="Search facts, threads, characters, episodes…"
                aria-label="Search memory"
                className="w-full rounded-xl border border-anima-border bg-anima-bg py-1.5 pr-8 pl-8 text-xs text-anima-text outline-none focus:border-anima-gold/60"
              />
              {uiState.searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() =>
                    updateUi({ searchQuery: '' }, { resetScroll: true })
                  }
                  className="absolute right-2 rounded-full p-0.5 text-anima-muted hover:text-anima-text"
                >
                  <UiIcon icon={X} size={13} />
                </button>
              ) : null}
            </div>

            {/* Section tabs with live badge counts */}
            <div
              role="tablist"
              aria-label="Memory sections"
              className="flex flex-wrap gap-1.5"
            >
              {TABS.map((tab) => {
                const active = uiState.activeTab === tab.id
                const count = tabCounts[tab.id]
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => updateUi({ activeTab: tab.id })}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs transition-colors',
                      active
                        ? 'border-anima-gold/60 bg-anima-gold/15 font-semibold text-anima-gold'
                        : 'border-anima-border bg-anima-panel/60 text-anima-text hover:border-anima-border/80',
                    ].join(' ')}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={[
                        'rounded-full px-1.5 py-0.2 text-[10px] tabular-nums',
                        active
                          ? 'bg-anima-gold/25 text-anima-gold'
                          : count > 0
                            ? 'bg-white/10 text-anima-text'
                            : 'bg-white/5 text-anima-muted/70',
                      ].join(' ')}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Quick filters + Sort row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={!uiState.showResolvedFaded ? chipActiveClass : chipClass}
                onClick={() =>
                  updateUi(
                    { showResolvedFaded: false },
                    { resetScroll: true },
                  )
                }
              >
                Active only
              </button>
              <button
                type="button"
                className={uiState.showResolvedFaded ? chipActiveClass : chipClass}
                onClick={() =>
                  updateUi(
                    { showResolvedFaded: true },
                    { resetScroll: true },
                  )
                }
              >
                Show faded & resolved
              </button>
              <button
                type="button"
                className={uiState.secretsOnly ? chipActiveClass : chipClass}
                onClick={() =>
                  updateUi(
                    { secretsOnly: !uiState.secretsOnly },
                    { resetScroll: true },
                  )
                }
              >
                Secrets only
              </button>

              <select
                aria-label="Filter by character"
                className="rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] text-anima-text outline-none focus:border-anima-gold/50"
                value={uiState.castFilter}
                onChange={(e) =>
                  updateUi(
                    { castFilter: e.target.value as CastFilterId },
                    { resetScroll: true },
                  )
                }
              >
                <option value="all">Character: All</option>
                <option value="public">Public only</option>
                {entityOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>

              {uiState.activeTab !== 'now' ? (
                <select
                  aria-label="Sort memory items"
                  className="ml-auto rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] text-anima-text outline-none focus:border-anima-gold/50"
                  value={activeSort}
                  onChange={(e) => {
                    const mode = e.target.value as MemorySortMode
                    updateUi(
                      { sortByTab: { [uiState.activeTab]: mode } },
                      { resetScroll: true },
                    )
                  }}
                >
                  {SORT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      Sort: {SORT_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              ) : null}

              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-[11px] text-anima-gold underline"
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Scrollable tab body + floating Back to top */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4"
          style={{ overscrollBehavior: 'contain' }}
        >
          {memory?.lastRun?.state === 'error' ? (
            <div className="mb-3 rounded-xl border border-anima-danger/30 bg-anima-danger/5 p-3">
              <p className="text-xs font-medium text-anima-text">
                Last fold error
              </p>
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
            <div className="rounded-xl border border-anima-gold/40 bg-anima-gold/10 p-3">
              <p className="mb-2 text-sm text-anima-text">
                Migrate Legacy Memory
              </p>
              <p className="mb-3 text-xs text-anima-muted">
                This chat still has the old Scene / Ledger summary. Migrate to
                Living Memory (Canon / Episodes / Now). The original text is
                kept as a read-only fallback.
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
              <p className="mb-2 text-sm text-anima-text">
                No Living Memory yet
              </p>
              <p className="mb-3 text-xs text-anima-muted">
                Summarize Now organizes your recent chat into scene state, plot
                threads, facts, and episodes — or you can start by adding a fact
                manually.
              </p>
              <button
                type="button"
                className={mutedBtn}
                disabled={locked}
                onClick={() => {
                  void (async () => {
                    const seed = blankMemoryState(cast, persona.name)
                    await persistMemory(seed)
                    updateUi({ activeTab: 'facts' })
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
              {uiState.activeTab === 'now' ? (
                <div className="space-y-3">
                  {hasActiveFilters && !nowMatches ? (
                    <p className="rounded-lg border border-anima-border/70 bg-anima-panel/40 px-3 py-2 text-xs text-anima-muted">
                      The current scene card does not match your active search
                      or filters. Check the badge counts on other tabs or reset
                      filters above.
                    </p>
                  ) : null}
                  <NowSection
                    memory={memory}
                    entityOptions={entityOptions}
                    locked={locked}
                    onChangeLocation={(location) =>
                      void runMutate('', (s) =>
                        applyNowEdit(
                          s,
                          { location },
                          { messageFallbackId: session.messages.at(-1)?.id },
                        ),
                      )
                    }
                    onChangeTime={(timeLabel) =>
                      void runMutate('', (s) =>
                        applyNowEdit(
                          s,
                          { timeLabel },
                          { messageFallbackId: session.messages.at(-1)?.id },
                        ),
                      )
                    }
                    onChangeSummary={(sceneSummary) =>
                      void runMutate('', (s) =>
                        applyNowEdit(
                          s,
                          { sceneSummary },
                          { messageFallbackId: session.messages.at(-1)?.id },
                        ),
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
                </div>
              ) : null}

              {uiState.activeTab === 'threads' ? (
                <ThreadsTab
                  facts={visibleThreads}
                  memory={memory}
                  entityOptions={entityOptions}
                  locked={locked}
                  hasActiveFilters={hasActiveFilters}
                  onClearFilters={clearAllFilters}
                  onEditText={(id, text) =>
                    void patchFact(id, (f) => ({
                      ...f,
                      text: text.trim() || f.text,
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                  onStar={(id) => void patchFact(id, toggleFactBoost)}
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
                  onDelete={(id) => void onDeleteFact(id)}
                />
              ) : null}

              {uiState.activeTab === 'facts' ? (
                <FactsAndSecretsTab
                  facts={visibleFacts}
                  memory={memory}
                  entityOptions={entityOptions}
                  locked={locked}
                  hasActiveFilters={hasActiveFilters}
                  addingFact={addingFact}
                  newFactText={newFactText}
                  newFactType={newFactType}
                  newFactPrivate={newFactPrivate}
                  onClearFilters={clearAllFilters}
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
                  onDelete={(id) => void onDeleteFact(id)}
                />
              ) : null}

              {uiState.activeTab === 'episodes' ? (
                <EpisodesTab
                  episodes={visibleEpisodes}
                  memory={memory}
                  locked={locked}
                  hasActiveFilters={hasActiveFilters}
                  onClearFilters={clearAllFilters}
                  onDelete={(id) => void onDeleteEpisode(id)}
                  onJump={(messageId) => {
                    onJumpToMessage(messageId)
                    onClose()
                  }}
                />
              ) : null}
            </>
          ) : null}
        </div>

        {showBackToTop ? (
          <button
            type="button"
            onClick={scrollToTop}
            aria-label="Back to top"
            className="absolute right-4 bottom-3 z-10 inline-flex items-center gap-1 rounded-full border border-anima-gold/50 bg-anima-surface/95 px-3 py-1.5 text-xs font-medium text-anima-gold shadow-lg backdrop-blur-sm hover:bg-anima-gold/15"
          >
            <UiIcon icon={ArrowUp} size={13} />
            Back to top
          </button>
        ) : null}
      </div>
    </SharedModalSheet>
  )
}

function PriorityLegend() {
  return (
    <div className="mb-3 flex items-start gap-2 rounded-lg border border-anima-border/70 bg-anima-bg/60 px-2.5 py-2 text-[11px] leading-snug text-anima-muted">
      <span className="mt-0.5 shrink-0 text-anima-gold">
        <UiIcon icon={Info} size={13} />
      </span>
      <span>
        <strong className="font-medium text-anima-text">Priority guide:</strong>{' '}
        Higher priority (Core / High) keeps facts in active memory longer and
        prevents automatic fading.
      </span>
    </div>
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
        Current scene checkpoint
      </h3>
      <label className="mb-2 block text-[11px] text-anima-muted">
        Location
        <input
          className={`${inputClass} mt-1`}
          value={loc}
          disabled={locked}
          placeholder="Where the scene is happening…"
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
          placeholder="Time of day or date…"
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => {
            if (time !== (now?.timeLabel ?? '')) onChangeTime(time)
          }}
        />
      </label>
      <div className="mb-2">
        <div className="mb-1 text-[11px] text-anima-muted">Who is present</div>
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
              <option value="">+ Add present</option>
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
        Scene summary
        <AutoGrowTextarea
          className={`${inputClass} mt-1`}
          value={summary}
          disabled={locked}
          minRows={2}
          maxRows={6}
          placeholder="What is happening right now…"
          onChange={(e) => setSummary(e.target.value)}
          onBlur={() => {
            if (summary !== (now?.sceneSummary ?? '')) onChangeSummary(summary)
          }}
        />
      </label>
      {now?.asOfMessageId ? (
        <p className="mt-2 text-[10px] text-anima-muted/80">
          Checkpoint saved at message {now.asOfMessageId}
        </p>
      ) : (
        <p className="mt-2 text-[10px] text-anima-muted/80">
          No checkpoint yet — edit fields above or tap Summarize Now.
        </p>
      )}
    </section>
  )
}

function ThreadsTab({
  facts,
  memory,
  entityOptions,
  locked,
  hasActiveFilters,
  onClearFilters,
  onEditText,
  onStar,
  onStatus,
  onImportance,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
  onDelete,
}: {
  facts: CanonFact[]
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  hasActiveFilters: boolean
  onClearFilters: () => void
  onEditText: (id: string, text: string) => void
  onStar: (id: string) => void
  onStatus: (id: string, status: CanonFact['status']) => void
  onImportance: (id: string, n: 1 | 2 | 3 | 4 | 5) => void
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
  onDelete: (factId: string) => void
}) {
  return (
    <section className={sectionClass}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-anima-muted">
          Promises, plot threads & goals
        </h3>
        <span className="text-[11px] text-anima-muted">
          {facts.length} {facts.length === 1 ? 'item' : 'items'}
        </span>
      </div>
      <PriorityLegend />
      {!facts.length ? (
        <div className="py-4 text-center">
          <p className="text-xs text-anima-muted">
            {hasActiveFilters
              ? 'No threads match your current search or filters.'
              : 'No active promises, plot threads, or goals yet.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="mt-2 text-xs text-anima-gold underline"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {facts.map((f) => (
            <MemoryFactCard
              key={f.id}
              fact={f}
              memory={memory}
              entityOptions={entityOptions}
              locked={locked}
              showQuickThreadActions
              onEditText={onEditText}
              onBoost={onStar}
              onStatus={onStatus}
              onImportance={onImportance}
              onRemoveKnownBy={onRemoveKnownBy}
              onAddKnownBy={onAddKnownBy}
              onPromote={onPromote}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function FactsAndSecretsTab({
  facts,
  memory,
  entityOptions,
  locked,
  hasActiveFilters,
  addingFact,
  newFactText,
  newFactType,
  newFactPrivate,
  onClearFilters,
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
  onDelete,
}: {
  facts: CanonFact[]
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  hasActiveFilters: boolean
  addingFact: boolean
  newFactText: string
  newFactType: CanonFactType
  newFactPrivate: boolean
  onClearFilters: () => void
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
  onDelete: (factId: string) => void
}) {
  return (
    <section className={sectionClass}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-anima-muted">
          Saved facts & secrets ({facts.length})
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
      <PriorityLegend />

      {addingFact ? (
        <div className="mb-3 rounded-lg border border-anima-gold/35 bg-anima-bg p-2.5">
          <select
            className={`${inputClass} mb-2`}
            value={newFactType}
            disabled={locked}
            aria-label="New fact category"
            onChange={(e) =>
              onNewFactType(e.target.value as CanonFactType)
            }
          >
            {CANON_TYPES.map((t) => (
              <option key={t} value={t}>
                {FACT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <AutoGrowTextarea
            className={`${inputClass} mb-2`}
            value={newFactText}
            disabled={locked}
            minRows={2}
            maxRows={6}
            placeholder="Write the fact to remember…"
            onChange={(e) => onNewFactText(e.target.value)}
          />
          <label className="mb-2 flex items-center gap-2 text-xs text-anima-muted">
            <input
              type="checkbox"
              checked={newFactPrivate}
              disabled={locked}
              onChange={(e) => onNewFactPrivate(e.target.checked)}
            />
            Keep private to you (only your character knows)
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
        <div className="py-4 text-center">
          <p className="text-xs text-anima-muted">
            {hasActiveFilters
              ? 'No facts or secrets match your current search or filters.'
              : 'No saved facts yet.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="mt-2 text-xs text-anima-gold underline"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {facts.map((f) => (
            <MemoryFactCard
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
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function InlineDeleteControl({
  locked,
  label,
  onConfirmDelete,
}: {
  locked: boolean
  label: string
  onConfirmDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={locked}
          onClick={() => {
            setConfirming(false)
            onConfirmDelete()
          }}
          className="rounded-lg border border-anima-danger/60 bg-anima-danger/15 px-2 py-0.5 text-[11px] font-medium text-anima-danger disabled:opacity-40"
        >
          Confirm delete
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={() => setConfirming(false)}
          className="rounded-lg border border-anima-border px-2 py-0.5 text-[11px] text-anima-muted hover:text-anima-text disabled:opacity-40"
        >
          Cancel
        </button>
      </span>
    )
  }

  return (
    <button
      type="button"
      disabled={locked}
      aria-label={label}
      title={label}
      onClick={() => setConfirming(true)}
      className="inline-flex items-center gap-1 rounded-lg border border-anima-border px-2 py-0.5 text-[11px] text-anima-muted hover:border-anima-danger/50 hover:text-anima-danger disabled:opacity-40"
    >
      <UiIcon icon={Trash2} size={12} />
      Delete
    </button>
  )
}

function MemoryFactCard({
  fact,
  memory,
  entityOptions,
  locked,
  showQuickThreadActions = false,
  onEditText,
  onBoost,
  onStatus,
  onImportance,
  onRemoveKnownBy,
  onAddKnownBy,
  onPromote,
  onDelete,
}: {
  fact: CanonFact
  memory: ChatMemoryState
  entityOptions: Array<{ id: EntityId; label: string }>
  locked: boolean
  showQuickThreadActions?: boolean
  onEditText: (id: string, text: string) => void
  onBoost: (id: string) => void
  onStatus: (id: string, status: CanonFact['status']) => void
  onImportance: (id: string, n: 1 | 2 | 3 | 4 | 5) => void
  onRemoveKnownBy: (factId: string, entityId: EntityId) => void
  onAddKnownBy: (factId: string, entityId: EntityId, label: string) => void
  onPromote: (factId: string) => void
  onDelete: (factId: string) => void
}) {
  const [draft, setDraft] = useState(fact.text)
  useEffect(() => {
    setDraft(fact.text)
  }, [fact.text, fact.updatedAt])

  const known = fact.knownBy === 'public' ? null : fact.knownBy
  const addable = known
    ? entityOptions.filter((o) => !known.includes(o.id))
    : []
  const isSecret = known != null

  return (
    <li className="rounded-lg border border-anima-border/70 bg-anima-bg/65 p-2.5">
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className={chipClass}>{FACT_TYPE_LABELS[fact.type]}</span>
        {isSecret ? (
          <span className="inline-flex items-center rounded-lg border border-anima-gold/40 bg-anima-gold/10 px-2 py-0.5 text-[11px] text-anima-gold">
            Secret
          </span>
        ) : null}
        <button
          type="button"
          className={fact.userBoosted ? 'text-anima-gold' : 'text-anima-muted'}
          disabled={locked}
          title={
            fact.userBoosted
              ? 'Starred — kept prioritized in memory'
              : 'Star to prioritize in memory'
          }
          aria-label="Toggle priority star"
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
          aria-label="Fact status"
          className="rounded border border-anima-border bg-anima-bg px-1.5 py-0.5 text-[11px] text-anima-text disabled:opacity-40"
          disabled={locked}
          value={fact.status}
          onChange={(e) =>
            onStatus(fact.id, e.target.value as CanonFact['status'])
          }
        >
          {(['open', 'resolved', 'faded', 'superseded'] as const).map((s) => (
            <option key={s} value={s}>
              {FACT_STATUS_LABELS[s]}
            </option>
          ))}
        </select>

        <select
          aria-label="Fact priority"
          title="Higher priority keeps facts in memory longer and prevents auto-fading."
          className="ml-auto rounded border border-anima-border bg-anima-bg px-1.5 py-0.5 text-[11px] text-anima-text disabled:opacity-40"
          disabled={locked}
          value={fact.importance}
          onChange={(e) =>
            onImportance(
              fact.id,
              Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
            )
          }
        >
          {PRIORITY_LEVELS.map((n) => (
            <option key={n} value={n}>
              {formatPriorityOption(n)}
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
          if (draft.trim() && draft.trim() !== fact.text) {
            onEditText(fact.id, draft)
          } else if (!draft.trim()) {
            setDraft(fact.text)
          }
        }}
      />

      {showQuickThreadActions && fact.status === 'open' ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            className={mutedBtn}
            disabled={locked}
            onClick={() => onStatus(fact.id, 'resolved')}
          >
            Mark resolved
          </button>
          <button
            type="button"
            className={mutedBtn}
            disabled={locked}
            onClick={() => onStatus(fact.id, 'faded')}
          >
            Fade out
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] text-anima-muted">Known by:</span>
        {fact.knownBy === 'public' ? (
          <span className={chipClass}>Everyone (public)</span>
        ) : (
          known!.map((id) => {
            const canRemove = canRemoveKnownByEntity(fact, id)
            return (
              <span
                key={id}
                className={chipClass}
                title={
                  canRemove
                    ? undefined
                    : 'At least one character must know a private fact — make it public, add another character, or fade/resolve it.'
                }
              >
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
          })
        )}

        {known && addable.length ? (
          <select
            aria-label="Add character who knows this fact"
            className="rounded-lg border border-anima-border bg-anima-bg px-2 py-0.5 text-[11px] text-anima-text disabled:opacity-40"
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
            <option value="">+ Add character</option>
            {addable.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}

        <div className="ml-auto flex items-center gap-1.5">
          {fact.knownBy !== 'public' ? (
            <button
              type="button"
              className="rounded-lg border border-anima-border px-2 py-0.5 text-[11px] text-anima-text hover:border-anima-gold/50 disabled:opacity-40"
              disabled={locked}
              onClick={() => onPromote(fact.id)}
            >
              Make public
            </button>
          ) : null}
          <InlineDeleteControl
            locked={locked}
            label="Delete fact"
            onConfirmDelete={() => onDelete(fact.id)}
          />
        </div>
      </div>
    </li>
  )
}

function EpisodesTab({
  episodes,
  memory,
  locked,
  hasActiveFilters,
  onClearFilters,
  onDelete,
  onJump,
}: {
  episodes: MemoryEpisode[]
  memory: ChatMemoryState
  locked: boolean
  hasActiveFilters: boolean
  onClearFilters: () => void
  onDelete: (episodeId: string) => void
  onJump: (messageId: string) => void
}) {
  return (
    <section className={sectionClass}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-anima-muted">
          Episodes timeline ({episodes.length})
        </h3>
      </div>
      {!episodes.length ? (
        <div className="py-4 text-center">
          <p className="text-xs text-anima-muted">
            {hasActiveFilters
              ? 'No episodes match your current search or filters.'
              : 'No summarized chapters yet.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={onClearFilters}
              className="mt-2 text-xs text-anima-gold underline"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {episodes.map((ep) => (
            <li
              key={ep.id}
              className="rounded-lg border border-anima-border/70 bg-anima-bg/65 p-2.5"
            >
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-medium text-anima-text">
                  {ep.title}
                </span>
                <span className={chipClass}>
                  {ep.visibility === 'private' ? 'Private scene' : 'Public'}
                </span>
                {ep.sceneMeta?.location ? (
                  <span className={chipClass}>{ep.sceneMeta.location}</span>
                ) : null}
                {ep.sceneMeta?.timeLabel ? (
                  <span className={chipClass}>{ep.sceneMeta.timeLabel}</span>
                ) : null}
              </div>
              {ep.synopsis ? (
                <p className="mb-2 text-xs leading-relaxed text-anima-muted">
                  {ep.synopsis}
                </p>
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
                      className={`${chipClass} opacity-75`}
                    >
                      Mentioned: {entityLabel(memory, id)}
                    </span>
                  ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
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
                <span className="ml-auto">
                  <InlineDeleteControl
                    locked={locked}
                    label="Delete episode"
                    onConfirmDelete={() => onDelete(ep.id)}
                  />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
