import { parseRpSegments } from './rpSegments'

/** Port of `lib/utils/rp_observable_text.dart`. */

export function observableRpTextForOthers(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return trimmed

  const segments = parseRpSegments(trimmed)
  if (!segments.length) return trimmed

  let buffer = ''
  for (const segment of segments) {
    switch (segment.kind) {
      case 'action': {
        const action = segment.text.trim()
        if (!action || isLikelyPrivateThought(action)) continue
        if (buffer && !buffer.endsWith('\n')) buffer += ' '
        buffer += `*${action}*`
        break
      }
      case 'dialogue': {
        const line = segment.text.trim()
        if (!line) continue
        if (buffer && !buffer.endsWith('\n')) buffer += ' '
        buffer += `"${line}"`
        break
      }
      case 'plain': {
        const line = segment.text.trim()
        if (!line) continue
        if (buffer && !buffer.endsWith('\n')) buffer += ' '
        buffer += line
        break
      }
    }
  }

  const result = buffer.trim()
  if (result) return result
  return '[No audible words or visible actions witnessed.]'
}

export function isLikelyPrivateThought(actionText: string): boolean {
  const lower = actionText.trim().toLowerCase()
  if (!lower) return true
  if (referencesOtherPerson(lower)) return false
  return matchesInternalMonologue(lower)
}

function referencesOtherPerson(lower: string): boolean {
  const pronouns = [
    /\byou\b/,
    /\byour\b/,
    /\byours\b/,
    /\bhe\b/,
    /\bhim\b/,
    /\bhis\b/,
    /\bshe\b/,
    /\bher\b/,
    /\bthey\b/,
    /\bthem\b/,
    /\btheir\b/,
  ]
  return pronouns.some((p) => p.test(lower))
}

function matchesInternalMonologue(lower: string): boolean {
  const patterns = [
    /can'?t believe/,
    /cannot believe/,
    /\boh god\b/,
    /\boh fuck\b/,
    /\boh shit\b/,
    /\bgod[,.]/,
    /\bwhat did i\b/,
    /\bwhy did i\b/,
    /\bhow could i\b/,
    /\bi hope\b/,
    /\bhope (?:he|she|they) don/,
    /\bmy (?:hands|heart|stomach|mind|chest|throat|legs)\b/,
    /\b(?:shake|shaking|shook|race|racing|races|pound|pounding|sink|sinking|spin|spinning)\b/,
    /\bto myself\b/,
    /\bin my (?:head|mind)\b/,
    /\bmentally\b/,
    /\binternally\b/,
    /\bif only\b/,
    /\bwish i hadn/,
    /\bso (?:ashamed|guilty|stupid|fucked)\b/,
    /\bplease don'?t let\b/,
    /\bdon'?t let (?:him|her|them) know\b/,
    /\bthey can'?t know\b/,
    /\bno one can know\b/,
    /\bsecret\b/,
  ]
  return patterns.some((p) => p.test(lower))
}
