import { parseRpSegments } from '../utils/rpSegments'

/**
 * Port of Flutter `RpRichText` — *actions* / "dialogue" styling.
 * Colors come from Appearance CSS vars so chat and the Theme Studio
 * preview stay identical.
 */
export function RpRichText({
  text,
  className = '',
  /** User bubble — plain text uses user bubble foreground. */
  isUser = false,
  /** @deprecated Use isUser — kept so older call sites keep compiling. */
  onGold,
}: {
  text: string
  className?: string
  isUser?: boolean
  onGold?: boolean
}) {
  const user = onGold ?? isUser
  const segments = parseRpSegments(text)
  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {segments.map((seg, i) => {
        if (seg.kind === 'action') {
          return (
            <em
              key={i}
              className="font-medium"
              style={{
                fontStyle: 'italic',
                color: 'var(--anima-rp-action)',
              }}
            >
              *{seg.text}*
            </em>
          )
        }
        if (seg.kind === 'dialogue') {
          return (
            <strong
              key={i}
              className="font-semibold"
              style={{ color: 'var(--anima-rp-dialogue)' }}
            >
              "{seg.text}"
            </strong>
          )
        }
        return (
          <span
            key={i}
            style={{
              color: user
                ? 'var(--anima-user-bubble-fg)'
                : 'var(--anima-ai-bubble-fg)',
              opacity: user ? 0.92 : 0.88,
            }}
          >
            {seg.text}
          </span>
        )
      })}
    </span>
  )
}
