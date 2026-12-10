import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  MoreVertical,
  Play,
  Plus,
  SendHorizontal,
  Theater,
  X,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { AutoGrowTextarea } from '../components/AutoGrowTextarea'
import {
  SharedModalSheet,
  StaticModalTextarea,
} from '../components/SharedModalSheet'
import { RpRichText } from '../components/RpRichText'
import { UiIcon } from '../components/UiIcon'
import {
  chatBubbleClassName,
  chatBubbleStyle,
} from '../utils/chatBubbleStyles'
import type { Character } from '../models/character'
import { archiveService } from '../services/archiveService'
import {
  ChatService,
  chatService,
} from '../services/chatService'
import { characterService } from '../services/characterService'
import { personaService } from '../services/personaService'
import {
  chatMessageFromJson,
  chatSessionToJson,
  isAssistant,
  isDirector,
  isGroupBeat,
  isGroupSession,
  isNarrator,
  isUser,
  messageDisplayText,
  newMessageId,
  type ChatMessage,
  type ChatSession,
} from '../models/chat'
import { PLAIN_USER_PERSONA, type Persona } from '../models/persona'
import { SCENE_MOOD_PRESETS } from '../models/sceneMoodPresets'
import { autoWrapDialogue } from '../utils/composerMarkup'
import { readComposerDraft, writeComposerDraft } from '../utils/composerDraft'
import { applySmartComposerPunctuation } from '../utils/textPunctuation'
import { sumMessagesTokens } from '../services/contextEstimateService'
import { getCachedModelContextLength } from '../services/nanogptService'
import { apiKeyService } from '../services/apiKeyService'
import { chatTurnService } from '../services/chatTurnService'
import { ChatContextService } from '../services/chatContextService'
import { groupReplyService } from '../services/groupReplyService'
import { groupSpeakerInference } from '../services/groupSpeakerInference'
import { filterSpeakersByPresence } from '../services/memoryPromptService'
import { PresenceService } from '../services/presenceService'
import {
  NanoGptCancelledException,
  nanoGptService,
} from '../services/nanogptService'
import { PersonaGuideService } from '../services/personaGuideService'
import { CharacterGuideService } from '../services/characterGuideService'
import { RoadwayService } from '../services/roadwayService'
import { ReplyRewriteService } from '../services/replyRewriteService'
import { settingsService } from '../services/settingsService'
import { stripLeadingSpeakerPrefix } from '../utils/speakerPrefix'
import { workshopService } from '../services/workshopService'
import { estimateTokens } from '../utils/tokenEstimate'
import { ManageCastSheet } from '../components/ManageCastSheet'
import { MemoryCardSheet } from '../components/MemoryCardSheet'
import {
  branchMemoryV2,
  markDirtyIfCovered,
  resolveMemorySyncDividerMessageId,
  withRepairedMemoryAfterTruncate,
} from '../services/memoryCursor'
import {
  getLiveFoldStatus,
  subscribeLiveFoldStatus,
} from '../services/memoryFoldService'
import { memorySchedulerService } from '../services/memorySchedulerService'
import {
  formatPromptXraySummary,
  getPromptXrayForMessage,
  recordPromptXray,
  type PromptXrayEntry,
} from '../services/promptXrayService'

type ComposerVoice =
  | { kind: 'you' }
  | { kind: 'character'; characterId: string; guideMode: boolean }

type MenuState =
  | null
  | { type: 'message'; index: number }
  | { type: 'you' }
  | { type: 'paths' }
  | { type: 'moods' }
  | { type: 'tools' }
  | { type: 'overflow' }
  | { type: 'myLine' }
  | { type: 'rewrite'; index: number }
  | { type: 'groupReact' }
  | { type: 'narrator' }
  | { type: 'edit'; index: number; title: string }
  | { type: 'authorsNote' }
  | { type: 'memory' }
  | { type: 'personaPick' }
  | { type: 'manageCast' }
  | { type: 'contextEstimate'; lines: string[] }
  | { type: 'inspectPrompt'; entry: PromptXrayEntry | null; messageId: string }

