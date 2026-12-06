import type { CSSProperties } from 'react'

/** Shared chat bubble chrome — Appearance preview and ChatScreen stay in sync. */
export function chatBubbleClassName(isUser: boolean): string {
  return isUser
    ? 'rounded-2xl px-3 py-2 text-left text-sm'
    : 'rounded-2xl px-3 py-2 text-left text-sm ring-1 ring-anima-border/80'
}

export function chatBubbleStyle(isUser: boolean): CSSProperties {
  if (isUser) {
    return {
      background: 'var(--anima-user-bubble)',
      color: 'var(--anima-user-bubble-fg)',
    }
  }
  return {
    background: 'var(--anima-ai-bubble)',
    color: 'var(--anima-ai-bubble-fg)',
  }
}
