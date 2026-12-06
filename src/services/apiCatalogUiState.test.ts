import { beforeEach, describe, expect, it } from 'vitest'
import { CATEGORY_ALL } from '../types/nanogpt'
import {
  getApiCatalogUiState,
  labelForProviderFilter,
  patchApiCatalogUiState,
  PROVIDER_ALL,
} from './apiCatalogUiState'

describe('apiCatalogUiState', () => {
  beforeEach(() => {
    sessionStorage.clear()
    patchApiCatalogUiState({
      category: CATEGORY_ALL,
      contextFilter: 'all',
      provider: PROVIDER_ALL,
      browse: {
        query: '',
        contextFilter: 'all',
        minTps: 'all',
        maxTtft: 'all',
        sortMode: 'catalog',
        favoritesOnly: false,
      },
    })
  })

  it('remembers category and provider across reads', () => {
    patchApiCatalogUiState({
      category: 'uncensored',
      provider: 'openai',
    })
    const next = getApiCatalogUiState()
    expect(next.category).toBe('uncensored')
    expect(next.provider).toBe('openai')
  })

  it('remembers browse sort/filter selections', () => {
    patchApiCatalogUiState({
      browse: {
        query: 'claude',
        sortMode: 'tpsDesc',
        favoritesOnly: true,
        contextFilter: 'ctx_128k',
        minTps: 'tps_50',
        maxTtft: 'ttft_1s',
      },
    })
    const next = getApiCatalogUiState()
    expect(next.browse.query).toBe('claude')
    expect(next.browse.sortMode).toBe('tpsDesc')
    expect(next.browse.favoritesOnly).toBe(true)
  })

  it('labels All providers', () => {
    expect(labelForProviderFilter(PROVIDER_ALL)).toBe('All providers')
    expect(labelForProviderFilter('DeepInfra')).toBe('DeepInfra')
  })
})
