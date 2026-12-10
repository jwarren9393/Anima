/** Persist unsent composer drafts across navigation (e.g., visiting Settings mid-thought). */

export function readComposerDraft(scopeKey: string): string {
  if (!scopeKey || typeof localStorage === 'undefined') return ''
  try {
    return localStorage.getItem(scopeKey) ?? ''
  } catch {
    return ''
  }
}

export function writeComposerDraft(scopeKey: string, text: string): void {
  if (!scopeKey || typeof localStorage === 'undefined') return
  try {
    if (!text) {
      localStorage.removeItem(scopeKey)
    } else {
      localStorage.setItem(scopeKey, text)
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
