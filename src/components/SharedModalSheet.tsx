import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { acquireModalLayer } from '../utils/modalLayer'
import { UiIcon } from './UiIcon'

export type SharedModalLayer = 'base' | 'nested' | 'top'

const LAYER_Z: Record<SharedModalLayer, number> = {
  base: 50,
  nested: 60,
  top: 70,
}

type VisualBox = {
  top: number
  left: number
  width: number
  height: number
}

function readVisualBox(): VisualBox {
  const vv = window.visualViewport
  if (!vv) {
    return {
      top: 0,
      left: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    }
  }
  return {
    top: vv.offsetTop,
    left: vv.offsetLeft,
    width: vv.width,
    height: vv.height,
  }
}

export function SharedModalSheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  layer = 'base',
  closeOnBackdrop = true,
  showCloseButton = true,
  /** Fill most of the visual viewport (message edit, large forms). */
  fillHeight = false,
  /** Flex column body for a static scrollable textarea sibling to a footer. */
  flexBody = false,
  bodyClassName = '',
  panelClassName = '',
  size = 'md',
  padded = true,
}: {
  title: string
  subtitle?: string
  onClose?: () => void
  children: ReactNode
  footer?: ReactNode
  layer?: SharedModalLayer
  closeOnBackdrop?: boolean
  showCloseButton?: boolean
  fillHeight?: boolean
  flexBody?: boolean
  bodyClassName?: string
  panelClassName?: string
  size?: 'md' | 'lg'
  /** When false, body has no default padding (caller controls spacing). */
  padded?: boolean
}) {
  const titleId = useId()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [box, setBox] = useState<VisualBox>(() =>
    typeof window === 'undefined'
      ? { top: 0, left: 0, width: 0, height: 0 }
      : readVisualBox(),
  )

  useEffect(() => {
    const update = () => setBox(readVisualBox())
    update()
    const vv = window.visualViewport
    vv?.addEventListener('resize', update)
    vv?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      vv?.removeEventListener('resize', update)
      vv?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    return acquireModalLayer(() => {
      onCloseRef.current?.()
    })
  }, [])

  const maxW = size === 'lg' ? 'max-w-lg' : 'max-w-md'
  const panelMaxH = fillHeight
    ? Math.max(240, box.height - 16)
    : Math.max(200, Math.min(box.height * 0.9, box.height - 16))

  const node = (
    <div
      role="presentation"
      className="flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      style={{
        position: 'fixed',
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
        zIndex: LAYER_Z[layer],
        overscrollBehavior: 'contain',
      }}
      onClick={() => {
        if (closeOnBackdrop && onClose) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex w-full ${maxW} flex-col overflow-hidden rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl ${panelClassName}`}
        style={{
          maxHeight: panelMaxH,
          height: fillHeight ? panelMaxH : undefined,
          overscrollBehavior: 'contain',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 border-b border-anima-border px-4 py-3">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-sm font-semibold text-anima-text"
              >
                {title}
              </h2>
              {subtitle ? (
                <p className="mt-1 text-xs text-anima-muted">{subtitle}</p>
              ) : null}
            </div>
            {showCloseButton && onClose ? (
              <button
                type="button"
                className="shrink-0 rounded-full px-2 py-1 text-sm text-anima-muted hover:text-anima-text"
                onClick={onClose}
                aria-label="Close"
              >
                <UiIcon icon={X} size={16} />
              </button>
            ) : null}
          </div>
        </div>

        <div
          className={[
            flexBody
              ? 'flex min-h-0 flex-1 flex-col'
              : 'min-h-0 flex-1 overflow-y-auto',
            padded ? 'p-3 sm:p-4' : '',
            bodyClassName,
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ overscrollBehavior: 'contain' }}
        >
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 border-t border-anima-border p-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )

  if (typeof document === 'undefined') return node
  return createPortal(node, document.body)
}

/**
 * Static textarea for full-message edit modals.
 * Fills remaining sheet height and scrolls internally — no auto-grow thrash.
 */
export function StaticModalTextarea({
  className = '',
  style,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...rest}
      className={`min-h-0 w-full flex-1 resize-none overflow-y-auto rounded-xl border border-anima-border bg-anima-panel px-3 py-3 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold ${className}`}
      style={{ overscrollBehavior: 'contain', ...style }}
    />
  )
}
