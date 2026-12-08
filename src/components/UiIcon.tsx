import type { LucideIcon, LucideProps } from 'lucide-react'

/** Shared monochrome stroke icon — theme via `currentColor` / parent text class. */
export function UiIcon({
  icon: Icon,
  size = 18,
  className = '',
  strokeWidth = 1.5,
  ...props
}: {
  icon: LucideIcon
  size?: number
  className?: string
  strokeWidth?: number
} & Omit<LucideProps, 'ref' | 'size' | 'strokeWidth' | 'className'>) {
  return (
    <Icon
      size={size}
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden
      {...props}
    />
  )
}
