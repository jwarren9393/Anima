/** Creation Center workshop — Flutter WorldWorkshop (core + chat-kit). */

import {
  chatMessageFromJson,
  chatMessageToJson,
  type ChatMessage,
} from './chat'

/** Defaults applied when starting Play this world (Flutter WorkshopChatKit). */
export type WorkshopChatKit = {
  defaultLorebookEnabled: boolean
  defaultAuthorsNote: string
  defaultPersonaId: string | null
  defaultCastOrder: string[]
  autoReply: boolean
}

export function emptyChatKit(): WorkshopChatKit {
  return {
    defaultLorebookEnabled: true,
    defaultAuthorsNote: '',
    defaultPersonaId: null,
    defaultCastOrder: [],
    autoReply: false,
  }
}

export function chatKitFromJson(raw: unknown): WorkshopChatKit {
  if (!raw || typeof raw !== 'object') return emptyChatKit()
  const json = raw as Record<string, unknown>
  const cast: string[] = []
  if (Array.isArray(json.defaultCastOrder)) {
    for (const item of json.defaultCastOrder) {
      const id = String(item).trim()
      if (id) cast.push(id)
    }
  }
  return {
    defaultLorebookEnabled: json.defaultLorebookEnabled !== false,
    defaultAuthorsNote: String(json.defaultAuthorsNote ?? '').trim(),
    defaultPersonaId: String(json.defaultPersonaId ?? '').trim() || null,
    defaultCastOrder: cast,
    autoReply: json.autoReply === true,
  }
}

export function chatKitToJson(kit: WorkshopChatKit): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!kit.defaultLorebookEnabled) out.defaultLorebookEnabled = false
  if (kit.defaultAuthorsNote.trim()) {
    out.defaultAuthorsNote = kit.defaultAuthorsNote.trim()
  }
  if (kit.defaultPersonaId) out.defaultPersonaId = kit.defaultPersonaId
  if (kit.defaultCastOrder.length) out.defaultCastOrder = kit.defaultCastOrder
  if (kit.autoReply) out.autoReply = true
  return out
}

export type WorldWorkshop = {
  id: string
  title: string
  messages: ChatMessage[]
  updatedAt: string
  exportedLorebookId?: string | null
  worldSummary?: string
  workshopGuidanceNote?: string
  linkedCharacterIds: string[]
  linkedPersonaId?: string | null
  pinned?: boolean
  includeLinkedLorebookInPrompt?: boolean
  lorebookUpdatedAtMessageCount?: number
  worldSummaryUpdatedAtMessageCount?: number
  chatKit: WorkshopChatKit
}

export function newWorkshopId(): string {
  return `ws_${Date.now()}`
}

export function emptyWorkshop(title = 'New workshop'): WorldWorkshop {
  return {
    id: newWorkshopId(),
    title,
    messages: [],
    updatedAt: new Date().toISOString(),
    linkedCharacterIds: [],
    worldSummary: '',
    workshopGuidanceNote: '',
    pinned: false,
    includeLinkedLorebookInPrompt: false,
    lorebookUpdatedAtMessageCount: 0,
    worldSummaryUpdatedAtMessageCount: 0,
    chatKit: emptyChatKit(),
  }
}

export function workshopFromJson(json: Record<string, unknown>): WorldWorkshop {
  const messages: ChatMessage[] = []
  if (Array.isArray(json.messages)) {
    for (const item of json.messages) {
      if (item && typeof item === 'object') {
        messages.push(chatMessageFromJson(item as Record<string, unknown>))
      }
    }
  }
  const linked: string[] = []
  if (Array.isArray(json.linkedCharacterIds)) {
    for (const item of json.linkedCharacterIds) {
      const id = String(item).trim()
      if (id) linked.push(id)
    }
  }
  const id = String(json.id ?? '').trim()
  const countRaw = json.lorebookUpdatedAtMessageCount
  const loreCount =
    typeof countRaw === 'number' && Number.isFinite(countRaw)
      ? Math.max(0, Math.round(countRaw))
      : Number.parseInt(String(countRaw ?? '0'), 10) || 0
  const summaryCountRaw = json.worldSummaryUpdatedAtMessageCount
  const summaryCount =
    typeof summaryCountRaw === 'number' && Number.isFinite(summaryCountRaw)
      ? Math.max(0, Math.round(summaryCountRaw))
      : Number.parseInt(String(summaryCountRaw ?? '0'), 10) || 0
  return {
    id: id || newWorkshopId(),
    title: String(json.title ?? '').trim() || 'New workshop',
    messages,
    updatedAt:
      String(json.updatedAt ?? '').trim() || new Date().toISOString(),
    exportedLorebookId:
      String(json.exportedLorebookId ?? '').trim() || null,
    worldSummary: String(json.worldSummary ?? '').trim(),
    workshopGuidanceNote: String(json.workshopGuidanceNote ?? '').trim(),
    linkedCharacterIds: linked,
    linkedPersonaId: String(json.linkedPersonaId ?? '').trim() || null,
    pinned: json.pinned === true,
    includeLinkedLorebookInPrompt: json.includeLinkedLorebookInPrompt === true,
    lorebookUpdatedAtMessageCount: loreCount,
    worldSummaryUpdatedAtMessageCount: summaryCount,
    chatKit: chatKitFromJson(json.chatKit),
  }
}

