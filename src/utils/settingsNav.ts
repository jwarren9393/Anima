/** Location state for mid-chat / mid-workshop Settings deep links. */
export type SettingsNavState = {
  returnTo?: string
}

export function readReturnTo(
  state: unknown,
  fallback: string,
): string {
  const raw = (state as SettingsNavState | null | undefined)?.returnTo
  if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw
  }
  return fallback
}

/** Pass through when navigating between Settings screens. */
export function settingsNavState(
  returnTo: string | undefined,
): SettingsNavState | undefined {
  if (!returnTo || returnTo === '/' || returnTo === '/settings') return undefined
  return { returnTo }
}
