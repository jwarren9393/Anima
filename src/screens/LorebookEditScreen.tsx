import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AiBusyBanner } from '../components/AiBusyBanner'
import { UiIcon } from '../components/UiIcon'
import { FieldWithWand } from '../components/FieldWandButton'
import {
  expansionBusyLabel,
  type FieldWandChoice,
} from '../models/fieldWandOptions'
import {
  FieldBlock,
  FieldLabel,
  TextArea,
  TextInput,
  ToggleRow,
} from '../components/FormFields'
import { TokenBadge } from '../components/TokenBadge'
import {
  emptyLorebookEntry,
  entryDisplayLabel,
  type LorebookEntry,
} from '../models/lorebook'
import { runCollaboratorCompletion } from '../services/aiRunHelpers'
import {
  appendLoreGenerated,
  buildKeywordSuggestMessages,
  buildLoreWandMessages,
  mergeKeywords,
} from '../services/loreCollaborator'
import { settingsService } from '../services/settingsService'
import { archiveService } from '../services/archiveService'
import {
  worldInfoService,
  type GlobalLorebook,
} from '../services/worldInfoService'
import { estimateTokens } from '../utils/tokenEstimate'

export function LorebookEditScreen() {
  const { lorebookId } = useParams<{ lorebookId: string }>()
  const navigate = useNavigate()
  const [draft, setDraft] = useState<GlobalLorebook | null>(null)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void (async () => {
      if (!lorebookId) return
      const found = await worldInfoService.getById(lorebookId)
      if (!found) {
        setError('Lorebook not found.')
        return
      }
      setDraft(found)
    })()
  }, [lorebookId])

  const tokens = useMemo(() => {
    if (!draft) return 0
    return estimateTokens(
      draft.book.entries
        .filter((e) => e.enabled)
        .map((e) => e.content)
        .join('\n'),
    )
  }, [draft])

  const save = async (next: GlobalLorebook = draft!) => {
    if (!next) return
    setSaving(true)
    setError('')
    try {
      const saved = await worldInfoService.upsert(next)
      setDraft(saved)
      setStatus('Saved.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const patchBook = (partial: Partial<GlobalLorebook['book']>) => {
    if (!draft) return
    setDraft({ ...draft, book: { ...draft.book, ...partial } })
    setStatus('')
  }

  const addEntry = () => {
    if (!draft) return
    const entries = [...draft.book.entries, emptyLorebookEntry({ name: 'New entry' })]
    const next = { ...draft, book: { ...draft.book, entries } }
    setDraft(next)
    setEditingIndex(entries.length - 1)
  }

  const updateEntry = (index: number, entry: LorebookEntry) => {
    if (!draft) return
    const entries = draft.book.entries.slice()
    entries[index] = entry
    setDraft({ ...draft, book: { ...draft.book, entries } })
    setStatus('')
  }

  const removeEntry = (index: number) => {
    if (!draft) return
    if (!window.confirm('Delete this entry?')) return
    const entries = draft.book.entries.filter((_, i) => i !== index)
    setDraft({ ...draft, book: { ...draft.book, entries } })
    setEditingIndex(null)
  }

  const exportBook = () => {
    if (!draft) return
    const blob = new Blob([worldInfoService.exportJson(draft)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${draft.book.name || 'lorebook'}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const remove = async () => {
    if (!draft) return
    if (
      !window.confirm(
        `Delete lorebook “${draft.book.name || 'Untitled'}”? It will move to Archive.`,
      )
    )
      return
    await archiveService.archiveLorebook(draft.id)
    navigate('/settings/lore', { replace: true })
  }

  if (!draft && !error) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }
  if (!draft) {
    return (
      <div className="space-y-3">
        <Link
          to="/settings/lore"
          className="inline-flex items-center gap-1.5 text-anima-gold"
        >
          <UiIcon icon={ArrowLeft} size={16} />
          Lorebooks
        </Link>
        <p className="text-sm text-anima-danger">{error}</p>
      </div>
    )
  }

  const editing =
    editingIndex != null ? draft.book.entries[editingIndex] : null

  return (
    <div className="space-y-4 pb-24">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <Link
          to="/settings/lore/books"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          <UiIcon icon={ArrowLeft} size={18} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold text-anima-text">
            {draft.book.name || 'Lorebook'}
          </h1>
          <TokenBadge tokens={tokens} />
        </div>
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-sm text-anima-gold hover:bg-anima-gold/10"
          onClick={exportBook}
        >
          Export
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>
      </StickyPageHeader>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      {status ? <p className="text-sm text-anima-gold">{status}</p> : null}

      {editing && editingIndex != null ? (
        <EntryEditor
          bookName={draft.book.name}
          entry={editing}
          onChange={(e) => updateEntry(editingIndex, e)}
          onBack={() => setEditingIndex(null)}
          onDelete={() => removeEntry(editingIndex)}
        />
      ) : (
        <>
          <FieldBlock>
            <FieldLabel>Name</FieldLabel>
            <TextInput
              value={draft.book.name}
              onChange={(v) => patchBook({ name: v })}
            />
          </FieldBlock>
          <FieldBlock>
            <FieldLabel>Description</FieldLabel>
            <TextArea
              value={draft.book.description}
              onChange={(v) => patchBook({ description: v })}
              rows={2}
            />
          </FieldBlock>
          <div className="grid grid-cols-2 gap-3">
            <FieldBlock>
              <FieldLabel>Scan depth</FieldLabel>
              <TextInput
                value={String(draft.book.scanDepth)}
                onChange={(v) =>
                  patchBook({
                    scanDepth: Math.min(
                      50,
                      Math.max(1, Number.parseInt(v, 10) || 4),
                    ),
                  })
                }
              />
            </FieldBlock>
            <FieldBlock>
              <FieldLabel>Token budget</FieldLabel>
              <TextInput
                value={String(draft.book.tokenBudget)}
                onChange={(v) =>
                  patchBook({
                    tokenBudget: Math.min(
                      4000,
                      Math.max(10, Number.parseInt(v, 10) || 512),
                    ),
                  })
                }
              />
            </FieldBlock>
          </div>
          <ToggleRow
            label="Recursive scanning"
            hint="Matched entry text can pull more entries"
            checked={draft.book.recursiveScanning}
            onChange={(v) => patchBook({ recursiveScanning: v })}
          />

          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-anima-text">
              Entries ({draft.book.entries.length})
            </h2>
            <button
              type="button"
              className="rounded-full bg-anima-gold/15 px-3 py-1 text-xs font-medium text-anima-gold"
              onClick={addEntry}
            >
              + Entry
            </button>
          </div>

          {draft.book.entries.length === 0 ? (
            <p className="text-sm text-anima-muted">No entries yet.</p>
          ) : (
            <ul className="divide-y divide-anima-border/80 overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/60">
              {draft.book.entries.map((entry, index) => (
                <li key={`${entry.id ?? index}-${index}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-3 text-left hover:bg-white/[0.03]"
                    onClick={() => setEditingIndex(index)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm text-anima-text">
                          {entryDisplayLabel(entry)}
                        </span>
                        <TokenBadge tokens={estimateTokens(entry.content)} />
                        {!entry.enabled ? (
                          <span className="text-[10px] text-anima-muted">
                            off
                          </span>
                        ) : null}
                        {entry.constant ? (
                          <span className="text-[10px] text-anima-gold">
                            always
                          </span>
                        ) : null}
                      </div>
                      <div className="truncate text-xs text-anima-muted">
                        {entry.keys.join(', ') || 'No keywords'}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => void remove()}
            className="w-full rounded-xl border border-anima-danger/40 py-2.5 text-sm text-anima-danger hover:bg-anima-danger/10"
          >
            Delete lorebook
          </button>
        </>
      )}
    </div>
  )
}

function EntryEditor({
  bookName,
  entry,
  onChange,
  onBack,
  onDelete,
}: {
  bookName: string
  entry: LorebookEntry
  onChange: (e: LorebookEntry) => void
  onBack: () => void
  onDelete: () => void
}) {
  const [aiBusy, setAiBusy] = useState('')
  const [error, setError] = useState('')

  const draftCtx = () => ({
    bookName,
    name: entry.name,
    keys: entry.keys.join(', '),
    content: entry.content,
  })

  const runWand = async (
    field: 'name' | 'keys' | 'content',
    choice: FieldWandChoice,
  ) => {
    setAiBusy(expansionBusyLabel(choice.expansion))
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const text = await runCollaboratorCompletion(
        buildLoreWandMessages({
          field,
          draft: draftCtx(),
          guidanceNote: collab.guidanceNote,
          expansion: choice.expansion,
          customGuidance: choice.customGuidance,
        }),
      )
      if (field === 'name') {
        onChange({
          ...entry,
          name: appendLoreGenerated(entry.name, text, 'name'),
        })
      } else if (field === 'keys') {
        onChange({
          ...entry,
          keys: appendLoreGenerated(entry.keys.join(', '), text, 'keys')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        })
      } else {
        onChange({
          ...entry,
          content: appendLoreGenerated(entry.content, text, 'content'),
        })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Wand failed')
    } finally {
      setAiBusy('')
    }
  }

  const suggestKeywords = async () => {
    if (!entry.content.trim()) {
      setError('Write lore content first.')
      return
    }
    setAiBusy('Suggesting keywords…')
    setError('')
    try {
      const collab = await settingsService.getCollaboratorSettings()
      const text = await runCollaboratorCompletion(
        buildKeywordSuggestMessages({
          draft: draftCtx(),
          guidanceNote: collab.guidanceNote,
        }),
      )
      onChange({
        ...entry,
        keys: mergeKeywords(entry.keys.join(', '), text)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Suggest failed')
    } finally {
      setAiBusy('')
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-anima-gold hover:underline"
      >
        <UiIcon icon={ArrowLeft} size={14} />
        Back to entries
      </button>
      {aiBusy ? <AiBusyBanner status={aiBusy} /> : null}
      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
      <FieldWithWand
        label="Label"
        busy={Boolean(aiBusy) && aiBusy !== 'Suggesting keywords…'}
        onWand={(choice) => void runWand('name', choice)}
      >
        <TextInput
          value={entry.name}
          onChange={(v) => onChange({ ...entry, name: v })}
        />
      </FieldWithWand>
      <FieldWithWand
        label="Keywords"
        hint="Comma-separated"
        busy={Boolean(aiBusy) && aiBusy !== 'Suggesting keywords…'}
        onWand={(choice) => void runWand('keys', choice)}
      >
        <TextInput
          value={entry.keys.join(', ')}
          onChange={(v) =>
            onChange({
              ...entry,
              keys: v
                .split(/[,;\n]/)
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
        />
      </FieldWithWand>
      <button
        type="button"
        disabled={Boolean(aiBusy)}
        onClick={() => void suggestKeywords()}
        className="w-full rounded-xl border border-anima-gold/40 py-2 text-sm text-anima-gold disabled:opacity-50"
      >
        Suggest keywords from content
      </button>
      {entry.selective ? (
        <FieldBlock>
          <FieldLabel hint="Also required when Selective is on">
            Secondary keywords
          </FieldLabel>
          <TextInput
            value={entry.secondaryKeys.join(', ')}
            onChange={(v) =>
              onChange({
                ...entry,
                secondaryKeys: v
                  .split(/[,;\n]/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
          />
        </FieldBlock>
      ) : null}
      <FieldWithWand
        label="Lore content"
        busy={Boolean(aiBusy) && aiBusy !== 'Suggesting keywords…'}
        onWand={(choice) => void runWand('content', choice)}
      >
        <TextArea
          value={entry.content}
          onChange={(v) => onChange({ ...entry, content: v })}
          rows={8}
          minHeight={160}
        />
      </FieldWithWand>
      <ToggleRow
        label="Enabled"
        hint="Off entries are ignored during chat."
        checked={entry.enabled}
        onChange={(v) => onChange({ ...entry, enabled: v })}
      />
      <ToggleRow
        label="Always on (constant)"
        hint="Include every turn (still limited by the token budget)."
        checked={entry.constant}
        onChange={(v) => onChange({ ...entry, constant: v })}
      />
      <ToggleRow
        label="Selective"
        hint="Needs a primary and secondary keyword"
        checked={entry.selective}
        onChange={(v) => onChange({ ...entry, selective: v })}
      />
      <div className="grid grid-cols-2 gap-3">
        <FieldBlock>
          <FieldLabel>Order</FieldLabel>
          <TextInput
            value={String(entry.insertionOrder)}
            onChange={(v) =>
              onChange({
                ...entry,
                insertionOrder: Number.parseInt(v, 10) || 100,
              })
            }
          />
        </FieldBlock>
        <FieldBlock>
          <FieldLabel>Priority</FieldLabel>
          <TextInput
            value={String(entry.priority)}
            onChange={(v) =>
              onChange({
                ...entry,
                priority: Number.parseInt(v, 10) || 10,
              })
            }
          />
        </FieldBlock>
      </div>
      <button
        type="button"
        onClick={onDelete}
        className="w-full rounded-xl border border-anima-danger/40 py-2.5 text-sm text-anima-danger"
      >
        Delete entry
      </button>
    </div>
  )
}
