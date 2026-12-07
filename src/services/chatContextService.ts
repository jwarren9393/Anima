import {
  isDirector,
  isGroupBeat,
  isNarrator,
  isUser,
  type ChatMessage,
} from '../models/chat'
import {
  SCENE_BULLET_MAX,
  encodeMemoryLine,
  finalizeMemorySummary,
  ledgerBulletTarget,
  parseMemorySummary,
  pinnedFacts,
  encodeMemorySummary,
} from '../models/memorySummary'
import type { SamplingSettings } from './settingsService'

export const MEMORY_SUMMARIZE_SYSTEM_PROMPT = `You maintain the MEMORY INDEX for a private roleplay chat app (Anima).
This text is injected into live character prompts as a FACT INDEX only — not as
writing samples. Your output must NEVER influence how characters speak.

TASK: MERGE the new chat segment into the running memory. Do not rewrite the
whole index from scratch. Older durable facts must survive.

OUTPUT FORMAT (mandatory — two sections, then bullets):

## Scene
- Location: …
- Present: …
(optional Time: …)

## Ledger
- [pin] Promise: …     (copy every [pin] line verbatim)
- Thread: …
- Promise: …
- Secret (known by Mira): …
- Event (witnesses: Mira, Jay): …
- Relationship: …
- Item: …
- Goal: …
- Injury: …

Labels: Location, Present, Time, Relationship, Event, Secret, Item, Goal,
Thread, Injury, Promise, Change.

Witness tags for private facts (use character names, never "User"):
- Secret (known by Mira, Aedric): …
- Event (witnesses: Mira, King Aethlor): …
- Or (Mira only): … when literally one person knows
NEVER write scene-specific Event/Secret/Relationship bullets without a witness tag.
If only some cast were present, name ONLY those witnesses — never the whole group.
Public world facts (Location, Present, Time, Item, Faction, World, Rule, Lore,
Setting) need no witness tag.

Clinical, objective, telegraphic facts. Past tense for completed events.
NO metaphors, poetry, atmosphere, sensory prose, dialogue quotes, or RP voice.
NO narrative paragraphs. NO reenacting scenes. NO character speech patterns.
Example: "Event (witnesses: Jay, Edric): They entered the tower" — not
"*they slipped into the tower like shadows*".

SCENE RULES (replace each run):
- Scene is ONLY the current physical situation (where / who is there / time).
- Newest Location/Present/Time wins. Do not keep old rooms beside the current one.
- If the new segment does not mention a new location or who is present, keep the
  previous Scene Location/Present.

LEDGER RULES (merge — newest does NOT win):
- Ledger is the durable fact index. KEEP existing ledger bullets unless:
  (a) the new chat CONTRADICTS that fact — then replace it with the updated fact, or
  (b) that Thread/Goal/Promise is explicitly RESOLVED or closed in the new chat, or
  (c) it is an exact duplicate of another ledger bullet.
- NEVER drop a line that starts with "- [pin]". Copy those lines verbatim.
- NEVER drop a Thread: unless the new chat clearly resolves that thread.
- Do not delete old promises, secrets, injuries, relationships, inventory, or
  open plots just because the scene moved on.
- Do not sanitize, moralize, or omit uncomfortable facts.
- Merge wording of true duplicates. Prefer more bullets over losing plot.

LENGTH:
- Scene: at most 10 bullets.
- Ledger: keep durable facts. Do not shrink the ledger just to look tidy.
- Always finish the last bullet — never truncate mid-line.
- Output ONLY the two sections and bullets — no preamble, fences, or commentary.
`

export type ContextSettingsLike = {
  autoSummarize: boolean
  summarizeEveryMessages: number
  summarizeKeepRecent: number
  historyTokenBudget?: number
}

/** Port of `lib/services/chat_context_service.dart` (core history + summarize). */
export class ChatContextService {
  static readonly summarizeDefaultMaxTokens = 2048
  static readonly summarizeMinTokens = 1024
  static readonly summarizeMaxCap = 4096

  estimateTokens(text: string): number {
    const trimmed = text.trim()
    if (!trimmed) return 0
    return Math.ceil(trimmed.length / 4)
  }

  estimateMessageTokens(message: ChatMessage, isGroup = false): number {
    let text = message.text.trim()
    if (!text) return 0
    if (
      isGroup &&
      !isUser(message) &&
      message.speakerName?.trim()
    ) {
      text = `${message.speakerName}: ${text}`
    }
    return this.estimateTokens(text) + 4
  }

  selectHistory(options: {
    messages: ChatMessage[]
    endExclusive: number
    memoryCoveredCount: number
    historyTokenBudget: number
    isGroup?: boolean
    /**
     * Living Memory message-ID coverage (Phase 3 / B1). When set (including
     * null = nothing covered), prefer this over the legacy index cursor.
     * Pass `undefined` to keep legacy `memoryCoveredCount` behavior.
     */
    coveredThroughMessageId?: string | null
  }): ChatMessage[] {
    const end = clamp(options.endExclusive, 0, options.messages.length)
    let covered = clamp(options.memoryCoveredCount, 0, end)
    if (options.coveredThroughMessageId !== undefined) {
      const id = options.coveredThroughMessageId
      if (!id) {
        covered = 0
      } else {
        const idx = options.messages.findIndex((m) => m.id === id)
        // Covered range is inclusive of the covered message → skip 0..idx
        covered = idx >= 0 ? clamp(idx + 1, 0, end) : 0
      }
    }
    let candidates: ChatMessage[] = []
    for (let i = 0; i < end; i++) {
      const message = options.messages[i]!
      if (!message.text.trim()) continue
      if (i < covered) continue
      candidates.push(message)
    }
    if (!candidates.length) {
      for (let i = 0; i < end; i++) {
        const message = options.messages[i]!
        if (!message.text.trim()) continue
        candidates.push(message)
      }
    }

    const budget = clamp(options.historyTokenBudget, 64, 100000)
    const picked: ChatMessage[] = []
    let used = 0
    for (let i = candidates.length - 1; i >= 0; i--) {
      const message = candidates[i]!
      const cost = this.estimateMessageTokens(message, options.isGroup ?? false)
      if (picked.length && used + cost > budget) break
      picked.unshift(message)
      used += cost
      if (picked.length === 1 && cost > budget) break
    }
    return picked
  }

