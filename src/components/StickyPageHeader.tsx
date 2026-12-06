import type { ReactNode } from 'react'

/**
 * Keeps the back/title/menu row visible while the page scrolls.
 * Use on normal (window-scrolling) screens. Full-bleed chat shells
 * already pin their headers outside the scroll pane.
 */
export function StickyPageHeader({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={`sticky top-0 z-20 -mx-4 mb-3 border-b border-anima-border bg-anima-bg px-4 pb-3 pt-1 ${className}`}
    >
      {children}
    </div>
  )
}
