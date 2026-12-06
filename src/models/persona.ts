/** Port of `lib/models/persona.dart`. */

export type Persona = {
  id: string
  name: string
  description?: string
  appearance?: string
  personality?: string
  background?: string
  goals?: string
  avatarFileName?: string | null
  sourceWorkshopId?: string | null
}

/** Structured player identity sent to NanoGPT on every generation. */
export function personaPromptText(persona: Persona): string {
  const parts: string[] = []
  const description = persona.description?.trim() ?? ''
  const appearance = persona.appearance?.trim() ?? ''
  const personality = persona.personality?.trim() ?? ''
  const background = persona.background?.trim() ?? ''
  const goals = persona.goals?.trim() ?? ''
  if (description) parts.push(`Identity and role:\n${description}`)
  if (appearance) parts.push(`Appearance:\n${appearance}`)
  if (personality) parts.push(`Personality:\n${personality}`)
  if (background) parts.push(`Background:\n${background}`)
  if (goals) parts.push(`Goals and motivations:\n${goals}`)
  return parts.join('\n\n')
}

export function personaFromJson(json: Record<string, unknown>): Persona {
  const avatar = String(json.avatar_file ?? json.avatarFileName ?? '').trim()
  const id = String(json.id ?? '').trim()
  const name = String(json.name ?? 'User').trim()
  return {
    id: id || `persona_${Date.now()}`,
    name: name || 'User',
    description: String(json.description ?? '').trim(),
    appearance: String(json.appearance ?? '').trim(),
    personality: String(json.personality ?? '').trim(),
    background: String(json.background ?? '').trim(),
    goals: String(json.goals ?? '').trim(),
    avatarFileName: avatar || null,
    sourceWorkshopId:
      String(json.sourceWorkshopId ?? '').trim() || null,
  }
}

export function personaToJson(persona: Persona): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: persona.id,
    name: persona.name,
    description: persona.description ?? '',
    appearance: persona.appearance ?? '',
    personality: persona.personality ?? '',
    background: persona.background ?? '',
    goals: persona.goals ?? '',
  }
  if (persona.avatarFileName) out.avatar_file = persona.avatarFileName
  if (persona.sourceWorkshopId) {
    out.sourceWorkshopId = persona.sourceWorkshopId
  }
  return out
}

export const PLAIN_USER_PERSONA: Persona = {
  id: '__plain_user__',
  name: 'Plain User',
  description: '',
}
