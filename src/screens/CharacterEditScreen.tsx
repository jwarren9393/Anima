import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, MoreVertical, Sparkles } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { UiIcon } from '../components/UiIcon'
import {
  AiFieldChangesSheet,
  ConsistencyReportSheet,
} from '../components/AiFieldChangesSheet'
import { AiBusyBanner } from '../components/AiBusyBanner'
import { AnimaAvatar } from '../components/AnimaAvatar'
import {
  CrossReferenceSourceSheet,
  type CrossReferencePick,
} from '../components/CrossReferenceSourceSheet'
import { FieldWithWand } from '../components/FieldWandButton'
import {
  expansionBusyLabel,
  type FieldWandChoice,
} from '../models/fieldWandOptions'
import {
  AvatarHistorySheet,
  GenerateAvatarSheet,
} from '../components/GenerateAvatarSheet'
import { TextArea, TextInput, ToggleRow } from '../components/FormFields'
import { TokenBadge } from '../components/TokenBadge'
import { emptyCharacter, type Character } from '../models/character'
import {
  compareCharacterFields,
  mergeCharacterChanges,
  type AiFieldChange,
} from '../services/aiFieldChanges'
import { runBuildCompletion, runCollaboratorCompletion } from '../services/aiRunHelpers'
import { buildCharacterAvatarPrompt } from '../services/avatarPromptBuilder'
import { avatarService } from '../services/avatarService'
import {
  applySlimCharacterJson,
  buildPlainEnglishCharacterExportMessages,
  buildPlainEnglishCharacterUpdateMessages,
} from '../services/cardBuilderService'
import {
  applyCharacterWand,
  buildCharacterWandMessages,
  buildCompactCardMessages,
  buildConsistencyCheckMessages,
  buildConsistencyFixMessages,
  buildCrossReferenceCardMessages,
  buildExpandCardMessages,
  CARD_REWRITE_MIN_MAX_TOKENS,
  CARD_REWRITE_RETRY_USER,
  CONSISTENCY_REPORT_MIN_MAX_TOKENS,
  parseCharacterRewriteJson,
  type CharacterWandField,
} from '../services/characterCollaborator'
import { archiveService } from '../services/archiveService'
import { characterService } from '../services/characterService'
import type { ChatMessageMap } from '../services/nanogptService'
import { settingsService } from '../services/settingsService'
import { estimateTokens } from '../utils/tokenEstimate'

async function completeRewriteWithRetry(
  messages: ChatMessageMap[],
  parse: (raw: string) => Character,
): Promise<Character> {
  const first = await runCollaboratorCompletion(messages, {
    maxTokens: CARD_REWRITE_MIN_MAX_TOKENS,
  })
  try {
    return parse(first)
  } catch {
    const second = await runCollaboratorCompletion(
      [
        ...messages,
        { role: 'assistant', content: first },
        { role: 'user', content: CARD_REWRITE_RETRY_USER },
      ],
      { maxTokens: CARD_REWRITE_MIN_MAX_TOKENS },
    )
    return parse(second)
  }
}

