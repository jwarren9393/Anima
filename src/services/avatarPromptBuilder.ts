const MAX = 1150

const NON_VISUAL_TAGS = new Set([
  'nsfw',
  'sfw',
  'oc',
  'roleplay',
  'rp',
  'chatbot',
  'assistant',
  'english',
  'temporary',
])

const APPEARANCE_PATTERN =
  /\b(age|years?\s+old|hair|bald|beard|mustache|stubble|eyes?|eyebrows?|lashes|skin|complexion|freckles?|scar|scars|tattoo|tattoos|face|jaw|cheek|cheeks|nose|lips?|mouth|smile|grin|frown|tall|short|slim|lean|muscular|athletic|petite|curvy|stocky|build|wears?|wearing|dressed|clothes|clothing|outfit|armor|armour|robe|cloak|cape|gown|dress|suit|jacket|coat|shirt|hood|veil|hat|helmet|mask|gloves|boots|jewelry|jewellery|earrings?|necklace|blonde|brunette|redhead|auburn|ginger|pale|fair|tan|dark-skinned|olive|human|elf|elven|dwarf|orc|demon|angel|vampire|werewolf|horns?|wings?|tail|furry|scales|pointed\s+ears|handsome|beautiful|pretty|stern|gentle|fierce|soft|cold)\b/i

const MOOD_PATTERN =
  /\b(stern|gentle|warm|cold|fierce|soft|shy|confident|serious|playful|mischievous|stoic|brooding|cheerful|smiling|grinning|frowning|expression)\b/i

const NON_VISUAL_PATTERN =
  /\b(relationship|backstory|history|childhood|family|parents?|brother|sister|friend|enemy|allied|alliance|personality|speaking\s+style|goals?|motivation|secret|plot|quest|mission|negotiat|manipulat|despise|hate|love)\b/i

function normalize(text: string): string {
  return text
    .replace(/\{\{user\}\}|\{\{char\}\}/gi, '')
    .replace(/\*+/g, '')
    .replace(/"+/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function clip(text: string, max: number): string {
  if (max <= 0) return ''
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= max) return cleaned
  return `${cleaned.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

function splitSegments(text: string): string[] {
  return text
    .split(/[\n\r]+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function looksVisual(segment: string): boolean {
  if (segment.length < 8) return false
  if (NON_VISUAL_PATTERN.test(segment) && !APPEARANCE_PATTERN.test(segment)) {
    return false
  }
  return APPEARANCE_PATTERN.test(segment)
}

function looksMood(segment: string): boolean {
  return MOOD_PATTERN.test(segment)
}

function firstParagraph(text: string): string {
  return clip(text.split(/\n\s*\n/)[0]?.trim() ?? text, 420)
}

function clipVisualMood(personality: string, maxChars: number): string {
  const normalized = normalize(personality)
  if (!normalized || maxChars <= 0) return ''
  for (const segment of splitSegments(normalized)) {
    if (!looksVisual(segment) && !looksMood(segment)) continue
    const clipped = clip(segment, maxChars)
    if (clipped) return clipped
  }
  return ''
}

function extractVisualDescription(
  description: string,
  personality: string,
  maxChars: number,
): string {
  const normalized = normalize(description)
  if (!normalized) return clipVisualMood(personality, maxChars)

  const visualSegments: string[] = []
  for (const segment of splitSegments(normalized)) {
    if (looksVisual(segment)) visualSegments.push(segment)
  }

  let visual = visualSegments.join(' ')
  if (!visual) visual = firstParagraph(normalized)
  visual = clip(visual, maxChars)

  const mood = clipVisualMood(personality, 72)
  if (!mood || visual.includes(mood)) return visual

  const combined = `${visual}. Expression / mood: ${mood}`
  return combined.length <= maxChars ? combined : visual
}

function formatVisualTags(tags: string[]): string {
  const picked = tags
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 24 && !NON_VISUAL_TAGS.has(t.toLowerCase()))
    .slice(0, 4)
  if (!picked.length) return ''
  return `Style tags: ${picked.join(', ')}`
}

export function buildCharacterAvatarPrompt(options: {
  name: string
  description?: string
  personality?: string
  tags?: string[]
}): string {
  const label = options.name.trim() || 'a character'
  const framing =
    `Portrait avatar of ${label} for a private roleplay chat app.\n` +
    'Single character, head-and-shoulders or upper body, clear face, ' +
    'centered composition, high detail, no text, no watermark, no UI chrome.'
  const tagLine = formatVisualTags(options.tags ?? [])
  const overhead = framing.length + (tagLine ? tagLine.length + 1 : 0) + 1
  const budget = Math.min(720, Math.max(180, MAX - overhead))
  const visual = extractVisualDescription(
    options.description ?? '',
    options.personality ?? '',
    budget,
  )
  const parts = [framing]
  if (visual) parts.push(visual)
  if (tagLine) parts.push(tagLine)
  return parts.join('\n')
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
  const visual = look
    ? clip(normalize(look), budget)
    : extractVisualDescription(
        options.description ?? '',
        options.personality ?? '',
        budget,
      )
  return visual ? `${framing}\n${visual}` : framing
}
