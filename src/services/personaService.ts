import { db } from '../db/animaDb'
import {
  personaFromJson,
  personaToJson,
  PLAIN_USER_PERSONA,
  type Persona,
} from '../models/persona'
import { settingsService } from './settingsService'

const DOC = 'anima_personas.json'

export class PersonaService {
  async loadPersonas(): Promise<Persona[]> {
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
        .map(personaFromJson)
    } catch {
      return []
    }
  }

  async savePersonas(personas: Persona[]): Promise<void> {
    await db.documents.put({
      name: DOC,
      content: JSON.stringify(personas.map(personaToJson)),
      updatedAt: Date.now(),
    })
  }

  async getById(id: string): Promise<Persona | null> {
    if (id === PLAIN_USER_PERSONA.id) return PLAIN_USER_PERSONA
    const all = await this.loadPersonas()
    return all.find((p) => p.id === id) ?? null
  }

  /** Active app default, or Plain User when none. */
  async resolveDefault(): Promise<Persona> {
    const activeId = await settingsService.getActivePersonaId()
    if (activeId) {
      const found = await this.getById(activeId)
      if (found) return found
    }
    const all = await this.loadPersonas()
    return all[0] ?? PLAIN_USER_PERSONA
  }

  async resolveForChat(personaId: string | null | undefined): Promise<Persona> {
    if (personaId) {
      const found = await this.getById(personaId)
      if (found) return found
    }
    return this.resolveDefault()
  }

  async upsert(persona: Persona): Promise<Persona> {
    if (persona.id === PLAIN_USER_PERSONA.id) {
      throw new Error('Plain User is built-in and cannot be edited.')
    }
    const all = await this.loadPersonas()
    const idx = all.findIndex((p) => p.id === persona.id)
    if (idx >= 0) all[idx] = persona
    else all.unshift(persona)
    await this.savePersonas(all)
    return persona
  }

  async create(name = 'New persona'): Promise<Persona> {
    const persona: Persona = {
      id: `persona_${Date.now()}`,
      name,
      description: '',
      appearance: '',
      personality: '',
      background: '',
      goals: '',
    }
    return this.upsert(persona)
  }

  async delete(id: string): Promise<void> {
    if (id === PLAIN_USER_PERSONA.id) return
    const all = await this.loadPersonas()
    await this.savePersonas(all.filter((p) => p.id !== id))
    const active = await settingsService.getActivePersonaId()
    if (active === id) await settingsService.setActivePersonaId(null)
  }

  /** Import personas from Anima JSON / AI field aliases / backup wrapper. */
  importFromJson(raw: unknown): Persona[] {
    const list: Record<string, unknown>[] = []
    const push = (item: unknown) => {
      if (item && typeof item === 'object') {
        list.push(normalizePersonaFields(item as Record<string, unknown>))
      }
    }
    if (Array.isArray(raw)) {
      for (const item of raw) push(item)
    } else if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>
      if (Array.isArray(obj.personas)) {
        for (const item of obj.personas) push(item)
      } else if (
        obj.documents &&
        typeof obj.documents === 'object' &&
        typeof (obj.documents as Record<string, unknown>)[
          'anima_personas.json'
        ] === 'string'
      ) {
        try {
          const nested = JSON.parse(
            String(
              (obj.documents as Record<string, unknown>)[
                'anima_personas.json'
              ],
            ),
          )
          if (Array.isArray(nested)) for (const item of nested) push(item)
        } catch {
          /* ignore */
        }
      } else {
        push(obj)
      }
    }
    return list.map((item) => {
      const persona = personaFromJson(item)
      if (!String(item.id ?? '').trim()) {
        persona.id = `persona_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      }
      return persona
    })
  }
}

function normalizePersonaFields(
  json: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...json }
  const join = (v: unknown): string => {
    if (Array.isArray(v)) return v.map(String).join('\n')
    return v == null ? '' : String(v)
  }
  if (!out.description && (out.identity || out.summary)) {
    out.description = join(out.identity || out.summary)
  }
  if (!out.appearance && out.looks) out.appearance = join(out.looks)
  if (!out.background && out.backstory) out.background = join(out.backstory)
  if (!out.goals && out.motivations) out.goals = join(out.motivations)
  return out
}

export const personaService = new PersonaService()
