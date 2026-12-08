import type { Character } from '../models/character'
import type { ChatMessage } from '../models/chat'
import {
  entryDisplayLabel,
  lorebookFromJson,
  type Lorebook,
  type LorebookEntry,
} from '../models/lorebook'

export type LorebookInjection = {
  beforeChar: string
  afterChar: string
  matchedCount: number
  triggeredLabels: string[]
  /** Matched but omitted by token budget — for Prompt X-Ray only. */
  droppedByBudgetLabels: string[]
}

export const emptyLoreInjection = (): LorebookInjection => ({
  beforeChar: '',
  afterChar: '',
  matchedCount: 0,
  triggeredLabels: [],
  droppedByBudgetLabels: [],
})

type LoreCandidate = {
  book: Lorebook
  entry: LorebookEntry
  ordinal: number
}

type LoreMatch = {
  candidate: LoreCandidate
  depth: number
}

function displayLabel(candidate: LoreCandidate): string {
  const bookName = candidate.book.name.trim()
  const entryName = entryDisplayLabel(candidate.entry)
  return bookName ? `${bookName} — ${entryName}` : entryName
}

/** Port of `lib/services/lorebook_service.dart`. */
export class LorebookService {
  bookFor(character: Character): Lorebook | null {
    const raw = character.characterBook
    if (!raw || Object.keys(raw).length === 0) return null
    try {
      const book = lorebookFromJson(raw)
      if (!book.entries.length) return null
      return book
    } catch {
      return null
    }
  }

  buildInjection(options: {
    character: Character
    messages: ChatMessage[]
    extraBooks?: Lorebook[]
    scanDepthOverride?: number
    tokenBudgetOverride?: number
    recursiveScanningOverride?: boolean
    /**
     * Optional extra scan text (e.g. Now + public Canon when
     * `lorebookScansMemory` is on). Appended to the message haystack only —
     * never elevates lore above Living Memory authority (B8).
     */
    extraScanHaystack?: string
    onTriggered?: (labels: string[]) => void
  }): LorebookInjection {
    const books: Lorebook[] = [
      ...(options.extraBooks ?? []),
      ...(this.bookFor(options.character)
        ? [this.bookFor(options.character)!]
        : []),
    ]
    if (!books.length) return emptyLoreInjection()

    const firstBook = books[0]!
    const resolvedDepth = clamp(
      options.scanDepthOverride ?? firstBook.scanDepth,
      1,
      50,
    )
    const resolvedBudget = clamp(
      options.tokenBudgetOverride ?? firstBook.tokenBudget,
      10,
      4000,
    )
    const recursiveScanning =
      options.recursiveScanningOverride ??
      books.some((book) => book.recursiveScanning)

    const messageHay = this.scanText(options.messages, resolvedDepth)
    const extra = options.extraScanHaystack?.trim() ?? ''
    const haystack = extra ? `${messageHay}\n${extra}`.trim() : messageHay
    const candidates: LoreCandidate[] = []
    let ordinal = 0
    for (const book of books) {
      for (const entry of book.entries) {
        if (!entry.enabled) continue
        if (!entry.content.trim()) continue
        candidates.push({ book, entry, ordinal: ordinal++ })
      }
    }

    const triggered: LoreMatch[] = []
    for (const candidate of candidates) {
      if (this.entryMatches(candidate.entry, haystack)) {
        triggered.push({ candidate, depth: 0 })
      }
    }
    if (!triggered.length) return emptyLoreInjection()

    let kept = this.applyBudget(triggered, resolvedBudget)
    if (recursiveScanning && kept.length) {
      kept = this.expandRecursively({
        candidates,
        directMatches: triggered,
        initiallyKept: kept,
        budget: resolvedBudget,
      })
    }

    const before: string[] = []
    const after: string[] = []
    for (const match of kept) {
      const text = match.candidate.entry.content.trim()
      if (match.candidate.entry.position === 'after_char') after.push(text)
      else before.push(text)
    }

    const labels = kept.map((match) => displayLabel(match.candidate))
    const keptOrdinals = new Set(kept.map((m) => m.candidate.ordinal))
    const droppedByBudgetLabels = triggered
      .filter((m) => !keptOrdinals.has(m.candidate.ordinal))
      .map((m) => displayLabel(m.candidate))
    if (labels.length) options.onTriggered?.(labels)

    return {
      beforeChar: before.join('\n\n'),
      afterChar: after.join('\n\n'),
      matchedCount: kept.length,
      triggeredLabels: labels,
      droppedByBudgetLabels,
    }
  }

