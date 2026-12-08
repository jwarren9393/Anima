import type { CSSProperties } from 'react'

/** Shared chat bubble chrome — Appearance preview and ChatScreen stay in sync. */
export function chatBubbleClassName(isUser: boolean): string {
  return isUser
    ? 'px-3 py-2 text-left text-sm'
    : 'px-3 py-2 text-left text-sm ring-1 ring-anima-border/45'
}

export function chatBubbleStyle(isUser: boolean): CSSProperties {
  const radius = 'var(--anima-radius, 16px)'
  if (isUser) {
    return {
      background: 'var(--anima-user-bubble)',
      color: 'var(--anima-user-bubble-fg)',
      borderRadius: radius,
    }
  }
  return {
    background: 'var(--anima-ai-bubble)',
    color: 'var(--anima-ai-bubble-fg)',
    borderRadius: radius,
  }
}
