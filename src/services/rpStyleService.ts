/**
 * RP style consolidation (§19.2) — single post-history style block +
 * chat-overridable balance / anti-OOC, with RULE/LAW dedupe helpers.
 *
 * Authority order (Phase 3, unchanged):
 * Live Messages & Active Narrator Scene Law > Living Memory > Static Lorebook
 *
 * Style instructions stay concise and live in post-history only.
 */

import {
  FIRST_PERSON_PERSPECTIVE_RULE,
  MODERN_CHAT_TONE_RULE,
} from './chatStyleRules'

export type RpStyleBalance = 'dialogue_heavy' | 'balanced' | 'descriptive'

export type RpStyleSettings = {
  balance: RpStyleBalance
  strictAntiOoc: boolean
}

export const DEFAULT_RP_STYLE: RpStyleSettings = {
  balance: 'balanced',
  strictAntiOoc: true,
}

export const RP_STYLE_SETTING_KEYS = {
  balance: 'rp_style_balance',
  strictAntiOoc: 'rp_style_strict_anti_ooc',
} as const

export const RP_STYLE_BALANCE_META: ReadonlyArray<{
  id: RpStyleBalance
  name: string
  description: string
}> = [
  {
    id: 'dialogue_heavy',
    name: 'Dialogue-heavy',
    description: 'Favor spoken lines; keep *actions* short.',
  },
  {
    id: 'balanced',
    name: 'Balanced',
    description: 'Mix dialogue and narration evenly.',
  },
  {
    id: 'descriptive',
    name: 'Descriptive',
    description: 'Richer sensory narration; dialogue still present.',
  },
]

export function parseRpStyleBalance(raw: unknown): RpStyleBalance {
  const s = String(raw ?? '').trim()
  if (s === 'dialogue_heavy' || s === 'descriptive' || s === 'balanced') {
    return s
  }
  return DEFAULT_RP_STYLE.balance
}

export function parseOptionalRpStyleBalance(
  raw: unknown,
): RpStyleBalance | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (s === 'dialogue_heavy' || s === 'descriptive' || s === 'balanced') {
    return s
  }
  return null
}

/** Resolve chat override over global defaults. */
export function resolveRpStyle(options: {
  global: RpStyleSettings
  chatBalance?: RpStyleBalance | null
  chatStrictAntiOoc?: boolean | null
}): RpStyleSettings {
  return {
    balance: options.chatBalance ?? options.global.balance,
    strictAntiOoc:
      options.chatStrictAntiOoc == null
        ? options.global.strictAntiOoc
        : options.chatStrictAntiOoc,
  }
}

function balanceRule(balance: RpStyleBalance): string {
  switch (balance) {
    case 'dialogue_heavy':
      return (
        'Reply balance (this chat): lean dialogue-heavy. Prefer spoken "lines" ' +
        'and keep *actions* brief unless the beat needs a physical beat.'
      )
    case 'descriptive':
      return (
        'Reply balance (this chat): lean descriptive. Use specific sensory ' +
        'narration in *actions*, while still including natural spoken dialogue.'
      )
    default:
      return (
        'Reply balance (this chat): balanced mix of spoken dialogue and ' +
        '*action* narration — neither telegraph spam nor novel walls.'
      )
  }
}

const ANTI_OOC_RULE = `Anti-OOC (absolute when enabled):
Stay inside the fiction. Do not break character to lecture, apologize as an AI, add meta disclaimers, or write OOC commentary. If the player steers the scene, respond in-character.`

/**
 * Single concise post-history style block (perspective + tone + balance + OOC).
 * Replaces the former dual ChatStyleRules dump when used by PromptBuilder.
 */
export function buildRpStylePostHistoryBlock(options: {
  style: RpStyleSettings
  speakerName: string
  charName: string
  userName: string
}): string {
  const speaker = options.speakerName.trim() || 'the speaker'
  const char = options.charName.trim() || 'Character'
  const user = options.userName.trim() || 'User'

  const perspective = FIRST_PERSON_PERSPECTIVE_RULE.replaceAll(
    '{{speaker}}',
    speaker,
  ).trim()
  const tone = MODERN_CHAT_TONE_RULE.replaceAll('{{char}}', char)
    .replaceAll('{{user}}', user)
    .trim()

  const parts = [perspective, tone, balanceRule(options.style.balance)]
  if (options.style.strictAntiOoc) {
    parts.push(ANTI_OOC_RULE)
  }
  return parts.join('\n\n')
}

/**
 * Headers that mark competing RULE/LAW style blocks. Scene Law / Living Memory
 * precedence / vocabulary / mood headers are NOT stripped — only generic
 * style duplicates (perspective, modern tone, anti-OOC, reply balance).
 */
const DEDUPE_STYLE_HEADER =
  /^(Modern chat tone|Perspective \(absolute|Anti-OOC|Reply balance \(this chat\)|No OOC\.|Do not add OOC)/i

/**
 * Split a multi-block prompt string into chunks on blank lines, then drop
 * earlier chunks whose first line matches a later style-header fingerprint
 * (canonical RP style block is appended last in PromptBuilder — keep it).
 * Preserves Narrator SCENE LAW, Living Memory, lore, and mood blocks.
 */
export function dedupeCompetingStyleBlocks(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const chunks = trimmed
    .split(/\n\n+/)
    .map((c) => c.trim())
    .filter(Boolean)

  // First pass (newest → oldest): remember which style headers we keep.
  const keepStyleKey = new Set<string>()
  const dropIndexes = new Set<number>()
  for (let i = chunks.length - 1; i >= 0; i--) {
    const first = chunks[i]!.split('\n')[0]?.trim() ?? ''
    if (!DEDUPE_STYLE_HEADER.test(first)) continue
    const key = first.toLowerCase().replace(/\s+/g, ' ').slice(0, 64)
    if (keepStyleKey.has(key)) {
      dropIndexes.add(i)
      continue
    }
    keepStyleKey.add(key)
  }

  return chunks.filter((_, i) => !dropIndexes.has(i)).join('\n\n')
}

/**
 * Merge post-history parts (global, card, authors note, style) with style
 * dedupe — first occurrence of a style RULE/LAW wins; later copies drop.
 */
export function mergePostHistoryParts(parts: string[]): string {
  const joined = parts.map((p) => p.trim()).filter(Boolean).join('\n\n')
  return dedupeCompetingStyleBlocks(joined)
}

/** Plain-English prompt stack for settings UI (§19.2). */
export function promptStackSummaryPlainEnglish(): string {
  return [
    '1. System — character card, persona, knowledge boundary, and static World Info (lore).',
    '2. Living Memory — Now checkpoint, then Canon & Episodes this speaker may know (Living Memory wins over conflicting lore).',
    '3. Catch-up — short join notice for mid-chat joiners (when enabled).',
    '4. Live chat history — recent unfolded messages (filtered by presence / knowledge).',
    '5. Post-history — global + card notes, Author’s Note / scene moods, and one RP style block (dialogue balance + anti-OOC).',
    '6. Late law — Active Narrator Scene Law, then Director, then character/player guides.',
    '',
    'Authority: Live messages & Active Scene Law beat Living Memory; Living Memory beats static lore.',
  ].join('\n')
}

export function rpStyleBalanceLabel(balance: RpStyleBalance): string {
  return (
    RP_STYLE_BALANCE_META.find((m) => m.id === balance)?.name ?? balance
  )
}
