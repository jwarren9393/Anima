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
