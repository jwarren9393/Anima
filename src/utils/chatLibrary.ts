/**
 * Count chat sessions in Flutter `anima_chats.json`.
 *
 * Shape (ChatService):
 * ```
 * {
 *   "char_…": { "chats": [ … ], "activeChatId": "…" },
 *   "__groups__": { "chats": [ … ], "activeChatId": "…" }
 * }
 * ```
 */
export function countChatsInLibraryJson(raw: unknown): number {
  if (Array.isArray(raw)) {
    return raw.filter((item) => item && typeof item === 'object').length
  }
  if (!raw || typeof raw !== 'object') return 0

  const root = raw as Record<string, unknown>
  // Legacy / mistaken flat shapes
  if (Array.isArray(root.chats)) {
    return root.chats.filter((item) => item && typeof item === 'object').length
  }

  let total = 0
  for (const value of Object.values(root)) {
    if (Array.isArray(value)) {
      total += value.filter((item) => item && typeof item === 'object').length
      continue
    }
    if (value && typeof value === 'object') {
      const bucket = value as Record<string, unknown>
      if (Array.isArray(bucket.chats)) {
        total += bucket.chats.filter(
          (item) => item && typeof item === 'object',
        ).length
      }
    }
  }
  return total
}
