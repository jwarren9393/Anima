/** Port of `lib/models/lorebook.dart` — World Info book + entries. */

export type LorebookPosition = 'before_char' | 'after_char'

export type LorebookEntry = {
  id?: number | null
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  insertionOrder: number
  caseSensitive: boolean
  selective: boolean
  constant: boolean
  position: LorebookPosition
  priority: number
  name: string
  comment: string
}

export type Lorebook = {
  name: string
  description: string
  scanDepth: number
  tokenBudget: number
  recursiveScanning: boolean
  entries: LorebookEntry[]
}

export function entryDisplayLabel(entry: LorebookEntry): string {
  if (entry.name.trim()) return entry.name.trim()
  if (entry.comment.trim()) return entry.comment.trim()
  if (entry.keys.length) return entry.keys.join(', ')
  if (entry.constant) return 'Always-on entry'
  return 'Untitled entry'
}

export function lorebookFromJson(json: Record<string, unknown>): Lorebook {
  const entries: LorebookEntry[] = []
  const rawEntries = json.entries
  const push = (item: Record<string, unknown>) => {
    entries.push(lorebookEntryFromJson(item))
  }
  if (Array.isArray(rawEntries)) {
    for (const item of rawEntries) {
      if (item && typeof item === 'object') push(item as Record<string, unknown>)
    }
  } else if (rawEntries && typeof rawEntries === 'object') {
    for (const item of Object.values(rawEntries as Record<string, unknown>)) {
      if (item && typeof item === 'object') push(item as Record<string, unknown>)
    }
  }

  const scanDepth = clampInt(
    json.scan_depth ?? json.scanDepth,
    4,
    1,
    50,
  )
  const tokenBudget = clampInt(
    json.token_budget ?? json.tokenBudget,
    512,
    10,
    4000,
  )

  return {
    name: str(json.name),
    description: str(json.description),
    scanDepth,
    tokenBudget,
    recursiveScanning:
      json.recursive_scanning === true || json.recursiveScanning === true,
    entries,
  }
}

export function lorebookEntryFromJson(
  json: Record<string, unknown>,
): LorebookEntry {
  const disabled = json.disable === true || json.disabled === true
  const enabledFlag = json.enabled
  const enabled = disabled ? false : enabledFlag == null ? true : enabledFlag !== false
  const positionRaw = String(json.position ?? 'before_char').toLowerCase()
  const position: LorebookPosition =
    positionRaw.includes('after') ? 'after_char' : 'before_char'

  return {
    id:
      typeof json.id === 'number'
        ? json.id
        : typeof json.uid === 'number'
          ? json.uid
          : Number.parseInt(String(json.id ?? json.uid ?? ''), 10) || null,
    keys: stringList(json.keys ?? json.key),
    secondaryKeys: stringList(
      json.secondary_keys ?? json.keysecondary ?? json.keySecondary,
    ),
    content: str(json.content),
    enabled,
    insertionOrder: clampInt(json.insertion_order ?? json.insertionOrder, 100, 0, 999999),
    caseSensitive:
      json.case_sensitive === true || json.caseSensitive === true,
    selective: json.selective === true,
    constant: json.constant === true || json.always === true,
    position,
    priority: clampInt(json.priority, 10, -999999, 999999),
    name: str(json.name),
    comment: str(json.comment),
  }
}

function str(value: unknown): string {
  const s = value == null || value === 'null' ? '' : String(value)
  return s.trim()
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean)
  }
  if (typeof value === 'string' && value.trim()) {
    return value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
  }
  return []
}

function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  let n = fallback
  if (typeof value === 'number' && Number.isFinite(value)) n = Math.round(value)
  else if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10)
    if (Number.isFinite(parsed)) n = parsed
  }
  return Math.min(max, Math.max(min, n))
}

export function emptyLorebookEntry(
  overrides: Partial<LorebookEntry> = {},
): LorebookEntry {
  return {
    id: overrides.id ?? Date.now() % 1_000_000_000,
    keys: overrides.keys ?? [],
    secondaryKeys: overrides.secondaryKeys ?? [],
    content: overrides.content ?? '',
    enabled: overrides.enabled ?? true,
    insertionOrder: overrides.insertionOrder ?? 100,
    caseSensitive: overrides.caseSensitive ?? false,
    selective: overrides.selective ?? false,
    constant: overrides.constant ?? false,
    position: overrides.position ?? 'before_char',
    priority: overrides.priority ?? 10,
    name: overrides.name ?? '',
    comment: overrides.comment ?? '',
  }
}

export function emptyLorebook(name = ''): Lorebook {
  return {
    name,
    description: '',
    scanDepth: 4,
    tokenBudget: 512,
    recursiveScanning: false,
    entries: [],
  }
}

export function lorebookEntryToJson(
  entry: LorebookEntry,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    keys: entry.keys,
    content: entry.content,
    extensions: {},
    enabled: entry.enabled,
    insertion_order: entry.insertionOrder,
    case_sensitive: entry.caseSensitive,
    priority: entry.priority,
    selective: entry.selective,
    secondary_keys: entry.secondaryKeys,
    constant: entry.constant,
    position: entry.position,
  }
  if (entry.id != null) out.id = entry.id
  if (entry.name.trim()) out.name = entry.name
  if (entry.comment.trim()) out.comment = entry.comment
  return out
}

export function lorebookToJson(book: Lorebook): Record<string, unknown> {
  const out: Record<string, unknown> = {
    scan_depth: book.scanDepth,
    token_budget: book.tokenBudget,
    recursive_scanning: book.recursiveScanning,
    extensions: {},
    entries: book.entries.map(lorebookEntryToJson),
  }
  if (book.name.trim()) out.name = book.name
  if (book.description.trim()) out.description = book.description
  return out
}

/** Accept character_book, card.data.character_book, or bare World Info JSON. */
export function lorebookParseImport(
  root: Record<string, unknown>,
  fallbackName = '',
): Lorebook {
  let bookMap: Record<string, unknown> = root
  const embedded = root.character_book ?? root.characterBook
  if (embedded && typeof embedded === 'object') {
    bookMap = embedded as Record<string, unknown>
  } else if (root.data && typeof root.data === 'object') {
    const data = root.data as Record<string, unknown>
    const nested = data.character_book ?? data.characterBook
    if (nested && typeof nested === 'object') {
      bookMap = nested as Record<string, unknown>
    }
  }
  const book = lorebookFromJson(bookMap)
  if (book.name.trim() || !fallbackName.trim()) return book
  return { ...book, name: fallbackName.trim() }
}
