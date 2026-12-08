import { useEffect, useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import {
  capabilityLabels,
  modelPricingLine,
  modelStatChipLine,
  type NanoGptModelInfo,
  type NanoGptModelRuntimeStats,
} from '../types/nanogpt'
import { UiIcon } from './UiIcon'
import { nanoGptService } from '../services/nanogptService'
import { copyText } from '../utils/clipboard'
import {
  applyPerformanceFilters,
  CONTEXT_ALL,
  CONTEXT_FILTERS,
  labelForContext,
  labelForSort,
  labelForTps,
  labelForTtft,
  TPS_ALL,
  TPS_FILTERS,
  TTFT_ALL,
  TTFT_FILTERS,
  type TextModelSortMode,
} from '../utils/modelPerformanceFilter'

const DESC_COLLAPSE_CHARS = 140

function StatChip({
  label,
  outline,
  muted,
}: {
  label: string
  outline?: boolean
  muted?: boolean
}) {
  return (
    <span
      className={
        muted
          ? 'rounded-lg bg-white/5 px-2 py-1 text-[10px] font-semibold text-anima-muted'
          : outline
            ? 'rounded-lg border border-anima-border px-2 py-1 text-[10px] font-semibold text-anima-muted'
            : 'rounded-lg bg-anima-gold/15 px-2 py-1 text-[10px] font-semibold text-anima-text'
      }
    >
      {label}
    </span>
  )
}

export function TextModelSummaryCard({
  model,
  runtimeStats,
  loadingRuntime,
  onBrowse,
}: {
  model: NanoGptModelInfo
  runtimeStats?: NanoGptModelRuntimeStats
  loadingRuntime?: boolean
  onBrowse?: () => void
}) {
  const chips = modelStatChipLine(model, runtimeStats)
  const caps = capabilityLabels(model.capabilities)
  const pricing = modelPricingLine(model)
  const description = model.description.trim()

  return (
    <div className="rounded-2xl border border-anima-gold/35 bg-anima-surface/80 p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-anima-text">
            {model.name}
          </div>
          <div className="truncate text-xs text-anima-muted">{model.id}</div>
        </div>
        {onBrowse ? (
          <button
            type="button"
            className="shrink-0 text-sm font-medium text-anima-gold hover:underline"
            onClick={onBrowse}
          >
            Browse
          </button>
        ) : null}
      </div>
      {(chips.length > 0 || loadingRuntime) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <StatChip key={c} label={c} />
          ))}
          {loadingRuntime ? (
            <StatChip label="Loading stats…" muted />
          ) : null}
        </div>
      )}
      {caps.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {caps.map((c) => (
            <StatChip key={c} label={c} outline />
          ))}
        </div>
      ) : null}
      {description ? (
        <p className="mt-2.5 line-clamp-4 text-sm leading-relaxed text-anima-text">
          {description}
        </p>
      ) : null}
      {pricing ? (
        <p className="mt-2 text-xs text-anima-muted">{pricing}</p>
      ) : null}
    </div>
  )
}