export function CharacterEditScreen() {
  const { characterId } = useParams<{ characterId: string }>()
  const navigate = useNavigate()
  const [draft, setDraft] = useState<Character | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [aiBusy, setAiBusy] = useState('')
  const [builderBrief, setBuilderBrief] = useState('')
  const [wandField, setWandField] = useState<CharacterWandField | null>(null)
  const [showGenerate, setShowGenerate] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [fieldReview, setFieldReview] = useState<{
    title: string
    candidate: Character
    changes: AiFieldChange[]
  } | null>(null)
  const [consistencyReport, setConsistencyReport] = useState<string | null>(
    null,
  )
  const [showBaseOn, setShowBaseOn] = useState(false)
  const isNew = characterId === 'new'

  useEffect(() => {
    void (async () => {
      if (isNew) {
        setDraft(
          emptyCharacter({
            id: `char_${Date.now()}`,
            name: 'New character',
          }),
        )
        return
      }
      if (!characterId) return
      const found = await characterService.getById(characterId)
      if (!found) {
        setError('Character not found.')
        return
      }
      setDraft(found)
    })()
  }, [characterId, isNew])

  const tokens = useMemo(() => {
    if (!draft) return 0
    return estimateTokens(
      [
        draft.name,
        draft.description,
        draft.personality,
        draft.scenario,
        draft.firstMes,
        draft.mesExample,
        draft.systemPrompt,
        draft.postHistoryInstructions,
        ...(draft.alternateGreetings ?? []),
      ].join('\n'),
    )
  }, [draft])

  const patch = (partial: Partial<Character>) => {
    setDraft((prev) => (prev ? { ...prev, ...partial } : prev))
    setStatus('')
  }

  const save = async () => {
    if (!draft) return
    if (!draft.name.trim()) {
      setError('Name is required.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const saved = await characterService.upsert({
        ...draft,
        name: draft.name.trim(),
      })
      setDraft(saved)
      setStatus('Saved.')
      if (isNew) navigate(`/settings/characters/${saved.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!draft || isNew) return
    if (!window.confirm(`Delete ${draft.name}? It will move to Archive.`)) return
    await archiveService.archiveCharacter(draft.id)
    navigate('/settings/characters', { replace: true })
  }

  const runBuilder = async (mode: 'replace' | 'update') => {
    if (!draft) return
    setError('')
    setAiBusy(
      mode === 'replace'
        ? 'Drafting card from description…'
        : 'Updating card from description…',
    )
    try {
      const build = await settingsService.getCharacterBuildSettings()
      const messages =
        mode === 'replace'
          ? buildPlainEnglishCharacterExportMessages({
              userBrief: builderBrief,
              characterName: draft.name,
              buildPromptNote: build.promptNote,
            })
          : buildPlainEnglishCharacterUpdateMessages({
              existing: draft,
              userBrief: builderBrief,
              buildPromptNote: build.promptNote,
            })
      const raw = await runBuildCompletion(messages)
      setDraft(applySlimCharacterJson(draft, raw, mode))
      setStatus(
        mode === 'replace'
          ? 'Slim fields replaced — review and Save.'
          : 'Slim fields updated — review and Save.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI builder failed')
    } finally {
      setAiBusy('')
    }
  }

  const runWand = async (
    field: CharacterWandField,
    choice: FieldWandChoice,
  ) => {
    if (!draft) return
    setWandField(field)
    setAiBusy(expansionBusyLabel(choice.expansion))
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const messages = buildCharacterWandMessages({
        field,
        draft,
        guidanceNote: collab.guidanceNote,
        expansion: choice.expansion,
        customGuidance: choice.customGuidance,
      })
      const text = await runCollaboratorCompletion(messages)
      setDraft(applyCharacterWand(draft, field, text))
      setStatus('Appended AI text — review and Save.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Field wand failed')
    } finally {
      setAiBusy('')
      setWandField(null)
    }
  }

  const openHistory = async () => {
    if (!draft) return
    setHistory(await avatarService.listForId(draft.id))
    setShowHistory(true)
  }

  const openRewriteReview = (title: string, candidate: Character) => {
    if (!draft) return
    const changes = compareCharacterFields(draft, candidate)
    if (!changes.length) {
      setStatus('AI returned no field changes.')
      return
    }
    setFieldReview({ title, candidate, changes })
  }

  const runCardRewrite = async (
    title: string,
    busyLabel: string,
    buildMessages: (guidance: string) => ChatMessageMap[],
  ) => {
    if (!draft) return
    if (
      !window.confirm(
        `${title} will propose edits for review. Nothing is saved until you tap Save. Continue?`,
      )
    ) {
      return
    }
    setMenuOpen(false)
    setAiBusy(busyLabel)
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const candidate = await completeRewriteWithRetry(
        buildMessages(collab.guidanceNote),
        (raw) => parseCharacterRewriteJson(raw, draft),
      )
      openRewriteReview(title, candidate)
    } catch (e) {
      setError(e instanceof Error ? e.message : `${title} failed`)
    } finally {
      setAiBusy('')
    }
  }

  const runConsistencyCheck = async () => {
    if (!draft) return
    setMenuOpen(false)
    setAiBusy('Checking consistency…')
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const report = await runCollaboratorCompletion(
        buildConsistencyCheckMessages({
          draft,
          guidanceNote: collab.guidanceNote,
        }),
        { maxTokens: CONSISTENCY_REPORT_MIN_MAX_TOKENS },
      )
      setConsistencyReport(report.trim() || 'No issues reported.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Consistency check failed')
    } finally {
      setAiBusy('')
    }
  }

  const runConsistencyFix = async () => {
    if (!draft || !consistencyReport) return
    const report = consistencyReport
    setConsistencyReport(null)
    setAiBusy('Fixing inconsistencies…')
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const candidate = await completeRewriteWithRetry(
        buildConsistencyFixMessages({
          draft,
          consistencyReport: report,
          guidanceNote: collab.guidanceNote,
        }),
        (raw) => parseCharacterRewriteJson(raw, draft),
      )
      openRewriteReview('Consistency fix', candidate)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Consistency fix failed')
    } finally {
      setAiBusy('')
    }
  }

  const runBaseOn = async (pick: CrossReferencePick) => {
    if (!draft) return
    setShowBaseOn(false)
    setAiBusy('Cross-referencing card…')
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const candidate = await completeRewriteWithRetry(
        buildCrossReferenceCardMessages({
          draft,
          sourceLabel: pick.sourceLabel,
          sourceBlock: pick.sourceBlock,
          notes: pick.notes,
          guidanceNote: collab.guidanceNote,
        }),
        (raw) => parseCharacterRewriteJson(raw, draft),
      )
      openRewriteReview('Base on another card', candidate)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Base on another card failed')
    } finally {
      setAiBusy('')
    }
  }

  if (!draft && !error) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  if (!draft) {
    return (
      <div className="space-y-3">
        <Link
          to="/settings/characters"
          className="inline-flex items-center gap-1.5 text-anima-gold"
        >
          <UiIcon icon={ArrowLeft} size={16} />
          Characters
        </Link>
        <p className="text-sm text-anima-danger">{error}</p>
      </div>
    )
  }

  const alts = (draft.alternateGreetings ?? []).join('\n---\n')
  const busy = Boolean(aiBusy)

  return (
    <div className="space-y-4 pb-24">
      <StickyPageHeader className="mb-0 space-y-2">
        <header className="flex items-center gap-2">
          <Link
            to="/settings/characters"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            aria-label="Back"
          >
            <UiIcon icon={ArrowLeft} size={18} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold text-anima-text">
              Edit character card
            </h1>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="truncate text-sm text-anima-muted">
                {draft.name}
              </span>
              <TokenBadge tokens={tokens} />
              {busy ? (
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-anima-gold border-t-transparent" />
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Card tools"
          >
            <UiIcon icon={MoreVertical} size={18} />
          </button>
          <button
            type="button"
            disabled={saving || busy}
            onClick={() => void save()}
            className="rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </header>

        {menuOpen ? (
          <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-anima-border bg-anima-surface">
            <button
              type="button"
              disabled={busy}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() => void runConsistencyCheck()}
            >
              Consistency check
            </button>
          <button
            type="button"
            disabled={busy}
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
            onClick={() =>
              void runCardRewrite('Compact card', 'Compacting card…', (g) =>
                buildCompactCardMessages({ draft, guidanceNote: g }),
              )
            }
          >
            Compact card…
          </button>
          <button
            type="button"
            disabled={busy}
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
            onClick={() =>
              void runCardRewrite('Expand card', 'Expanding card…', (g) =>
                buildExpandCardMessages({ draft, guidanceNote: g }),
              )
            }
          >
            Expand card…
          </button>
          <button
            type="button"
            disabled={busy}
            className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
            onClick={() => {
              setMenuOpen(false)
              setShowBaseOn(true)
            }}
          >
            Base on another card…
          </button>
          </div>
        ) : null}
      </StickyPageHeader>

      <AiBusyBanner status={aiBusy} />
      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <div className="space-y-3 rounded-2xl border border-anima-border bg-anima-surface/60 p-4">
        <h2 className="text-sm font-semibold text-anima-text">AI card builder</h2>
        <p className="text-xs text-anima-muted">
          Describe the character in plain English. Fills slim fields
          (description, personality, example dialogue). Uses Settings → Character
          &amp; persona builds.
        </p>
        <TextArea
          value={builderBrief}
          onChange={setBuilderBrief}
          rows={3}
          placeholder="Tall elven ranger, silver hair, dry wit, loyal to the party…"
        />
        <button
          type="button"
          disabled={busy || !builderBrief.trim()}
          onClick={() => void runBuilder('replace')}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
        >
          <UiIcon icon={Sparkles} size={16} className="text-black" />
          Replace slim fields from description
        </button>
        <button
          type="button"
          disabled={busy || !builderBrief.trim()}
          onClick={() => void runBuilder('update')}
          className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold disabled:opacity-50"
        >
          Update from description
        </button>
      </div>

      <div className="flex flex-col items-center gap-3 rounded-2xl border border-anima-border bg-anima-surface/60 p-4">
        <AnimaAvatar
          fileName={draft.avatarFileName}
          name={draft.name}
          size={88}
        />
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className="rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold"
            onClick={() =>
              void avatarService.pickFromDevice(draft.id).then((name) => {
                if (name) patch({ avatarFileName: name })
              })
            }
          >
            Change photo
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold"
            onClick={() => setShowGenerate(true)}
          >
            <UiIcon icon={Sparkles} size={14} />
            Generate avatar
          </button>
          <button
            type="button"
            className="rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold"
            onClick={() => void openHistory()}
          >
            History
          </button>
          {draft.avatarFileName ? (
            <button
              type="button"
              className="rounded-full px-3 py-1.5 text-xs text-anima-gold"
              onClick={() => patch({ avatarFileName: null })}
            >
              Remove
            </button>
          ) : null}
        </div>
        <p className="text-center text-[11px] text-anima-muted">
          Prompt ~{tokens} · Avatar menu: pick, generate, or history
        </p>
      </div>

      <FieldWithWand label="Name">
        <TextInput
          value={draft.name}
          onChange={(v) => patch({ name: v })}
          autoFocus={isNew}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Who they are / Description"
        busy={wandField === 'description'}
        onWand={(choice) => void runWand('description', choice)}
      >
        <TextArea
          value={draft.description ?? ''}
          onChange={(v) => patch({ description: v })}
          rows={5}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Personality"
        busy={wandField === 'personality'}
        onWand={(choice) => void runWand('personality', choice)}
      >
        <TextArea
          value={draft.personality ?? ''}
          onChange={(v) => patch({ personality: v })}
          rows={4}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Scenario"
        busy={wandField === 'scenario'}
        onWand={(choice) => void runWand('scenario', choice)}
      >
        <TextArea
          value={draft.scenario ?? ''}
          onChange={(v) => patch({ scenario: v })}
          rows={3}
        />
      </FieldWithWand>

      <FieldWithWand
        label="First message"
        hint="Shown when a new chat starts"
        busy={wandField === 'firstMes'}
        onWand={(choice) => void runWand('firstMes', choice)}
      >
        <TextArea
          value={draft.firstMes ?? ''}
          onChange={(v) => patch({ firstMes: v })}
          rows={5}
          minHeight={120}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Alternate greetings"
        hint="Separate with a line that is only ---"
        busy={wandField === 'alternateGreetings'}
        onWand={(choice) => void runWand('alternateGreetings', choice)}
      >
        <TextArea
          value={alts}
          onChange={(v) =>
            patch({
              alternateGreetings: v
                .split(/\n---\n/)
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
          rows={4}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Example dialogue"
        busy={wandField === 'mesExample'}
        onWand={(choice) => void runWand('mesExample', choice)}
      >
        <TextArea
          value={draft.mesExample ?? ''}
          onChange={(v) => patch({ mesExample: v })}
          rows={4}
        />
      </FieldWithWand>

      <FieldWithWand
        label="System prompt"
        busy={wandField === 'systemPrompt'}
        onWand={(choice) => void runWand('systemPrompt', choice)}
      >
        <TextArea
          value={draft.systemPrompt ?? ''}
          onChange={(v) => patch({ systemPrompt: v })}
          rows={3}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Post-history instructions"
        busy={wandField === 'postHistoryInstructions'}
        onWand={(choice) => void runWand('postHistoryInstructions', choice)}
      >
        <TextArea
          value={draft.postHistoryInstructions ?? ''}
          onChange={(v) => patch({ postHistoryInstructions: v })}
          rows={3}
        />
      </FieldWithWand>

      <ToggleRow
        label="Temporary character"
        hint="Quick NPC — still saved in the library"
        checked={draft.temporary === true}
        onChange={(v) => patch({ temporary: v })}
      />

      {!isNew ? (
        <button
          type="button"
          onClick={() => void remove()}
          className="w-full rounded-xl border border-anima-danger/40 py-2.5 text-sm text-anima-danger hover:bg-anima-danger/10"
        >
          Delete character
        </button>
      ) : null}

      {showGenerate ? (
        <GenerateAvatarSheet
          initialPrompt={buildCharacterAvatarPrompt({
            name: draft.name,
            description: draft.description,
            personality: draft.personality,
            tags: draft.temporary ? ['temporary'] : [],
          })}
          onAccept={async (bytes, mime) => {
            const name = await avatarService.saveBytes(draft.id, bytes, mime)
            patch({ avatarFileName: name })
            setStatus('Avatar saved — tap Save on the card to keep the link.')
          }}
          onClose={() => setShowGenerate(false)}
        />
      ) : null}

      {showHistory ? (
        <AvatarHistorySheet
          files={history}
          current={draft.avatarFileName}
          onPick={(name) => {
            patch({ avatarFileName: name })
            setShowHistory(false)
          }}
          onDelete={(name) => {
            void avatarService.deleteFile(name).then(async () => {
              setHistory(await avatarService.listForId(draft.id))
              if (draft.avatarFileName === name) patch({ avatarFileName: null })
            })
          }}
          onClose={() => setShowHistory(false)}
        />
      ) : null}

      {fieldReview ? (
        <AiFieldChangesSheet
          title={fieldReview.title}
          changes={fieldReview.changes}
          onCancel={() => setFieldReview(null)}
          onApply={(selected) => {
            setDraft(
              mergeCharacterChanges(draft, fieldReview.candidate, selected),
            )
            setFieldReview(null)
            setStatus('Applied AI field changes — review and Save.')
          }}
        />
      ) : null}

      {consistencyReport ? (
        <ConsistencyReportSheet
          report={consistencyReport}
          busy={busy}
          onClose={() => setConsistencyReport(null)}
          onFix={() => void runConsistencyFix()}
        />
      ) : null}

      {showBaseOn ? (
        <CrossReferenceSourceSheet
          excludeCharacterId={draft.id}
          busy={busy}
          onCancel={() => setShowBaseOn(false)}
          onConfirm={(pick) => void runBaseOn(pick)}
        />
      ) : null}
    </div>
  )
}
