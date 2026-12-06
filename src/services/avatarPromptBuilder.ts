const MAX = 1150

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

export function buildCharacterAvatarPrompt(options: {
  name: string
  description?: string
  personality?: string
}): string {
  const label = options.name.trim() || 'a character'
  const framing =
    `Portrait avatar of ${label} for a private roleplay chat app.\n` +
    'Single character, head-and-shoulders or upper body, clear face, ' +
    'centered composition, high detail, no text, no watermark, no UI chrome.'
  const budget = Math.min(720, Math.max(180, MAX - framing.length - 1))
  const visual = clip(
    normalize(options.description || options.personality || ''),
    budget,
  )
  return visual ? `${framing}\n${visual}` : framing
}

export function buildPersonaAvatarPrompt(options: {
  name: string
  description?: string
  appearance?: string
  personality?: string
}): string {
  const label = options.name.trim() || 'a person'
  const framing =
    `Portrait avatar of ${label} as the player / user persona for a ` +
    'private roleplay chat app.\n' +
    'Single person, head-and-shoulders or upper body, clear face, ' +
    'centered composition, high detail, no text, no watermark, no UI chrome.'
  const budget = Math.min(720, Math.max(180, MAX - framing.length - 1))
  const look = options.appearance?.trim()
  const visual = clip(
    normalize(look || options.description || options.personality || ''),
    budget,
  )
  return visual ? `${framing}\n${visual}` : framing
}
