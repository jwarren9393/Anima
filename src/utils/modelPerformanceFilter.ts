/** Port of Flutter `NanoGptTextModelPerformanceFilter`. */

import type {
  NanoGptModelInfo,
  NanoGptModelRuntimeStats,
} from '../types/nanogpt'

export type TextModelSortMode =
  | 'catalog'
  | 'contextDesc'
  | 'tpsDesc'
  | 'ttftAsc'

export type RuntimeStatsSource = {
  cachedRuntimeStats: (modelId: string) => NanoGptModelRuntimeStats
}

export const CONTEXT_ALL = '__ctx_all__'
export const CONTEXT_FILTERS = [
  CONTEXT_ALL,
  '__ctx_8k__',
  '__ctx_32k__',
  '__ctx_128k__',
  '__ctx_200k__',
] as const

export const TPS_ALL = '__tps_all__'
export const TPS_FILTERS = [
  TPS_ALL,
  '__tps_20__',
  '__tps_40__',
  '__tps_60__',
] as const

export const TTFT_ALL = '__ttft_all__'
export const TTFT_FILTERS = [
  TTFT_ALL,
  '__ttft_500__',
  '__ttft_1000__',
  '__ttft_2000__',
] as const

export function labelForContext(filterId: string): string {
  switch (filterId) {
    case '__ctx_8k__':
      return '≥ 8K context'
    case '__ctx_32k__':
      return '≥ 32K context'
    case '__ctx_128k__':
      return '≥ 128K context'
    case '__ctx_200k__':
      return '≥ 200K context'
    default:
      return 'Any context'
  }
}

export function labelForTps(filterId: string): string {
  switch (filterId) {
    case '__tps_20__':
      return '≥ 20 TPS'
    case '__tps_40__':
      return '≥ 40 TPS'
    case '__tps_60__':
      return '≥ 60 TPS'
    default:
      return 'Any speed'
  }
}

export function labelForTtft(filterId: string): string {
  switch (filterId) {
    case '__ttft_500__':
      return '≤ 500 ms TTFT'
    case '__ttft_1000__':
      return '≤ 1 s TTFT'
    case '__ttft_2000__':
      return '≤ 2 s TTFT'
    default:
      return 'Any TTFT'
  }
}

export function labelForSort(mode: TextModelSortMode): string {
  switch (mode) {
    case 'contextDesc':
      return 'Largest context'
    case 'tpsDesc':
      return 'Fastest (TPS)'
    case 'ttftAsc':
      return 'Lowest latency (TTFT)'
    default:
      return 'Default order'
  }
}

function minContextTokens(filterId: string): number | null {
  switch (filterId) {
    case '__ctx_8k__':
      return 8000
    case '__ctx_32k__':
      return 32000
    case '__ctx_128k__':
      return 128000
    case '__ctx_200k__':
      return 200000
    default:
      return null
  }
}

function minTps(filterId: string): number | null {
  switch (filterId) {
    case '__tps_20__':
      return 20
    case '__tps_40__':
      return 40
    case '__tps_60__':
      return 60
    default:
      return null
  }
}

function maxTtftMs(filterId: string): number | null {
  switch (filterId) {
    case '__ttft_500__':
      return 500
    case '__ttft_1000__':
      return 1000
    case '__ttft_2000__':
      return 2000
    default:
      return null
  }
}

export function applyContextFilter(
  models: NanoGptModelInfo[],
  filterId: string,
): NanoGptModelInfo[] {
  const min = minContextTokens(filterId)
  if (min == null) return models
  return models.filter((m) => (m.contextLength ?? 0) >= min)
}

function passesRuntime(
  stats: NanoGptModelRuntimeStats,
  minTpsValue: number | null,
  maxTtftValue: number | null,
): boolean {
  if (minTpsValue != null && stats.tps != null && stats.tps < minTpsValue) {
    return false
  }
  if (
    maxTtftValue != null &&
    stats.ttftMs != null &&
    stats.ttftMs > maxTtftValue
  ) {
    return false
  }
  return true
}

export function applyRuntimeFilter(options: {
  models: NanoGptModelInfo[]
  minTpsFilterId: string
  maxTtftFilterId: string
  statsSource: RuntimeStatsSource
}): NanoGptModelInfo[] {
  const minTpsValue = minTps(options.minTpsFilterId)
  const maxTtftValue = maxTtftMs(options.maxTtftFilterId)
  if (minTpsValue == null && maxTtftValue == null) return options.models
  return options.models.filter((m) =>
    passesRuntime(
      options.statsSource.cachedRuntimeStats(m.id),
      minTpsValue,
      maxTtftValue,
    ),
  )
}

export function sortModels(
  models: NanoGptModelInfo[],
  mode: TextModelSortMode,
  statsSource: RuntimeStatsSource,
): NanoGptModelInfo[] {
  if (mode === 'catalog' || models.length < 2) return models
  const sorted = [...models]
  if (mode === 'contextDesc') {
    sorted.sort((a, b) => {
      const av = a.contextLength ?? 0
      const bv = b.contextLength ?? 0
      if (av !== bv) return bv - av
      return a.id.localeCompare(b.id)
    })
  } else if (mode === 'tpsDesc') {
    sorted.sort((a, b) => {
      const av = statsSource.cachedRuntimeStats(a.id).tps
      const bv = statsSource.cachedRuntimeStats(b.id).tps
      if (av == null && bv == null) return a.id.localeCompare(b.id)
      if (av == null) return 1
      if (bv == null) return -1
      if (bv !== av) return bv - av
      return a.id.localeCompare(b.id)
    })
  } else if (mode === 'ttftAsc') {
    sorted.sort((a, b) => {
      const av = statsSource.cachedRuntimeStats(a.id).ttftMs
      const bv = statsSource.cachedRuntimeStats(b.id).ttftMs
      if (av == null && bv == null) return a.id.localeCompare(b.id)
      if (av == null) return 1
      if (bv == null) return -1
      if (av !== bv) return av - bv
      return a.id.localeCompare(b.id)
    })
  }
  return sorted
}

export function applyPerformanceFilters(options: {
  models: NanoGptModelInfo[]
  contextFilterId: string
  minTpsFilterId: string
  maxTtftFilterId: string
  sortMode: TextModelSortMode
  statsSource: RuntimeStatsSource
}): NanoGptModelInfo[] {
  let out = applyContextFilter(options.models, options.contextFilterId)
  out = applyRuntimeFilter({
    models: out,
    minTpsFilterId: options.minTpsFilterId,
    maxTtftFilterId: options.maxTtftFilterId,
    statsSource: options.statsSource,
  })
  return sortModels(out, options.sortMode, options.statsSource)
}
