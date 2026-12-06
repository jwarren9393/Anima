import { CATEGORY_ALL } from '../types/nanogpt'
import {
  CONTEXT_ALL,
  TPS_ALL,
  TTFT_ALL,
  type TextModelSortMode,
} from '../utils/modelPerformanceFilter'

/** Provider filter: every provider under the current category/context filters. */
export const PROVIDER_ALL = '__all_providers__'

export type ApiBrowseUiState = {
  query: string
  contextFilter: string
  minTps: string
  maxTtft: string
  sortMode: TextModelSortMode
  favoritesOnly: boolean
}

export type ApiCatalogUiState = {
  category: string
  contextFilter: string
  provider: string
  browse: ApiBrowseUiState
}

const STORAGE_KEY = 'anima_pwa_api_catalog_ui_v1'

const DEFAULT_BROWSE: ApiBrowseUiState = {
  query: '',
  contextFilter: CONTEXT_ALL,
  minTps: TPS_ALL,
  maxTtft: TTFT_ALL,
  sortMode: 'catalog',
  favoritesOnly: false,
}

const DEFAULT_STATE: ApiCatalogUiState = {
  category: CATEGORY_ALL,
  contextFilter: CONTEXT_ALL,
  provider: PROVIDER_ALL,
  browse: { ...DEFAULT_BROWSE },
}

function readStorage(): ApiCatalogUiState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ApiCatalogUiState>
    return {
      category:
        typeof parsed.category === 'string'
          ? parsed.category
          : DEFAULT_STATE.category,
      contextFilter:
        typeof parsed.contextFilter === 'string'
          ? parsed.contextFilter
          : DEFAULT_STATE.contextFilter,
      provider:
        typeof parsed.provider === 'string'
          ? parsed.provider
          : DEFAULT_STATE.provider,
      browse: {
        ...DEFAULT_BROWSE,
        ...(parsed.browse && typeof parsed.browse === 'object'
          ? parsed.browse
          : {}),
      },
    }
  } catch {
    return null
  }
}

function writeStorage(state: ApiCatalogUiState) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // private mode / quota — in-memory still works for this session
  }
}

let memory: ApiCatalogUiState = readStorage() ?? {
  ...DEFAULT_STATE,
  browse: { ...DEFAULT_BROWSE },
}

export function getApiCatalogUiState(): ApiCatalogUiState {
  return {
    ...memory,
    browse: { ...memory.browse },
  }
}

export function patchApiCatalogUiState(
  patch: Partial<Omit<ApiCatalogUiState, 'browse'>> & {
    browse?: Partial<ApiBrowseUiState>
  },
): ApiCatalogUiState {
  memory = {
    category: patch.category ?? memory.category,
    contextFilter: patch.contextFilter ?? memory.contextFilter,
    provider: patch.provider ?? memory.provider,
    browse: {
      ...memory.browse,
      ...(patch.browse ?? {}),
    },
  }
  writeStorage(memory)
  return getApiCatalogUiState()
}

export function labelForProviderFilter(provider: string): string {
  if (provider === PROVIDER_ALL) return 'All providers'
  return provider
}
