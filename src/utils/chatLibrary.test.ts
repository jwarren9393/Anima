import { describe, expect, it } from 'vitest'
import { countChatsInLibraryJson } from './chatLibrary'

describe('countChatsInLibraryJson', () => {
  it('counts nested chats under character + group buckets', () => {
    const root = {
      char_1: { chats: [{ id: 'a' }], activeChatId: 'a' },
      __groups__: {
        chats: [{ id: 'b' }, { id: 'c' }],
        activeChatId: 'b',
      },
    }
    expect(countChatsInLibraryJson(root)).toBe(3)
  })

  it('returns 0 for empty buckets', () => {
    expect(
      countChatsInLibraryJson({
        char_1: { chats: [], activeChatId: null },
      }),
    ).toBe(0)
  })
})
