import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Play,
  Settings,
} from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AiFieldChangesSheet } from '../components/AiFieldChangesSheet'
import { AutoGrowTextarea } from '../components/AutoGrowTextarea'
import { SettingsBackLink } from '../components/SettingsBackLink'
import {
  SharedModalSheet,
  StaticModalTextarea,
} from '../components/SharedModalSheet'
import { UiIcon } from '../components/UiIcon'
import { WorkshopMessageBody } from '../components/WorkshopMessageBody'
import { applySmartComposerPunctuation } from '../utils/textPunctuation'
import { copyText } from '../utils/clipboard'
import { readComposerDraft, writeComposerDraft } from '../utils/composerDraft'
import { pushReturnNav } from '../utils/settingsNav'
import { collapseUnchangedLines, diffLines } from '../utils/textDiff'
import type { Character } from '../models/character'
import {
  isAssistant,
  isUser,
  messageDisplayText,
  newMessageId,
  type ChatMessage,
} from '../models/chat'
import type { Lorebook, LorebookEntry } from '../models/lorebook'
import type { Persona } from '../models/persona'
import {
  emptyChatKit,
  type WorkshopChatKit,
  type WorldWorkshop,
} from '../models/workshop'
import {
  buildWorkshopStreamContext,
  generateWorkshopWorldSummary,
  maybeAutoUpdateWorkshopSummary,
} from '../services/creationCenterAi'
import {
  estimateWorkshopContext,
  type WorkshopContextEstimate,
} from '../services/contextEstimateService'
import {
  compareCharacterFields,
  comparePersonaFields,
  mergeCharacterChanges,
  mergePersonaChanges,
  type AiFieldChange,
} from '../services/aiFieldChanges'
import { runBuildCompletion, runCollaboratorCompletion } from '../services/aiRunHelpers'
import { characterService } from '../services/characterService'
import { chatService } from '../services/chatService'
import type { ChatMessageMap } from '../services/nanogptService'
import {
  NanoGptCancelledException,
  nanoGptService,
} from '../services/nanogptService'
import { personaService } from '../services/personaService'
import { settingsService } from '../services/settingsService'
import {
  newGlobalLorebookId,
  worldInfoService,
} from '../services/worldInfoService'
import { buildPlayWorldPlan } from '../services/workshopHubService'
import { seedMemoryFromWorkshop } from '../services/workshopMemorySeed'
import { archiveService } from '../services/archiveService'
import { workshopService } from '../services/workshopService'
import {
  buildCharacterDetectMessages,
  buildCharacterExportMessages,
  buildCharacterUpdateMessages,
  buildGapFillMessages,
  buildLorebookExportMessages,
  buildPersonaDetectMessages,
  buildPersonaExportMessages,
  buildPersonaUpdateMessages,
  buildPreExportChecklistMessages,
  CHARACTER_DETECT_RETRY_USER,
  CHARACTER_EXPORT_RETRY_USER,
  LOREBOOK_EXPORT_RETRY_USER,
  parseCharacterCandidatesJson,
  parseCharacterUpdateJson,
  parseChecklistJson,
  parseGapFillJson,
  parseLorebookJson,
  parsePersonaWorkshopJson,
  parseWorkshopCharacterJson,
  WORKSHOP_EXPORT_MIN_MAX_TOKENS,
  type LorebookGapSuggestion,
  type WorkshopCardMergeDepth,
  type WorkshopCharacterCandidate,
} from '../services/worldWorkshopBuilder'
import {
  CharacterPickSheet,
  CharacterReviewSheet,
  LorebookReviewSheet,
} from './workshopExportUi'
import {
  CastUpdatePickSheet,
  ChatKitSheet,
  GapChecklistSheet,
  GapFillPickSheet,
  StartRoleplaySheet,
} from './workshopPolishUi'

type ExportBusy =
  | ''
  | 'Exporting lorebook…'
  | 'Auditing lorebook gaps…'
  | 'Filling lore gaps…'
  | 'Detecting characters…'
  | 'Generating character…'
  | 'Updating cast…'
  | 'Detecting persona…'
  | 'Generating persona…'
  | 'Starting play…'
  | 'Saving…'

async function completeWithRetry(
  messages: ChatMessageMap[],
  parse: (raw: string) => unknown,
  retryUser: string,
  options?: { useBuildModel?: boolean; minMaxTokens?: number },
): Promise<string> {
  const run = (msgs: ChatMessageMap[]) =>
    options?.useBuildModel
      ? runBuildCompletion(msgs, { minMaxTokens: options.minMaxTokens })
      : runCollaboratorCompletion(msgs, {
          maxTokens: Math.max(
            options?.minMaxTokens ?? 0,
            WORKSHOP_EXPORT_MIN_MAX_TOKENS,
          ),
        })

  const first = await run(messages)
  try {
    parse(first)
    return first
  } catch {
    const retryMessages: ChatMessageMap[] = [
      ...messages,
      { role: 'assistant', content: first },
      { role: 'user', content: retryUser },
    ]
    const second = await run(retryMessages)
    parse(second)
    return second
  }
}

/** Update text (and current swipe slot when present) on a streamed or edited message. */
function applyAssistantText(msg: ChatMessage, text: string): ChatMessage {
  if (!msg.swipes) return { ...msg, text }
  const swipes = msg.swipes.slice()
  const idx = Math.min(Math.max(msg.swipeIndex ?? 0, 0), Math.max(swipes.length - 1, 0))
  swipes[idx] = text
  return { ...msg, text, swipes }
}

/** Revert an empty trailing assistant stub — or pop a failed new swipe back to the previous one. */
function rollbackEmptyAssistant(workshop: WorldWorkshop): WorldWorkshop {
  const last = workshop.messages[workshop.messages.length - 1]
  if (!last || !isAssistant(last)) return workshop
  if (last.swipes && last.swipes.length > 1) {
    const swipes = last.swipes.slice(0, -1)
    const swipeIndex = swipes.length - 1
    const restored: ChatMessage = {
      ...last,
      swipes,
      swipeIndex,
      text: swipes[swipeIndex] ?? '',
    }
    return {
      ...workshop,
      messages: [...workshop.messages.slice(0, -1), restored],
    }
  }
  return {
    ...workshop,
    messages: workshop.messages.slice(0, -1),
  }
}

