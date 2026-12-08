import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, MoreVertical, Sparkles } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { UiIcon } from '../components/UiIcon'
import { AiFieldChangesSheet } from '../components/AiFieldChangesSheet'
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
import { TextArea, TextInput } from '../components/FormFields'
import { TokenBadge } from '../components/TokenBadge'
import { personaPromptText, type Persona } from '../models/persona'
import {
  comparePersonaFields,
  mergePersonaChanges,
  type AiFieldChange,
} from '../services/aiFieldChanges'
import { runBuildCompletion, runCollaboratorCompletion } from '../services/aiRunHelpers'
import { buildPersonaAvatarPrompt } from '../services/avatarPromptBuilder'
import { avatarService } from '../services/avatarService'
import {
  applyPersonaJson,
  buildPlainEnglishPersonaExportMessages,
  buildPlainEnglishPersonaUpdateMessages,
} from '../services/cardBuilderService'
import { CARD_REWRITE_MIN_MAX_TOKENS } from '../services/characterCollaborator'
import type { ChatMessageMap } from '../services/nanogptService'
import {
  applyPersonaWand,
  buildCompactPersonaMessages,
  buildCrossReferencePersonaMessages,
  buildExpandPersonaMessages,
  buildPersonaWandMessages,
  parsePersonaRewriteJson,
  PERSONA_REWRITE_RETRY_USER,
  type PersonaWandField,
} from '../services/personaCollaborator'
import { archiveService } from '../services/archiveService'
import { personaService } from '../services/personaService'
import { settingsService } from '../services/settingsService'
import { estimateTokens } from '../utils/tokenEstimate'

async function completePersonaRewriteWithRetry(
  messages: ChatMessageMap[],
  parse: (raw: string) => Persona,
): Promise<Persona> {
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
        { role: 'user', content: PERSONA_REWRITE_RETRY_USER },
      ],
      { maxTokens: CARD_REWRITE_MIN_MAX_TOKENS },
    )
    return parse(second)
  }
}

