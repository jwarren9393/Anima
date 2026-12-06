/**
 * Split Creation Center assistant text into prose + copyable card blocks.
 * Prefers fenced blocks from the collaborator prompt; falls back to labeled
 * Narrator/Director headings and multi-option dumps.
 */

export type WorkshopCardKind = 'narrator' | 'director' | 'option'

export type WorkshopMessageSegment =
  | { kind: 'prose'; text: string }
  | {
      kind: 'card'
      cardKind: WorkshopCardKind
      title: string
      body: string
    }

const FENCE_RE =
  /===\s*(NARRATOR|DIRECTOR)\s+CARD\s*===\s*\r?\n([\s\S]*?)\r?\n===\s*END\s+CARD\s*===/gi

const LABELED_CARD_RE =
  /(?:^|\n)(?:#{1,3}\s*)?(?:\*{1,2})?(Narrator|Director)\s+card\s*[—\-:]\s*([^\n*]*)\*?\*?\s*\r?\n([\s\S]*?)(?=(?:\n(?:#{1,3}\s*)?(?:\*{1,2})?(?:Narrator|Director)\s+card\s*[—\-:])|\n===\s*(?:NARRATOR|DIRECTOR)\s+CARD|\n#{1,3}\s*Option\s+\d+|\n\*{0,2}Option\s+\d+|$)/gi

const OPTION_HEAD_RE =
  /(?:^|\n)(?:#{1,3}\s*)?(?:\*{0,2})?Option\s+(\d+)\s*[:.)\-—]\s*([^\n*]*)/gi

function cleanBody(raw: string): string {
  return raw
    .replace(/^\s*>\s?/gm, '')
    .replace(/\*{1,2}/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
}

function cleanTitle(raw: string): string {
  return raw.replace(/\*{1,2}/g, '').trim()
}

function pushProse(out: WorkshopMessageSegment[], text: string) {
  const t = text.replace(/\r\n/g, '\n').trim()
  if (t) out.push({ kind: 'prose', text: t })
}

function parseFenced(text: string): WorkshopMessageSegment[] | null {
  FENCE_RE.lastIndex = 0
  const matches = [...text.matchAll(FENCE_RE)]
  if (matches.length === 0) return null

  const out: WorkshopMessageSegment[] = []
  let cursor = 0
  for (const m of matches) {
    const start = m.index ?? 0
    pushProse(out, text.slice(cursor, start))
    const cardKind = m[1]!.toUpperCase() === 'DIRECTOR' ? 'director' : 'narrator'
    const inner = m[2]!.replace(/\r\n/g, '\n').trim()
    const nl = inner.indexOf('\n')
    let title = ''
    let body = inner
    if (nl >= 0) {
      const first = inner.slice(0, nl).trim()
      const rest = inner.slice(nl + 1).trim()
      // First line is a short title when the rest looks like the card prose.
      if (first.length > 0 && first.length <= 80 && rest.length > 0) {
        title = cleanTitle(first)
        body = cleanBody(rest)
      } else {
        body = cleanBody(inner)
      }
    } else {
      body = cleanBody(inner)
    }
    if (body) {
      out.push({ kind: 'card', cardKind, title, body })
    }
    cursor = start + m[0].length
  }
  pushProse(out, text.slice(cursor))
  return out
}

function parseLabeledCards(text: string): WorkshopMessageSegment[] | null {
  LABELED_CARD_RE.lastIndex = 0
  const matches = [...text.matchAll(LABELED_CARD_RE)]
  if (matches.length === 0) return null

  const out: WorkshopMessageSegment[] = []
  let cursor = 0
  for (const m of matches) {
    const start = m.index ?? 0
    // match may start with \n
    const absStart = text[start] === '\n' ? start + 1 : start
    pushProse(out, text.slice(cursor, absStart))
    const cardKind = m[1]!.toLowerCase() === 'director' ? 'director' : 'narrator'
    const title = cleanTitle(m[2] ?? '')
    const body = cleanBody(m[3] ?? '')
    if (body) {
      out.push({ kind: 'card', cardKind, title, body })
    }
    cursor = start + m[0].length
  }
  pushProse(out, text.slice(cursor))
  return out.some((s) => s.kind === 'card') ? out : null
}

function parseOptionBlocks(text: string): WorkshopMessageSegment[] | null {
  OPTION_HEAD_RE.lastIndex = 0
  const heads = [...text.matchAll(OPTION_HEAD_RE)]
  if (heads.length < 2) return null

  const out: WorkshopMessageSegment[] = []
  const firstStart = heads[0]!.index ?? 0
  const proseStart = text[firstStart] === '\n' ? firstStart + 1 : firstStart
  pushProse(out, text.slice(0, proseStart))

  for (let i = 0; i < heads.length; i++) {
    const m = heads[i]!
    const start = m.index ?? 0
    const contentStart = start + m[0].length
    const end =
      i + 1 < heads.length ? (heads[i + 1]!.index ?? text.length) : text.length
    const title = cleanTitle(
      `Option ${m[1]}: ${m[2] ?? ''}`.replace(/:\s*$/, ''),
    )
    const body = cleanBody(text.slice(contentStart, end))
    if (body) {
      out.push({ kind: 'card', cardKind: 'option', title, body })
    }
  }
  return out.some((s) => s.kind === 'card') ? out : null
}

/** Parse assistant text into prose + copyable cards (or a single prose segment). */
export function parseWorkshopMessageSegments(
  text: string,
): WorkshopMessageSegment[] {
  const raw = text.replace(/\r\n/g, '\n')
  if (!raw.trim()) return [{ kind: 'prose', text: '' }]

  return (
    parseFenced(raw) ??
    parseLabeledCards(raw) ??
    parseOptionBlocks(raw) ?? [{ kind: 'prose', text: raw }]
  )
}

export function workshopCardCopyText(seg: Extract<
  WorkshopMessageSegment,
  { kind: 'card' }
>): string {
  if (seg.cardKind === 'option') {
    return seg.body
  }
  const label = seg.cardKind === 'director' ? 'Director card' : 'Narrator card'
  if (seg.title) return `${label} — ${seg.title}\n\n${seg.body}`
  return seg.body
}

export function workshopCardBadge(
  cardKind: WorkshopCardKind,
): string {
  if (cardKind === 'director') return 'Director card'
  if (cardKind === 'option') return 'Copyable block'
  return 'Narrator card'
}