export function ChatScreen() {
  const { chatId = '' } = useParams()
  const navigate = useNavigate()
  const [session, setSession] = useState<ChatSession | null>(null)
  const [participants, setParticipants] = useState<Character[]>([])
  const [persona, setPersona] = useState<Persona | null>(null)
  const chatDraftKey = chatId ? `anima:chat_composer:${chatId}` : ''
  const [draft, setDraft] = useState(() => readComposerDraft(chatDraftKey))
  const [voice, setVoice] = useState<ComposerVoice>({ kind: 'you' })
  const [streaming, setStreaming] = useState(false)
  const [directorOn, setDirectorOn] = useState(false)
  const [error, setError] = useState('')
  const [loreToast, setLoreToast] = useState('')
  const [menu, setMenu] = useState<MenuState>(null)
  const [pathOptions, setPathOptions] = useState<string[]>([])
  const [pathDirection, setPathDirection] = useState('')
  const [pathSelected, setPathSelected] = useState<Set<number>>(new Set())
  const [guideDraft, setGuideDraft] = useState('')
  const [editDraft, setEditDraft] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [personaList, setPersonaList] = useState<Persona[]>([])
  const [allCharacters, setAllCharacters] = useState<Character[]>([])
  const [loading, setLoading] = useState(true)
  /** RAM-only fold activity — never driven by persisted lastRun.state==='running'. */
  const [memoryFolding, setMemoryFolding] = useState(false)
  /** Manual Retry feedback — quiet folds stay silent; Retry shows clear status. */
  const [foldRetryFeedback, setFoldRetryFeedback] = useState<
    null | 'retrying' | 'updated' | 'still_failed'
  >(null)
  const foldRetryTimerRef = useRef<number | null>(null)
  const importChatRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const contextService = useMemo(() => new ChatContextService(), [])
  const roadway = useMemo(() => new RoadwayService(), [])
  const rewriteService = useMemo(() => new ReplyRewriteService(), [])

  const isGroup = session ? isGroupSession(session) : false
  const memoryFoldError =
    session?.memoryV2?.lastRun?.state === 'error'
      ? session.memoryV2.lastRun
      : null
  const memorySyncDividerId = useMemo(
    () =>
      resolveMemorySyncDividerMessageId(
        session?.messages ?? [],
        session?.memoryV2?.coveredThroughMessageId,
      ),
    [session?.messages, session?.memoryV2?.coveredThroughMessageId],
  )

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = listRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    stickToBottomRef.current = true
    const found = await chatService.findChatById(chatId)
    if (!found) {
      setSession(null)
      setLoading(false)
      return
    }
    const ids = found.participantIds?.length
      ? found.participantIds
      : found.characterId === ChatService.groupsKey
        ? []
        : [found.characterId]
    const cast = await characterService.getByIds(ids)
    const pers = await personaService.resolveForChat(found.personaId)
    setSession(found)
    setParticipants(cast)
    setPersona(pers)
    setLoading(false)
  }, [chatId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setDraft(readComposerDraft(chatDraftKey))
  }, [chatDraftKey])

  useEffect(() => {
    writeComposerDraft(chatDraftKey, draft)
  }, [chatDraftKey, draft])

  // Open / reload / return to chat → land on the latest messages.
  useEffect(() => {
    if (loading || !session) return
    stickToBottomRef.current = true
    const id = window.requestAnimationFrame(() => scrollToBottom('auto'))
    return () => window.cancelAnimationFrame(id)
  }, [loading, session?.id, scrollToBottom])

  // Keep following the bottom while streaming / after send (unless user scrolled up).
  useEffect(() => {
    if (!session || !stickToBottomRef.current) return
    scrollToBottom(streaming ? 'auto' : 'smooth')
  }, [session?.messages.length, streaming, scrollToBottom])

  // Bind cast/persona for background Living Memory folds.
  useEffect(() => {
    if (!session?.id || !persona || !participants.length) return
    memorySchedulerService.bindChat(session.id, participants, persona)
    return () => memorySchedulerService.unbindChat(session.id)
  }, [session?.id, persona, participants])

  // Quiet fold indicator from live RAM status only (Phase 4).
  useEffect(() => {
    if (!session?.id) {
      setMemoryFolding(false)
      return
    }
    const chatId = session.id
    setMemoryFolding(
      memorySchedulerService.isFolding(chatId) ||
        getLiveFoldStatus(chatId) != null,
    )
    return subscribeLiveFoldStatus((id, status) => {
      if (id !== chatId) return
      setMemoryFolding(
        status != null || memorySchedulerService.isFolding(chatId),
      )
      if (status == null) {
        void chatService.findChatById(chatId).then((fresh) => {
          if (fresh) setSession(fresh)
        })
      }
    })
  }, [session?.id])

  const persist = async (next: ChatSession) => {
    const saved = await chatService.saveChat(next)
    setSession(saved)
    return saved
  }

  const title = useMemo(() => {
    if (!session) return 'Chat'
    if (isGroup) return ChatService.displayTitle(session)
    return participants[0]?.name || session.title || 'Chat'
  }, [session, isGroup, participants])

  const onLore = (labels: string[]) => {
    if (!labels.length) return
    setLoreToast(`Lore Triggered: ${labels.join(', ')}`)
    window.setTimeout(() => setLoreToast(''), 2500)
  }

  /** Living Memory v2 scheduler (silent). Legacy markdown only if memoryV2 absent. */
  const maybeAutoSummarize = async (current: ChatSession) => {
    if (!persona || !participants.length) return current

    if (current.memoryV2 || (current.memorySummary ?? '').trim()) {
      // Prefer v2 path: migrate-on-fold + background cadence (non-blocking).
      memorySchedulerService.maybeScheduleAfterTurn({
        session: current,
        cast: participants,
        persona,
      })
      return current
    }

    // Legacy fallback — chats with neither memoryV2 nor legacy summary.
    const ctx = await settingsService.getContextSettings()
    if (!ctx.autoSummarize) return current
    const covered = current.memoryCoveredCount ?? 0
    const total = current.messages.length
    if (total - covered < ctx.summarizeEvery) return current
    const end = Math.max(0, total - ctx.summarizeKeepRecent)
    if (end <= covered) return current
    const chunk = current.messages.slice(covered, end)
    if (!chunk.length) return current
    const speaker = participants[0]
    if (!speaker) return current
    try {
      const key = await apiKeyService.getApiKey()
      if (!key) return current
      const sampling = await settingsService.getSampling()
      const msgs = contextService.buildSummarizeMessages({
        chunk,
        existingSummary: current.memorySummary ?? '',
        userName: persona.name,
        charName: speaker.name,
        coveredMessageCount: covered,
      })
      void key
      const generated = await nanoGptService.complete({
        baseUrl: await settingsService.getChatBaseUrl(),
        model: await settingsService.getModel(),
        messages: msgs,
        sampling: { ...sampling, maxTokens: 800, temperature: 0.3 },
      })
      const memorySummary = ChatContextService.finalizeSummarizeOutput({
        existingSummary: current.memorySummary ?? '',
        generated,
      })
      return persist({
        ...current,
        memorySummary,
        memoryCoveredCount: end,
      })
    } catch {
      return current
    }
  }

  const summarizeNow = async (opts?: { fromRetry?: boolean }) => {
    if (!session || !persona) return
    setMenu(null)
    setError('')
    const fromRetry = opts?.fromRetry === true
    if (fromRetry) {
      if (foldRetryTimerRef.current != null) {
        window.clearTimeout(foldRetryTimerRef.current)
        foldRetryTimerRef.current = null
      }
      setFoldRetryFeedback('retrying')
    }

    if (session.memoryV2 || (session.memorySummary ?? '').trim()) {
      // Quiet folds stay silent; manual Retry shows Retrying… / Updated / Still failed.
      try {
        const result = await memorySchedulerService.summarizeNow({
          chatId: session.id,
          cast: participants,
          persona,
          session,
        })
        if (result.ok && result.skipped && result.reason === 'nothing_to_fold') {
          if (fromRetry) setFoldRetryFeedback(null)
          setError('Nothing new to summarize yet — keep chatting first.')
        } else if (result.ok && !result.skipped) {
          setSession(result.session)
          if (fromRetry) {
            setFoldRetryFeedback('updated')
            foldRetryTimerRef.current = window.setTimeout(() => {
              setFoldRetryFeedback(null)
              foldRetryTimerRef.current = null
            }, 2500)
          }
        } else if (!result.ok) {
          setSession(result.session)
          if (fromRetry) setFoldRetryFeedback('still_failed')
        } else if (fromRetry) {
          setFoldRetryFeedback(null)
        }
      } catch {
        if (fromRetry) setFoldRetryFeedback('still_failed')
      }
      return
    }

    // Legacy fallback when memoryV2 absent and no legacy summary seed.
    const ctx = await settingsService.getContextSettings()
    const covered = session.memoryCoveredCount ?? 0
    const end = Math.max(0, session.messages.length - ctx.summarizeKeepRecent)
    if (end <= covered) {
      setError('Nothing new to summarize yet — keep chatting first.')
      return
    }
    const chunk = session.messages.slice(covered, end)
    const speaker = participants[0]
    if (!speaker) {
      setError('No character in this chat to summarize against.')
      return
    }
    try {
      setStreaming(true)
      const sampling = await settingsService.getSampling()
      const msgs = contextService.buildSummarizeMessages({
        chunk,
        existingSummary: session.memorySummary ?? '',
        userName: persona.name,
        charName: speaker.name,
        coveredMessageCount: covered,
      })
      const generated = await nanoGptService.complete({
        baseUrl: await settingsService.getChatBaseUrl(),
        model: await settingsService.getModel(),
        messages: msgs,
        sampling: { ...sampling, maxTokens: 800, temperature: 0.3 },
      })
      const memorySummary = ChatContextService.finalizeSummarizeOutput({
        existingSummary: session.memorySummary ?? '',
        generated,
      })
      await persist({
        ...session,
        memorySummary,
        memoryCoveredCount: end,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Summarize failed')
    } finally {
      setStreaming(false)
    }
  }

  const exportChat = () => {
    if (!session) return
    setMenu(null)
    const payload = {
      format: 'anima_chat_v1',
      exportedAt: new Date().toISOString(),
      session: chatSessionToJson(session),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${session.title || 'chat'}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const importChatFile = async (file: File) => {
    if (!session) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as Record<string, unknown>
      const rawSession =
        parsed.session && typeof parsed.session === 'object'
          ? (parsed.session as Record<string, unknown>)
          : parsed
      const messages: ChatMessage[] = []
      if (Array.isArray(rawSession.messages)) {
        for (const item of rawSession.messages) {
          if (item && typeof item === 'object') {
            messages.push(chatMessageFromJson(item as Record<string, unknown>))
          }
        }
      }
      if (!messages.length) {
        setError('That file had no chat messages.')
        return
      }
      if (
        !window.confirm(
          `Replace this chat’s ${session.messages.length} messages with ${messages.length} from the file?`,
        )
      ) {
        return
      }
      await persist({
        ...session,
        messages,
        updatedAt: new Date().toISOString(),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed')
    }
  }

  const openInCreationCenter = async () => {
    if (!session) return
    setMenu(null)
    const ws = await workshopService.create(`From: ${session.title || title}`)
    const recent = session.messages.slice(-12)
    const seed = recent
      .map((m) => {
        const who = isUser(m)
          ? persona?.name || 'You'
          : m.speakerName || 'Character'
        return `${who}: ${messageDisplayText(m)}`
      })
      .join('\n\n')
    const summaryBits = [
      session.memorySummary?.trim()
        ? `Memory:\n${session.memorySummary.trim()}`
        : '',
      seed ? `Recent chat (read-only seed):\n${seed}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    await workshopService.upsert({
      ...ws,
      worldSummary: summaryBits,
      linkedCharacterIds: participants.map((c) => c.id),
      linkedPersonaId:
        persona && persona.id !== PLAIN_USER_PERSONA.id ? persona.id : null,
    })
    navigate(`/settings/creation-center/${ws.id}`)
  }

  const showContextEstimate = async () => {
    if (!session || !persona) return
    const speaking = participants[0]
    const ctxSettings = await settingsService.getContextSettings()
    const modelId = await settingsService.getModel()
    const modelCtx = getCachedModelContextLength(modelId)
    const maxContextTokens = ctxSettings.historyTokenBudget
    const cardText = speaking
      ? [speaking.description, speaking.personality, speaking.scenario].join(
          '\n',
        )
      : ''
    const cardTokens = estimateTokens(cardText)
    const personaTokens = estimateTokens(persona.description ?? '')
    const memoryTokens = estimateTokens(session.memorySummary ?? '')
    const noteTokens = estimateTokens(session.authorsNote ?? '')
    const fixedTokens = cardTokens + personaTokens + memoryTokens + noteTokens
    const historyBudget = Math.max(0, maxContextTokens - fixedTokens)
    const totalChatTokens = sumMessagesTokens(session.messages)
    let sentHistoryTokens = 0
    let sentHistoryCount = 0
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const t = estimateTokens(messageDisplayText(session.messages[i]!))
      if (sentHistoryCount > 0 && sentHistoryTokens + t > historyBudget) break
      sentHistoryTokens += t
      sentHistoryCount++
    }
    const draftTokens = draft.trim() ? estimateTokens(draft.trim()) : 0
    const estimatedNextReplyTokens =
      fixedTokens + sentHistoryTokens + draftTokens

    const lines = [
      `Estimated to send on next reply: ~${estimatedNextReplyTokens.toLocaleString()} tokens (budget ${maxContextTokens.toLocaleString()})`,
      `Total tokens for entire chat: ~${totalChatTokens.toLocaleString()} tokens (${session.messages.length} messages)`,
      `History included next reply: ~${sentHistoryTokens.toLocaleString()} tokens (${sentHistoryCount} of ${session.messages.length} messages)`,
      `Speaker card: ~${cardTokens.toLocaleString()} tokens`,
      `Persona: ~${personaTokens.toLocaleString()} tokens`,
      `Memory: ~${memoryTokens.toLocaleString()} tokens`,
      `Author's Note: ~${noteTokens.toLocaleString()} tokens`,
    ]
    if (draftTokens > 0) {
      lines.push(`Current draft in composer: ~${draftTokens.toLocaleString()} tokens`)
    }
    lines.push(
      modelCtx
        ? `Selected model (${modelId}): ${modelCtx.toLocaleString()} token context`
        : `Selected model: ${modelId}`,
    )
    setMenu({ type: 'contextEstimate', lines })
  }

  const streamAssistant = async (options: {
    session: ChatSession
    speakingAs: Character
    mode?: 'normal' | 'continueScene' | 'impersonate'
    excludeLastAssistant?: boolean
    playerGuideNote?: string
    characterGuideNote?: string
    placeholder?: ChatMessage
    allowGreetingNudge?: boolean
  }) => {
    const key = await apiKeyService.getApiKey()
    if (!key) throw new Error('Add your NanoGPT API key in Settings → API.')
    if (!persona) throw new Error('No persona loaded.')
    const baseUrl = await settingsService.getChatBaseUrl()
    const model = await settingsService.getModel()

    let working = options.session
    let placeholder = options.placeholder
    if (!placeholder) {
      placeholder = {
        id: newMessageId(),
        role: options.mode === 'impersonate' ? 'user' : 'assistant',
        text: '',
        speakerId:
          options.mode === 'impersonate' ? null : options.speakingAs.id,
        speakerName:
          options.mode === 'impersonate' ? null : options.speakingAs.name,
        generationKind:
          options.mode === 'impersonate'
            ? 'impersonate'
            : options.characterGuideNote
              ? 'characterGuide'
              : null,
        // Empty string = plain Impersonate; non-empty = My line… / Guide steer.
        generationGuide:
          options.mode === 'impersonate'
            ? (options.playerGuideNote ?? '')
            : (options.characterGuideNote ?? null),
        swipes: [''],
        swipeIndex: 0,
      }
      working = {
        ...working,
        messages: [...working.messages, placeholder],
      }
      setSession(working)
    }

    const { messages: apiMessages, sampling, xrayDraft } =
      await chatTurnService.buildApiMessages({
        session: working,
        participants,
        speakingAs: options.speakingAs,
        persona,
        mode: options.mode ?? 'normal',
        excludeLastAssistant: options.excludeLastAssistant ?? true,
        playerGuideNote: options.playerGuideNote,
        characterGuideNote: options.characterGuideNote,
        allowGreetingNudge: options.allowGreetingNudge,
        onLoreTriggered: onLore,
      })

    setStreaming(true)
    setError('')
    let assembled = ''
    try {
      for await (const chunk of nanoGptService.streamCompletion({
        baseUrl,
        model,
        messages: apiMessages,
        sampling,
      })) {
        assembled += chunk
        const cleaned =
          options.mode === 'impersonate'
            ? assembled
            : stripLeadingSpeakerPrefix(assembled, options.speakingAs.name)
        setSession((prev) => {
          if (!prev) return prev
          const msgs = [...prev.messages]
          const last = msgs[msgs.length - 1]
          if (!last || last.id !== placeholder!.id) return prev
          const swipes = [...(last.swipes ?? [''])]
          const idx = last.swipeIndex ?? 0
          swipes[idx] = cleaned
          msgs[msgs.length - 1] = {
            ...last,
            text: cleaned,
            swipes,
          }
          return { ...prev, messages: msgs }
        })
        if (stickToBottomRef.current) scrollToBottom('auto')
      }
    } catch (e) {
      if (!(e instanceof NanoGptCancelledException)) {
        throw e
      }
    } finally {
      setStreaming(false)
    }

    const finalText =
      options.mode === 'impersonate'
        ? assembled.trim()
        : stripLeadingSpeakerPrefix(assembled, options.speakingAs.name).trim()

    const msgs = [...working.messages]
    const lastIdx = msgs.findIndex((m) => m.id === placeholder!.id)
    if (lastIdx >= 0) {
      const last = msgs[lastIdx]!
      const swipes = [...(last.swipes ?? [''])]
      const idx = last.swipeIndex ?? 0
      swipes[idx] = finalText
      msgs[lastIdx] = { ...last, text: finalText, swipes }
    }
    let next: ChatSession = {
      ...working,
      messages: msgs,
      pendingDirectorMessageId: null,
      pendingDirectorAssistantId: null,
    }
    // Phase 6 — X-Ray ring (RAM only); keyed to the reply bubble.
    if (placeholder?.id) {
      recordPromptXray(xrayDraft, placeholder.id)
    }
    next = await persist(next)
    void maybeAutoSummarize(next)
    return next
  }

  const resolveSpeaker = (forcedId?: string | null): Character => {
    if (forcedId) {
      const found = participants.find((c) => c.id === forcedId)
      if (found) return found
    }
    if (!isGroup) return participants[0]!
    return groupSpeakerInference.resolve({
      participants,
      messages: session?.messages ?? [],
      primaryCharacter: participants[0],
    })
  }

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!session || !persona || streaming) return
    const autoWrap = await settingsService.getAutoWrapDialogueOnSend()
    let text = applySmartComposerPunctuation(draft.trim())
    if (!text && voice.kind === 'you' && !directorOn) return
    if (autoWrap && text) text = autoWrapDialogue(text)

    if (directorOn && text) {
      const note: ChatMessage = {
        id: newMessageId(),
        role: 'director',
        text,
      }
      const withNote: ChatSession = {
        ...session,
        messages: [...session.messages, note],
        pendingDirectorMessageId: note.id,
      }
      setDraft('')
      setDirectorOn(false)
      const saved = await persist(withNote)
      const speaker = resolveSpeaker(
        voice.kind === 'character' ? voice.characterId : null,
      )
      await streamAssistant({ session: saved, speakingAs: speaker })
      return
    }

    if (voice.kind === 'character' && voice.guideMode) {
      const note =
        text.trim() || CharacterGuideService.defaultInstruction
      setDraft('')
      const speaker = participants.find((c) => c.id === voice.characterId)
      if (!speaker) return
      await streamAssistant({
        session,
        speakingAs: speaker,
        characterGuideNote: note,
      })
      setVoice({ kind: 'you' })
      return
    }

    if (voice.kind === 'character' && !voice.guideMode) {
      // Write line — user writes as the character locally
      if (!text) return
      const speaker = participants.find((c) => c.id === voice.characterId)
      if (!speaker) return
      const msg: ChatMessage = {
        id: newMessageId(),
        role: 'assistant',
        text,
        speakerId: speaker.id,
        speakerName: speaker.name,
      }
      setDraft('')
      await persist({
        ...session,
        messages: [...session.messages, msg],
      })
      setVoice({ kind: 'you' })
      return
    }

    // Normal you-send
    const userMsg: ChatMessage = {
      id: newMessageId(),
      role: 'user',
      text,
    }
    setDraft('')
    let next: ChatSession = {
      ...session,
      messages: [...session.messages, userMsg],
    }
    next = await persist(next)
    if (session.autoReply !== false || !isGroup) {
      // Solo always replies; group only if autoReply
      if (!isGroup || session.autoReply) {
        const speaker = resolveSpeaker()
        await streamAssistant({ session: next, speakingAs: speaker })
      }
    }
  }

  const continueScene = async () => {
    if (!session || streaming) return
    const speaker = resolveSpeaker(
      voice.kind === 'character' ? voice.characterId : null,
    )
    await streamAssistant({
      session,
      speakingAs: speaker,
      mode: 'continueScene',
      excludeLastAssistant: false,
    })
  }

  const impersonate = async (guideNote?: string) => {
    if (!session || streaming || participants.length === 0) return
    setMenu(null)
    const note = guideNote?.trim()
    // Match Flutter: exclude the empty user placeholder; speakingAs is only
    // for card/scenario context — history is not presence-filtered on Impersonate.
    await streamAssistant({
      session,
      speakingAs: resolveSpeaker(),
      mode: 'impersonate',
      excludeLastAssistant: true,
      playerGuideNote: note ? note : undefined,
    })
  }

  const shiftSwipe = async (index: number, delta: number) => {
    if (!session) return
    const msg = session.messages[index]
    if (!msg || (!isAssistant(msg) && !isGroupBeat(msg) && !isUser(msg))) return
    const swipes = msg.swipes ?? [msg.text]
    const nextIdx = (msg.swipeIndex ?? 0) + delta
    if (nextIdx < 0) return
    if (nextIdx >= swipes.length) {
      // Generate new swipe on latest AI only
      if (index !== session.messages.length - 1 || streaming) return
      if (!isAssistant(msg)) return
      const speaker =
        participants.find((c) => c.id === msg.speakerId) ??
        resolveSpeaker(msg.speakerId)
      const guide =
        msg.generationKind === 'characterGuide'
          ? msg.generationGuide ?? undefined
          : undefined
      const playerGuide =
        msg.generationKind === 'impersonate'
          ? msg.generationGuide ?? undefined
          : undefined
      const placeholder: ChatMessage = {
        ...msg,
        swipes: [...swipes, ''],
        swipeIndex: swipes.length,
        text: '',
      }
      const msgs = [...session.messages]
      msgs[index] = placeholder
      const working = { ...session, messages: msgs }
      setSession(working)
      await streamAssistant({
        session: working,
        speakingAs: speaker,
        excludeLastAssistant: true,
        placeholder,
        characterGuideNote: guide,
        playerGuideNote: playerGuide,
        mode: playerGuide != null || msg.generationKind === 'impersonate'
          ? 'impersonate'
          : 'normal',
        allowGreetingNudge: index === 0 && isAssistant(msg),
      })
      return
    }
    const msgs = [...session.messages]
    msgs[index] = {
      ...msg,
      swipeIndex: nextIdx,
      text: swipes[nextIdx] ?? msg.text,
    }
    await persist({ ...session, messages: msgs })
  }

  const regenerateAt = async (index: number) => {
    if (!session || streaming) return
    const msg = session.messages[index]
    if (!msg) return
    if (isGroupBeat(msg)) {
      await generateGroupBeat({ regenerateIndex: index })
      return
    }
    if (msg.generationKind === 'impersonate') {
      const trimmed = {
        ...session,
        messages: [
          ...session.messages.slice(0, index),
          { ...msg, text: '', swipes: [''], swipeIndex: 0 },
        ],
      }
      setSession(trimmed)
      await streamAssistant({
        session: trimmed,
        speakingAs: participants[0]!,
        mode: 'impersonate',
        excludeLastAssistant: true,
        playerGuideNote: msg.generationGuide ?? undefined,
        placeholder: trimmed.messages[index],
      })
      return
    }
    const speaker =
      participants.find((c) => c.id === msg.speakerId) ?? resolveSpeaker()
    const trimmed: ChatSession = {
      ...session,
      messages: [
        ...session.messages.slice(0, index),
        {
          ...msg,
          text: '',
          swipes: [''],
          swipeIndex: 0,
        },
      ],
    }
    setSession(trimmed)
    await streamAssistant({
      session: trimmed,
      speakingAs: speaker,
      excludeLastAssistant: true,
      characterGuideNote:
        msg.generationKind === 'characterGuide'
          ? msg.generationGuide ?? undefined
          : undefined,
      placeholder: trimmed.messages[index],
      allowGreetingNudge: index === 0,
    })
  }

  const deleteAt = async (index: number) => {
    if (!session) return
    const removed = session.messages[index]
    if (removed) {
      await archiveService.archiveMessage(session, removed, index)
    }
    const msgs = session.messages.filter((_, i) => i !== index)
    const memoryV2 = removed
      ? markDirtyIfCovered(session.memoryV2, session.messages, removed.id)
      : session.memoryV2
    await persist({ ...session, messages: msgs, memoryV2 })
    setMenu(null)
  }

  const rewindTo = async (index: number) => {
    if (!session) return
    await archiveService.archiveMessagesFromRewind(session, index)
    const messages = session.messages.slice(0, index + 1)
    await persist({
      ...session,
      messages,
      memoryV2: withRepairedMemoryAfterTruncate(session.memoryV2, messages),
    })
    setMenu(null)
  }

  const branchFrom = async (index: number) => {
    if (!session) return
    const messages = session.messages.slice(0, index + 1)
    const branch: ChatSession = {
      ...session,
      id: `chat_${Date.now()}_branch`,
      title: `${ChatService.displayTitle(session)} (branch)`,
      messages,
      updatedAt: new Date().toISOString(),
      memoryV2: branchMemoryV2(session.memoryV2, messages),
    }
    const saved = await chatService.saveChat(branch)
    setMenu(null)
    navigate(`/chat/${saved.id}`)
  }

  const postNarrator = async (text: string) => {
    const trimmed = applySmartComposerPunctuation(text.trim())
    if (!session || !trimmed || !persona) return
    const msg: ChatMessage = {
      id: newMessageId(),
      role: 'narrator',
      text: trimmed,
    }
    const next = await persist({
      ...session,
      messages: [...session.messages, msg],
    })
    setMenu(null)
    memorySchedulerService.maybeScheduleAfterNarrator({
      session: next,
      narratorMessageId: msg.id,
      cast: participants,
      persona,
    })
  }

  const generateGroupBeat = async (options: {
    speakerIds?: string[]
    nudge?: string
    regenerateIndex?: number
  } = {}) => {
    if (!session || !persona || streaming) return
    const key = await apiKeyService.getApiKey()
    if (!key) {
      setError('Add your NanoGPT API key in Settings → API.')
      return
    }
    const explicitOverride = Boolean(options.speakerIds?.length)
    let speakers =
      options.speakerIds?.length
        ? participants.filter((c) => options.speakerIds!.includes(c.id))
        : participants
    // B7: presence-guard speakers unless the user explicitly picked the list.
    if (!explicitOverride && persona) {
      const presence = new PresenceService()
      const snapshot = presence.sceneSnapshotFromLatestNarrator({
        messages: session.messages,
        participants,
        userName: persona.name,
      })
      speakers = filterSpeakersByPresence({
        speakers,
        presentNames: snapshot.present,
        explicitOverride: false,
      })
    }
    if (speakers.length < 2) {
      setError('Group react needs at least two cast members.')
      return
    }
    setMenu(null)
    setStreaming(true)
    setError('')
    try {
      const { messages: historyApi, sampling, xrayDraft } =
        await chatTurnService.buildApiMessages({
          session,
          participants,
          speakingAs: speakers[0]!,
          persona,
          excludeLastAssistant: false,
          onLoreTriggered: onLore,
          // B7: union history + intersection Living Memory across beat speakers.
          groupBeatSpeakers: speakers,
        })
      const prior =
        options.regenerateIndex != null
          ? messageDisplayText(session.messages[options.regenerateIndex]!)
          : ''
      const beatMsgs = groupReplyService.buildBeatMessages({
        speakers,
        allInChat: participants,
        historyApiMessages: historyApi,
        userName: persona.name,
        nudge: options.nudge,
        priorBeatToAvoid: prior,
      })
      const raw = await nanoGptService.complete({
        baseUrl: await settingsService.getChatBaseUrl(),
        model: await settingsService.getModel(),
        messages: beatMsgs,
        sampling: GroupReplySampling(sampling, speakers.length),
      })
      const lines = groupReplyService.parseBeatLines({ raw, speakers })
      if (!lines.length) throw new Error('Could not parse group react lines.')
      const beat: ChatMessage = {
        id:
          options.regenerateIndex != null
            ? session.messages[options.regenerateIndex]!.id
            : newMessageId(),
        role: 'groupBeat',
        text: lines.map((l) => `${l.character.name}: ${l.text}`).join('\n'),
        beatLines: lines.map((l) => ({
          speakerId: l.character.id,
          speakerName: l.character.name,
          text: l.text,
        })),
      }
      const msgs = [...session.messages]
      if (options.regenerateIndex != null) {
        msgs[options.regenerateIndex] = beat
      } else {
        msgs.push(beat)
      }
      recordPromptXray(
        { ...xrayDraft, isGroupBeat: true },
        beat.id,
      )
      const next = await persist({ ...session, messages: msgs })
      if (persona) {
        void maybeAutoSummarize(next)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Group react failed')
    } finally {
      setStreaming(false)
    }
  }

  const runPaths = async () => {
    if (!session || !persona || !participants[0]) return
    setMenu({ type: 'paths' })
    try {
      const key = await apiKeyService.getApiKey()
      if (!key) throw new Error('Add your NanoGPT API key first.')
      const built = roadway.buildMessages({
        userName: persona.name,
        characterName: participants[0].name,
        recentMessages: session.messages.slice(-12),
        roadwayNote: await settingsService.getRoadwayGuidanceNote(),
        direction: pathDirection,
      })
      const raw = await nanoGptService.complete({
        baseUrl: await settingsService.getChatBaseUrl(),
        model: await settingsService.getModel(),
        messages: built,
        sampling: {
          ...(await settingsService.getSampling()),
          temperature: 0.9,
          maxTokens: 600,
        },
      })
      setPathOptions(roadway.parseOptions(raw, { userName: persona.name }))
      setPathSelected(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Paths failed')
    }
  }

  const applyRewrite = async (index: number, instruction: string) => {
    if (!session || !persona || streaming) return
    const msg = session.messages[index]
    if (!msg || !isAssistant(msg)) return
    const speaker =
      participants.find((c) => c.id === msg.speakerId) ?? resolveSpeaker()
    setMenu(null)
    setStreaming(true)
    try {
      const key = await apiKeyService.getApiKey()
      if (!key) throw new Error('Add your NanoGPT API key first.')
      const { messages: apiMessages, sampling, xrayDraft } =
        await chatTurnService.buildApiMessages({
          session,
          participants,
          speakingAs: speaker,
          persona,
          excludeLastAssistant: true,
          historyEndExclusive: index,
        })
      const rewriteMsgs = rewriteService.buildMessages({
        historyApiMessages: apiMessages,
        originalReply: messageDisplayText(msg),
        instruction,
        charName: speaker.name,
        userName: persona.name,
      })
      const raw = await nanoGptService.complete({
        baseUrl: await settingsService.getChatBaseUrl(),
        model: await settingsService.getModel(),
        messages: rewriteMsgs,
        sampling,
      })
      const cleaned = stripLeadingSpeakerPrefix(raw, speaker.name)
      const swipes = [...(msg.swipes ?? [msg.text]), cleaned]
      const msgs = [...session.messages]
      msgs[index] = {
        ...msg,
        text: cleaned,
        swipes,
        swipeIndex: swipes.length - 1,
      }
      recordPromptXray(xrayDraft, msg.id)
      await persist({ ...session, messages: msgs })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rewrite failed')
    } finally {
      setStreaming(false)
    }
  }

  const toggleMood = async (id: string) => {
    if (!session) return
    const current = session.activeSceneMoodIds ?? []
    const next = current.includes(id)
      ? current.filter((x) => x !== id)
      : [...current, id]
    await persist({ ...session, activeSceneMoodIds: next })
  }

  if (loading) {
    return <p className="p-4 text-sm text-anima-muted">Loading chat…</p>
  }
  if (!session || !persona) {
    return (
      <div className="space-y-3 p-4">
        <p className="text-sm text-anima-danger">Chat not found.</p>
        <Link to="/" className="text-anima-gold underline">
          Back home
        </Link>
      </div>
    )
  }

  const lastIndex = session.messages.length - 1

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] flex-col">
      {loreToast ? (
        <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-anima-panel px-3 py-1 text-xs text-anima-gold shadow">
          {loreToast}
        </div>
      ) : null}

      <header className="flex items-center gap-2 border-b border-anima-border px-3 py-2">
        <button
          type="button"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          onClick={() => navigate('/')}
          aria-label="Close"
        >
          <UiIcon icon={X} size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-anima-text">
            {title}
          </div>
          {isGroup ? (
            <div className="text-xs text-anima-muted">
              {participants.length} characters
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className={`relative rounded-full p-2 text-anima-gold hover:bg-anima-gold/10 ${
            memoryFolding ? 'animate-pulse' : ''
          }`}
          onClick={() => setMenu({ type: 'overflow' })}
          aria-label="Menu"
        >
          <UiIcon icon={MoreVertical} size={18} />
          {memoryFoldError ? (
            <span
              className="absolute right-1 top-1 h-2 w-2 rounded-full bg-anima-danger"
              aria-hidden
            />
          ) : null}
        </button>
      </header>

      <div
        ref={listRef}
        className="flex-1 space-y-3 overflow-y-auto px-3 py-3"
        onScroll={() => {
          const el = listRef.current
          if (!el) return
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight
          stickToBottomRef.current = distance < 80
        }}
      >
        {session.messages.map((message, index) => (
          <div
            key={message.id}
            id={`chat-msg-${message.id}`}
            className="space-y-3"
          >
            <MessageBubble
              message={message}
              index={index}
              isLast={index === lastIndex}
              persona={persona}
              participants={participants}
              onOpenMenu={() => setMenu({ type: 'message', index })}
              onSwipe={(delta) => void shiftSwipe(index, delta)}
              onRequestEdit={(title) => {
                setEditDraft(messageDisplayText(message))
                setMenu({ type: 'edit', index, title })
              }}
              onOpenCharacter={(id) => navigate(`/settings/characters/${id}`)}
              onOpenPersona={(id) => {
                if (!id || id === PLAIN_USER_PERSONA.id) {
                  navigate('/settings/personas')
                  return
                }
                navigate(`/settings/personas/${id}`)
              }}
            />
            {memorySyncDividerId === message.id ? (
              <div
                className="py-1 text-center text-[11px] tracking-wide text-anima-muted/80"
                role="separator"
                aria-label="Memory synced up to here"
              >
                — Memory synced up to here —
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {foldRetryFeedback === 'retrying' && !error ? (
        <div className="mx-3 mb-2 rounded-xl border border-anima-gold/30 bg-anima-gold/5 px-3 py-2 text-xs text-anima-gold">
          Retrying…
        </div>
      ) : null}
      {foldRetryFeedback === 'updated' && !error ? (
        <div className="mx-3 mb-2 rounded-xl border border-anima-gold/30 bg-anima-gold/5 px-3 py-2 text-xs text-anima-gold">
          Updated
        </div>
      ) : null}
      {(foldRetryFeedback === 'still_failed' || memoryFoldError) &&
      foldRetryFeedback !== 'retrying' &&
      foldRetryFeedback !== 'updated' &&
      !error ? (
        <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl border border-anima-danger/30 bg-anima-danger/5 px-3 py-2 text-xs text-anima-muted">
          <span className="min-w-0 truncate">
            {foldRetryFeedback === 'still_failed'
              ? 'Still failed'
              : 'Memory fold failed'}
            {memoryFoldError?.message ? `: ${memoryFoldError.message}` : ''}
          </span>
          {memoryFoldError?.retryable !== false ? (
            <button
              type="button"
              className="shrink-0 text-anima-gold underline"
              onClick={() => void summarizeNow({ fromRetry: true })}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="mx-3 mb-2 rounded-xl border border-anima-danger/40 bg-anima-danger/10 px-3 py-2 text-xs text-anima-danger">
          {error}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => setError('')}
          >
            dismiss
          </button>
        </div>
      ) : null}

      {/* Voice row */}
      <div className="flex gap-2 overflow-x-auto border-t border-anima-border px-3 py-2">
        <VoiceChip
          label={persona.name || 'You'}
          selected={voice.kind === 'you'}
          onClick={() => setVoice({ kind: 'you' })}
          onLongPress={() => setMenu({ type: 'you' })}
        />
        {participants.map((c) => (
          <VoiceChip
            key={c.id}
            label={c.name}
            selected={
              voice.kind === 'character' && voice.characterId === c.id
            }
            onClick={() => {
              if (isGroup && voice.kind === 'you') {
                void (async () => {
                  if (streaming) return
                  await streamAssistant({
                    session,
                    speakingAs: c,
                    excludeLastAssistant: false,
                  })
                })()
                return
              }
              setVoice({
                kind: 'character',
                characterId: c.id,
                guideMode:
                  voice.kind === 'character' && voice.characterId === c.id
                    ? voice.guideMode
                    : true,
              })
            }}
            onLongPress={() =>
              setVoice({
                kind: 'character',
                characterId: c.id,
                guideMode: true,
              })
            }
          />
        ))}
        {isGroup ? (
          <VoiceChip
            label="Group react"
            selected={false}
            onClick={() => setMenu({ type: 'groupReact' })}
          />
        ) : null}
      </div>

      {voice.kind === 'character' ? (
        <div className="flex gap-2 px-3 pb-1">
          <button
            type="button"
            className={
              !voice.guideMode
                ? 'rounded-full bg-anima-gold/20 px-2 py-0.5 text-[11px] text-anima-gold'
                : 'rounded-full px-2 py-0.5 text-[11px] text-anima-muted'
            }
            onClick={() => setVoice({ ...voice, guideMode: false })}
          >
            Write line
          </button>
          <button
            type="button"
            className={
              voice.guideMode
                ? 'rounded-full bg-anima-gold/20 px-2 py-0.5 text-[11px] text-anima-gold'
                : 'rounded-full px-2 py-0.5 text-[11px] text-anima-muted'
            }
            onClick={() => setVoice({ ...voice, guideMode: true })}
          >
            Guide AI
          </button>
        </div>
      ) : null}

      <div className="flex items-center gap-2 px-3 pb-1">
        <button
          type="button"
          className="rounded-full p-2 text-anima-gold"
          onClick={() => setMenu({ type: 'tools' })}
          title="Tools"
          aria-label="Tools"
        >
          <UiIcon icon={Plus} size={18} />
        </button>
        <button
          type="button"
          className="rounded-full p-2 text-anima-gold"
          onClick={() => setMenu({ type: 'moods' })}
          title="Scene moods"
          aria-label="Scene moods"
        >
          <UiIcon icon={Theater} size={18} />
        </button>
        <button
          type="button"
          className={
            directorOn
              ? 'inline-flex items-center gap-1.5 rounded-full bg-anima-gold px-2.5 py-1 text-xs font-medium text-black'
              : 'inline-flex items-center gap-1.5 rounded-full border border-anima-gold/40 px-2.5 py-1 text-xs text-anima-gold'
          }
          onClick={() => setDirectorOn((v) => !v)}
        >
          <UiIcon
            icon={Clapperboard}
            size={14}
            className={directorOn ? 'text-black' : 'text-anima-gold'}
          />
          Director
        </button>
        <button
          type="button"
          className="inline-flex items-center justify-center rounded-full bg-anima-gold p-2 text-black"
          onClick={() => void continueScene()}
          disabled={streaming}
          title="Continue scene"
          aria-label="Continue scene"
        >
          <UiIcon icon={Play} size={14} className="text-black" />
        </button>
      </div>

      <form
        onSubmit={(e) => void send(e)}
        className="flex items-end gap-2 px-3 pb-3"
      >
        <AutoGrowTextarea
          className="min-h-[44px] flex-1 rounded-2xl border border-anima-gold/40 bg-anima-panel px-3 py-2 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold"
          placeholder={
            directorOn
              ? 'Director note for next reply…'
              : voice.kind === 'character' && voice.guideMode
                ? `Guide ${participants.find((c) => c.id === voice.characterId)?.name ?? 'character'}…`
                : voice.kind === 'character'
                  ? `Write as ${participants.find((c) => c.id === voice.characterId)?.name ?? 'character'}…`
                  : isGroup
                    ? 'Message the group…'
                    : 'Message…'
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          minRows={1}
          maxRows={12}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              // desktop Enter-to-send when enabled — always allow Ctrl/Cmd+Enter
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault()
                void send()
              }
            }
          }}
        />
        {streaming ? (
          <button
            type="button"
            className="rounded-full bg-anima-danger px-3 py-3 text-sm text-white"
            onClick={() => nanoGptService.cancelActiveStream()}
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            className="inline-flex items-center justify-center rounded-full bg-anima-gold px-3 py-3 text-black"
            aria-label="Send"
          >
            <UiIcon icon={SendHorizontal} size={18} className="text-black" />
          </button>
        )}
      </form>

      {/* Menus / sheets (no Living World) */}
      {menu?.type === 'you' ? (
        <Sheet
          onClose={() => setMenu(null)}
          title={`Your next line (${persona?.name || 'You'})`}
        >
          <SheetButton
            label="Impersonate"
            subtitle="AI writes your next line as you."
            onClick={() => void impersonate()}
          />
          <SheetButton
            label="My line…"
            subtitle="Steer what you say or do — AI writes your message."
            onClick={() => setMenu({ type: 'myLine' })}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'myLine' ? (
        <Sheet onClose={() => setMenu(null)} title="My line…">
          <AutoGrowTextarea
            className="mb-3 w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed"
            placeholder="What you do or say next…"
            value={guideDraft}
            onChange={(e) => setGuideDraft(e.target.value)}
            minRows={3}
            maxRows={12}
          />
          <SheetButton
            label="Write my line"
            onClick={() =>
              void impersonate(
                guideDraft.trim() || PersonaGuideService.defaultInstruction,
              )
            }
          />
          <SheetButton
            label="Just write it (no steers)"
            onClick={() => void impersonate()}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'message' ? (
        <Sheet onClose={() => setMenu(null)} title="Message">
          {(() => {
            const msg = session.messages[menu.index]!
            const canRewind = menu.index < session.messages.length - 1
            const isLast = menu.index === session.messages.length - 1
            const isImpersonateBubble = msg.generationKind === 'impersonate'
            const canRegenAi =
              (!isUser(msg) && !isNarrator(msg)) || isImpersonateBubble
            const canSwipeNav = (msg.swipes?.length ?? 0) > 1
            const steer = msg.generationGuide?.trim()
            const steerHint = steer
              ? `Keeps your steer: ${steer.length <= 56 ? steer : `${steer.slice(0, 53)}…`}`
              : null
            return (
              <>
                <SheetButton
                  label="Delete"
                  subtitle="Remove only this message"
                  onClick={() => void deleteAt(menu.index)}
                />
                <SheetButton
                  label="Rewind to here"
                  subtitle={
                    canRewind
                      ? 'Delete every message after this one'
                      : 'Already the last message'
                  }
                  disabled={!canRewind}
                  onClick={() => void rewindTo(menu.index)}
                />
                {canRegenAi ? (
                  <SheetButton
                    label={
                      isGroupBeat(msg)
                        ? 'Regenerate group react'
                        : isImpersonateBubble
                          ? 'Regenerate my line'
                          : 'Regenerate'
                    }
                    subtitle={
                      steerHint ??
                      (isLast
                        ? isImpersonateBubble
                          ? 'Generate your line again'
                          : 'Generate this reply again'
                        : 'Removes later messages, then regenerates')
                    }
                    onClick={() => {
                      setMenu(null)
                      void regenerateAt(menu.index)
                    }}
                  />
                ) : null}
                {canRegenAi &&
                !isGroupBeat(msg) &&
                !isImpersonateBubble ? (
                  <SheetButton
                    label="Rewrite reply…"
                    subtitle="Shorten, expand, change mood, or custom"
                    onClick={() =>
                      setMenu({ type: 'rewrite', index: menu.index })
                    }
                  />
                ) : null}
                <div className="my-1 border-t border-anima-border/80" />
                <SheetButton
                  label="Branch from here"
                  subtitle="New chat with history up to this message"
                  onClick={() => void branchFrom(menu.index)}
                />
                {canSwipeNav ? (
                  <>
                    <SheetButton
                      label="Previous swipe"
                      subtitle={`Swipe ${(msg.swipeIndex ?? 0) + 1}/${msg.swipes!.length}`}
                      disabled={(msg.swipeIndex ?? 0) <= 0}
                      onClick={() => {
                        void shiftSwipe(menu.index, -1)
                        setMenu(null)
                      }}
                    />
                    <SheetButton
                      label="Next swipe"
                      disabled={
                        (msg.swipeIndex ?? 0) >= msg.swipes!.length - 1
                      }
                      onClick={() => {
                        void shiftSwipe(menu.index, 1)
                        setMenu(null)
                      }}
                    />
                  </>
                ) : null}
                <SheetButton
                  label="Paths"
                  subtitle="Brainstorm what you could do or say next"
                  onClick={() => void runPaths()}
                />
                {canRegenAi || isAssistant(msg) || isGroupBeat(msg) ? (
                  <SheetButton
                    label="Inspect prompt"
                    subtitle="What the AI saw for this reply (this tab only)"
                    onClick={() => {
                      const entry = session
                        ? getPromptXrayForMessage(session.id, msg.id)
                        : null
                      setMenu({
                        type: 'inspectPrompt',
                        entry,
                        messageId: msg.id,
                      })
                    }}
                  />
                ) : null}
              </>
            )
          })()}
        </Sheet>
      ) : null}

      {menu?.type === 'inspectPrompt' ? (
        <Sheet onClose={() => setMenu(null)} title="What the AI saw">
          {menu.entry ? (
            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl border border-anima-border bg-anima-panel p-3 text-xs leading-relaxed text-anima-text">
              {formatPromptXraySummary(menu.entry)}
            </pre>
          ) : (
            <p className="text-sm leading-relaxed text-anima-muted">
              No prompt snapshot for this message in this browser tab. X-Ray
              keeps only the last 25 turns in memory and clears on refresh —
              generate or regenerate a reply here to capture one.
            </p>
          )}
          <SheetButton label="Close" onClick={() => setMenu(null)} />
        </Sheet>
      ) : null}

      {menu?.type === 'rewrite' ? (
        <Sheet onClose={() => setMenu(null)} title="Rewrite reply">
          <AutoGrowTextarea
            className="mb-3 w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed"
            placeholder="How should this reply change?"
            value={guideDraft}
            onChange={(e) => setGuideDraft(e.target.value)}
            minRows={3}
            maxRows={12}
          />
          <SheetButton
            label="Rewrite"
            onClick={() =>
              void applyRewrite(
                menu.index,
                guideDraft.trim() || 'Rewrite this reply more vividly.',
              )
            }
          />
        </Sheet>
      ) : null}

      {menu?.type === 'paths' ? (
        <Sheet onClose={() => setMenu(null)} title="Paths">
          <input
            className="mb-2 w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm"
            placeholder="Steer these paths (optional)"
            value={pathDirection}
            onChange={(e) => setPathDirection(e.target.value)}
          />
          <SheetButton label="Refresh paths" onClick={() => void runPaths()} />
          <ul className="mt-2 space-y-2">
            {pathOptions.map((opt, i) => (
              <li key={i}>
                <label className="flex cursor-pointer gap-2 rounded-xl border border-anima-border px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={pathSelected.has(i)}
                    onChange={() =>
                      setPathSelected((prev) => {
                        const next = new Set(prev)
                        if (next.has(i)) next.delete(i)
                        else next.add(i)
                        return next
                      })
                    }
                  />
                  <button
                    type="button"
                    className="flex-1 text-left text-anima-text"
                    onClick={() => {
                      setDraft(opt)
                      setMenu(null)
                    }}
                  >
                    <RpRichText text={opt} />
                  </button>
                </label>
              </li>
            ))}
          </ul>
          {pathSelected.size > 1 ? (
            <SheetButton
              label="Combine selected"
              onClick={() => {
                const parts = [...pathSelected]
                  .sort((a, b) => a - b)
                  .map((i) => pathOptions[i]!)
                setDraft(parts.join('\n'))
                setMenu(null)
              }}
            />
          ) : null}
        </Sheet>
      ) : null}

      {menu?.type === 'moods' ? (
        <Sheet onClose={() => setMenu(null)} title="Scene moods">
          <div className="grid max-h-80 gap-2 overflow-y-auto">
            {SCENE_MOOD_PRESETS.map((mood) => {
              const on = (session.activeSceneMoodIds ?? []).includes(mood.id)
              return (
                <button
                  key={mood.id}
                  type="button"
                  className={
                    on
                      ? 'rounded-xl border border-anima-gold bg-anima-gold/15 px-3 py-2 text-left'
                      : 'rounded-xl border border-anima-border px-3 py-2 text-left'
                  }
                  onClick={() => void toggleMood(mood.id)}
                >
                  <div className="text-sm text-anima-text">{mood.name}</div>
                  <div className="text-xs text-anima-muted">
                    {mood.description}
                  </div>
                </button>
              )
            })}
          </div>
        </Sheet>
      ) : null}

      {menu?.type === 'tools' ? (
        <Sheet onClose={() => setMenu(null)} title="Composer tools">
          <SheetButton
            label="Narrator…"
            onClick={() => setMenu({ type: 'narrator' })}
          />
          <SheetButton
            label="Scene moods…"
            onClick={() => setMenu({ type: 'moods' })}
          />
          {isGroup ? (
            <SheetButton
              label="Group react…"
              onClick={() => setMenu({ type: 'groupReact' })}
            />
          ) : null}
        </Sheet>
      ) : null}

      {menu?.type === 'narrator' ? (
        <Sheet onClose={() => setMenu(null)} title="Narrator">
          <AutoGrowTextarea
            className="mb-3 w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed"
            placeholder="Scene / presence prose…"
            value={guideDraft}
            onChange={(e) => setGuideDraft(e.target.value)}
            minRows={4}
            maxRows={14}
          />
          <SheetButton
            label="Post narrator"
            onClick={() => void postNarrator(guideDraft)}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'groupReact' ? (
        <Sheet onClose={() => setMenu(null)} title="Group react">
          <SheetButton
            label="All cast react"
            onClick={() => void generateGroupBeat()}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'overflow' ? (
        <Sheet onClose={() => setMenu(null)} title="Chat">
          <SheetButton
            label="API & connection"
            onClick={() => {
              setMenu(null)
              navigate('/settings/api', {
                state: { returnTo: `/chat/${session.id}` },
              })
            }}
          />
          <SheetButton
            label={
              persona ? `Persona: ${persona.name}` : 'Switch persona'
            }
            onClick={() => {
              void personaService.loadPersonas().then((list) => {
                setPersonaList(list)
                setMenu({ type: 'personaPick' })
              })
            }}
          />
          <SheetButton
            label="Author's Note"
            onClick={() => {
              setNoteDraft(session.authorsNote ?? '')
              setMenu({ type: 'authorsNote' })
            }}
          />
          <SheetButton
            label={
              memoryFolding || foldRetryFeedback === 'retrying'
                ? 'Memory · folding…'
                : memoryFoldError
                  ? memoryFoldError.retryable
                    ? 'Memory · retry fold'
                    : 'Memory · open card'
                  : session.memoryV2
                    ? 'Memory'
                    : session.memorySummary?.trim()
                      ? 'Memory summary (set)'
                      : 'Memory summary'
            }
            subtitle={
              memoryFolding || foldRetryFeedback === 'retrying'
                ? 'Living Memory is updating quietly'
                : memoryFoldError
                  ? memoryFoldError.message
                  : undefined
            }
            onClick={() => {
              if (memoryFoldError?.retryable) {
                void summarizeNow({ fromRetry: true })
                return
              }
              setMenu({ type: 'memory' })
            }}
          />
          <SheetButton
            label="Summarize now"
            onClick={() => void summarizeNow()}
          />
          <SheetButton
            label="Context estimate"
            onClick={() => void showContextEstimate()}
          />
          <SheetButton
            label="Manage cast"
            onClick={() => {
              void characterService.loadCharacters().then((list) => {
                setAllCharacters(list)
                setMenu({ type: 'manageCast' })
              })
            }}
          />
          {isGroup ? (
            <SheetButton
              label={`Auto-reply: ${session.autoReply ? 'On' : 'Off'}`}
              subtitle="When on, sending also starts the next cast reply"
              onClick={() =>
                void persist({
                  ...session,
                  autoReply: !session.autoReply,
                })
              }
            />
          ) : null}
          <div className="my-1 border-t border-anima-border/80" />
          <SheetButton
            label="Open in Creation Center"
            onClick={() => void openInCreationCenter()}
          />
          <SheetButton label="Export chat" onClick={exportChat} />
          <SheetButton
            label="Import chat"
            onClick={() => {
              setMenu(null)
              importChatRef.current?.click()
            }}
          />
          <SheetButton
            label="Settings"
            onClick={() => {
              setMenu(null)
              navigate('/settings', {
                state: { returnTo: `/chat/${session.id}` },
              })
            }}
          />
          <input
            ref={importChatRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importChatFile(f)
            }}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'authorsNote' ? (
        <Sheet onClose={() => setMenu(null)} title="Author's Note">
          <p className="mb-2 text-xs text-anima-muted">
            Extra instructions for this chat only. Scene moods stack on top.
          </p>
          <AutoGrowTextarea
            className="mb-3 w-full rounded-xl border border-anima-border bg-anima-panel px-3 py-2 text-sm leading-relaxed"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            minRows={5}
            maxRows={16}
          />
          <SheetButton
            label="Save"
            onClick={() => {
              void persist({ ...session, authorsNote: noteDraft })
              setMenu(null)
            }}
          />
        </Sheet>
      ) : null}

      {menu?.type === 'memory' && persona ? (
        <MemoryCardSheet
          session={session}
          cast={participants}
          persona={persona}
          onSessionChange={setSession}
          onClose={() => setMenu(null)}
          onJumpToMessage={(messageId) => {
            stickToBottomRef.current = false
            window.requestAnimationFrame(() => {
              const el = document.getElementById(`chat-msg-${messageId}`)
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            })
          }}
        />
      ) : null}

      {menu?.type === 'personaPick' ? (
        <Sheet onClose={() => setMenu(null)} title="Persona for this chat">
          <SheetButton
            label={PLAIN_USER_PERSONA.name}
            subtitle="Minimal {{user}} — no card text"
            onClick={() => {
              void (async () => {
                const next = await persist({ ...session, personaId: null })
                setPersona(await personaService.resolveForChat(next.personaId))
                setMenu(null)
              })()
            }}
          />
          {personaList.map((p) => (
            <SheetButton
              key={p.id}
              label={p.name}
              subtitle={p.description?.slice(0, 80) || undefined}
              onClick={() => {
                void (async () => {
                  const next = await persist({ ...session, personaId: p.id })
                  setPersona(p)
                  void next
                  setMenu(null)
                })()
              }}
            />
          ))}
        </Sheet>
      ) : null}

      {menu?.type === 'manageCast' ? (
        <ManageCastSheet
          session={session}
          participants={participants}
          library={allCharacters}
          onClose={() => setMenu(null)}
          onError={setError}
          onSaved={async (next, members) => {
            setSession(next)
            setParticipants(members)
            setAllCharacters(await characterService.loadCharacters())
            if (
              voice.kind === 'character' &&
              !members.some((m) => m.id === voice.characterId)
            ) {
              setVoice({ kind: 'you' })
            }
          }}
        />
      ) : null}

      {menu?.type === 'contextEstimate' ? (
        <Sheet onClose={() => setMenu(null)} title="Context estimate">
          <ul className="space-y-2 px-1 py-1 text-sm text-anima-text">
            {menu.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Sheet>
      ) : null}

      {menu?.type === 'edit' ? (
        <SharedModalSheet
          title={menu.title}
          onClose={() => setMenu(null)}
          fillHeight
          flexBody
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl px-4 py-2 text-sm text-anima-muted"
                onClick={() => setMenu(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-xl bg-anima-gold px-4 py-2 text-sm font-medium text-black"
                onClick={() => {
                  const idx = menu.index
                  const msg = session.messages[idx]
                  if (!msg) {
                    setMenu(null)
                    return
                  }
                  const nextText = applySmartComposerPunctuation(
                    editDraft.trim(),
                  )
                  const msgs = [...session.messages]
                  const swipes = [...(msg.swipes ?? [msg.text])]
                  const swipeIndex = msg.swipeIndex ?? 0
                  if (swipes.length) swipes[swipeIndex] = nextText
                  msgs[idx] = {
                    ...msg,
                    text: nextText,
                    swipes: swipes.length ? swipes : undefined,
                  }
                  void persist({
                    ...session,
                    messages: msgs,
                    memoryV2: markDirtyIfCovered(
                      session.memoryV2,
                      session.messages,
                      msg.id,
                    ),
                  })
                  setMenu(null)
                }}
              >
                Save
              </button>
            </div>
          }
        >
          <StaticModalTextarea
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
          />
        </SharedModalSheet>
      ) : null}
    </div>
  )
}

function GroupReplySampling(
  sampling: Awaited<ReturnType<typeof settingsService.getSampling>>,
  count: number,
) {
  return {
    ...sampling,
    ...{
      maxTokens: Math.min(1400, Math.max(384, count * 160 + 128)),
      temperature: sampling.temperature > 0.78 ? 0.78 : sampling.temperature,
    },
  }
}

function VoiceChip({
  label,
  selected,
  onClick,
  onLongPress,
}: {
  label: string
  selected: boolean
  onClick: () => void
  onLongPress?: () => void
}) {
  const timer = useRef<number | null>(null)
  return (
    <button
      type="button"
      className={
        selected
          ? 'shrink-0 rounded-full bg-anima-gold px-3 py-1.5 text-xs font-medium text-black'
          : 'shrink-0 rounded-full border border-anima-gold/50 px-3 py-1.5 text-xs text-anima-gold'
      }
      onClick={onClick}
      onPointerDown={() => {
        if (!onLongPress) return
        timer.current = window.setTimeout(() => onLongPress(), 450)
      }}
      onPointerUp={() => {
        if (timer.current) window.clearTimeout(timer.current)
      }}
      onPointerLeave={() => {
        if (timer.current) window.clearTimeout(timer.current)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        onLongPress?.()
      }}
    >
      {label}
    </button>
  )
}

function MessageBubble({
  message,
  isLast,
  persona,
  participants,
  onOpenMenu,
  onSwipe,
  onRequestEdit,
  onOpenCharacter,
  onOpenPersona,
}: {
  message: ChatMessage
  index: number
  isLast: boolean
  persona: Persona
  participants: Character[]
  onOpenMenu: () => void
  onSwipe: (delta: number) => void
  onRequestEdit: (title: string) => void
  onOpenCharacter: (characterId: string) => void
  onOpenPersona: (personaId: string | null | undefined) => void
}) {
  const text = messageDisplayText(message)
  const swipes = message.swipes ?? [message.text]
  const swipeIndex = message.swipeIndex ?? 0

  if (isNarrator(message) || isDirector(message)) {
    return (
      <div className="mx-auto max-w-[90%]">
        <button
          type="button"
          className="w-full rounded-2xl border border-anima-border bg-anima-panel/80 px-4 py-3 text-center text-sm text-anima-muted"
          onClick={() =>
            onRequestEdit(isNarrator(message) ? 'Edit narrator' : 'Edit director')
          }
          onContextMenu={(e) => {
            e.preventDefault()
            onOpenMenu()
          }}
        >
          <div className="mb-1 text-[10px] uppercase tracking-wide text-anima-gold">
            {isNarrator(message) ? 'Narrator' : 'Director'}
          </div>
          <RpRichText text={text} />
        </button>
      </div>
    )
  }

  if (isGroupBeat(message)) {
    return (
      <div className="mx-auto max-w-[92%]">
        <div className="w-full rounded-2xl border border-anima-border bg-anima-panel px-4 py-3 text-left">
          <button
            type="button"
            className="mb-2 text-[10px] uppercase tracking-wide text-anima-gold"
            onContextMenu={(e) => {
              e.preventDefault()
              onOpenMenu()
            }}
            onClick={onOpenMenu}
          >
            Group react
          </button>
          <div className="space-y-2">
            {(message.beatLines ?? []).map((line) => {
              const char = participants.find((c) => c.id === line.speakerId)
              return (
                <div key={line.speakerId + line.text} className="flex gap-2">
                  <AnimaAvatar
                    fileName={char?.avatarFileName}
                    name={line.speakerName}
                    size={28}
                    onLongPress={
                      char
                        ? () => onOpenCharacter(char.id)
                        : undefined
                    }
                  />
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left text-sm"
                    onClick={onOpenMenu}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      onOpenMenu()
                    }}
                  >
                    <div className="text-xs text-anima-gold">
                      {line.speakerName}
                    </div>
                    <RpRichText text={line.text} />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  const user = isUser(message)
  const speaker =
    participants.find((c) => c.id === message.speakerId) ??
    (!user && participants.length === 1 ? participants[0] : undefined)
  const avatarName = user
    ? persona.name
    : speaker?.name || message.speakerName || '?'

  return (
    <div
      className={`flex items-end gap-2 ${user ? 'flex-row-reverse' : ''}`}
    >
      <AnimaAvatar
        fileName={user ? persona.avatarFileName : speaker?.avatarFileName}
        name={avatarName}
        size={36}
        onLongPress={
          user
            ? () => onOpenPersona(persona.id)
            : speaker
              ? () => onOpenCharacter(speaker.id)
              : undefined
        }
      />
      <div className={`max-w-[80%] ${user ? 'items-end' : ''}`}>
        <button
          type="button"
          className={chatBubbleClassName(user)}
          style={chatBubbleStyle(user)}
          onClick={() => onRequestEdit('Edit message')}
          onContextMenu={(e) => {
            e.preventDefault()
            onOpenMenu()
          }}
        >
          <RpRichText text={text} isUser={user} />
        </button>
        {(isAssistant(message) || (user && swipes.length > 1)) &&
        (isLast || swipes.length > 1) ? (
          <div className="mt-1 flex items-center gap-2 text-xs text-anima-gold">
            <button
              type="button"
              aria-label="Previous swipe"
              onClick={() => onSwipe(-1)}
            >
              <UiIcon icon={ChevronLeft} size={14} />
            </button>
            <span>
              {swipeIndex + 1}/{Math.max(swipes.length, 1)}
            </span>
            <button
              type="button"
              aria-label="Next swipe"
              onClick={() => onSwipe(1)}
            >
              <UiIcon icon={ChevronRight} size={14} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <SharedModalSheet title={title} onClose={onClose} size="md">
      {children}
    </SharedModalSheet>
  )
}

function SheetButton({
  label,
  subtitle,
  onClick,
  disabled,
}: {
  label: string
  subtitle?: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={
        disabled
          ? 'w-full rounded-xl px-3 py-3 text-left opacity-40'
          : 'w-full rounded-xl px-3 py-3 text-left hover:bg-white/5'
      }
      onClick={onClick}
    >
      <div className="text-sm text-anima-text">{label}</div>
      {subtitle ? (
        <div className="mt-0.5 text-xs text-anima-muted">{subtitle}</div>
      ) : null}
    </button>
  )
}