export function PersonaEditScreen() {
  const { personaId } = useParams<{ personaId: string }>()
  const navigate = useNavigate()
  const [draft, setDraft] = useState<Persona | null>(null)
  const [isDefault, setIsDefault] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [aiBusy, setAiBusy] = useState('')
  const [builderBrief, setBuilderBrief] = useState('')
  const [wandField, setWandField] = useState<PersonaWandField | null>(null)
  const [showGenerate, setShowGenerate] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [fieldReview, setFieldReview] = useState<{
    title: string
    candidate: Persona
    changes: AiFieldChange[]
  } | null>(null)
  const [showBaseOn, setShowBaseOn] = useState(false)
  const isNew = personaId === 'new'

  useEffect(() => {
    void (async () => {
      if (isNew) {
        setDraft({
          id: `persona_${Date.now()}`,
          name: 'New persona',
          description: '',
          appearance: '',
          personality: '',
          background: '',
          goals: '',
        })
        return
      }
      if (!personaId) return
      const found = await personaService.getById(personaId)
      if (!found || found.id === '__plain_user__') {
        setError('Persona not found.')
        return
      }
      setDraft(found)
      const active = await settingsService.getActivePersonaId()
      setIsDefault(active === found.id)
    })()
  }, [personaId, isNew])

  const tokens = useMemo(
    () => (draft ? estimateTokens(personaPromptText(draft)) : 0),
    [draft],
  )

  const patch = (partial: Partial<Persona>) => {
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
      const saved = await personaService.upsert({
        ...draft,
        name: draft.name.trim(),
      })
      setDraft(saved)
      setStatus('Saved.')
      if (isNew) navigate(`/settings/personas/${saved.id}`, { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const makeDefault = async () => {
    if (!draft) return
    await settingsService.setActivePersonaId(draft.id)
    setIsDefault(true)
    setStatus('Set as default for new chats.')
  }

  const remove = async () => {
    if (!draft || isNew) return
    if (!window.confirm(`Delete ${draft.name}? It will move to Archive.`)) return
    await archiveService.archivePersona(draft.id)
    navigate('/settings/personas', { replace: true })
  }

  const runBuilder = async (mode: 'replace' | 'update') => {
    if (!draft) return
    setError('')
    setAiBusy(
      mode === 'replace'
        ? 'Drafting persona from description…'
        : 'Updating persona from description…',
    )
    try {
      const build = await settingsService.getCharacterBuildSettings()
      const messages =
        mode === 'replace'
          ? buildPlainEnglishPersonaExportMessages({
              userBrief: builderBrief,
              personaName: draft.name,
              buildPromptNote: build.personaPromptNote,
            })
          : buildPlainEnglishPersonaUpdateMessages({
              existing: draft,
              userBrief: builderBrief,
              buildPromptNote: build.personaPromptNote,
            })
      const raw = await runBuildCompletion(messages)
      setDraft(applyPersonaJson(draft, raw))
      setStatus('Persona fields filled — review and Save.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI builder failed')
    } finally {
      setAiBusy('')
    }
  }

  const runWand = async (field: PersonaWandField, choice: FieldWandChoice) => {
    if (!draft) return
    setWandField(field)
    setAiBusy(expansionBusyLabel(choice.expansion))
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const text = await runCollaboratorCompletion(
        buildPersonaWandMessages({
          field,
          draft,
          guidanceNote: collab.guidanceNote,
          expansion: choice.expansion,
          customGuidance: choice.customGuidance,
        }),
      )
      setDraft(applyPersonaWand(draft, field, text))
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

  const openRewriteReview = (title: string, candidate: Persona) => {
    if (!draft) return
    const changes = comparePersonaFields(draft, candidate)
    if (!changes.length) {
      setStatus('AI returned no field changes.')
      return
    }
    setFieldReview({ title, candidate, changes })
  }

  const runPersonaRewrite = async (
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
      const candidate = await completePersonaRewriteWithRetry(
        buildMessages(collab.guidanceNote),
        (raw) => parsePersonaRewriteJson(raw, draft),
      )
      openRewriteReview(title, candidate)
    } catch (e) {
      setError(e instanceof Error ? e.message : `${title} failed`)
    } finally {
      setAiBusy('')
    }
  }

  const runBaseOn = async (pick: CrossReferencePick) => {
    if (!draft) return
    setShowBaseOn(false)
    setAiBusy('Cross-referencing persona…')
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const candidate = await completePersonaRewriteWithRetry(
        buildCrossReferencePersonaMessages({
          draft,
          sourceLabel: pick.sourceLabel,
          sourceBlock: pick.sourceBlock,
          notes: pick.notes,
          guidanceNote: collab.guidanceNote,
        }),
        (raw) => parsePersonaRewriteJson(raw, draft),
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
          to="/settings/personas"
          className="inline-flex items-center gap-1.5 text-anima-gold"
        >
          <UiIcon icon={ArrowLeft} size={16} />
          Personas
        </Link>
        <p className="text-sm text-anima-danger">{error}</p>
      </div>
    )
  }

  const busy = Boolean(aiBusy)

  return (
    <div className="space-y-4 pb-24">
      <StickyPageHeader className="mb-0 space-y-2">
        <header className="flex items-center gap-2">
          <Link
            to="/settings/personas"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            aria-label="Back"
          >
            <UiIcon icon={ArrowLeft} size={18} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold text-anima-text">
              Edit persona
            </h1>
            <div className="mt-0.5 flex items-center gap-2">
              <TokenBadge tokens={tokens} />
              {isDefault ? (
                <span className="text-[10px] text-anima-gold">default</span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Persona tools"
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
              onClick={() =>
                void runPersonaRewrite(
                  'Compact persona',
                  'Compacting persona…',
                  (g) => buildCompactPersonaMessages({ draft, guidanceNote: g }),
                )
              }
            >
              Compact persona…
            </button>
            <button
              type="button"
              disabled={busy}
              className="block w-full px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/[0.03] disabled:opacity-40"
              onClick={() =>
                void runPersonaRewrite(
                  'Expand persona',
                  'Expanding persona…',
                  (g) => buildExpandPersonaMessages({ draft, guidanceNote: g }),
                )
              }
            >
              Expand persona…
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

      <p className="text-xs text-anima-muted">
        This is who you are in chat (&#123;&#123;user&#125;&#125;). Tap the wand on
        a creative field to append AI text (uses Settings → AI collaborator).
      </p>

      <AiBusyBanner status={aiBusy} />
      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      <div className="space-y-3 rounded-2xl border border-anima-border bg-anima-surface/60 p-4">
        <h2 className="text-sm font-semibold text-anima-text">
          AI persona builder
        </h2>
        <p className="text-xs text-anima-muted">
          Describe yourself in plain English. Fills identity, appearance,
          personality, background, and goals. Uses Settings → Character &amp;
          persona builds.
        </p>
        <TextArea
          value={builderBrief}
          onChange={setBuilderBrief}
          rows={3}
          placeholder="Veteran scout, scarred hands, dry humor, loyal to the crew…"
        />
        <button
          type="button"
          disabled={busy || !builderBrief.trim()}
          onClick={() => void runBuilder('replace')}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
        >
          <UiIcon icon={Sparkles} size={16} className="text-black" />
          Replace persona fields from description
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
          ~{tokens} · Injected into every chat as &#123;&#123;user&#125;&#125;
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
        label="Identity and role"
        busy={wandField === 'description'}
        onWand={(choice) => void runWand('description', choice)}
      >
        <TextArea
          value={draft.description ?? ''}
          onChange={(v) => patch({ description: v })}
          rows={4}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Appearance"
        busy={wandField === 'appearance'}
        onWand={(choice) => void runWand('appearance', choice)}
      >
        <TextArea
          value={draft.appearance ?? ''}
          onChange={(v) => patch({ appearance: v })}
          rows={3}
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
          rows={3}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Background"
        busy={wandField === 'background'}
        onWand={(choice) => void runWand('background', choice)}
      >
        <TextArea
          value={draft.background ?? ''}
          onChange={(v) => patch({ background: v })}
          rows={3}
        />
      </FieldWithWand>

      <FieldWithWand
        label="Goals and motivations"
        busy={wandField === 'goals'}
        onWand={(choice) => void runWand('goals', choice)}
      >
        <TextArea
          value={draft.goals ?? ''}
          onChange={(v) => patch({ goals: v })}
          rows={3}
        />
      </FieldWithWand>

      {!isNew && !isDefault ? (
        <button
          type="button"
          onClick={() => void makeDefault()}
          className="w-full rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold hover:bg-anima-gold/10"
        >
          Set as default for new chats
        </button>
      ) : null}

      {!isNew ? (
        <button
          type="button"
          onClick={() => void remove()}
          className="w-full rounded-xl border border-anima-danger/40 py-2.5 text-sm text-anima-danger hover:bg-anima-danger/10"
        >
          Delete persona
        </button>
      ) : null}

      {showGenerate ? (
        <GenerateAvatarSheet
          initialPrompt={buildPersonaAvatarPrompt({
            name: draft.name,
            description: draft.description,
            appearance: draft.appearance,
            personality: draft.personality,
          })}
          onAccept={async (bytes, mime) => {
            const name = await avatarService.saveBytes(draft.id, bytes, mime)
            patch({ avatarFileName: name })
            setStatus('Avatar saved — tap Save to keep the link.')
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
              mergePersonaChanges(draft, fieldReview.candidate, selected),
            )
            setFieldReview(null)
            setStatus('Applied AI field changes — review and Save.')
          }}
        />
      ) : null}

      {showBaseOn ? (
        <CrossReferenceSourceSheet
          excludePersonaId={draft.id}
          busy={busy}
          onCancel={() => setShowBaseOn(false)}
          onConfirm={(pick) => void runBaseOn(pick)}
        />
      ) : null}
    </div>
  )
}