  shouldAutoSummarize(options: {
    messageCount: number
    memoryCoveredCount: number
    context: ContextSettingsLike
  }): boolean {
    if (!options.context.autoSummarize) return false
    const uncovered =
      options.messageCount -
      clamp(options.memoryCoveredCount, 0, options.messageCount)
    return uncovered >= options.context.summarizeEveryMessages
  }

  summarizeCutIndex(options: {
    messageCount: number
    memoryCoveredCount: number
    summarizeKeepRecent: number
    extraKeepRecent?: number
  }): number {
    const keep = clamp(
      options.summarizeKeepRecent + (options.extraKeepRecent ?? 0),
      1,
      80,
    )
    const cut = options.messageCount - keep
    if (cut <= options.memoryCoveredCount) return options.memoryCoveredCount
    return cut
  }

  static summarizeSampling(base: SamplingSettings): SamplingSettings {
    const user = base.maxTokens
    const effective =
      user == null || user < ChatContextService.summarizeMinTokens
        ? ChatContextService.summarizeDefaultMaxTokens
        : user
    return {
      ...base,
      maxTokens: clamp(
        effective,
        ChatContextService.summarizeMinTokens,
        ChatContextService.summarizeMaxCap,
      ),
      temperature: base.temperature <= 0.3 ? base.temperature : 0.25,
    }
  }

  buildSummarizeMessages(options: {
    chunk: ChatMessage[]
    existingSummary: string
    userName: string
    charName: string
    coveredMessageCount?: number
  }): Array<{ role: string; content: string }> {
    const covered = options.coveredMessageCount ?? 0
    const transcriptLines: string[] = []
    for (const message of options.chunk) {
      if (isGroupBeat(message) && message.beatLines?.length) {
        for (const line of message.beatLines) {
          const who = line.speakerName.trim() || options.charName
          const lineText = line.text.trim()
          if (!lineText) continue
          transcriptLines.push(`${who}: ${lineText}`)
        }
        transcriptLines.push('')
        continue
      }
      const text = message.text.trim()
      if (!text) continue
      if (isNarrator(message)) transcriptLines.push(`Narrator: ${text}`)
      else if (isDirector(message)) transcriptLines.push(`Director: ${text}`)
      else {
        const who = isUser(message)
          ? options.userName
          : message.speakerName?.trim() || options.charName
        transcriptLines.push(`${who}: ${text}`)
      }
      transcriptLines.push('')
    }

    const parsed = parseMemorySummary(options.existingSummary)
    const existingCanonical = encodeMemorySummary(parsed)
    const ledgerTarget = ledgerBulletTarget(covered)

    const system =
      `${MEMORY_SUMMARIZE_SYSTEM_PROMPT.trim()}\n\n` +
      `This chat has folded about ${covered} older messages. ` +
      `Ledger may use up to ${ledgerTarget} bullets. Scene stays at most ` +
      `${SCENE_BULLET_MAX}. Prefer keeping ledger facts ` +
      'over cutting them to hit a smaller number.'

    let user = ''
    if (options.existingSummary.trim()) {
      user +=
        'Existing memory (MERGE into this — do not rewrite from scratch):\n'
      user +=
        (existingCanonical || options.existingSummary.trim()) + '\n\n'
      const pins = pinnedFacts(parsed)
      if (pins.length) {
        user +=
          'PINNED FACTS (copy into ## Ledger verbatim; never drop or rewrite):\n'
        for (const pin of pins) {
          user += `${encodeMemoryLine(pin)}\n`
        }
        user += '\n'
      }
    } else {
      user += 'No existing memory yet. Create ## Scene and ## Ledger.\n\n'
    }
    user +=
      'New chat segment to fold in (extract new facts, then merge):\n' +
      transcriptLines.join('\n').trim() +
      '\n\nWrite the full updated memory now with ## Scene and ## Ledger. ' +
      'Replace Scene if the location/cast changed; MERGE the Ledger; keep every ' +
      '[pin] line and every unresolved Thread.'

    return [
      { role: 'system', content: system.trim() },
      { role: 'user', content: user.trim() },
    ]
  }

  static finalizeSummarizeOutput(options: {
    existingSummary: string
    generated: string
  }): string {
    return finalizeMemorySummary({
      existing: options.existingSummary,
      generated: options.generated,
    })
  }

  static formatMemoryForPrompt(memory: string): string {
    const body = memory.trim()
    if (!body) return ''
    return `
Memory index (canonical facts from older story — reference only):
${body}

Use only for continuity of facts, locations, relationships, and plot state.
Scene = current place/cast. Ledger = durable plot (do not forget older ledger facts).
Do NOT mimic this summary's tone, wording, or style in character replies.
Character voice comes from the character card and live chat only.
`.trim()
  }
}

export const chatContextService = new ChatContextService()

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}
