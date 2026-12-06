import { db } from '../db/animaDb'
import {
  emptyWorkshop,
  workshopFromJson,
  workshopToJson,
  type WorldWorkshop,
} from '../models/workshop'

const DOC = 'anima_world_workshops.json'
const LAST_OPENED_KEY = 'world_workshop_last_opened_id'

export type WorldWorkshopSummary = {
  id: string
  title: string
  messageCount: number
  exportedLorebookId?: string | null
  linkedCharacterIds: string[]
  updatedAt?: string
  pinned?: boolean
}

function toSummary(w: WorldWorkshop): WorldWorkshopSummary {
  return {
    id: w.id,
    title: w.title,
    messageCount: w.messages.length,
    exportedLorebookId: w.exportedLorebookId ?? null,
    linkedCharacterIds: w.linkedCharacterIds,
    updatedAt: w.updatedAt,
    pinned: w.pinned === true,
  }
}

export class WorkshopService {
  async loadWorkshops(): Promise<WorldWorkshopSummary[]> {
    const full = await this.loadAll()
    return full
      .map(toSummary)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
      })
  }

  async loadAll(): Promise<WorldWorkshop[]> {
    const row = await db.documents.get(DOC)
    if (!row?.content) return []
    try {
      const parsed = JSON.parse(row.content) as unknown
      if (!Array.isArray(parsed)) return []
      const out: WorldWorkshop[] = []
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue
        out.push(workshopFromJson(item as Record<string, unknown>))
      }
      return out
    } catch {
      return []
    }
  }

  async saveAll(workshops: WorldWorkshop[]): Promise<void> {
    await db.documents.put({
      name: DOC,
      content: JSON.stringify(workshops.map(workshopToJson)),
      updatedAt: Date.now(),
    })
  }

  async getById(id: string): Promise<WorldWorkshop | null> {
    const all = await this.loadAll()
    return all.find((w) => w.id === id) ?? null
  }

  async upsert(workshop: WorldWorkshop): Promise<WorldWorkshop> {
    const all = await this.loadAll()
    const next = {
      ...workshop,
      updatedAt: new Date().toISOString(),
    }
    const idx = all.findIndex((w) => w.id === next.id)
    if (idx >= 0) all[idx] = next
    else all.unshift(next)
    await this.saveAll(all)
    await this.setLastOpenedId(next.id)
    return next
  }

  async create(title = 'New workshop'): Promise<WorldWorkshop> {
    return this.upsert(emptyWorkshop(title))
  }

  async delete(id: string): Promise<void> {
    const all = await this.loadAll()
    await this.saveAll(all.filter((w) => w.id !== id))
    const last = await this.getLastOpenedId()
    if (last === id) await this.setLastOpenedId(null)
  }

  async getLastOpenedId(): Promise<string | null> {
    const row = await db.kv.get(LAST_OPENED_KEY)
    return row?.value?.trim() || null
  }

  async setLastOpenedId(id: string | null): Promise<void> {
    if (!id) {
      await db.kv.delete(LAST_OPENED_KEY)
      return
    }
    await db.kv.put({ key: LAST_OPENED_KEY, value: id })
  }
}

export const workshopService = new WorkshopService()
