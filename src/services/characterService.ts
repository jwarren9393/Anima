import { db } from '../db/animaDb'
import {
  characterFromJson,
  characterToJson,
  emptyCharacter,
  type Character,
} from '../models/character'

const DOC = 'anima_characters.json'

export class CharacterService {
  async loadCharacters(): Promise<Character[]> {
    const row = await db.documents.get(DOC)
    if (!row?.content) return []
    try {
      const parsed = JSON.parse(row.content) as unknown
      if (!Array.isArray(parsed)) return []
      return parsed
        .filter(
          (item): item is Record<string, unknown> =>
            !!item && typeof item === 'object',
        )
        .map(characterFromJson)
    } catch {
      return []
    }
  }

  async saveCharacters(characters: Character[]): Promise<void> {
    await db.documents.put({
      name: DOC,
      content: JSON.stringify(characters.map(characterToJson)),
      updatedAt: Date.now(),
    })
  }

  async getById(id: string): Promise<Character | null> {
    const all = await this.loadCharacters()
    return all.find((c) => c.id === id) ?? null
  }

  async getByIds(ids: string[]): Promise<Character[]> {
    const all = await this.loadCharacters()
    const map = new Map(all.map((c) => [c.id, c]))
    return ids.map((id) => map.get(id)).filter((c): c is Character => !!c)
  }

  async upsert(character: Character): Promise<Character> {
    const all = await this.loadCharacters()
    const idx = all.findIndex((c) => c.id === character.id)
    if (idx >= 0) all[idx] = character
    else all.unshift(character)
    await this.saveCharacters(all)
    return character
  }

  newId(): string {
    return `char_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  }

  async create(name = 'New character'): Promise<Character> {
    const character = emptyCharacter({
      id: this.newId(),
      name,
    })
    return this.upsert(character)
  }

  /** Quick scene NPC (Flutter temporary character). */
  async createTemporary(name: string, note = ''): Promise<Character> {
    const character = emptyCharacter({
      id: this.newId(),
      name: name.trim() || 'Temporary',
      description: note.trim(),
      temporary: true,
    })
    return this.upsert(character)
  }

  async delete(id: string): Promise<void> {
    const all = await this.loadCharacters()
    await this.saveCharacters(all.filter((c) => c.id !== id))
  }

  /** Import one or more cards from Anima / ST V2/V3 JSON (not PNG). */
  importFromJson(raw: unknown): Character[] {
    const list: Record<string, unknown>[] = []
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item && typeof item === 'object') {
          list.push(item as Record<string, unknown>)
        }
      }
    } else if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>
      if (Array.isArray(obj.characters)) {
        for (const item of obj.characters) {
          if (item && typeof item === 'object') {
            list.push(item as Record<string, unknown>)
          }
        }
      } else if (obj.data && typeof obj.data === 'object') {
        list.push({
          ...(obj.data as Record<string, unknown>),
          id: obj.id ?? (obj.data as Record<string, unknown>).id,
        })
      } else {
        list.push(obj)
      }
    }
    return list.map((item) => {
      const card = characterFromJson(item)
      if (!String(item.id ?? '').trim()) {
        card.id = `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      }
      return card
    })
  }
}

export const characterService = new CharacterService()