export function WorkshopChatScreen() {
  const { workshopId } = useParams<{ workshopId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const draftKey = workshopId ? `anima:workshop_composer:${workshopId}` : ''
  const [workshop, setWorkshop] = useState<WorldWorkshop | null>(null)
  const [composer, setComposer] = useState(() => readComposerDraft(draftKey))
  const [error, setError] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [summaryFoldNote, setSummaryFoldNote] = useState('')
  const [showSummary, setShowSummary] = useState(false)
  const [showGuidance, setShowGuidance] = useState(false)
  const [showContextEstimate, setShowContextEstimate] = useState(false)
  const [contextEstimate, setContextEstimate] =
    useState<WorkshopContextEstimate | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [messageMenu, setMessageMenu] = useState<{
    index: number
    draft: string
  } | null>(null)
  const [actionMenuIndex, setActionMenuIndex] = useState<number | null>(null)
  const [fixReview, setFixReview] = useState<{
    index: number
    note: string
    before: string
    after: string
    previousSwipeIndex: number
    addedSwipeIndex: number
  } | null>(null)
  const [exportBusy, setExportBusy] = useState<ExportBusy>('')
  const [loreReview, setLoreReview] = useState<{
    book: Lorebook
    isUpdate: boolean
    existingId: string | null
  } | null>(null)
  const [charPick, setCharPick] = useState<{
    candidates: WorkshopCharacterCandidate[]
    libraryNames: Set<string>
  } | null>(null)
  const [charQueue, setCharQueue] = useState<{
    pending: WorkshopCharacterCandidate[]
    depth: WorkshopCardMergeDepth
    current: Character | null
    index: number
    total: number
  } | null>(null)
  const [gapChecklist, setGapChecklist] = useState<string[] | null>(null)
  const [gapFill, setGapFill] = useState<LorebookGapSuggestion[] | null>(null)
  const [showCastUpdate, setShowCastUpdate] = useState<Character[] | null>(null)
  const [showStartRoleplay, setShowStartRoleplay] = useState(false)
  const [showChatKit, setShowChatKit] = useState(false)
  const [playConfirmOpen, setPlayConfirmOpen] = useState(false)
  const [seedCanonOnPlay, setSeedCanonOnPlay] = useState(false)
  const [personaPick, setPersonaPick] = useState<{
    candidates: WorkshopCharacterCandidate[]
  } | null>(null)
  const [fieldReview, setFieldReview] = useState<
    | {
        kind: 'character'
        title: string
        before: Character
        candidate: Character
        changes: AiFieldChange[]
      }
    | {
        kind: 'persona'
        title: string
        before: Persona
        candidate: Persona
        changes: AiFieldChange[]
      }
    | null
  >(null)

  const reload = useCallback(async () => {
    if (!workshopId) return
    const found = await workshopService.getById(workshopId)
    if (!found) {
      setError('Workshop not found.')
      return
    }
    setWorkshop(found)
    await workshopService.setLastOpenedId(found.id)
  }, [workshopId])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    setComposer(readComposerDraft(draftKey))
  }, [draftKey])

  useEffect(() => {
    writeComposerDraft(draftKey, composer)
  }, [draftKey, composer])

  useEffect(() => {
    if (!workshop || streaming) return
    let cancelled = false
    void estimateWorkshopContext(workshop, composer)
      .then((est) => {
        if (!cancelled) setContextEstimate(est)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [workshop, composer, streaming])

  useEffect(() => {
    if (stickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    }
  }, [workshop?.messages])

  const persist = async (next: WorldWorkshop) => {
    const saved = await workshopService.upsert(next)
    setWorkshop(saved)
    return saved
  }

  const triggerAutoSummary = async (saved: WorldWorkshop) => {
    try {
      const res = await maybeAutoUpdateWorkshopSummary({ workshop: saved })
      if (!res) return
      const latest = (await workshopService.getById(saved.id)) ?? saved
      await persist({
        ...latest,
        worldSummary: res.worldSummary,
        worldSummaryUpdatedAtMessageCount:
          res.worldSummaryUpdatedAtMessageCount,
      })
      setSummaryFoldNote('World Summary updated from older turns')
      window.setTimeout(() => setSummaryFoldNote(''), 3000)
    } catch {
      // Quiet background fold — never interrupt the workshop
    }
  }

  const send = async () => {
    if (!workshop || streaming) return
    const text = applySmartComposerPunctuation(composer.trim())
    if (!text) return
    setError('')
    setComposer('')
    stickRef.current = true

    const userMsg: ChatMessage = {
      id: newMessageId(),
      role: 'user',
      text,
    }
    const assistantMsg: ChatMessage = {
      id: newMessageId(),
      role: 'assistant',
      text: '',
      swipes: [''],
      swipeIndex: 0,
    }
    let next: WorldWorkshop = {
      ...workshop,
      messages: [...workshop.messages, userMsg, assistantMsg],
    }
    setWorkshop(next)
    setStreaming(true)

    try {
      const ctx = await buildWorkshopStreamContext(next, {
        dropTrailingEmptyAssistant: true,
      })

      let assembled = ''
      for await (const chunk of nanoGptService.streamCompletion({
        model: ctx.model,
        sampling: ctx.sampling,
        messages: [{ role: 'system', content: ctx.system }, ...ctx.history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        const last = messages[messages.length - 1]!
        messages[messages.length - 1] = applyAssistantText(last, assembled)
        next = { ...next, messages }
        setWorkshop(next)
        if (stickRef.current) {
          bottomRef.current?.scrollIntoView({ behavior: 'auto' })
        }
      }
      const saved = await persist(next)
      void triggerAutoSummary(saved)
    } catch (e) {
      if (e instanceof NanoGptCancelledException) {
        if (next.messages[next.messages.length - 1]?.text.trim()) {
          await persist(next)
        } else {
          const trimmed = {
            ...next,
            messages: next.messages.slice(0, -1),
          }
          await persist(trimmed)
        }
      } else {
        setError(e instanceof Error ? e.message : 'Workshop reply failed')
        const rolled = {
          ...workshop,
          messages: [...workshop.messages, userMsg],
        }
        await persist(rolled)
      }
    } finally {
      setStreaming(false)
    }
  }

  const streamAssistantOnto = async (base: WorldWorkshop) => {
    let next: WorldWorkshop = base
    setStreaming(true)
    setError('')
    stickRef.current = true
    try {
      const ctx = await buildWorkshopStreamContext(next, {
        dropTrailingEmptyAssistant: true,
      })

      let assembled = ''
      for await (const chunk of nanoGptService.streamCompletion({
        model: ctx.model,
        sampling: ctx.sampling,
        messages: [{ role: 'system', content: ctx.system }, ...ctx.history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        const last = messages[messages.length - 1]!
        messages[messages.length - 1] = applyAssistantText(last, assembled)
        next = { ...next, messages }
        setWorkshop(next)
        if (stickRef.current) {
          bottomRef.current?.scrollIntoView({ behavior: 'auto' })
        }
      }
      const saved = await persist(next)
      void triggerAutoSummary(saved)
    } catch (e) {
      const rollback = rollbackEmptyAssistant(next)
      if (e instanceof NanoGptCancelledException) {
        if (next.messages[next.messages.length - 1]?.text.trim()) {
          await persist(next)
        } else {
          await persist(rollback)
        }
      } else {
        setError(e instanceof Error ? e.message : 'Workshop reply failed')
        await persist(rollback)
      }
    } finally {
      setStreaming(false)
    }
  }

  const openMessageEditor = (index: number) => {
    if (!workshop || streaming) return
    const msg = workshop.messages[index]
    if (!msg) return
    setMessageMenu({ index, draft: messageDisplayText(msg) })
  }

  const saveMessageEdit = async (regenerate: boolean) => {
    if (!workshop || !messageMenu) return
    const trimmed = applySmartComposerPunctuation(messageMenu.draft.trim())
    if (!trimmed) {
      setError('Message cannot be empty.')
      return
    }
    const index = messageMenu.index
    const original = workshop.messages[index]
    if (!original) return
    const messages = workshop.messages.slice()
    const swipes = [...(original.swipes ?? [original.text])]
    const swipeIndex = original.swipeIndex ?? 0
    if (swipes.length) swipes[swipeIndex] = trimmed
    messages[index] = {
      ...original,
      text: trimmed,
      swipes: original.swipes ? swipes : undefined,
    }
    setMessageMenu(null)

    if (regenerate && isUser(original)) {
      const truncated = messages.slice(0, index + 1)
      const assistantMsg: ChatMessage = {
        id: newMessageId(),
        role: 'assistant',
        text: '',
      }
      const next = {
        ...workshop,
        messages: [...truncated, assistantMsg],
      }
      setWorkshop(next)
      await streamAssistantOnto(next)
      return
    }

    await persist({ ...workshop, messages })
  }

  const deleteMessage = async (index: number) => {
    if (!workshop || streaming) return
    if (!window.confirm('Delete this message?')) return
    setMessageMenu(null)
    setActionMenuIndex(null)
    const messages = workshop.messages.filter((_, i) => i !== index)
    await persist({ ...workshop, messages })
  }

  const shiftSwipe = async (index: number, delta: number) => {
    if (!workshop) return
    const msg = workshop.messages[index]
    if (!msg || !isAssistant(msg)) return
    const swipes = msg.swipes ?? [msg.text]
    const nextIdx = (msg.swipeIndex ?? 0) + delta
    if (nextIdx < 0) return
    if (nextIdx >= swipes.length) {
      if (index !== workshop.messages.length - 1 || streaming) return
      const placeholder: ChatMessage = {
        ...msg,
        swipes: [...swipes, ''],
        swipeIndex: swipes.length,
        text: '',
      }
      const messages = workshop.messages.slice()
      messages[index] = placeholder
      const working = { ...workshop, messages }
      setWorkshop(working)
      await streamAssistantOnto(working)
      return
    }
    const messages = workshop.messages.slice()
    messages[index] = {
      ...msg,
      swipes,
      swipeIndex: nextIdx,
      text: swipes[nextIdx] ?? msg.text,
    }
    await persist({ ...workshop, messages })
  }

  const regenerateAt = async (index: number) => {
    if (!workshop || streaming) return
    const msg = workshop.messages[index]
    if (!msg || !isAssistant(msg)) return
    const trimmed: WorldWorkshop = {
      ...workshop,
      messages: [
        ...workshop.messages.slice(0, index),
        {
          ...msg,
          text: '',
          swipes: [''],
          swipeIndex: 0,
        },
      ],
    }
    setWorkshop(trimmed)
    await streamAssistantOnto(trimmed)
  }

  const rewindTo = async (index: number) => {
    if (!workshop || streaming) return
    if (index >= workshop.messages.length - 1) return
    if (!window.confirm('Delete all messages after this one?')) return
    setActionMenuIndex(null)
    await persist({
      ...workshop,
      messages: workshop.messages.slice(0, index + 1),
    })
  }

  const continueReply = async () => {
    if (!workshop || streaming) return
    const last = workshop.messages[workshop.messages.length - 1]
    if (!last || !isUser(last)) return
    setComposer('')
    // reuse send path with empty user — nudge continue
    const assistantMsg: ChatMessage = {
      id: newMessageId(),
      role: 'assistant',
      text: '',
      swipes: [''],
      swipeIndex: 0,
    }
    let next: WorldWorkshop = {
      ...workshop,
      messages: [...workshop.messages, assistantMsg],
    }
    setWorkshop(next)
    setStreaming(true)
    setError('')
    stickRef.current = true
    try {
      const ctx = await buildWorkshopStreamContext(next, {
        dropTrailingEmptyAssistant: true,
      })
      const history = [
        ...ctx.history,
        {
          role: 'user',
          content: 'Continue from where you left off. Short delta preferred.',
        },
      ]
      let assembled = ''
      for await (const chunk of nanoGptService.streamCompletion({
        model: ctx.model,
        sampling: ctx.sampling,
        messages: [{ role: 'system', content: ctx.system }, ...history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        const lastMsg = messages[messages.length - 1]!
        messages[messages.length - 1] = applyAssistantText(lastMsg, assembled)
        next = { ...next, messages }
        setWorkshop(next)
      }
      const saved = await persist(next)
      void triggerAutoSummary(saved)
    } catch (e) {
      if (!(e instanceof NanoGptCancelledException)) {
        setError(e instanceof Error ? e.message : 'Continue failed')
      }
      await persist(workshop)
    } finally {
      setStreaming(false)
    }
  }

  /** Rewrite the latest assistant bubble as a new swipe from a short fix note, then show a diff review. */
  const fixLast = async () => {
    if (!workshop || streaming) return
    let lastAssistantIndex = -1
    for (let i = workshop.messages.length - 1; i >= 0; i--) {
      if (isAssistant(workshop.messages[i]!)) {
        lastAssistantIndex = i
        break
      }
    }
    if (lastAssistantIndex < 0) {
      setError('No AI reply to fix yet.')
      return
    }
    const note = window
      .prompt(
        'Fix last — short correction note (saves as a new swipe):',
        '',
      )
      ?.trim()
    if (!note) return

    const target = workshop.messages[lastAssistantIndex]!
    const previousText = messageDisplayText(target)
    const previousSwipeIndex = target.swipeIndex ?? 0
    const existingSwipes = target.swipes ?? [target.text]
    const addedSwipeIndex = existingSwipes.length
    const placeholder: ChatMessage = {
      ...target,
      swipes: [...existingSwipes, ''],
      swipeIndex: addedSwipeIndex,
      text: '',
    }

    setStreaming(true)
    setError('')
    stickRef.current = true
    let assembled = ''
    let next: WorldWorkshop = {
      ...workshop,
      messages: workshop.messages.map((m, i) =>
        i === lastAssistantIndex ? placeholder : m,
      ),
    }
    setWorkshop(next)
    try {
      const prefix = workshop.messages.slice(0, lastAssistantIndex)
      const ctx = await buildWorkshopStreamContext({
        ...workshop,
        messages: prefix,
      })
      const history = [
        ...ctx.history,
        {
          role: 'assistant',
          content: previousText,
        },
        {
          role: 'user',
          content:
            `Apply this correction to your previous reply. Rewrite the whole reply in place — ` +
            `do not add a new message or preamble. Correction: ${note}`,
        },
      ]

      for await (const chunk of nanoGptService.streamCompletion({
        model: ctx.model,
        sampling: ctx.sampling,
        messages: [{ role: 'system', content: ctx.system }, ...history],
      })) {
        assembled += chunk
        const messages = next.messages.slice()
        messages[lastAssistantIndex] = applyAssistantText(placeholder, assembled)
        next = { ...next, messages }
        setWorkshop(next)
      }
      await persist(next)
      setFixReview({
        index: lastAssistantIndex,
        note,
        before: previousText,
        after: assembled,
        previousSwipeIndex,
        addedSwipeIndex,
      })
    } catch (e) {
      if (e instanceof NanoGptCancelledException && assembled.trim()) {
        await persist(next)
        setFixReview({
          index: lastAssistantIndex,
          note,
          before: previousText,
          after: assembled,
          previousSwipeIndex,
          addedSwipeIndex,
        })
      } else {
        setWorkshop(workshop)
        if (!(e instanceof NanoGptCancelledException)) {
          setError(e instanceof Error ? e.message : 'Fix last failed')
        }
      }
    } finally {
      setStreaming(false)
    }
  }

  const revertFixReview = async () => {
    if (!workshop || !fixReview) return
    const msg = workshop.messages[fixReview.index]
    if (msg && isAssistant(msg) && msg.swipes) {
      const swipes = msg.swipes.filter((_, i) => i !== fixReview.addedSwipeIndex)
      const safeIndex = Math.min(
        Math.max(fixReview.previousSwipeIndex, 0),
        Math.max(swipes.length - 1, 0),
      )
      const messages = workshop.messages.slice()
      messages[fixReview.index] = {
        ...msg,
        swipes: swipes.length > 0 ? swipes : undefined,
        swipeIndex: safeIndex,
        text: swipes[safeIndex] ?? fixReview.before,
      }
      await persist({ ...workshop, messages })
    }
    setFixReview(null)
  }

  const rename = async () => {
    if (!workshop) return
    const title = window.prompt('Workshop title', workshop.title)?.trim()
    if (!title) return
    await persist({ ...workshop, title })
  }

  const saveSummary = async (summary: string) => {
    if (!workshop) return
    await persist({ ...workshop, worldSummary: summary })
    setShowSummary(false)
  }

  const hasExportSource = (w: WorldWorkshop) =>
    w.messages.some((m) => messageDisplayText(m).trim()) ||
    !!w.exportedLorebookId ||
    !!(w.worldSummary?.trim())

  const resolveLinkedLore = async (w: WorldWorkshop) => {
    if (!w.exportedLorebookId) return null
    return worldInfoService.getById(w.exportedLorebookId)
  }

  const resolveCast = async (w: WorldWorkshop): Promise<Character[]> => {
    const all = await characterService.loadCharacters()
    const linked = await characterService.getByIds(w.linkedCharacterIds)
    const bySource = all.filter((c) => c.sourceWorkshopId === w.id)
    const map = new Map<string, Character>()
    for (const c of [...linked, ...bySource]) map.set(c.id, c)
    return [...map.values()]
  }

  const runLorebookExport = async (seeds: LorebookEntry[] = []) => {
    if (!workshop) return
    setError('')
    setExportBusy('Exporting lorebook…')
    try {
      const linked = await resolveLinkedLore(workshop)
      if (workshop.exportedLorebookId && !linked) {
        throw new Error(
          'Linked lorebook is missing from the library. Clear the link or restore the book, then try again.',
        )
      }
      const cast = await resolveCast(workshop)
      const collab = await settingsService.getCollaboratorSettings()
      const messages = buildLorebookExportMessages({
        conversation: workshop.messages,
        guidanceNote: collab.guidanceNote,
        sourceLorebook: linked?.book ?? null,
        worldSummary: workshop.worldSummary,
        workshopCast: cast,
        seedEntries: seeds,
      })
      const raw = await completeWithRetry(
        messages,
        (text) => parseLorebookJson(text, cast),
        LOREBOOK_EXPORT_RETRY_USER,
        { minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS },
      )
      const book = parseLorebookJson(raw, cast)
      setLoreReview({
        book,
        isUpdate: !!linked,
        existingId: linked?.id ?? null,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lorebook export failed')
    } finally {
      setExportBusy('')
    }
  }

  const exportLorebook = async () => {
    if (!workshop || exportBusy || streaming) return
    if (!hasExportSource(workshop)) {
      setError('Chat a bit first (or add a world summary), then Create lorebook.')
      return
    }
    const linked = await resolveLinkedLore(workshop)
    if (workshop.exportedLorebookId && !linked) {
      setError(
        'Linked lorebook is missing from the library. Clear the link or restore the book, then try again.',
      )
      return
    }
    // Gap audit only on first create
    if (!linked) {
      setError('')
      setExportBusy('Auditing lorebook gaps…')
      try {
        const raw = await completeWithRetry(
          buildPreExportChecklistMessages({
            conversation: workshop.messages,
            sourceLorebook: null,
            worldSummary: workshop.worldSummary,
          }),
          parseChecklistJson,
          'Reply with ONLY JSON: {"items":["…"]}. Empty items if ready.',
          { minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS },
        )
        const items = parseChecklistJson(raw)
        if (items.length) {
          setGapChecklist(items)
          return
        }
      } catch {
        // If audit fails, continue to export
      } finally {
        setExportBusy('')
      }
    }
    await runLorebookExport([])
  }

  const fillGapsFromChecklist = async () => {
    if (!workshop || !gapChecklist?.length) return
    const gaps = gapChecklist
    setGapChecklist(null)
    setExportBusy('Filling lore gaps…')
    setError('')
    try {
      const cast = await resolveCast(workshop)
      const linked = await resolveLinkedLore(workshop)
      const raw = await completeWithRetry(
        buildGapFillMessages({
          conversation: workshop.messages,
          gaps,
          sourceLorebook: linked?.book ?? null,
          worldSummary: workshop.worldSummary,
          workshopCast: cast,
        }),
        parseGapFillJson,
        'Reply with ONLY gap-fill JSON using the suggestions schema.',
        { minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS },
      )
      const suggestions = parseGapFillJson(raw)
      if (!suggestions.length) {
        await runLorebookExport([])
        return
      }
      setGapFill(suggestions)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gap fill failed')
    } finally {
      setExportBusy('')
    }
  }

  const confirmLorebookSave = async () => {
    if (!workshop || !loreReview) return
    setExportBusy('Saving…')
    setError('')
    try {
      const id = loreReview.existingId ?? newGlobalLorebookId()
      await worldInfoService.upsert({
        id,
        enabled: true,
        book: loreReview.book,
      })
      const titleFromBook = loreReview.book.name.trim()
      const next: WorldWorkshop = {
        ...workshop,
        chatKit: workshop.chatKit ?? emptyChatKit(),
        exportedLorebookId: id,
        includeLinkedLorebookInPrompt: false,
        lorebookUpdatedAtMessageCount: workshop.messages.length,
        title:
          !loreReview.isUpdate && titleFromBook
            ? titleFromBook
            : workshop.title,
      }
      await persist(next)
      setLoreReview(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save lorebook')
    } finally {
      setExportBusy('')
    }
  }

  const createCharacters = async () => {
    if (!workshop || exportBusy || streaming) return
    if (!hasExportSource(workshop)) {
      setError('Chat a bit first, then Create AI characters.')
      return
    }
    setError('')
    setExportBusy('Detecting characters…')
    try {
      const linked = await resolveLinkedLore(workshop)
      if (workshop.exportedLorebookId && !linked) {
        throw new Error(
          'Linked lorebook is missing. Fix or clear the link before creating characters.',
        )
      }
      const cast = await resolveCast(workshop)
      const build = await settingsService.getCharacterBuildSettings()
      const sourceLorebook =
        workshop.includeLinkedLorebookInPrompt && linked
          ? linked.book
          : null
      const messages = buildCharacterDetectMessages({
        conversation: workshop.messages,
        buildPromptNote: build.promptNote,
        sourceLorebook,
        existingCast: cast,
      })
      const raw = await completeWithRetry(
        messages,
        parseCharacterCandidatesJson,
        CHARACTER_DETECT_RETRY_USER,
        {
          useBuildModel: true,
          minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
        },
      )
      const candidates = parseCharacterCandidatesJson(raw)
      if (!candidates.length) {
        setError('No new playable characters found in this workshop yet.')
        return
      }
      const library = await characterService.loadCharacters()
      const libraryNames = new Set(
        library.map((c) => c.name.trim().toLowerCase()).filter(Boolean),
      )
      setCharPick({ candidates, libraryNames })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Character detection failed')
    } finally {
      setExportBusy('')
    }
  }

  const generateNextCharacter = async (
    pending: WorkshopCharacterCandidate[],
    depth: WorkshopCardMergeDepth,
    index: number,
    total: number,
  ) => {
    if (!workshop) return
    if (!pending.length) {
      setCharQueue(null)
      return
    }
    const [head, ...rest] = pending
    setExportBusy('Generating character…')
    setError('')
    try {
      const linked = await resolveLinkedLore(workshop)
      const build = await settingsService.getCharacterBuildSettings()
      const sourceLorebook =
        workshop.includeLinkedLorebookInPrompt && linked
          ? linked.book
          : null
      const messages = buildCharacterExportMessages({
        conversation: workshop.messages,
        characterName: head!.name,
        characterSummary: head!.summary,
        buildPromptNote: build.promptNote,
        sourceLorebook,
        mergeDepth: depth,
      })
      const raw = await completeWithRetry(
        messages,
        (text) =>
          parseWorkshopCharacterJson(text, { fallbackName: head!.name }),
        CHARACTER_EXPORT_RETRY_USER,
        {
          useBuildModel: true,
          minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
        },
      )
      const character = parseWorkshopCharacterJson(raw, {
        fallbackName: head!.name,
      })
      character.sourceWorkshopId = workshop.id
      setCharQueue({
        pending: rest,
        depth,
        current: character,
        index,
        total,
      })
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : `Failed to generate ${head?.name ?? 'character'}`,
      )
      // Continue with remaining candidates if any
      if (rest.length) {
        await generateNextCharacter(rest, depth, index + 1, total)
      } else {
        setCharQueue(null)
      }
    } finally {
      setExportBusy('')
    }
  }

  const startCharacterGeneration = (
    selected: WorkshopCharacterCandidate[],
    depth: WorkshopCardMergeDepth,
  ) => {
    setCharPick(null)
    void generateNextCharacter(selected, depth, 0, selected.length)
  }

  const saveReviewedCharacter = async () => {
    if (!workshop || !charQueue?.current) return
    setExportBusy('Saving…')
    setError('')
    try {
      const saved = await characterService.upsert(charQueue.current)
      const linked = workshop.linkedCharacterIds.includes(saved.id)
        ? workshop.linkedCharacterIds
        : [...workshop.linkedCharacterIds, saved.id]
      const next = await persist({
        ...workshop,
        linkedCharacterIds: linked,
      })
      void next
      const { pending, depth, index, total } = charQueue
      setCharQueue(null)
      if (pending.length) {
        await generateNextCharacter(pending, depth, index + 1, total)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save character')
    } finally {
      setExportBusy('')
    }
  }

  const skipReviewedCharacter = async () => {
    if (!charQueue) return
    const { pending, depth, index, total } = charQueue
    setCharQueue(null)
    if (pending.length) {
      await generateNextCharacter(pending, depth, index + 1, total)
    }
  }

  const openCastUpdate = async () => {
    if (!workshop) return
    const cast = await resolveCast(workshop)
    if (!cast.length) {
      setError('No linked cast yet. Create AI characters first.')
      return
    }
    setShowCastUpdate(cast)
  }

  const runCastUpdate = async (
    character: Character,
    depth: WorkshopCardMergeDepth,
  ) => {
    if (!workshop) return
    setShowCastUpdate(null)
    setExportBusy('Updating cast…')
    setError('')
    try {
      const linked = await resolveLinkedLore(workshop)
      const build = await settingsService.getCharacterBuildSettings()
      const sourceLorebook =
        workshop.includeLinkedLorebookInPrompt && linked
          ? linked.book
          : null
      const raw = await completeWithRetry(
        buildCharacterUpdateMessages({
          conversation: workshop.messages,
          existing: character,
          buildPromptNote: build.promptNote,
          sourceLorebook,
          mergeDepth: depth,
        }),
        (text) => parseCharacterUpdateJson(text, character),
        CHARACTER_EXPORT_RETRY_USER,
        {
          useBuildModel: true,
          minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
        },
      )
      const candidate = parseCharacterUpdateJson(raw, character)
      candidate.sourceWorkshopId = workshop.id
      const changes = compareCharacterFields(character, candidate)
      if (!changes.length) {
        setError('No cast field changes from update.')
        return
      }
      setFieldReview({
        kind: 'character',
        title: `Update ${character.name}`,
        before: character,
        candidate,
        changes,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cast update failed')
    } finally {
      setExportBusy('')
    }
  }

  const createOrUpdatePersona = async (mode: 'create' | 'update') => {
    if (!workshop || exportBusy || streaming) return
    if (!hasExportSource(workshop)) {
      setError('Chat a bit first, then create/update persona.')
      return
    }
    setError('')
    if (mode === 'update') {
      if (!workshop.linkedPersonaId) {
        setError('No linked persona yet — Create my persona first.')
        return
      }
      setExportBusy('Generating persona…')
      try {
        const existing = await personaService.getById(workshop.linkedPersonaId)
        if (!existing) throw new Error('Linked persona missing from library.')
        const linked = await resolveLinkedLore(workshop)
        const build = await settingsService.getCharacterBuildSettings()
        const sourceLorebook =
          workshop.includeLinkedLorebookInPrompt && linked
            ? linked.book
            : null
        const depth: WorkshopCardMergeDepth = window.confirm(
          'Add more workshop details? (Cancel = Standard update)',
        )
          ? 'enrich'
          : 'standard'
        const raw = await completeWithRetry(
          buildPersonaUpdateMessages({
            conversation: workshop.messages,
            existing,
            buildPromptNote: build.personaPromptNote,
            sourceLorebook,
            worldSummary: workshop.worldSummary,
            mergeDepth: depth,
          }),
          (text) =>
            parsePersonaWorkshopJson(text, {
              preferredId: existing.id,
              original: existing,
            }),
          'Reply with ONLY one persona JSON object.',
          {
            useBuildModel: true,
            minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
          },
        )
        const candidate = parsePersonaWorkshopJson(raw, {
          preferredId: existing.id,
          original: existing,
        })
        candidate.sourceWorkshopId = workshop.id
        const changes = comparePersonaFields(existing, candidate)
        if (!changes.length) {
          setError('No persona field changes from update.')
          return
        }
        setFieldReview({
          kind: 'persona',
          title: 'Update my persona',
          before: existing,
          candidate,
          changes,
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Persona update failed')
      } finally {
        setExportBusy('')
      }
      return
    }

    setExportBusy('Detecting persona…')
    try {
      const cast = await resolveCast(workshop)
      const linked = await resolveLinkedLore(workshop)
      const build = await settingsService.getCharacterBuildSettings()
      const sourceLorebook =
        workshop.includeLinkedLorebookInPrompt && linked
          ? linked.book
          : null
      const raw = await completeWithRetry(
        buildPersonaDetectMessages({
          conversation: workshop.messages,
          buildPromptNote: build.personaPromptNote,
          sourceLorebook,
          existingCast: cast,
        }),
        parseCharacterCandidatesJson,
        CHARACTER_DETECT_RETRY_USER,
        {
          useBuildModel: true,
          minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
        },
      )
      const candidates = parseCharacterCandidatesJson(raw)
      if (!candidates.length) {
        setError('No player persona identity found yet.')
        return
      }
      setPersonaPick({ candidates })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Persona detection failed')
    } finally {
      setExportBusy('')
    }
  }

  const generatePersonaFromPick = async (
    candidate: WorkshopCharacterCandidate,
    depth: WorkshopCardMergeDepth,
  ) => {
    if (!workshop) return
    setPersonaPick(null)
    setExportBusy('Generating persona…')
    setError('')
    try {
      const linked = await resolveLinkedLore(workshop)
      const build = await settingsService.getCharacterBuildSettings()
      const sourceLorebook =
        workshop.includeLinkedLorebookInPrompt && linked
          ? linked.book
          : null
      const raw = await completeWithRetry(
        buildPersonaExportMessages({
          conversation: workshop.messages,
          personaName: candidate.name,
          personaSummary: candidate.summary,
          buildPromptNote: build.personaPromptNote,
          sourceLorebook,
          mergeDepth: depth,
        }),
        (text) =>
          parsePersonaWorkshopJson(text, { fallbackName: candidate.name }),
        'Reply with ONLY one persona JSON object.',
        {
          useBuildModel: true,
          minMaxTokens: WORKSHOP_EXPORT_MIN_MAX_TOKENS,
        },
      )
      const generated = parsePersonaWorkshopJson(raw, {
        fallbackName: candidate.name,
      })
      generated.sourceWorkshopId = workshop.id
      const emptyBefore: Persona = {
        id: generated.id,
        name: candidate.name,
        description: '',
        appearance: '',
        personality: '',
        background: '',
        goals: '',
      }
      const changes = comparePersonaFields(emptyBefore, generated)
      setFieldReview({
        kind: 'persona',
        title: 'Create my persona',
        before: emptyBefore,
        candidate: generated,
        changes: changes.length
          ? changes
          : [
              {
                label: 'Name',
                before: '',
                after: generated.name,
              },
            ],
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Persona create failed')
    } finally {
      setExportBusy('')
    }
  }

  const applyFieldReview = async (selected: AiFieldChange[]) => {
    if (!workshop || !fieldReview) return
    setExportBusy('Saving…')
    try {
      if (fieldReview.kind === 'character') {
        const merged = mergeCharacterChanges(
          fieldReview.before,
          fieldReview.candidate,
          selected,
        )
        merged.sourceWorkshopId = workshop.id
        const saved = await characterService.upsert(merged)
        const linked = workshop.linkedCharacterIds.includes(saved.id)
          ? workshop.linkedCharacterIds
          : [...workshop.linkedCharacterIds, saved.id]
        await persist({ ...workshop, linkedCharacterIds: linked })
      } else {
        const merged = mergePersonaChanges(
          fieldReview.before,
          fieldReview.candidate,
          selected,
        )
        merged.sourceWorkshopId = workshop.id
        const saved = await personaService.upsert(merged)
        await persist({ ...workshop, linkedPersonaId: saved.id })
      }
      setFieldReview(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not apply changes')
    } finally {
      setExportBusy('')
    }
  }

  const saveChatKit = async (kit: WorkshopChatKit) => {
    if (!workshop) return
    await persist({ ...workshop, chatKit: kit })
    setShowChatKit(false)
  }

  const playThisWorld = async (options: { seedCanon?: boolean } = {}) => {
    if (!workshop || exportBusy || streaming) return
    setPlayConfirmOpen(false)
    setError('')
    setExportBusy('Starting play…')
    try {
      const allCharacters = await characterService.loadCharacters()
      const linked = await resolveLinkedLore(workshop)
      const plan = buildPlayWorldPlan({
        workshop,
        allCharacters,
        linkedLorebook: linked,
      })
      if (!plan.characters.length) {
        throw new Error(
          'No characters linked yet. Use Create AI characters (menu), then Play this world.',
        )
      }
      const persona = await personaService.resolveForChat(plan.personaId)
      const memoryV2 = options.seedCanon
        ? seedMemoryFromWorkshop({
            worldSummary: workshop.worldSummary ?? '',
            cast: plan.characters,
            personaName: persona.name,
          })
        : undefined
      if (plan.characters.length === 1) {
        let session = await chatService.startNewChat(plan.characters[0]!, {
          userName: persona.name,
          personaId: plan.personaId ?? persona.id,
          lorebookIds: plan.lorebookIds ?? undefined,
          sourceWorkshopId: plan.sourceWorkshopId,
        })
        session = await chatService.saveChat({
          ...session,
          authorsNote: plan.authorsNote || session.authorsNote,
          autoReply: plan.autoReply,
          lorebookIds: plan.lorebookIds ?? session.lorebookIds,
          ...(memoryV2 ? { memoryV2 } : {}),
        })
        navigate(`/chat/${session.id}`)
        return
      }
      let session = await chatService.startGroupChat(plan.characters, {
        userName: persona.name,
        personaId: plan.personaId ?? persona.id,
        authorsNote: plan.authorsNote,
        autoReply: plan.autoReply,
        lorebookIds: plan.lorebookIds ?? undefined,
        title: plan.title ?? undefined,
        sourceWorkshopId: plan.sourceWorkshopId,
      })
      if (memoryV2) {
        session = await chatService.saveChat({ ...session, memoryV2 })
      }
      navigate(`/chat/${session.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Play this world failed')
    } finally {
      setExportBusy('')
    }
  }

  if (!workshop && !error) {
    return <p className="px-4 text-sm text-anima-muted">Loading…</p>
  }
  if (!workshop) {
    return (
      <div className="space-y-3 px-4">
        <Link
          to="/settings/creation-center"
          className="inline-flex items-center gap-1.5 text-anima-gold"
        >
          <UiIcon icon={ArrowLeft} size={16} />
          Creation Center
        </Link>
        <p className="text-sm text-anima-danger">{error}</p>
      </div>
    )
  }

  const lastIsUser =
    workshop.messages.length > 0 &&
    isUser(workshop.messages[workshop.messages.length - 1]!)

  return (
    <div className="flex h-full min-h-0 flex-col px-4">
      <div className="shrink-0 border-b border-anima-border bg-anima-bg pb-2 pt-3">
        <header className="flex items-center gap-2">
          <SettingsBackLink fallback="/settings/creation-center" />
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => void rename()}
          >
            <h1 className="truncate text-lg font-semibold text-anima-text">
              {workshop.title}
            </h1>
            <p className="text-[10px] text-anima-muted">
              Creation Center · tap title to rename
            </p>
          </button>
          <button
            type="button"
            disabled={!!exportBusy || streaming}
            className="rounded-full border border-anima-gold/50 px-2.5 py-1.5 text-xs font-medium text-anima-gold disabled:opacity-40"
            onClick={() => setPlayConfirmOpen(true)}
            title="Play this world"
          >
            Play
          </button>
          <Link
            to="/settings/creation-center/ai"
            state={pushReturnNav(
              location.state,
              `/settings/creation-center/${workshop.id}`,
            )}
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            aria-label="Creation Center AI settings"
            title="Creation Center AI"
          >
            <UiIcon icon={Settings} size={18} />
          </Link>
          <button
            type="button"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Menu"
          >
            <UiIcon icon={MoreVertical} size={18} />
          </button>
        </header>

        {menuOpen ? (
          <div className="mt-2 max-h-[50vh] overflow-y-auto rounded-xl border border-anima-border bg-anima-surface">
            <Link
              to="/settings/api"
              state={pushReturnNav(
                location.state,
                `/settings/creation-center/${workshop.id}`,
              )}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => setMenuOpen(false)}
            >
              API &amp; connection
            </Link>
            <Link
              to="/settings/creation-center/ai"
              state={pushReturnNav(
                location.state,
                `/settings/creation-center/${workshop.id}`,
              )}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => setMenuOpen(false)}
            >
              Creation Center AI…
            </Link>
            <Link
              to="/settings"
              state={pushReturnNav(
                location.state,
                `/settings/creation-center/${workshop.id}`,
              )}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => setMenuOpen(false)}
            >
              Settings
            </Link>
            <button
              type="button"
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => {
                setMenuOpen(false)
                setShowContextEstimate(true)
              }}
            >
              Context estimate
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => {
                setMenuOpen(false)
                setShowSummary(true)
              }}
            >
              World summary…
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => {
                setMenuOpen(false)
                setShowGuidance(true)
              }}
            >
              Workshop guidance…
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => {
                setMenuOpen(false)
                void persist({ ...workshop, pinned: !workshop.pinned })
              }}
            >
              {workshop.pinned ? 'Unpin workshop' : 'Pin workshop'}
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full border-t border-anima-border px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                void exportLorebook()
              }}
            >
              {workshop.exportedLorebookId
                ? 'Update lorebook'
                : 'Create lorebook'}
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                void createCharacters()
              }}
            >
              Create AI characters
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                void openCastUpdate()
              }}
            >
              Update workshop cast
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                void createOrUpdatePersona(
                  workshop.linkedPersonaId ? 'update' : 'create',
                )
              }}
            >
              {workshop.linkedPersonaId
                ? 'Update my persona'
                : 'Create my persona'}
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                setShowStartRoleplay(true)
              }}
            >
              Start roleplay (pick cast)
            </button>
            <button
              type="button"
              disabled={!!exportBusy || streaming}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                setPlayConfirmOpen(true)
              }}
            >
              Play this world
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03]"
              onClick={() => {
                setMenuOpen(false)
                setShowChatKit(true)
              }}
            >
              Default chat kit…
            </button>
            <button
              type="button"
              className="block w-full border-t border-anima-border px-3 py-2.5 text-left text-sm text-anima-danger hover:bg-anima-danger/10"
              onClick={() => {
                setMenuOpen(false)
                if (
                  window.confirm(
                    `Delete “${workshop.title}”? It will move to Archive.`,
                  )
                ) {
                  void archiveService.archiveWorkshop(workshop.id).then(() =>
                    navigate('/settings/creation-center', { replace: true }),
                  )
                }
              }}
            >
              Delete workshop
            </button>
          </div>
        ) : null}

        {error ? (
          <p className="mt-2 text-sm text-anima-danger">{error}</p>
        ) : null}
        {exportBusy ? (
          <p className="mt-2 text-sm text-anima-muted">{exportBusy}</p>
        ) : null}
      </div>

      <div
        className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3"
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {workshop.messages.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-anima-border p-4 text-sm text-anima-muted">
            Start brainstorming — setting, cast, tone, hooks. When you are ready,
            use the menu → Create lorebook / Create AI characters, then Play this
            world.
            Chat replies never save library data by themselves.
          </p>
        ) : null}
        {workshop.messages.map((m, index) => {
          const mine = isUser(m)
          const swipes = m.swipes ?? [m.text]
          const swipeIndex = m.swipeIndex ?? 0
          const isLast = index === workshop.messages.length - 1
          const showSwipes =
            isAssistant(m) && (isLast || swipes.length > 1)
          return (
            <div
              key={m.id}
              className={
                mine ? 'flex flex-col items-end' : 'flex flex-col items-start'
              }
            >
              <WorkshopMessageBody
                text={messageDisplayText(m)}
                onGold={mine}
                disabled={streaming}
                onEdit={() => openMessageEditor(index)}
                onOpenMenu={() => {
                  if (!streaming) setActionMenuIndex(index)
                }}
              />
              {showSwipes ? (
                <div className="mt-1 flex items-center gap-2 px-1 text-xs text-anima-gold">
                  <button
                    type="button"
                    aria-label="Previous swipe"
                    disabled={streaming || swipeIndex <= 0}
                    className="disabled:opacity-40"
                    onClick={() => void shiftSwipe(index, -1)}
                  >
                    <UiIcon icon={ChevronLeft} size={14} />
                  </button>
                  <span>
                    {swipeIndex + 1}/{Math.max(swipes.length, 1)}
                  </span>
                  <button
                    type="button"
                    aria-label="Next swipe"
                    disabled={streaming || (!isLast && swipeIndex >= swipes.length - 1)}
                    className="disabled:opacity-40"
                    onClick={() => void shiftSwipe(index, 1)}
                  >
                    <UiIcon icon={ChevronRight} size={14} />
                  </button>
                </div>
              ) : null}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 space-y-2 border-t border-anima-border bg-anima-bg py-2">
        <div className="flex items-center justify-between gap-2 px-1">
          {streaming ? (
            <p className="text-xs text-anima-muted">
              Generating… tap Stop to keep the partial reply
            </p>
          ) : summaryFoldNote ? (
            <p className="text-xs text-anima-gold">{summaryFoldNote}</p>
          ) : (
            <span />
          )}
          {contextEstimate ? (
            <button
              type="button"
              onClick={() => setShowContextEstimate(true)}
              className="ml-auto text-[11px] text-anima-muted hover:text-anima-gold"
              title="Tap for context estimate breakdown"
            >
              ~{contextEstimate.estimatedNextReplyTokens.toLocaleString()} /{' '}
              {(
                contextEstimate.modelContextLength ??
                contextEstimate.historyBudget
              ).toLocaleString()}{' '}
              {contextEstimate.modelContextLength ? 'tok' : 'budget'}
            </button>
          ) : null}
        </div>
        <div className="flex items-end gap-2">
          <button
            type="button"
            disabled={streaming}
            className="rounded-full border border-anima-border px-2.5 py-2 text-xs text-anima-muted hover:text-anima-gold disabled:opacity-40"
            title="Fix last AI reply in place"
            onClick={() => void fixLast()}
          >
            Fix last
          </button>
          {lastIsUser && !streaming ? (
            <button
              type="button"
              className="rounded-full border border-anima-gold/50 px-3 py-2 text-sm text-anima-gold"
              onClick={() => void continueReply()}
              title="Continue"
              aria-label="Continue"
            >
              <UiIcon icon={Play} size={14} />
            </button>
          ) : null}
          <AutoGrowTextarea
            value={composer}
            minRows={2}
            maxRows={12}
            placeholder="Describe your world…"
            disabled={streaming}
            onChange={(e) => setComposer(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
            className="min-h-[44px] flex-1 rounded-2xl border border-anima-border bg-anima-surface px-3 py-2.5 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
          />
          {streaming ? (
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-anima-danger text-white"
              onClick={() => nanoGptService.cancelActiveStream()}
              aria-label="Stop"
            >
              ■
            </button>
          ) : (
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-anima-gold text-black disabled:opacity-40"
              disabled={!composer.trim()}
              onClick={() => void send()}
              aria-label="Send"
            >
              ↑
            </button>
          )}
        </div>
      </div>

      {actionMenuIndex !== null && workshop.messages[actionMenuIndex] ? (
        <SharedModalSheet
          title="Message options"
          onClose={() => setActionMenuIndex(null)}
          size="md"
        >
          {(() => {
            const idx = actionMenuIndex
            const msg = workshop.messages[idx]!
            const isLast = idx === workshop.messages.length - 1
            const canRewind = idx < workshop.messages.length - 1
            const assistant = isAssistant(msg)
            const swipes = msg.swipes ?? [msg.text]
            const swipeIndex = msg.swipeIndex ?? 0
            const showSwipeActions =
              assistant && (swipes.length > 1 || isLast)
            return (
              <div className="space-y-1">
                <WorkshopSheetButton
                  label="Edit"
                  subtitle="Modify this message text"
                  onClick={() => {
                    setActionMenuIndex(null)
                    openMessageEditor(idx)
                  }}
                />
                <WorkshopSheetButton
                  label="Copy"
                  subtitle="Copy message text to clipboard"
                  onClick={() => {
                    void copyText(messageDisplayText(msg))
                    setActionMenuIndex(null)
                  }}
                />
                {assistant ? (
                  <WorkshopSheetButton
                    label="Regenerate"
                    subtitle={
                      isLast
                        ? 'Generate this reply again'
                        : 'Removes later messages, then regenerates'
                    }
                    onClick={() => {
                      setActionMenuIndex(null)
                      void regenerateAt(idx)
                    }}
                  />
                ) : null}
                {showSwipeActions ? (
                  <>
                    <WorkshopSheetButton
                      label="Previous swipe"
                      subtitle={`Swipe ${swipeIndex + 1}/${swipes.length}`}
                      disabled={swipeIndex <= 0}
                      onClick={() => {
                        setActionMenuIndex(null)
                        void shiftSwipe(idx, -1)
                      }}
                    />
                    <WorkshopSheetButton
                      label={
                        isLast && swipeIndex >= swipes.length - 1
                          ? 'New swipe'
                          : 'Next swipe'
                      }
                      subtitle={
                        isLast && swipeIndex >= swipes.length - 1
                          ? 'Generate an alternative reply'
                          : `Swipe ${swipeIndex + 1}/${swipes.length}`
                      }
                      disabled={!isLast && swipeIndex >= swipes.length - 1}
                      onClick={() => {
                        setActionMenuIndex(null)
                        void shiftSwipe(idx, 1)
                      }}
                    />
                  </>
                ) : null}
                <div className="my-1 border-t border-anima-border/80" />
                <WorkshopSheetButton
                  label="Rewind to here"
                  subtitle={
                    canRewind
                      ? 'Delete every message after this one'
                      : 'Already the last message'
                  }
                  disabled={!canRewind}
                  onClick={() => void rewindTo(idx)}
                />
                <WorkshopSheetButton
                  label="Delete"
                  subtitle="Remove only this message"
                  danger
                  onClick={() => void deleteMessage(idx)}
                />
              </div>
            )
          })()}
        </SharedModalSheet>
      ) : null}

      {fixReview ? (
        <FixReviewSheet
          note={fixReview.note}
          before={fixReview.before}
          after={fixReview.after}
          onKeep={() => setFixReview(null)}
          onRevert={() => void revertFixReview()}
        />
      ) : null}

      {messageMenu ? (
        <SharedModalSheet
          title={
            isUser(workshop.messages[messageMenu.index]!)
              ? 'Edit your message'
              : 'Edit reply'
          }
          onClose={() => setMessageMenu(null)}
          size="lg"
          fillHeight
          flexBody
          footer={
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black"
                onClick={() => void saveMessageEdit(false)}
              >
                Save
              </button>
              {isUser(workshop.messages[messageMenu.index]!) ? (
                <button
                  type="button"
                  className="rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold"
                  onClick={() => void saveMessageEdit(true)}
                >
                  Save &amp; regenerate
                </button>
              ) : null}
              <button
                type="button"
                className="rounded-xl py-2.5 text-sm text-anima-danger hover:bg-anima-danger/10"
                onClick={() => void deleteMessage(messageMenu.index)}
              >
                Delete message
              </button>
              <button
                type="button"
                className="rounded-xl py-2 text-sm text-anima-muted"
                onClick={() => setMessageMenu(null)}
              >
                Cancel
              </button>
            </div>
          }
        >
          <StaticModalTextarea
            value={messageMenu.draft}
            onChange={(e) =>
              setMessageMenu({ ...messageMenu, draft: e.target.value })
            }
            className="bg-anima-bg"
          />
        </SharedModalSheet>
      ) : null}

      {showContextEstimate ? (
        <SharedModalSheet
          title="Context estimate"
          onClose={() => setShowContextEstimate(false)}
          size="md"
        >
          {contextEstimate ? (
            <ul className="space-y-2 px-1 py-1 text-sm text-anima-text">
              {contextEstimate.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-anima-muted">Calculating…</p>
          )}
        </SharedModalSheet>
      ) : null}

      {showSummary ? (
        <SummarySheet
          workshop={workshop}
          initial={workshop.worldSummary ?? ''}
          onClose={() => setShowSummary(false)}
          onSave={(v) => void saveSummary(v)}
        />
      ) : null}

      {showGuidance ? (
        <GuidanceSheet
          initial={workshop.workshopGuidanceNote ?? ''}
          onClose={() => setShowGuidance(false)}
          onSave={(v) => {
            void persist({ ...workshop, workshopGuidanceNote: v })
            setShowGuidance(false)
          }}
        />
      ) : null}

      {loreReview ? (
        <LorebookReviewSheet
          book={loreReview.book}
          isUpdate={loreReview.isUpdate}
          busy={exportBusy === 'Saving…'}
          onCancel={() => setLoreReview(null)}
          onConfirm={() => void confirmLorebookSave()}
        />
      ) : null}

      {charPick ? (
        <CharacterPickSheet
          candidates={charPick.candidates}
          libraryNames={charPick.libraryNames}
          busy={!!exportBusy}
          onCancel={() => setCharPick(null)}
          onContinue={startCharacterGeneration}
        />
      ) : null}

      {charQueue?.current ? (
        <CharacterReviewSheet
          character={charQueue.current}
          index={charQueue.index}
          total={charQueue.total}
          busy={exportBusy === 'Saving…'}
          onSkip={() => void skipReviewedCharacter()}
          onSave={() => void saveReviewedCharacter()}
        />
      ) : null}

      {gapChecklist ? (
        <GapChecklistSheet
          items={gapChecklist}
          busy={!!exportBusy}
          onCancel={() => setGapChecklist(null)}
          onCreateAnyway={() => {
            setGapChecklist(null)
            void runLorebookExport([])
          }}
          onFillGaps={() => void fillGapsFromChecklist()}
        />
      ) : null}

      {gapFill ? (
        <GapFillPickSheet
          suggestions={gapFill}
          busy={!!exportBusy}
          onCancel={() => setGapFill(null)}
          onContinue={(entries) => {
            setGapFill(null)
            void runLorebookExport(entries)
          }}
        />
      ) : null}

      {showCastUpdate ? (
        <CastUpdatePickSheet
          cast={showCastUpdate}
          busy={!!exportBusy}
          onCancel={() => setShowCastUpdate(null)}
          onContinue={(c, depth) => void runCastUpdate(c, depth)}
        />
      ) : null}

      {personaPick ? (
        <CharacterPickSheet
          candidates={personaPick.candidates}
          libraryNames={new Set()}
          busy={!!exportBusy}
          onCancel={() => setPersonaPick(null)}
          onContinue={(selected, depth) => {
            if (!selected.length) return
            void generatePersonaFromPick(selected[0]!, depth)
          }}
        />
      ) : null}

      {showStartRoleplay ? (
        <StartRoleplaySheet
          onCancel={() => setShowStartRoleplay(false)}
          onSolo={() => {
            setShowStartRoleplay(false)
            navigate('/new/solo', {
              state: {
                sourceWorkshopId: workshop.id,
                authorsNote:
                  workshop.chatKit?.defaultAuthorsNote ||
                  (workshop.worldSummary?.trim()
                    ? `World context: ${workshop.worldSummary.trim()}`
                    : ''),
                preselectIds: workshop.linkedCharacterIds,
              },
            })
          }}
          onGroup={() => {
            setShowStartRoleplay(false)
            navigate('/new/group', {
              state: {
                sourceWorkshopId: workshop.id,
                authorsNote:
                  workshop.chatKit?.defaultAuthorsNote ||
                  (workshop.worldSummary?.trim()
                    ? `World context: ${workshop.worldSummary.trim()}`
                    : ''),
                preselectIds: workshop.linkedCharacterIds,
                autoReply: workshop.chatKit?.autoReply === true,
              },
            })
          }}
        />
      ) : null}

      {playConfirmOpen ? (
        <SharedModalSheet
          title="Play this world"
          subtitle="Start a chat with this workshop's cast, lore, and Author's Note defaults."
          onClose={() => setPlayConfirmOpen(false)}
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded-xl py-2.5 text-sm text-anima-muted hover:bg-white/5"
                onClick={() => setPlayConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!!exportBusy || streaming}
                className="flex-1 rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
                onClick={() =>
                  void playThisWorld({ seedCanon: seedCanonOnPlay })
                }
              >
                Start chat
              </button>
            </div>
          }
        >
          <label className="flex items-start gap-2 text-sm text-anima-text">
            <input
              type="checkbox"
              className="mt-1 rounded border-anima-border"
              checked={seedCanonOnPlay}
              onChange={(e) => setSeedCanonOnPlay(e.target.checked)}
            />
            <span>
              Seed Living Memory from world summary
              <span className="mt-0.5 block text-xs text-anima-muted">
                Opt-in: public Canon + opening Now, with cast name chips ready on
                turn 1.
              </span>
            </span>
          </label>
        </SharedModalSheet>
      ) : null}

      {showChatKit ? (
        <ChatKitSheet
          workshop={workshop}
          onClose={() => setShowChatKit(false)}
          onSave={(kit) => void saveChatKit(kit)}
        />
      ) : null}

      {fieldReview ? (
        <AiFieldChangesSheet
          title={fieldReview.title}
          changes={fieldReview.changes}
          busy={exportBusy === 'Saving…'}
          onCancel={() => setFieldReview(null)}
          onApply={(selected) => void applyFieldReview(selected)}
        />
      ) : null}
    </div>
  )
}

function SummarySheet({
  workshop,
  initial,
  onClose,
  onSave,
}: {
  workshop: WorldWorkshop
  initial: string
  onClose: () => void
  onSave: (v: string) => void
}) {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const generate = async () => {
    setBusy(true)
    setNote('')
    try {
      const next = await generateWorkshopWorldSummary({
        workshop: { ...workshop, worldSummary: value },
      })
      setValue(next)
      setNote('Generated from recent workshop turns. Review, then Save.')
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not generate summary')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SharedModalSheet
      title="World summary"
      subtitle="Folded context for collaborator turns (when inject is on in Creation Center AI). Keep it short."
      onClose={busy ? undefined : onClose}
      size="lg"
      fillHeight
      flexBody
      closeOnBackdrop={!busy}
      showCloseButton={!busy}
      footer={
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            className="w-full rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold disabled:opacity-40"
            onClick={() => void generate()}
          >
            {busy ? 'Generating…' : 'Generate / Update with AI'}
          </button>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              className="rounded-full px-4 py-2 text-sm text-anima-muted disabled:opacity-40"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
              onClick={() => onSave(value)}
            >
              Save
            </button>
          </div>
        </div>
      }
    >
      {note ? (
        <p className="mb-2 shrink-0 text-xs text-anima-muted">{note}</p>
      ) : null}
      <label className="mb-1.5 shrink-0 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Summary
      </label>
      <StaticModalTextarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="World summary…"
        className="bg-anima-bg"
      />
    </SharedModalSheet>
  )
}

function WorkshopSheetButton({
  label,
  subtitle,
  onClick,
  disabled,
  danger,
}: {
  label: string
  subtitle?: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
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
      <div
        className={
          danger ? 'text-sm text-anima-danger' : 'text-sm text-anima-text'
        }
      >
        {label}
      </div>
      {subtitle ? (
        <div className="mt-0.5 text-xs text-anima-muted">{subtitle}</div>
      ) : null}
    </button>
  )
}

function FixReviewSheet({
  note,
  before,
  after,
  onKeep,
  onRevert,
}: {
  note: string
  before: string
  after: string
  onKeep: () => void
  onRevert: () => void
}) {
  const [showFull, setShowFull] = useState(false)
  const allLines = diffLines(before, after)
  const addedCount = allLines.filter((l) => l.kind === 'added').length
  const removedCount = allLines.filter((l) => l.kind === 'removed').length
  const items = showFull ? allLines : collapseUnchangedLines(allLines, 1)

  return (
    <SharedModalSheet
      title="Fix last — review changes"
      subtitle={`Note: “${note}” · Saved as a new swipe`}
      onClose={onKeep}
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            className="rounded-full border border-anima-danger/40 px-4 py-2 text-sm text-anima-danger hover:bg-anima-danger/10"
            onClick={onRevert}
          >
            Revert to original
          </button>
          <button
            type="button"
            className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black"
            onClick={onKeep}
          >
            Keep new swipe
          </button>
        </div>
      }
    >
      <div className="mb-3 flex items-center justify-between gap-2 text-xs">
        <span className="text-anima-muted">
          {addedCount === 0 && removedCount === 0 ? (
            'No text differences detected.'
          ) : (
            <>
              <span className="text-emerald-400">+{addedCount}</span>
              {' / '}
              <span className="text-anima-danger">-{removedCount}</span>
              {' lines'}
            </>
          )}
        </span>
        {addedCount > 0 || removedCount > 0 ? (
          <button
            type="button"
            className="text-anima-gold underline-offset-2 hover:underline"
            onClick={() => setShowFull((v) => !v)}
          >
            {showFull ? 'Changes only' : 'Show full diff'}
          </button>
        ) : null}
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl border border-anima-border bg-anima-bg/60 p-3 text-sm text-anima-muted">
          The rewritten reply is identical to the previous one.
        </p>
      ) : (
        <div className="space-y-1 rounded-xl border border-anima-border bg-anima-bg/60 p-2.5 text-xs leading-relaxed">
          {items.map((item, idx) => {
            if (item.kind === 'collapsed') {
              return (
                <div
                  key={`c-${idx}`}
                  className="py-1 text-center text-[11px] text-anima-muted"
                >
                  … {item.count} unchanged {item.count === 1 ? 'line' : 'lines'} …
                </div>
              )
            }
            if (item.kind === 'removed') {
              return (
                <div
                  key={`r-${idx}`}
                  className="whitespace-pre-wrap break-words rounded bg-anima-danger/15 px-2 py-1 text-anima-danger line-through decoration-anima-danger/60"
                >
                  − {item.text || ' '}
                </div>
              )
            }
            if (item.kind === 'added') {
              return (
                <div
                  key={`a-${idx}`}
                  className="whitespace-pre-wrap break-words rounded bg-emerald-500/15 px-2 py-1 text-emerald-300"
                >
                  + {item.text || ' '}
                </div>
              )
            }
            return (
              <div
                key={`s-${idx}`}
                className="whitespace-pre-wrap break-words px-2 py-0.5 text-anima-muted"
              >
                {item.text || ' '}
              </div>
            )
          })}
        </div>
      )}
    </SharedModalSheet>
  )
}

function GuidanceSheet({
  initial,
  onClose,
  onSave,
}: {
  initial: string
  onClose: () => void
  onSave: (v: string) => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <SharedModalSheet
      title="Workshop guidance"
      subtitle="Extra instructions for this workshop only — steers the Creation Center collaborator (not field wands)."
      onClose={onClose}
      size="lg"
      fillHeight
      flexBody
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-full px-4 py-2 text-sm text-anima-muted"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black"
            onClick={() => onSave(value)}
          >
            Save
          </button>
        </div>
      }
    >
      <label className="mb-1.5 shrink-0 text-xs font-medium uppercase tracking-wide text-anima-muted">
        Guidance note
      </label>
      <StaticModalTextarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="e.g. Keep it dark fantasy; no romance; focus on politics and trade…"
        className="bg-anima-bg"
      />
    </SharedModalSheet>
  )
}
