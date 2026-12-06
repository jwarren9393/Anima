/** Port of `lib/models/memory_summary.dart` — Scene + Ledger + [pin] restore. */

export const MEMORY_PIN_TOKEN = '[pin]'
export const SCENE_KINDS = new Set(['location', 'present', 'time'])

export type MemoryFact = {
  text: string
  pinned: boolean
}

export function memoryFactKind(text: string): string {
  const match = /^([A-Za-z]+)/.exec(text.trim())
  return (match?.[1] ?? '').toLowerCase()
}

export function isSceneKind(text: string): boolean {
  return SCENE_KINDS.has(memoryFactKind(text))
}

export function memoryIdentityKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function encodeMemoryLine(fact: MemoryFact): string {
  const body = fact.text.trim()
  if (!body) return ''
  if (fact.pinned) return `- ${MEMORY_PIN_TOKEN} ${body}`
  return `- ${body}`
}

export type MemorySummaryDocument = {
  scene: MemoryFact[]
  ledger: MemoryFact[]
}

export function emptyMemoryDoc(): MemorySummaryDocument {
  return { scene: [], ledger: [] }
}

export function isMemoryEmpty(doc: MemorySummaryDocument): boolean {
  return doc.scene.length === 0 && doc.ledger.length === 0
}

export function pinnedFacts(doc: MemorySummaryDocument): MemoryFact[] {
  return [...doc.scene, ...doc.ledger].filter((f) => f.pinned)
}

export function ledgerBulletTarget(coveredMessageCount: number): number {
  const covered = coveredMessageCount < 0 ? 0 : coveredMessageCount
  return Math.min(90, Math.max(35, 35 + Math.floor(covered / 8)))
}

export const SCENE_BULLET_MAX = 10

type Section = 'none' | 'scene' | 'ledger'

export function parseMemorySummary(raw: string): MemorySummaryDocument {
  const text = stripFences(raw)
  if (!text) return emptyMemoryDoc()

  const scene: MemoryFact[] = []
  const ledger: MemoryFact[] = []
  let section: Section = 'none'
  let sawHeader = false

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue

    const header = sectionOf(line)
    if (header) {
      sawHeader = true
      section = header
      continue
    }

    const fact = parseFact(line)
    if (!fact) continue

    if (sawHeader) {
      if (section === 'scene') {
        scene.push({ ...fact, pinned: false })
      } else {
        ledger.push(fact)
      }
      continue
    }

    if (isSceneKind(fact.text) && !fact.pinned) scene.push(fact)
    else ledger.push(fact)
  }

  return { scene, ledger }
}

export function encodeMemorySummary(doc: MemorySummaryDocument): string {
  if (isMemoryEmpty(doc)) return ''
  const lines: string[] = []
  if (doc.scene.length) {
    lines.push('## Scene')
    for (const fact of doc.scene) {
      const line = encodeMemoryLine({ ...fact, pinned: false })
      if (line) lines.push(line)
    }
    lines.push('')
  }
  if (doc.ledger.length) {
    lines.push('## Ledger')
    for (const fact of doc.ledger) {
      const line = encodeMemoryLine(fact)
      if (line) lines.push(line)
    }
  }
  return lines.join('\n').trim()
}

export function preservingPins(
  next: MemorySummaryDocument,
  previous: MemorySummaryDocument,
): MemorySummaryDocument {
  const previousPins = pinnedFacts(previous)
  if (!previousPins.length) return next

  const previousKeys = new Set(previousPins.map((p) => memoryIdentityKey(p.text)))

  const rePin = (facts: MemoryFact[]) =>
    facts.map((fact) =>
      previousKeys.has(memoryIdentityKey(fact.text))
        ? { ...fact, pinned: true }
        : fact,
    )

  const nextScene = rePin(next.scene)
  const nextLedger = rePin(next.ledger)
  const keptKeys = new Set(
    [...nextScene, ...nextLedger].map((f) => memoryIdentityKey(f.text)),
  )

  const restored: MemoryFact[] = []
  for (const pin of previousPins) {
    const key = memoryIdentityKey(pin.text)
    if (!key || keptKeys.has(key)) continue
    restored.push({ ...pin, pinned: true })
    keptKeys.add(key)
  }

  return {
    scene: nextScene,
    ledger: [...restored, ...nextLedger],
  }
}

export function finalizeMemorySummary(options: {
  existing: string
  generated: string
}): string {
  const previous = parseMemorySummary(options.existing)
  const next = parseMemorySummary(options.generated)
  if (isMemoryEmpty(next)) return encodeMemorySummary(previous)
  return encodeMemorySummary(preservingPins(next, previous))
}

function stripFences(raw: string): string {
  let text = raw.trim()
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z]*\s*/, '')
    text = text.replace(/\s*```$/, '')
  }
  return text.trim()
}

function sectionOf(line: string): Section | null {
  let body = line.trim()
  body = body.replace(/^#+\s*/, '')
  body = body.replaceAll('*', '').replaceAll('_', '').trim()
  if (body.endsWith(':')) body = body.slice(0, -1).trim()
  const lower = body.toLowerCase()
  if (lower === 'scene' || lower === 'current scene') return 'scene'
  if (
    lower === 'ledger' ||
    lower === 'facts' ||
    lower === 'durable' ||
    lower === 'memory ledger'
  ) {
    return 'ledger'
  }
  return null
}

function parseFact(line: string): MemoryFact | null {
  let body = line.trim()
  while (
    body.startsWith('- ') ||
    body.startsWith('* ') ||
    body.startsWith('• ')
  ) {
    body = body.slice(2).trim()
  }
  let pinned = false
  const pinMatch = /^\[(pin|pinned)\]\s*/i.exec(body)
  if (pinMatch) {
    pinned = true
    body = body.slice(pinMatch[0].length).trim()
  }
  if (!body) return null
  if (sectionOf(body)) return null
  return { text: body, pinned }
}
