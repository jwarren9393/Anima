/** Port of `lib/widgets/rp_rich_text.dart` parseRpSegments (logic only). */

export type RpSegmentKind = 'plain' | 'action' | 'dialogue'

export type RpSegment = {
  kind: RpSegmentKind
  text: string
}

/** Splits SillyTavern-style RP text into action / dialogue / plain runs. */
export function parseRpSegments(input: string): RpSegment[] {
  if (!input) return []

  const segments: RpSegment[] = []
  let buffer = ''
  let i = 0

  const flushPlain = () => {
    if (!buffer) return
    segments.push({ kind: 'plain', text: buffer })
    buffer = ''
  }

  while (i < input.length) {
    const ch = input[i]!

    if (ch === '*') {
      const end = input.indexOf('*', i + 1)
      if (end !== -1) {
        flushPlain()
        segments.push({ kind: 'action', text: input.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }

    if (ch === '"' || ch === '\u201C') {
      const closer = ch === '\u201C' ? '\u201D' : '"'
      const end = input.indexOf(closer, i + 1)
      if (end !== -1) {
        flushPlain()
        segments.push({ kind: 'dialogue', text: input.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }

    buffer += ch
    i++
  }

  flushPlain()
  return segments
}
