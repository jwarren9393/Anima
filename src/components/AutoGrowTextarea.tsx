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
 * Used for chat composers and form fields so typing stays visible on mobile.
 */
export function AutoGrowTextarea({
  value,
  minRows = 1,
  maxRows = 10,
  className = '',
  onChange,
  ...rest
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const style = window.getComputedStyle(el)
    const lineHeight = parseFloat(style.lineHeight) || 20
    const padY =
      (parseFloat(style.paddingTop) || 0) +
      (parseFloat(style.paddingBottom) || 0)
    const minH = lineHeight * minRows + padY
    const maxH = lineHeight * maxRows + padY
    const next = Math.min(Math.max(el.scrollHeight, minH), maxH)
    el.style.height = `${next}px`
    el.style.overflowY = el.scrollHeight > maxH + 1 ? 'auto' : 'hidden'
  }, [value, minRows, maxRows])

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={minRows}
      value={value}
      onChange={onChange}
      className={`resize-none ${className}`}
    />
  )
}
