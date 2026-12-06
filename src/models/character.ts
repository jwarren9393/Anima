/** Character card fields used by prompt / presence / lore (Flutter Character). */

export type Character = {
  id: string
  name: string
  description?: string
  personality?: string
  scenario?: string
  firstMes?: string
  mesExample?: string
  systemPrompt?: string
  postHistoryInstructions?: string
  alternateGreetings?: string[]
  /** Embedded character_book JSON object (ST shape), if any. */
  characterBook?: Record<string, unknown> | null
  avatarFileName?: string | null
  temporary?: boolean
  sourceWorkshopId?: string | null
}

export function emptyCharacter(
  overrides: Partial<Character> & Pick<Character, 'id' | 'name'>,
): Character {
  return {
    description: '',
    personality: '',
    scenario: '',
    firstMes: '',
    mesExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    alternateGreetings: [],
    characterBook: null,
    ...overrides,
  }
}

/** Primary first message + alternates (empty strings dropped). */
export function allGreetings(character: Character): string[] {
  const list: string[] = []
  const first = character.firstMes?.trim() ?? ''
  if (first) list.push(first)
  for (const g of character.alternateGreetings ?? []) {
    const t = g.trim()
    if (t) list.push(t)
  }
  return list
}

function str(value: unknown): string {
  return value == null ? '' : String(value).trim()
}

export function characterFromJson(json: Record<string, unknown>): Character {
  const legacyPrompt = str(json.systemPrompt)
  const legacyFirst = str(json.firstMessage)

  let description = str(json.description)
  let personality = str(json.personality)
  if (!description && !personality && legacyPrompt) {
    description = legacyPrompt
  }

  let firstMes = str(json.first_mes ?? json.firstMes)
  if (!firstMes && legacyFirst) firstMes = legacyFirst

  const alternates: string[] = []
  const rawAlts = json.alternate_greetings ?? json.alternateGreetings
  if (Array.isArray(rawAlts)) {
    for (const item of rawAlts) {
      const text = String(item).trim()
      if (text) alternates.push(text)
    }
  }

  let book: Record<string, unknown> | null = null
  const rawBook = json.character_book ?? json.characterBook
  if (rawBook && typeof rawBook === 'object') {
    book = rawBook as Record<string, unknown>
  }

  const id = str(json.id)
  return {
    id: id || `char_${Date.now()}`,
    name: str(json.name) || 'Character',
    description,
    personality,
    scenario: str(json.scenario),
    firstMes,
    mesExample: str(json.mes_example ?? json.mesExample),
    systemPrompt: str(json.system_prompt ?? json.systemPrompt),
    postHistoryInstructions: str(
      json.post_history_instructions ?? json.postHistoryInstructions,
    ),
    alternateGreetings: alternates,
    characterBook: book,
    avatarFileName: str(json.avatar_file ?? json.avatarFileName) || null,
    temporary: json.is_temporary === true || json.temporary === true,
    sourceWorkshopId: str(json.sourceWorkshopId) || null,
  }
}

export function characterToJson(character: Character): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: character.id,
    name: character.name,
    description: character.description ?? '',
    personality: character.personality ?? '',
    scenario: character.scenario ?? '',
    first_mes: character.firstMes ?? '',
    mes_example: character.mesExample ?? '',
    system_prompt: character.systemPrompt ?? '',
    post_history_instructions: character.postHistoryInstructions ?? '',
    alternate_greetings: character.alternateGreetings ?? [],
  }
  if (character.characterBook) out.character_book = character.characterBook
  if (character.avatarFileName) out.avatar_file = character.avatarFileName
  if (character.sourceWorkshopId) {
    out.sourceWorkshopId = character.sourceWorkshopId
  }
  if (character.temporary) out.is_temporary = true
  return out
}
