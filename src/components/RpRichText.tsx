import { parseRpSegments } from '../utils/rpSegments'

/** Port of Flutter `RpRichText` — *actions* / "dialogue" styling. */
export function RpRichText({
  text,
  className = '',
  /** User bubbles are solid gold — actions must not also be gold. */
  onGold = false,
}: {
  text: string
  className?: string
  onGold?: boolean
}) {
  const segments = parseRpSegments(text)
  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {segments.map((seg, i) => {
        if (seg.kind === 'action') {
          return (
            <em
              key={i}
              className={
                onGold
                  ? 'italic text-black/75'
                  : 'not-italic italic text-anima-gold/90'
              }
            >
              *{seg.text}*
            </em>
          )
        }
        if (seg.kind === 'dialogue') {
          return (
            <strong
              key={i}
              className={
                onGold
                  ? 'font-semibold text-black'
                  : 'font-semibold text-anima-text'
              }
            >
              "{seg.text}"
            </strong>
          )
        }
        return <span key={i}>{seg.text}</span>
      })}
    </span>
  )
}
