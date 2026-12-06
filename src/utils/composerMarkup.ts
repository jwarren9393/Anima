import { parseRpSegments } from './rpSegments'

/** Port of `lib/utils/composer_markup.dart` — wraps plain runs in `"dialogue"`. */
export function autoWrapDialogue(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return input

  const segments = parseRpSegments(trimmed)
  if (segments.length === 0) return trimmed

  const hasPlainSpeech = segments.some(
    (segment) => segment.kind === 'plain' && segment.text.trim().length > 0,
  )
  if (!hasPlainSpeech) return trimmed

  let buffer = ''
  for (const segment of segments) {
    switch (segment.kind) {
      case 'action':
        buffer = appendSpaced(buffer, `*${segment.text.trim()}*`)
        break
      case 'dialogue':
        buffer = appendSpaced(buffer, `"${segment.text}"`)
        break
      case 'plain':
        buffer = appendPlain(buffer, segment.text)
        break
    }
  }
  return buffer.trim()
}

function appendSpaced(buffer: string, chunk: string): string {
  if (!chunk.trim()) return buffer
  if (buffer && !buffer.endsWith('\n')) buffer += ' '
  return buffer + chunk
}

function appendPlain(buffer: string, plain: string): string {
  const lines = plain.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (!line) {
      if (i < lines.length - 1 && buffer) buffer += '\n'
      continue
    }
    const wrapped = isAlreadyQuoted(line) ? line : `"${line}"`
    if (buffer && !buffer.endsWith('\n')) buffer += ' '
    buffer += wrapped
    if (i < lines.length - 1) buffer += '\n'
  }
  return buffer
}

function isAlreadyQuoted(text: string): boolean {
  if (text.length < 2) return false
  const first = text[0]
  const last = text[text.length - 1]
  return (
    (first === '"' && last === '"') ||
    (first === '\u201C' && last === '\u201D')
  )
}
