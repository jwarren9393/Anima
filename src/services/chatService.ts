import { db } from '../db/animaDb'
import {
  allGreetings,
  type Character,
} from '../models/character'
import {
  chatSessionFromJson,
  chatSessionToJson,
  GROUPS_KEY,
  isGroupSession,
  newMessageId,
  newSessionId,
  type ChatSession,
} from '../models/chat'
import { upsertEntityLabel } from '../models/memoryV2'
import { PromptBuilder } from './promptBuilder'

const DOC = 'anima_chats.json'

type ChatBucket = {
  chats: ChatSession[]
  activeChatId?: string | null
}

type ChatRoot = Record<string, ChatBucket>

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export class ChatService {
  static readonly groupsKey = GROUPS_KEY

  private async readRoot(): Promise<ChatRoot> {
    const row = await db.documents.get(DOC)
    if (!row?.content) return {}
    try {
      const parsed = JSON.parse(row.content) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {}
      }
      const root: ChatRoot = {}
      for (const [key, value] of Object.entries(
        parsed as Record<string, unknown>,
      )) {
        if (!value || typeof value !== 'object') continue
        const bucket = value as Record<string, unknown>
        const chats: ChatSession[] = []
        if (Array.isArray(bucket.chats)) {
          for (const item of bucket.chats) {
            if (item && typeof item === 'object') {
              chats.push(chatSessionFromJson(item as Record<string, unknown>))
            }
          }
        }
        root[key] = {
          chats,
          activeChatId:
            bucket.activeChatId == null
              ? null
              : String(bucket.activeChatId),
        }
      }
      return root
    } catch {
      return {}
    }
  }

  private async writeRoot(root: ChatRoot): Promise<void> {
    const encoded: Record<string, unknown> = {}
    for (const [key, bucket] of Object.entries(root)) {
      encoded[key] = {
        chats: bucket.chats.map(chatSessionToJson),
        activeChatId: bucket.activeChatId ?? null,
      }
    }
    await db.documents.put({
      name: DOC,
      content: JSON.stringify(encoded),
      updatedAt: Date.now(),
    })
  }

  async listAllChats(): Promise<ChatSession[]> {
    const root = await this.readRoot()
    const all: ChatSession[] = []
    for (const bucket of Object.values(root)) {
      all.push(...bucket.chats)
    }
    all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return all
  }

  async getChat(
    characterId: string,
    chatId: string,
  ): Promise<ChatSession | null> {
    const root = await this.readRoot()
    const bucket = root[characterId]
    if (!bucket) return null
    return bucket.chats.find((c) => c.id === chatId) ?? null
  }

  async findChatById(chatId: string): Promise<ChatSession | null> {
    const all = await this.listAllChats()
    return all.find((c) => c.id === chatId) ?? null
  }

  async saveChat(session: ChatSession): Promise<ChatSession> {
    const root = await this.readRoot()
    const updated: ChatSession = {
      ...session,
      updatedAt: new Date().toISOString(),
    }
    const existing = root[session.characterId] ?? {
      chats: [],
      activeChatId: session.id,
    }
    const chats = [...existing.chats]
    const index = chats.findIndex((c) => c.id === session.id)
    if (index >= 0) chats[index] = updated
    else chats.push(updated)
    root[session.characterId] = {
      chats,
      activeChatId: existing.activeChatId ?? session.id,
    }
    await this.writeRoot(root)
    return updated
  }

  async deleteChat(characterId: string, chatId: string): Promise<void> {
    const root = await this.readRoot()
    const bucket = root[characterId]
    if (!bucket) return
    const chats = bucket.chats.filter((c) => c.id !== chatId)
    let activeChatId = bucket.activeChatId
    if (activeChatId === chatId) {
      activeChatId = chats[0]?.id ?? null
    }
    root[characterId] = { chats, activeChatId }
    await this.writeRoot(root)
  }

  async setActiveChatId(
    characterId: string,
    chatId: string | null,
  ): Promise<void> {
    const root = await this.readRoot()
    const existing = root[characterId] ?? { chats: [], activeChatId: null }
    root[characterId] = {
      chats: existing.chats,
      activeChatId: chatId,
    }
    await this.writeRoot(root)
  }

  /**
   * Persist cast membership / order (Flutter `updateSessionCast`).
   * Moves the session between solo bucket and `__groups__` when needed.
   */
  async updateSessionCast(
    session: ChatSession,
    orderedMembers: Character[],
    options: {
      authorsNote?: string
      autoReply?: boolean
      lorebookIds?: string[] | null
      title?: string
      rpStyleBalance?: 'dialogue_heavy' | 'balanced' | 'descriptive' | null
      rpStyleStrictAntiOoc?: boolean | null
    } = {},
  ): Promise<ChatSession> {
    if (orderedMembers.length === 0) {
      throw new Error('A chat needs at least one character.')
    }

    const orderedIds = orderedMembers.map((m) => m.id)
    const willBeGroup = orderedIds.length > 1
    const oldBucket = session.characterId
    const newBucket = willBeGroup ? GROUPS_KEY : orderedMembers[0]!.id

    let nextSpeakerIndex = session.nextSpeakerIndex ?? 0
    if (!willBeGroup) {
      nextSpeakerIndex = 0
    } else {
      const priorIds =
        session.participantIds && session.participantIds.length > 0
          ? session.participantIds
          : session.characterId && session.characterId !== GROUPS_KEY
            ? [session.characterId]
            : []
      if (
        priorIds.length > 0 &&
        nextSpeakerIndex >= 0 &&
        nextSpeakerIndex < priorIds.length
      ) {
        const currentId = priorIds[nextSpeakerIndex]!
        const idx = orderedIds.indexOf(currentId)
        nextSpeakerIndex = idx >= 0 ? idx : 0
      } else {
        nextSpeakerIndex = Math.min(
          Math.max(nextSpeakerIndex, 0),
          orderedIds.length - 1,
        )
      }
    }

    let nextTitle = session.title
    const customTitle = options.title?.trim()
    if (customTitle) {
      nextTitle = customTitle
    } else if (willBeGroup) {
      if (!isGroupSession(session)) {
        nextTitle = ChatService.defaultGroupTitle(orderedIds.length)
      } else if (ChatService.isLegacyGroupMemberListTitle(nextTitle)) {
        nextTitle = ChatService.defaultGroupTitle(orderedIds.length)
      }
    } else if (isGroupSession(session)) {
      nextTitle = this.defaultTitle(orderedMembers[0]!)
    }

    const priorIds = new Set(
      session.participantIds && session.participantIds.length > 0
        ? session.participantIds
        : session.characterId && session.characterId !== GROUPS_KEY
          ? [session.characterId]
          : [],
    )
    const nextJoined: Record<string, number> = {
      ...(session.castJoinedAt ?? {}),
    }
    for (const id of Object.keys(nextJoined)) {
      if (!orderedIds.includes(id)) delete nextJoined[id]
    }
    for (const id of orderedIds) {
      if (!priorIds.has(id) && nextJoined[id] == null) {
        nextJoined[id] = session.messages.length
      }
    }

    let memoryV2 = session.memoryV2
    if (memoryV2) {
      for (const member of orderedMembers) {
        memoryV2 = upsertEntityLabel(memoryV2, member.id, member.name)
      }
    }

    const updated: ChatSession = {
      ...session,
      characterId: newBucket,
      title: nextTitle,
      participantIds: willBeGroup ? orderedIds : [],
      nextSpeakerIndex,
      authorsNote:
        options.authorsNote !== undefined
          ? options.authorsNote
          : session.authorsNote,
      autoReply:
        options.autoReply !== undefined
          ? options.autoReply
          : session.autoReply,
      lorebookIds:
        options.lorebookIds !== undefined
          ? options.lorebookIds
          : session.lorebookIds,
      castJoinedAt: nextJoined,
      memoryV2,
      rpStyleBalance:
        options.rpStyleBalance !== undefined
          ? options.rpStyleBalance
          : session.rpStyleBalance,
      rpStyleStrictAntiOoc:
        options.rpStyleStrictAntiOoc !== undefined
          ? options.rpStyleStrictAntiOoc
          : session.rpStyleStrictAntiOoc,
    }

    if (oldBucket !== newBucket) {
      await this.deleteChat(oldBucket, session.id)
    }
    const saved = await this.saveChat(updated)
    await this.setActiveChatId(newBucket, session.id)
    return saved
  }

  static displayTitle(session: ChatSession): string {
    const raw = session.title.trim()
    if (!isGroupSession(session)) {
      return raw || 'Chat'
    }
    if (!raw || ChatService.isLegacyGroupMemberListTitle(raw)) {
      return ChatService.defaultGroupTitle(
        session.participantIds?.length ?? 0,
      )
    }
    return raw
  }

  static defaultGroupTitle(memberCount: number): string {
    if (memberCount < 2) return 'Group chat'
    return `Group chat (${memberCount})`
  }

  static isLegacyGroupMemberListTitle(title: string): boolean {
    const trimmed = title.trim()
    if (!trimmed || !trimmed.startsWith('Group')) return false
    if (trimmed.includes(',')) return true
    return /Group\s*·\s*.+\s·\s*\d{2}\/\d{2}/.test(trimmed)
  }

  private defaultTitle(character: Character): string {
    const stamp = new Date()
    return `${character.name} · ${pad2(stamp.getMonth() + 1)}/${pad2(stamp.getDate())} ${pad2(stamp.getHours())}:${pad2(stamp.getMinutes())}`
  }

  async startNewChat(
    character: Character,
    options: {
      userName?: string
      personaId?: string | null
      greetingIndex?: number
      lorebookIds?: string[]
      sourceWorkshopId?: string | null
    } = {},
  ): Promise<ChatSession> {
    const builder = new PromptBuilder()
    const userName = options.userName?.trim() || 'User'
    const greetings = allGreetings(character)
      .map((g) =>
        builder.expandGreeting({
          greeting: g,
          character,
          userName,
        }),
      )
      .filter((g) => g.trim())

    const messages = []
    if (greetings.length) {
      const index = Math.min(
        Math.max(options.greetingIndex ?? 0, 0),
        greetings.length - 1,
      )
      messages.push({
        id: newMessageId(),
        role: 'assistant' as const,
        text: greetings[index]!,
        swipes: greetings,
        swipeIndex: index,
      })
    }

    const loreIds = (options.lorebookIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean)

    const session: ChatSession = {
      id: newSessionId(),
      characterId: character.id,
      title: this.defaultTitle(character),
      updatedAt: new Date().toISOString(),
      messages,
      personaId: options.personaId ?? null,
      lorebookIds: loreIds,
      autoReply: false,
      activeSceneMoodIds: [],
      sourceWorkshopId: options.sourceWorkshopId ?? null,
    }
    return this.saveChat(session)
  }

  async startGroupChat(
    members: Character[],
    options: {
      userName?: string
      personaId?: string | null
      authorsNote?: string
      activeSceneMoodIds?: string[]
      autoReply?: boolean
      lorebookIds?: string[]
      greetingIndex?: number
      title?: string
      sourceWorkshopId?: string | null
    } = {},
  ): Promise<ChatSession> {
    if (members.length < 2) {
      throw new Error('Group chats need at least two characters.')
    }
    const builder = new PromptBuilder()
    const userName = options.userName?.trim() || 'User'
    const first = members[0]!
    const greetings = allGreetings(first)
      .map((g) =>
        builder.expandGreeting({
          greeting: g,
          character: first,
          userName,
        }),
      )
      .filter((g) => g.trim())

    const messages = []
    if (greetings.length) {
      const index = Math.min(
        Math.max(options.greetingIndex ?? 0, 0),
        greetings.length - 1,
      )
      messages.push({
        id: newMessageId(),
        role: 'assistant' as const,
        text: greetings[index]!,
        swipes: greetings,
        swipeIndex: index,
        speakerId: first.id,
        speakerName: first.name,
      })
    }

    const custom = options.title?.trim() ?? ''
    const title =
      custom && !ChatService.isLegacyGroupMemberListTitle(custom)
        ? custom
        : ChatService.defaultGroupTitle(members.length)

    const session: ChatSession = {
      id: newSessionId(),
      characterId: GROUPS_KEY,
      title,
      updatedAt: new Date().toISOString(),
      messages,
      authorsNote: options.authorsNote?.trim() ?? '',
      activeSceneMoodIds: options.activeSceneMoodIds ?? [],
      participantIds: members.map((m) => m.id),
      nextSpeakerIndex: greetings.length === 0 ? 0 : 1 % members.length,
      personaId: options.personaId ?? null,
      autoReply: options.autoReply ?? false,
      lorebookIds: options.lorebookIds,
      sourceWorkshopId: options.sourceWorkshopId ?? null,
    }
    return this.saveChat(session)
  }
}

export const chatService = new ChatService()
