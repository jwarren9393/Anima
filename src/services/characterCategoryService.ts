import { db } from '../db/animaDb'
import type { Character } from '../models/character'

const DOC = 'anima_character_categories.json'
export const ALL_CATEGORIES_FILTER = ''

export type CharacterCategory = { id: string; name: string }

export type CharacterCategoryState = {
  version: 1
  categories: CharacterCategory[]
  /** characterId → categoryIds */
  memberships: Record<string, string[]>
}

const EMPTY: CharacterCategoryState = {
  version: 1,
  categories: [],
  memberships: {},
}

function parseState(raw: string | undefined): CharacterCategoryState {
  if (!raw?.trim()) return { ...EMPTY, categories: [], memberships: {} }
  try {
    const json = JSON.parse(raw) as Record<string, unknown>
    const categories: CharacterCategory[] = []
    if (Array.isArray(json.categories)) {
      for (const item of json.categories) {
        if (!item || typeof item !== 'object') continue
        const row = item as Record<string, unknown>
        const id = String(row.id ?? '').trim()
        const name = String(row.name ?? '').trim()
        if (id && name) categories.push({ id, name })
      }
    }
    const memberships: Record<string, string[]> = {}
    const rawMem = json.memberships
    if (rawMem && typeof rawMem === 'object') {
      for (const [charId, ids] of Object.entries(
        rawMem as Record<string, unknown>,
      )) {
        if (!Array.isArray(ids)) continue
        memberships[charId] = ids.map((x) => String(x)).filter(Boolean)
      }
    }
    return { version: 1, categories, memberships }
  } catch {
    return { ...EMPTY, categories: [], memberships: {} }
  }
}

export class CharacterCategoryService {
  async loadState(): Promise<CharacterCategoryState> {
    const row = await db.documents.get(DOC)
    return parseState(row?.content)
  }

  async saveState(state: CharacterCategoryState): Promise<void> {
    await db.documents.put({
      name: DOC,
      content: JSON.stringify({
        version: 1,
        categories: state.categories,
        memberships: state.memberships,
      }),
      updatedAt: Date.now(),
    })
  }

  async upsertCategory(name: string, id?: string): Promise<CharacterCategory> {
    const state = await this.loadState()
    const trimmed = name.trim() || 'Untitled'
    if (id) {
      state.categories = state.categories.map((c) =>
        c.id === id ? { ...c, name: trimmed } : c,
      )
      await this.saveState(state)
      return { id, name: trimmed }
    }
    const cat: CharacterCategory = {
      id: `category_${Date.now()}`,
      name: trimmed,
    }
    state.categories.push(cat)
    await this.saveState(state)
    return cat
  }

  async deleteCategory(id: string): Promise<void> {
    const state = await this.loadState()
    state.categories = state.categories.filter((c) => c.id !== id)
    for (const key of Object.keys(state.memberships)) {
      state.memberships[key] = (state.memberships[key] ?? []).filter(
        (x) => x !== id,
      )
    }
    await this.saveState(state)
  }

  async setCategoriesForCharacter(
    characterId: string,
    categoryIds: string[],
  ): Promise<void> {
    const state = await this.loadState()
    const known = new Set(state.categories.map((c) => c.id))
    state.memberships[characterId] = categoryIds.filter((id) => known.has(id))
    await this.saveState(state)
  }

  categoriesForCharacter(
    state: CharacterCategoryState,
    characterId: string,
  ): string[] {
    const known = new Set(state.categories.map((c) => c.id))
    return (state.memberships[characterId] ?? []).filter((id) => known.has(id))
  }

  filterCharacters(
    characters: Character[],
    state: CharacterCategoryState,
    categoryId: string,
  ): Character[] {
    if (!categoryId) return characters
    return characters.filter((c) =>
      this.categoriesForCharacter(state, c.id).includes(categoryId),
    )
  }

  /** Full cards = not marked temporary and have a description or personality. */
  filterFullCardsOnly(characters: Character[]): Character[] {
    return characters.filter(
      (c) =>
        !c.temporary &&
        Boolean((c.description ?? '').trim() || (c.personality ?? '').trim()),
    )
  }
}

export const characterCategoryService = new CharacterCategoryService()