  estimateTokens(text: string): number {
    const trimmed = text.trim()
    if (!trimmed) return 0
    return Math.min(100000, Math.max(1, Math.ceil(trimmed.length / 4)))
  }

  private expandRecursively(options: {
    candidates: LoreCandidate[]
    directMatches: LoreMatch[]
    initiallyKept: LoreMatch[]
    budget: number
  }): LoreMatch[] {
    const discovered = new Map<number, LoreMatch>()
    for (const match of options.directMatches) {
      discovered.set(match.candidate.ordinal, match)
    }
    const scanned = new Set<number>()
    let kept = options.initiallyKept

    while (true) {
      const frontier = kept.filter(
        (match) => !scanned.has(match.candidate.ordinal),
      )
      if (!frontier.length) break

      let added = false
      for (const source of frontier) {
        scanned.add(source.candidate.ordinal)
        const sourceText = source.candidate.entry.content
        for (const candidate of options.candidates) {
          if (discovered.has(candidate.ordinal)) continue
          if (!this.entryMatches(candidate.entry, sourceText)) continue
          discovered.set(candidate.ordinal, {
            candidate,
            depth: source.depth + 1,
          })
          added = true
        }
      }
      if (!added) continue
      kept = this.applyBudget([...discovered.values()], options.budget)
    }

    return kept
  }

  private scanText(messages: ChatMessage[], depth: number): string {
    if (!messages.length) return ''
    const start = Math.max(0, messages.length - depth)
    const parts: string[] = []
    for (let i = start; i < messages.length; i++) {
      const text = messages[i]!.text.trim()
      if (!text) continue
      parts.push(text)
    }
    return parts.join('\n')
  }

  private entryMatches(entry: LorebookEntry, haystack: string): boolean {
    if (entry.constant) return true
    if (!haystack) return false
    if (!entry.keys.length) return false
    if (!this.anyKeyIn(entry.keys, haystack, entry.caseSensitive)) return false
    if (!entry.selective) return true
    if (!entry.secondaryKeys.length) return true
    return this.anyKeyIn(entry.secondaryKeys, haystack, entry.caseSensitive)
  }

  private anyKeyIn(
    keys: string[],
    haystack: string,
    caseSensitive: boolean,
  ): boolean {
    const hay = caseSensitive ? haystack : haystack.toLowerCase()
    for (const raw of keys) {
      const key = raw.trim()
      if (!key) continue
      const needle = caseSensitive ? key : key.toLowerCase()
      if (hay.includes(needle)) return true
    }
    return false
  }

  private applyBudget(matches: LoreMatch[], budget: number): LoreMatch[] {
    let used = 0
    const kept: LoreMatch[] = []
    const ranked = [...matches].sort((a, b) => {
      const byPriority = b.candidate.entry.priority - a.candidate.entry.priority
      if (byPriority) return byPriority
      const byDepth = a.depth - b.depth
      if (byDepth) return byDepth
      const byOrder =
        a.candidate.entry.insertionOrder - b.candidate.entry.insertionOrder
      if (byOrder) return byOrder
      return a.candidate.ordinal - b.candidate.ordinal
    })

    for (const match of ranked) {
      const cost = this.estimateTokens(match.candidate.entry.content)
      if (used + cost <= budget) {
        kept.push(match)
        used += cost
      }
    }

    kept.sort((a, b) => {
      const byOrder =
        a.candidate.entry.insertionOrder - b.candidate.entry.insertionOrder
      if (byOrder) return byOrder
      return a.candidate.ordinal - b.candidate.ordinal
    })
    return kept
  }
}

export const lorebookService = new LorebookService()

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}
