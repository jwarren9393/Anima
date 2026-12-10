/** Location state for mid-chat / mid-workshop / nested Settings back navigation. */
export type SettingsNavState = {
  returnTo?: string
  returnStack?: string[]
}

export function readReturnTo(
  state: unknown,
  fallback: string,
): string {
  const s = state as SettingsNavState | null | undefined
  const stack = Array.isArray(s?.returnStack) ? s.returnStack : null
  if (stack && stack.length > 0) {
    const top = stack[stack.length - 1]
    if (typeof top === 'string' && top.startsWith('/') && !top.startsWith('//')) {
      return top
    }
  }
  const raw = s?.returnTo
  if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw
  }
  return fallback
}

/** Compute the target path and remaining location state when pressing Back. */
export function popBackNav(
  state: unknown,
  fallback: string,
): { to: string; state?: SettingsNavState } {
  const s = state as SettingsNavState | null | undefined
  const stack = Array.isArray(s?.returnStack)
    ? s.returnStack.filter(
        (x): x is string =>
          typeof x === 'string' && x.startsWith('/') && !x.startsWith('//'),
      )
    : []
  if (stack.length > 0) {
    const to = stack[stack.length - 1]!
    const rest = stack.slice(0, -1)
    return {
      to,
      state: rest.length > 0 ? { returnStack: rest } : undefined,
    }
  }
  const raw = s?.returnTo
  if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) {
    return { to: raw, state: undefined }
  }
  return { to: fallback, state: undefined }
}

/** Push a new return destination onto the existing navigation stack. */
export function pushReturnNav(
  currentState: unknown,
  nextReturnTo: string,
): SettingsNavState | undefined {
  if (!nextReturnTo || !nextReturnTo.startsWith('/')) return undefined
  const s = currentState as SettingsNavState | null | undefined
  const baseStack: string[] = Array.isArray(s?.returnStack)
    ? s.returnStack.filter(
        (x): x is string =>
          typeof x === 'string' && x.startsWith('/') && !x.startsWith('//'),
      )
    : typeof s?.returnTo === 'string' &&
        s.returnTo.startsWith('/') &&
        !s.returnTo.startsWith('//')
      ? [s.returnTo]
      : []
  if (baseStack[baseStack.length - 1] === nextReturnTo) {
    return baseStack.length > 0 ? { returnStack: baseStack } : undefined
  }
  return { returnStack: [...baseStack, nextReturnTo] }
}

/** Pass through when navigating between Settings screens. */
export function settingsNavState(
  returnTo: string | undefined,
): SettingsNavState | undefined {
  if (!returnTo || returnTo === '/' || returnTo === '/settings') return undefined
  return { returnTo }
}