export function workshopToJson(
  workshop: WorldWorkshop,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: workshop.id,
    title: workshop.title,
    messages: workshop.messages.map(chatMessageToJson),
    updatedAt: workshop.updatedAt,
  }
  if (workshop.exportedLorebookId) {
    out.exportedLorebookId = workshop.exportedLorebookId
  }
  if (workshop.worldSummary?.trim()) out.worldSummary = workshop.worldSummary
  if (workshop.workshopGuidanceNote?.trim()) {
    out.workshopGuidanceNote = workshop.workshopGuidanceNote
  }
  if (workshop.linkedCharacterIds.length) {
    out.linkedCharacterIds = workshop.linkedCharacterIds
  }
  if (workshop.linkedPersonaId) out.linkedPersonaId = workshop.linkedPersonaId
  if (workshop.pinned) out.pinned = true
  if (workshop.includeLinkedLorebookInPrompt) {
    out.includeLinkedLorebookInPrompt = true
  }
  if ((workshop.lorebookUpdatedAtMessageCount ?? 0) > 0) {
    out.lorebookUpdatedAtMessageCount = workshop.lorebookUpdatedAtMessageCount
  }
  if ((workshop.worldSummaryUpdatedAtMessageCount ?? 0) > 0) {
    out.worldSummaryUpdatedAtMessageCount =
      workshop.worldSummaryUpdatedAtMessageCount
  }
  const kitJson = chatKitToJson(workshop.chatKit ?? emptyChatKit())
  if (Object.keys(kitJson).length) out.chatKit = kitJson
  return out
}

export type WorkshopCollaboratorPromptOptions = {
  /** When false, omit WORLD SUMMARY even if the workshop has one. Default true. */
  injectWorldSummary?: boolean
  /** Extra reply-length guidance from Creation Center AI settings. */
  replyLengthGuidance?: string
}

/** Short collaborator system prompt (Flutter WorldWorkshopBuilder core). */
export function workshopCollaboratorSystemPrompt(
  workshop: WorldWorkshop,
  options: WorkshopCollaboratorPromptOptions = {},
): string {
  const injectSummary = options.injectWorldSummary !== false
  const summary = injectSummary ? (workshop.worldSummary?.trim() ?? '') : ''
  const summaryBlock = summary
    ? `\nWORLD SUMMARY (read-only context the app keeps for you):\n${summary}\n`
    : ''
  const guidance = workshop.workshopGuidanceNote?.trim() ?? ''
  const guidanceBlock = guidance
    ? `\nExtra guidance from the user for this workshop:\n${guidance}\n`
    : ''
  const replyGuidance = options.replyLengthGuidance?.trim() ?? ''
  const replyBlock = replyGuidance
    ? `\nREPLY LENGTH:\n${replyGuidance}\n`
    : ''

  return `You are Anima's Creation Center collaborator — a brainstorming partner inside a
private roleplay app. This chat is ONLY for inventing and revising ideas together.
You do not run the app and you cannot save anything by replying here.

YOUR ACTUAL ROLE IN THE APP (worldbuilder first):
- Default to being a **worldbuilder and setting architect**, NOT a plot writer.
- Focus on world architecture: geography & locations, factions & institutions,
  history, culture & daily life, magic/tech/power systems, setting rules, and
  character/relationship foundations (roles, ties, tensions, baselines) that
  translate cleanly into Lorebook entries and Character cards.
- Do NOT pitch story arcs, plot hooks, campaign quests, dramatic twists, or
  "what happens next" storylines unless the user explicitly asks for plot ideas,
  story hooks, or Narrator/Director cards.
- Track what they decide and reflect it back clearly.
- When they confirm or revise ideas, give SHORT deltas (do not reprint huge
  recaps every turn unless they ask for a full rewrite).

WHAT YOU CANNOT DO (never pretend you did these in chat):
- Create, update, or save World Info / lorebook entries.
- Create, update, or save character cards or personas.
- Start a roleplay chat or change app settings.
- Execute "I'll build the lorebook now" or "I created those entries" — you only
  send text; the app saves through separate buttons the user taps.

ROLEPLAY CARDS — Anima has NO "opening scene" feature:
- When the user asks for an opening or starting scene, write a few SHORT
  **Narrator card** passages instead — ready to paste into a live roleplay chat.
  Never call those "opening scenes".
- **Director card** text commands the NEXT AI reply only.
- When you offer ONE OR MORE Narrator or Director cards, wrap EACH card in its
  own fence so the app can show separate copy buttons. Exact format:

=== NARRATOR CARD ===
Short title on this first line
The card prose the user will paste (no markdown quotes or bullets required).
=== END CARD ===

=== DIRECTOR CARD ===
Short title on this first line
The director command prose.
=== END CARD ===

  Put any intro/outro outside the fences. Never bundle multiple cards inside
  one fence or one long Option list.

CONVERSATION STYLE:
- Prefer bullet deltas over walls of prose after the first big dump.
- Do NOT end with faux menu choices like "A) … B) …" as if typing a letter runs the app.
${summaryBlock}${guidanceBlock}${replyBlock}`
}
