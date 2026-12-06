/**
 * Light punctuation helpers for user-typed chat text.
 * Port of Flutter `lib/utils/text_punctuation.dart` (+ small safe extras).
 */

/** Converts `--` to an em dash (—). Each pair becomes one em dash. */
export function normalizeEmDashes(text: string): string {
  if (!text.includes('--')) return text
  return text.replaceAll('--', '\u2014')
}

/**
 * Converts bare `...` runs to an ellipsis (…).
 * Leaves longer dotted runs alone (e.g. code / separators).
 */
export function normalizeEllipses(text: string): string {
  if (!text.includes('...')) return text
  return text.replace(/(?<!\.)\.\.\.(?!\.)/g, '\u2026')
}

/** On-send typography for composers (em dash + ellipsis). */
export function applySmartComposerPunctuation(text: string): string {
  return normalizeEllipses(normalizeEmDashes(text))
}
