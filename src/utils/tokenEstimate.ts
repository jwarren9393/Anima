/** Rough ST-style estimate: ~1 token per 4 characters. */
export function estimateTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return Math.ceil(trimmed.length / 4)
}

export function formatTokenBadge(tokens: number): string {
  if (tokens < 1000) return `~${tokens}`
  const k = tokens / 1000
  return k >= 10 ? `~${Math.round(k)}K` : `~${k.toFixed(1)}K`
}
