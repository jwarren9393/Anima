import { formatTokenBadge } from '../utils/tokenEstimate'

/** Compact ~token label (Flutter CharacterTokenBadge style). */
export function TokenBadge({ tokens }: { tokens: number }) {
  if (tokens <= 0) return null
  const hot = tokens >= 4000
  const warm = tokens >= 2000
  return (
    <span
      className={
        hot
          ? 'rounded-full bg-anima-danger/20 px-1.5 py-0.5 text-[10px] font-medium text-anima-danger'
          : warm
            ? 'rounded-full bg-anima-gold/20 px-1.5 py-0.5 text-[10px] font-medium text-anima-gold'
            : 'rounded-full bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-anima-muted'
      }
    >
      {formatTokenBadge(tokens)}
    </span>
  )
}
