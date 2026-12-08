import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Star } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { UiIcon } from '../components/UiIcon'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  TextModelBrowseSheet,
  TextModelSummaryCard,
} from '../components/TextModelCatalog'
import { apiKeyService } from '../services/apiKeyService'
import {
  getApiCatalogUiState,
  labelForProviderFilter,
  patchApiCatalogUiState,
  PROVIDER_ALL,
} from '../services/apiCatalogUiState'
import {
  DEFAULT_BASE_URL,
  SUBSCRIPTION_BASE_URL,
  settingsService,
  type FavoriteModel,
} from '../services/settingsService'
import { NanoGptService, nanoGptService } from '../services/nanogptService'
import {
  CATEGORY_ALL,
  NanoGptException,
  applyCategoryFilter,
  categoryFilterIds,
  labelForCategoryFilter,
  type NanoGptImageModelInfo,
  type NanoGptModelInfo,
} from '../types/nanogpt'
import {
  applyContextFilter,
  labelForContext,
  CONTEXT_FILTERS,
} from '../utils/modelPerformanceFilter'

const fieldClass =
  'w-full rounded-xl border border-anima-gold/40 bg-anima-bg px-3 py-2.5 text-sm text-anima-text outline-none focus:border-anima-gold'

export function ApiSettingsScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  /** When opened from chat ⋮, Back returns to that chat (Flutter mid-chat model swap). */
  const returnTo =
    typeof (location.state as { returnTo?: unknown } | null)?.returnTo ===
    'string'
      ? String((location.state as { returnTo: string }).returnTo)
      : '/settings'

  const [loading, setLoading] = useState(true)
  const [apiKey, setApiKey] = useState('')
  const [obscure, setObscure] = useState(true)
  const [hasKey, setHasKey] = useState(false)
  const [savingKey, setSavingKey] = useState(false)
  const [model, setModel] = useState('')
  const [imageModel, setImageModel] = useState('')
  const [useSubscription, setUseSubscription] = useState(false)
  const [useProxy, setUseProxy] = useState(false)
  const [favorites, setFavorites] = useState<FavoriteModel[]>([])

  const [models, setModels] = useState<NanoGptModelInfo[]>([])
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const savedUi = useMemo(() => getApiCatalogUiState(), [])
  const [category, setCategory] = useState(savedUi.category)
  const [contextFilter, setContextFilter] = useState(savedUi.contextFilter)
  const [provider, setProvider] = useState(savedUi.provider)
  const [browseOpen, setBrowseOpen] = useState(false)
  const [browseUi, setBrowseUi] = useState(savedUi.browse)
  const [loadingSelectedRuntime, setLoadingSelectedRuntime] = useState(false)
  const [runtimeTick, setRuntimeTick] = useState(0)

  const persistCatalog = useCallback(
    (patch: Parameters<typeof patchApiCatalogUiState>[0]) => {
      const next = patchApiCatalogUiState(patch)
      if (patch.category != null) setCategory(next.category)
      if (patch.contextFilter != null) setContextFilter(next.contextFilter)
      if (patch.provider != null) setProvider(next.provider)
      if (patch.browse) setBrowseUi(next.browse)
    },
    [],
  )

  const onBrowseStateChange = useCallback(
    (next: typeof browseUi) => {
      setBrowseUi(next)
      patchApiCatalogUiState({ browse: next })
    },
    [],
  )

  const [imageModels, setImageModels] = useState<NanoGptImageModelInfo[]>([])
  const [imageError, setImageError] = useState<string | null>(null)

  const [credits, setCredits] = useState<string[] | null>(null)
  const [creditsBusy, setCreditsBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const favoriteIds = useMemo(
    () => new Set(favorites.map((f) => f.id)),
    [favorites],
  )

  async function refreshModels() {
    setLoadingModels(true)
    setModelsError(null)
    try {
      const list = await nanoGptService.listModels()
      setModels(list)
    } catch (e) {
      setModelsError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoadingModels(false)
    }
  }

  async function refreshImageModels(subscription: boolean) {
    setImageError(null)
    try {
      const list = await nanoGptService.listImageModels({
        subscriptionOnly: subscription,
      })
      setImageModels(list)
    } catch (e) {
      setImageError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    void (async () => {
      const key = await apiKeyService.getApiKey()
      const subscription = await settingsService.getUseSubscriptionApi()
      setHasKey(!!key)
      setApiKey(key ?? '')
      setModel(await settingsService.getModel())
      setImageModel(await settingsService.getImageModel())
      setUseSubscription(subscription)
      setUseProxy(await settingsService.getUseDevProxy())
      setFavorites(await settingsService.getFavoriteModels())
      setLoading(false)
      if (key) {
        await refreshModels()
        await refreshImageModels(subscription)
      }
    })()
  }, [])

  const categoryOptions = useMemo(() => categoryFilterIds(models), [models])

  const afterCategory = useMemo(
    () => applyCategoryFilter(models, category),
    [models, category],
  )

  const afterContext = useMemo(
    () => applyContextFilter(afterCategory, contextFilter),
    [afterCategory, contextFilter],
  )

  const providers = useMemo(
    () => NanoGptService.providersFrom(afterContext),
    [afterContext],
  )

  const providerOptions = useMemo(
    () => [PROVIDER_ALL, ...providers],
    [providers],
  )

  useEffect(() => {
    if (provider === PROVIDER_ALL) return
    if (!providers.length) {
      if (provider !== PROVIDER_ALL) persistCatalog({ provider: PROVIDER_ALL })
      return
    }
    if (!providers.includes(provider)) {
      persistCatalog({ provider: PROVIDER_ALL })
    }
  }, [providers, provider, persistCatalog])

  // Keep saved category if it still exists after catalog refresh.
  useEffect(() => {
    if (!models.length) return
    const options = categoryFilterIds(models)
    if (!options.includes(category)) {
      persistCatalog({ category: CATEGORY_ALL })
    }
  }, [models, category, persistCatalog])

  const modelsForProvider = useMemo(() => {
    if (provider === PROVIDER_ALL || !provider) return afterContext
    return afterContext.filter((m) => m.ownedBy === provider)
  }, [afterContext, provider])

  const selectedModel = useMemo(
    () => models.find((m) => m.id === model.trim()) ?? null,
    [models, model],
  )

  useEffect(() => {
    const id = model.trim()
    if (!id) return
    let cancelled = false
    void (async () => {
      setLoadingSelectedRuntime(true)
      await nanoGptService.fetchModelRuntimeStats(id)
      if (!cancelled) {
        setLoadingSelectedRuntime(false)
        setRuntimeTick((n) => n + 1)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [model])

  async function saveKey() {
    setSavingKey(true)
    setError(null)
    try {
      await apiKeyService.saveApiKey(apiKey)
      const ok = !!apiKey.trim()
      setHasKey(ok)
      setStatus('API key saved in IndexedDB (not in backups).')
      if (ok) {
        await refreshModels()
        await refreshImageModels(useSubscription)
      } else {
        setModels([])
        setImageModels([])
      }
    } finally {
      setSavingKey(false)
    }
  }

  async function clearKey() {
    if (!window.confirm('Remove the saved NanoGPT API key from this browser?'))
      return
    setSavingKey(true)
    try {
      await apiKeyService.clearApiKey()
      setApiKey('')
      setHasKey(false)
      setModels([])
      setImageModels([])
      setCredits(null)
      setStatus('API key removed.')
    } finally {
      setSavingKey(false)
    }
  }

  async function saveModel(next: string) {
    const id = next.trim()
    setModel(id)
    await settingsService.setModel(id || (await settingsService.getModel()))
    setStatus(id ? `Chat model set to ${id}` : null)
  }

  async function toggleFavorite(m: NanoGptModelInfo) {
    const next = await settingsService.toggleFavoriteModel(m.id, m.ownedBy)
    setFavorites(next)
  }

  async function toggleFavoriteCurrent() {
    const id = model.trim()
    if (!id) return
    const owned =
      selectedModel?.ownedBy ||
      favorites.find((f) => f.id === id)?.provider ||
      ''
    const next = await settingsService.toggleFavoriteModel(id, owned)
    setFavorites(next)
  }

  async function onSubscriptionToggle(next: boolean) {
    setUseSubscription(next)
    await settingsService.setUseSubscriptionApi(next)
    await refreshModels()
    await refreshImageModels(next)
  }

  async function onProxyToggle(next: boolean) {
    setUseProxy(next)
    await settingsService.setUseDevProxy(next)
    setStatus(
      next
        ? 'Using Vite proxy (/nano-gpt). Restart not required.'
        : 'Using direct https://nano-gpt.com (CORS allowed).',
    )
  }

  async function checkCredits() {
    setCreditsBusy(true)
    setError(null)
    try {
      const usage = await nanoGptService.fetchCreditUsage()
      const lines: string[] = []
      if (usage.balanceUnavailable) {
        lines.push('Wallet balance temporarily unavailable')
      } else if (usage.usdBalance != null) {
        const nano =
          usage.nanoBalance != null
            ? ` · ${usage.nanoBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} NANO`
            : ''
        lines.push(`Wallet $${usage.usdBalance.toFixed(2)}${nano}`)
      } else {
        lines.push('USD balance unavailable')
      }
      lines.push(
        usage.subscriptionUnavailable
          ? 'Subscription usage temporarily unavailable'
          : usage.subscriptionActive
            ? 'Subscription: Active'
            : `Subscription: ${usage.subscriptionState || 'Not active'}`,
      )
      const pushWin = (
        title: string,
        win?: { used: number; remaining: number; limit: number },
      ) => {
        if (!win) return
        lines.push(
          `${title}: ${Math.round(win.remaining).toLocaleString()} remaining · ${Math.round(win.used).toLocaleString()} used · ${Math.round(win.limit).toLocaleString()} total`,
        )
      }
      pushWin('Weekly input', usage.weeklyTokens)
      pushWin('Daily input', usage.dailyTokens)
      pushWin('Daily images', usage.dailyImages)
      pushWin('Monthly', usage.monthlyUsage)
      if (
        !usage.weeklyTokens &&
        !usage.dailyTokens &&
        !usage.dailyImages &&
        !usage.monthlyUsage &&
        !usage.subscriptionUnavailable
      ) {
        lines.push(
          usage.subscriptionActive
            ? 'No allowance windows reported for this plan'
            : 'No subscription allowance windows',
        )
      }
      setCredits(lines)
    } catch (e) {
      setCredits(null)
      setError(e instanceof NanoGptException ? e.message : String(e))
    } finally {
      setCreditsBusy(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  void runtimeTick
  const selectedRuntime = model.trim()
    ? nanoGptService.cachedRuntimeStats(model.trim())
    : {}

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <StickyPageHeader>
      <header className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => navigate(returnTo)}
          className="mt-0.5 rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          <UiIcon icon={ArrowLeft} size={18} />
        </button>
        <div>
          <h2 className="text-xl font-medium text-anima-text">
            API &amp; connection
          </h2>
        </div>
      </header>
      </StickyPageHeader>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <section className="space-y-3">
        <label className="block text-sm font-medium text-anima-text">
          NanoGPT API key
        </label>
        <div className="flex gap-2">
          <input
            type={obscure ? 'password' : 'text'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-…"
            className={`min-w-0 flex-1 ${fieldClass}`}
          />
          <button
            type="button"
            className="rounded-xl border border-anima-border px-3 text-sm text-anima-muted"
            onClick={() => setObscure((v) => !v)}
          >
            {obscure ? 'Show' : 'Hide'}
          </button>
        </div>
        <button
          type="button"
          disabled={savingKey}
          onClick={() => void saveKey()}
          className="w-full rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
        >
          {savingKey ? 'Saving…' : 'Save API key'}
        </button>
        {hasKey ? (
          <>
            <button
              type="button"
              disabled={creditsBusy || savingKey}
              onClick={() => void checkCredits()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold disabled:opacity-40"
            >
              {creditsBusy ? 'Checking credits…' : 'See remaining credits'}
            </button>
            <button
              type="button"
              disabled={savingKey}
              onClick={() => void clearKey()}
              className="w-full rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold disabled:opacity-40"
            >
              Remove saved key
            </button>
          </>
        ) : null}
        {credits ? (
          <ul className="space-y-1 rounded-xl border border-anima-border bg-anima-surface/60 px-3 py-2 text-sm text-anima-gold">
            {credits.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold text-anima-text">AI model</h3>
        <p className="text-xs text-anima-muted">
          Filter by category, context size, then provider (or All providers).
          Browse selections are remembered when you leave this screen. In Browse
          models, filter or sort by TPS and TTFT after stats load. Custom model
          id still works below.
        </p>
        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs text-anima-muted">
            {loadingModels
              ? 'Loading models from NanoGPT…'
              : modelsError
                ? 'Could not load catalog'
                : `${afterContext.length} of ${models.length} models · ${providers.length} providers`}
          </p>
          <button
            type="button"
            disabled={loadingModels || !hasKey}
            onClick={() => void refreshModels()}
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10 disabled:opacity-40"
            title="Refresh model list"
          >
            ↻
          </button>
        </div>
        {modelsError ? (
          <p className="text-sm text-anima-danger">{modelsError}</p>
        ) : null}

        {!loadingModels && models.length > 0 ? (
          <>
            <label className="block text-xs text-anima-muted">
              Category
              <select
                className={`${fieldClass} mt-1`}
                value={category}
                onChange={(e) => persistCatalog({ category: e.target.value })}
              >
                {categoryOptions.map((id) => (
                  <option key={id} value={id}>
                    {labelForCategoryFilter(id)}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px]">
                {afterCategory.length} models in this filter
              </span>
            </label>

            <label className="block text-xs text-anima-muted">
              Min context
              <select
                className={`${fieldClass} mt-1`}
                value={contextFilter}
                onChange={(e) =>
                  persistCatalog({ contextFilter: e.target.value })
                }
              >
                {CONTEXT_FILTERS.map((id) => (
                  <option key={id} value={id}>
                    {labelForContext(id)}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px]">
                {afterContext.length} models meet this window
              </span>
            </label>

            <label className="block text-xs text-anima-muted">
              Provider
              <select
                className={`${fieldClass} mt-1`}
                value={
                  providerOptions.includes(provider)
                    ? provider
                    : PROVIDER_ALL
                }
                onChange={(e) => {
                  const next = e.target.value
                  persistCatalog({ provider: next })
                  if (next === PROVIDER_ALL) return
                  const forProvider = afterContext.filter(
                    (m) => m.ownedBy === next,
                  )
                  if (
                    forProvider.length &&
                    !forProvider.some((m) => m.id === model.trim())
                  ) {
                    void saveModel(forProvider[0]!.id)
                  }
                }}
              >
                {providerOptions.map((p) => (
                  <option key={p} value={p}>
                    {labelForProviderFilter(p)}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px]">
                All providers, then Auto, then A–Z by provider
              </span>
            </label>

            {modelsForProvider.length === 0 ? (
              <p className="text-sm text-anima-muted">
                No models for this provider in the current category filter.
              </p>
            ) : (
              <>
                {selectedModel ? (
                  <TextModelSummaryCard
                    model={selectedModel}
                    runtimeStats={selectedRuntime}
                    loadingRuntime={loadingSelectedRuntime}
                    onBrowse={() => setBrowseOpen(true)}
                  />
                ) : model.trim() ? (
                  <div className="rounded-2xl border border-anima-border bg-anima-surface/60 px-3.5 py-3">
                    <div className="text-sm font-medium text-anima-text">
                      {model.trim()}
                    </div>
                    <p className="mt-1 text-xs text-anima-muted">
                      Custom model id — stats load when NanoGPT recognizes it
                    </p>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => setBrowseOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold"
                >
                  Browse {modelsForProvider.length} models
                  {provider === PROVIDER_ALL ? ' (all providers)' : ''}
                </button>
              </>
            )}
          </>
        ) : null}

        <label className="block text-xs text-anima-muted">
          Model id (saved value)
          <div className="relative mt-1">
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => void saveModel(model)}
              placeholder="provider/model-id"
              className={`${fieldClass} pr-12`}
            />
            <button
              type="button"
              disabled={!model.trim()}
              onClick={() => void toggleFavoriteCurrent()}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-lg text-anima-gold disabled:opacity-30"
              title={
                favoriteIds.has(model.trim())
                  ? 'Remove from favorites'
                  : 'Save as favorite'
              }
            >
              <UiIcon
                icon={Star}
                size={18}
                className={
                  favoriteIds.has(model.trim())
                    ? 'fill-anima-gold text-anima-gold'
                    : ''
                }
              />
            </button>
          </div>
          <span className="mt-1 block text-[11px]">
            Filled by the dropdowns, or type a custom id yourself
          </span>
        </label>

        {favorites.length > 0 ? (
          <label className="block text-xs text-anima-muted">
            Favorite models
            <select
              className={`${fieldClass} mt-1`}
              value={favoriteIds.has(model.trim()) ? model.trim() : ''}
              onChange={(e) => {
                const id = e.target.value
                if (id) void saveModel(id)
              }}
            >
              <option value="" disabled>
                Your starred models — tap to switch
              </option>
              {favorites.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.provider ? `${f.id}  ·  ${f.provider}` : f.id}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px]">
              Your starred models — tap to switch
            </span>
          </label>
        ) : (
          <p className="text-xs text-anima-muted">
            No favorite models yet — tap the star to remember the current model,
            or star rows in Browse models.
          </p>
        )}

        <div className="flex items-center justify-between gap-3 rounded-xl border border-anima-border bg-anima-surface/50 px-3 py-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-anima-text">
              Use subscription API
            </div>
            <div className="truncate text-xs text-anima-muted">
              {useSubscription ? SUBSCRIPTION_BASE_URL : DEFAULT_BASE_URL}
            </div>
          </div>
          <button
            type="button"
            disabled={loadingModels}
            onClick={() => void onSubscriptionToggle(!useSubscription)}
            className={
              useSubscription
                ? 'relative h-7 w-12 shrink-0 rounded-full bg-anima-gold'
                : 'relative h-7 w-12 shrink-0 rounded-full bg-anima-border'
            }
            aria-pressed={useSubscription}
          >
            <span
              className={
                useSubscription
                  ? 'absolute top-0.5 left-6 h-6 w-6 rounded-full bg-black transition-all'
                  : 'absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-anima-muted transition-all'
              }
            />
          </button>
        </div>
        <p className="text-xs text-anima-muted">
          Turn this on if you have a NanoGPT subscription and want requests
          limited to subscription-included models. The model list refreshes for
          that catalog.
        </p>

        <label className="flex items-center gap-2 text-sm text-anima-text">
          <input
            type="checkbox"
            checked={useProxy}
            onChange={(e) => void onProxyToggle(e.target.checked)}
          />
          Route through Vite proxy{' '}
          <code className="text-anima-gold">/nano-gpt</code>
        </label>
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold text-anima-text">
          Image model (avatars)
        </h3>
        <p className="text-xs text-anima-muted">
          {useSubscription
            ? 'Use subscription API is ON — only NanoGPT subscription image models are listed.'
            : 'Use subscription API is OFF — the full image catalog is shown. Paid models can charge wallet money.'}
        </p>
        {imageError ? (
          <p className="text-sm text-anima-danger">{imageError}</p>
        ) : null}
        <select
          value={imageModel}
          onChange={(e) => {
            const v = e.target.value
            setImageModel(v)
            void settingsService.setImageModel(v)
          }}
          className={fieldClass}
        >
          {imageModels.length === 0 && (
            <option value={imageModel}>{imageModel || 'No catalog yet'}</option>
          )}
          {imageModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.subscriptionIncluded ? ' · Included' : ''}
            </option>
          ))}
        </select>
      </section>

      {browseOpen ? (
        <TextModelBrowseSheet
          models={modelsForProvider}
          selectedId={model}
          initialContextFilter={browseUi.contextFilter || contextFilter}
          initialQuery={browseUi.query}
          initialMinTps={browseUi.minTps}
          initialMaxTtft={browseUi.maxTtft}
          initialSortMode={browseUi.sortMode}
          initialFavoritesOnly={browseUi.favoritesOnly}
          onBrowseStateChange={onBrowseStateChange}
          favoriteIds={favoriteIds}
          onToggleFavorite={toggleFavorite}
          onPick={(id) => {
            void saveModel(id)
            setBrowseOpen(false)
          }}
          onClose={() => setBrowseOpen(false)}
        />
      ) : null}
    </div>
  )
}
