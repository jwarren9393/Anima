import {
  useLayoutEffect,
  useRef,
  type TextareaHTMLAttributes,
} from 'react'

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> & {
  /** Starting visible lines (default 1). */
  minRows?: number
  /** Cap before the field scrolls (default 10). */
  maxRows?: number
}

/**
 * Textarea that grows with content up to maxRows, then scrolls.
 * Height updates only when the measured size actually changes, so
 * hold-backspace / rapid delete does not thrash layout every key.
 */
export function AutoGrowTextarea({
  value,
  minRows = 1,
  maxRows = 10,
  className = '',
  onChange,
  style,
  ...rest
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const lastHeightRef = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const computed = window.getComputedStyle(el)
    const lineHeight = parseFloat(computed.lineHeight) || 20
    const padY =
      (parseFloat(computed.paddingTop) || 0) +
      (parseFloat(computed.paddingBottom) || 0)
    const minH = lineHeight * minRows + padY
    const maxH = lineHeight * maxRows + padY

    // Measure from min height so we can shrink without `height: auto` thrash.
    const prev = lastHeightRef.current ?? el.offsetHeight
    el.style.height = `${minH}px`
    const measured = el.scrollHeight
    const next = Math.min(Math.max(measured, minH), maxH)

    if (lastHeightRef.current == null || Math.abs(next - prev) >= 1) {
      el.style.height = `${next}px`
      lastHeightRef.current = next
    } else {
      el.style.height = `${prev}px`
    }

    const needsScroll = measured > maxH + 1
    el.style.overflowY = needsScroll ? 'auto' : 'hidden'
  }, [value, minRows, maxRows])

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={minRows}
      value={value}
      onChange={onChange}
      className={`resize-none ${className}`}
      style={{ overscrollBehavior: 'contain', ...style }}
    />
  )
}
