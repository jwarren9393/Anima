import { db } from '../db/animaDb'
import {
  emptyLorebook,
  lorebookParseImport,
  lorebookToJson,
  type Lorebook,
} from '../models/lorebook'

const DOC = 'anima_lorebooks.json'

export type GlobalLorebook = {
  id: string
  enabled: boolean
  book: Lorebook
}

function globalFromJson(json: Record<string, unknown>): GlobalLorebook | null {
  const id = String(json.id ?? '').trim()
  if (!id) return null
  const rawBook =
    json.book && typeof json.book === 'object'
      ? (json.book as Record<string, unknown>)
      : json
  try {
    return {
      id,
      enabled: json.enabled !== false,
      book: lorebookParseImport(rawBook),
    }
  } catch {
    return null
  }
}

function globalToJson(book: GlobalLorebook): Record<string, unknown> {
  return {
    id: book.id,
    enabled: book.enabled,
    book: lorebookToJson(book.book),
  }
}

export function newGlobalLorebookId(): string {
  return `lore_${Date.now()}`
}

export class WorldInfoService {
  async loadBooks(): Promise<GlobalLorebook[]> {
    const row = await db.documents.get(DOC)
    if (!row?.content) return []
    try {
      const parsed = JSON.parse(row.content) as unknown
      if (!Array.isArray(parsed)) return []
      const out: GlobalLorebook[] = []
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue
        const book = globalFromJson(item as Record<string, unknown>)
        if (book) out.push(book)
      }
      return out
    } catch {
      return []
    }
  }

  async saveBooks(books: GlobalLorebook[]): Promise<void> {
    await db.documents.put({
      name: DOC,
      content: JSON.stringify(books.map(globalToJson)),
      updatedAt: Date.now(),
    })
  }

  async getById(id: string): Promise<GlobalLorebook | null> {
    const all = await this.loadBooks()
    return all.find((b) => b.id === id) ?? null
  }

  async booksForChatIds(ids: string[] | null | undefined): Promise<Lorebook[]> {
    if (!ids?.length) return []
    const all = await this.loadBooks()
    const wanted = new Set(ids)
    return all.filter((b) => wanted.has(b.id)).map((b) => b.book)
  }

  async upsert(book: GlobalLorebook): Promise<GlobalLorebook> {
    const all = await this.loadBooks()
    const idx = all.findIndex((b) => b.id === book.id)
    if (idx >= 0) all[idx] = book
    else all.unshift(book)
    await this.saveBooks(all)
    return book
  }

  async create(name = 'New lorebook'): Promise<GlobalLorebook> {
    return this.upsert({
      id: newGlobalLorebookId(),
      enabled: true,
      book: emptyLorebook(name),
    })
  }

  async delete(id: string): Promise<void> {
    const all = await this.loadBooks()
    await this.saveBooks(all.filter((b) => b.id !== id))
  }

  importFromJson(raw: unknown, fileName = ''): GlobalLorebook {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Lorebook file was empty or not JSON.')
    }
    const root = raw as Record<string, unknown>
    const fallback = fileName.replace(/\.(json|lorebook)$/i, '') || 'Imported lore'
    const book = lorebookParseImport(root, fallback)
    return {
      id: newGlobalLorebookId(),
      enabled: true,
      book,
    }
  }

  exportJson(book: GlobalLorebook): string {
    return JSON.stringify(lorebookToJson(book.book), null, 2)
  }
}

export const worldInfoService = new WorldInfoService()