export function TextModelBrowseSheet({
  models,
  selectedId,
  initialContextFilter = CONTEXT_ALL,
  initialQuery = '',
  initialMinTps = TPS_ALL,
  initialMaxTtft = TTFT_ALL,
  initialSortMode = 'catalog',
  initialFavoritesOnly = false,
  onBrowseStateChange,
  favoriteIds,
  onToggleFavorite,
  onPick,
  onClose,
}: {
  models: NanoGptModelInfo[]
  selectedId: string
  initialContextFilter?: string
  initialQuery?: string
  initialMinTps?: string
  initialMaxTtft?: string
  initialSortMode?: TextModelSortMode
  initialFavoritesOnly?: boolean
  onBrowseStateChange?: (next: {
    query: string
    contextFilter: string
    minTps: string
    maxTtft: string
    sortMode: TextModelSortMode
    favoritesOnly: boolean
  }) => void
  favoriteIds: Set<string>
  onToggleFavorite: (model: NanoGptModelInfo) => void | Promise<void>
  onPick: (id: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [contextFilter, setContextFilter] = useState(initialContextFilter)
  const [minTps, setMinTps] = useState(initialMinTps)
  const [maxTtft, setMaxTtft] = useState(initialMaxTtft)
  const [sortMode, setSortMode] = useState<TextModelSortMode>(initialSortMode)
  const [favoritesOnly, setFavoritesOnly] = useState(initialFavoritesOnly)
  const [loadingStats, setLoadingStats] = useState(false)
  const [statsTick, setStatsTick] = useState(0)
  const [expandedDescIds, setExpandedDescIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [copiedModelId, setCopiedModelId] = useState<string | null>(null)

  useEffect(() => {
    onBrowseStateChange?.({
      query,
      contextFilter,
      minTps,
      maxTtft,
      sortMode,
      favoritesOnly,
    })
  }, [
    query,
    contextFilter,
    minTps,
    maxTtft,
    sortMode,
    favoritesOnly,
    onBrowseStateChange,
  ])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoadingStats(true)
      await nanoGptService.prefetchModelRuntimeStats(models.map((m) => m.id))
      if (!cancelled) {
        setLoadingStats(false)
        setStatsTick((n) => n + 1)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [models])

  const filtered = useMemo(() => {
    void statsTick
    let list = applyPerformanceFilters({
      models,
      contextFilterId: contextFilter,
      minTpsFilterId: minTps,
      maxTtftFilterId: maxTtft,
      sortMode,
      statsSource: nanoGptService,
    })
    if (favoritesOnly) {
      list = list.filter((m) => favoriteIds.has(m.id))
    }
    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter((m) => {
        const hay = `${m.name} ${m.id} ${m.category ?? ''} ${m.description} ${m.ownedBy}`.toLowerCase()
        return hay.includes(q)
      })
    }
    return list
  }, [
    models,
    contextFilter,
    minTps,
    maxTtft,
    sortMode,
    favoritesOnly,
    favoriteIds,
    query,
    statsTick,
  ])

  const field =
    'w-full rounded-xl border border-anima-gold/40 bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none'

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-anima-border px-4 py-3">
          <h2 className="text-sm font-semibold text-anima-text">
            Browse models
          </h2>
          <span className="text-xs text-anima-muted">
            {loadingStats
              ? 'Loading stats…'
              : `${filtered.length} of ${models.length} models`}
          </span>
        </div>

        <div className="space-y-2 border-b border-anima-border px-4 py-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, id, category, description…"
            className={field}
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[10px] uppercase tracking-wide text-anima-muted">
              Context
              <select
                className={`${field} mt-1`}
                value={contextFilter}
                onChange={(e) => setContextFilter(e.target.value)}
              >
                {CONTEXT_FILTERS.map((id) => (
                  <option key={id} value={id}>
                    {labelForContext(id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[10px] uppercase tracking-wide text-anima-muted">
              Min speed
              <select
                className={`${field} mt-1`}
                value={minTps}
                onChange={(e) => setMinTps(e.target.value)}
              >
                {TPS_FILTERS.map((id) => (
                  <option key={id} value={id}>
                    {labelForTps(id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[10px] uppercase tracking-wide text-anima-muted">
              List
              <select
                className={`${field} mt-1`}
                value={favoritesOnly ? 'fav' : 'all'}
                onChange={(e) => setFavoritesOnly(e.target.value === 'fav')}
              >
                <option value="all">All models</option>
                <option value="fav">Favorites only</option>
              </select>
            </label>
            <label className="block text-[10px] uppercase tracking-wide text-anima-muted">
              Max TTFT
              <select
                className={`${field} mt-1`}
                value={maxTtft}
                onChange={(e) => setMaxTtft(e.target.value)}
              >
                {TTFT_FILTERS.map((id) => (
                  <option key={id} value={id}>
                    {labelForTtft(id)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-[10px] uppercase tracking-wide text-anima-muted">
            Sort
            <select
              className={`${field} mt-1`}
              value={sortMode}
              onChange={(e) =>
                setSortMode(e.target.value as TextModelSortMode)
              }
            >
              {(
                [
                  'catalog',
                  'contextDesc',
                  'tpsDesc',
                  'ttftAsc',
                ] as TextModelSortMode[]
              ).map((mode) => (
                <option key={mode} value={mode}>
                  {labelForSort(mode)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2">
          {filtered.map((m) => {
            const starred = favoriteIds.has(m.id)
            const selected = m.id === selectedId
            const runtime = nanoGptService.cachedRuntimeStats(m.id)
            const chips = modelStatChipLine(m, runtime)
            const description = m.description.trim()
            const descLong = description.length > DESC_COLLAPSE_CHARS
            const descExpanded = expandedDescIds.has(m.id)
            const copied = copiedModelId === m.id
            return (
              <li key={m.id}>
                <div
                  className={
                    selected
                      ? 'flex gap-2 rounded-xl bg-anima-gold/10 px-3 py-2.5'
                      : 'flex gap-2 rounded-xl px-3 py-2.5 hover:bg-white/[0.04]'
                  }
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => onPick(m.id)}
                    >
                      <div className="text-sm font-medium text-anima-text">
                        {m.name}
                      </div>
                      {chips.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {chips.slice(0, 7).map((c) => (
                            <StatChip key={c} label={c} />
                          ))}
                        </div>
                      ) : null}
                    </button>
                    {description ? (
                      <div className="mt-1">
                        <p
                          className={
                            descExpanded || !descLong
                              ? 'text-xs leading-relaxed text-anima-muted'
                              : 'line-clamp-2 text-xs leading-relaxed text-anima-muted'
                          }
                        >
                          {description}
                        </p>
                        {descLong ? (
                          <button
                            type="button"
                            className="mt-0.5 text-[11px] font-medium text-anima-gold hover:underline"
                            onClick={() => {
                              setExpandedDescIds((prev) => {
                                const next = new Set(prev)
                                if (next.has(m.id)) next.delete(m.id)
                                else next.add(m.id)
                                return next
                              })
                            }}
                          >
                            {descExpanded ? 'Show less' : 'Show more'}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-1 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate text-[11px] text-anima-muted">
                        {m.id}
                      </code>
                      <button
                        type="button"
                        className="shrink-0 rounded-lg border border-anima-border px-2 py-0.5 text-[11px] font-medium text-anima-gold hover:bg-white/5"
                        title="Copy model id"
                        onClick={() => {
                          void (async () => {
                            const ok = await copyText(m.id)
                            if (!ok) return
                            setCopiedModelId(m.id)
                            window.setTimeout(() => {
                              setCopiedModelId((cur) =>
                                cur === m.id ? null : cur,
                              )
                            }, 1500)
                          })()
                        }}
                      >
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 self-start pt-0.5 text-anima-gold"
                    title={starred ? 'Unstar' : 'Star'}
                    onClick={() => void onToggleFavorite(m)}
                  >
                    <UiIcon
                      icon={Star}
                      size={16}
                      className={starred ? 'fill-anima-gold text-anima-gold' : ''}
                    />
                  </button>
                </div>
              </li>
            )
          })}
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-anima-muted">
              No models match these filters.
            </p>
          ) : null}
        </ul>

        <div className="border-t border-anima-border p-3">
          <button
            type="button"
            className="w-full rounded-xl py-2.5 text-sm text-anima-muted hover:bg-white/5"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
