/**
 * Per-chat Living Memory sheet UI state (active tab, search, filters, sort, scroll).
 * Persists in-memory and in sessionStorage so closing/reopening restores your exact place.
 */

import {
  DEFAULT_SORT_BY_TAB,
  type CastFilterId,
  type MemoryCardTab,
  type MemorySortMode,
} from './memoryCardService'

export type MemoryCardUiState = {
  activeTab: MemoryCardTab
  searchQuery: string
  castFilter: CastFilterId
  showResolvedFaded: boolean
  secretsOnly: boolean
  sortByTab: Partial<Record<MemoryCardTab, MemorySortMode>>
  scrollTopByTab: Partial<Record<MemoryCardTab, number>>
}

const STORAGE_KEY = 'anima_pwa_memory_card_ui_v1'
const VALID_TABS = new Set<MemoryCardTab>(['now', 'threads', 'facts', 'episodes'])
const VALID_SORTS = new Set<MemorySortMode>([
  'newest',
  'chronological',
  'importance',
  'character',
])

function defaultUiState(): MemoryCardUiState {
  return {
    activeTab: 'now',
    searchQuery: '',
    castFilter: 'all',
    showResolvedFaded: false,
    secretsOnly: false,
    sortByTab: {},
    scrollTopByTab: {},
  }
}

function sanitizeUiState(raw: unknown): MemoryCardUiState {
  const base = defaultUiState()
  if (!raw || typeof raw !== 'object') return base
  const obj = raw as Record<string, unknown>

  const activeTab =
    typeof obj.activeTab === 'string' && VALID_TABS.has(obj.activeTab as MemoryCardTab)
      ? (obj.activeTab as MemoryCardTab)
      : base.activeTab

  const sortByTab: Partial<Record<MemoryCardTab, MemorySortMode>> = {}
  if (obj.sortByTab && typeof obj.sortByTab === 'object') {
    for (const [k, v] of Object.entries(obj.sortByTab as Record<string, unknown>)) {
      if (
        VALID_TABS.has(k as MemoryCardTab) &&
        typeof v === 'string' &&
        VALID_SORTS.has(v as MemorySortMode)
      ) {
        sortByTab[k as MemoryCardTab] = v as MemorySortMode
      }
    }
  }

  const scrollTopByTab: Partial<Record<MemoryCardTab, number>> = {}
  if (obj.scrollTopByTab && typeof obj.scrollTopByTab === 'object') {
    for (const [k, v] of Object.entries(
      obj.scrollTopByTab as Record<string, unknown>,
    )) {
      if (
        VALID_TABS.has(k as MemoryCardTab) &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= 0
      ) {
        scrollTopByTab[k as MemoryCardTab] = v
      }
    }
  }

  return {
    activeTab,
    searchQuery: typeof obj.searchQuery === 'string' ? obj.searchQuery : '',
    castFilter:
      typeof obj.castFilter === 'string' && obj.castFilter.trim()
        ? obj.castFilter
        : 'all',
    showResolvedFaded: obj.showResolvedFaded === true,
    secretsOnly: obj.secretsOnly === true,
    sortByTab,
    scrollTopByTab,
  }
}

function readAllFromStorage(): Record<string, MemoryCardUiState> {
  try {
    if (typeof sessionStorage === 'undefined') return {}
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, MemoryCardUiState> = {}
    for (const [chatId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (chatId) out[chatId] = sanitizeUiState(entry)
    }
    return out
  } catch {
    return {}
  }
}

function writeAllToStorage(map: Record<string, MemoryCardUiState>): void {
  try {
    if (typeof sessionStorage === 'undefined') return
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // private mode / quota — in-memory still persists within session
  }
}

let memoryMap: Record<string, MemoryCardUiState> = readAllFromStorage()

export function getMemoryCardUiState(chatId: string): MemoryCardUiState {
  if (!memoryMap[chatId]) {
    const stored = readAllFromStorage()
    if (stored[chatId]) {
      memoryMap[chatId] = stored[chatId]
    }
  }
  const current = memoryMap[chatId] ?? defaultUiState()
  return {
    ...current,
    sortByTab: { ...current.sortByTab },
    scrollTopByTab: { ...current.scrollTopByTab },
  }
}

export function patchMemoryCardUiState(
  chatId: string,
  patch: Partial<
    Omit<MemoryCardUiState, 'sortByTab' | 'scrollTopByTab'>
  > & {
    sortByTab?: Partial<Record<MemoryCardTab, MemorySortMode>>
    scrollTopByTab?: Partial<Record<MemoryCardTab, number>>
  },
): MemoryCardUiState {
  const prev = getMemoryCardUiState(chatId)
  const next: MemoryCardUiState = {
    activeTab: patch.activeTab ?? prev.activeTab,
    searchQuery: patch.searchQuery ?? prev.searchQuery,
    castFilter: patch.castFilter ?? prev.castFilter,
    showResolvedFaded: patch.showResolvedFaded ?? prev.showResolvedFaded,
    secretsOnly: patch.secretsOnly ?? prev.secretsOnly,
    sortByTab: {
      ...prev.sortByTab,
      ...(patch.sortByTab ?? {}),
    },
    scrollTopByTab: {
      ...prev.scrollTopByTab,
      ...(patch.scrollTopByTab ?? {}),
    },
  }
  memoryMap = { ...memoryMap, [chatId]: next }
  writeAllToStorage(memoryMap)
  return getMemoryCardUiState(chatId)
}

export function getEffectiveTabSort(
  state: MemoryCardUiState,
  tab: MemoryCardTab,
): MemorySortMode {
  return state.sortByTab[tab] ?? DEFAULT_SORT_BY_TAB[tab]
}

export function resetMemoryCardUiCacheForTest(): void {
  memoryMap = {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // ignore
  }
}
