import { useEffect, useState } from 'react'
import { entryDisplayLabel, type LorebookEntry } from '../models/lorebook'
import type { Character } from '../models/character'
import type { Persona } from '../models/persona'
import {
  emptyChatKit,
  type WorkshopChatKit,
  type WorldWorkshop,
} from '../models/workshop'
import type { LorebookGapSuggestion } from '../services/worldWorkshopBuilder'
import { characterService } from '../services/characterService'
import { personaService } from '../services/personaService'
import { AutoGrowTextarea } from '../components/AutoGrowTextarea'
import { ModalShell } from './workshopExportUi'

export function GapChecklistSheet({
  items,
  busy,
  onCancel,
  onCreateAnyway,
  onFillGaps,
}: {
  items: string[]
  busy?: boolean
  onCancel: () => void
  onCreateAnyway: () => void
  onFillGaps: () => void
}) {
  return (
    <ModalShell title="World Info gaps" onClose={busy ? undefined : onCancel}>
      <p className="mb-3 text-xs text-anima-muted">
        Quick audit before first lorebook create. You can fill these, or create
        the book as-is.
      </p>
      <ul className="mb-4 max-h-52 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-anima-text">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-full px-3 py-2 text-sm text-anima-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full border border-anima-gold/40 px-3 py-2 text-sm text-anima-gold"
          onClick={onCreateAnyway}
        >
          Create lorebook
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-3 py-2 text-sm font-semibold text-black"
          onClick={onFillGaps}
        >
          Fill gaps…
        </button>
      </div>
    </ModalShell>
  )
}

export function GapFillPickSheet({
  suggestions,
  busy,
  onCancel,
  onContinue,
}: {
  suggestions: LorebookGapSuggestion[]
  busy?: boolean
  onCancel: () => void
  onContinue: (entries: LorebookEntry[]) => void
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    for (const s of suggestions) init[s.id] = true
    return init
  })
  const chosen = suggestions.filter((s) => selected[s.id]).map((s) => s.entry)

  return (
    <ModalShell title="Fill lorebook gaps" onClose={busy ? undefined : onCancel}>
      <p className="mb-3 text-xs text-anima-muted">
        Selected entries seed the lorebook export. Untick any you don’t want.
      </p>
      <ul className="mb-4 max-h-56 space-y-2 overflow-y-auto">
        {suggestions.map((s) => (
          <li key={s.id}>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-anima-border/70 px-2.5 py-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={!!selected[s.id]}
                disabled={busy}
                onChange={(e) =>
                  setSelected((prev) => ({ ...prev, [s.id]: e.target.checked }))
                }
              />
              <span>
                <span className="font-medium text-anima-text">{s.gap}</span>
                <span className="mt-0.5 block text-xs text-anima-muted">
                  {entryDisplayLabel(s.entry)}
                  {s.entry.keys.length
                    ? ` · ${s.entry.keys.slice(0, 3).join(', ')}`
                    : ''}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          className="rounded-full px-4 py-2 text-sm text-anima-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !chosen.length}
          className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={() => onContinue(chosen)}
        >
          Continue export
        </button>
      </div>
    </ModalShell>
  )
}

export function CastUpdatePickSheet({
  cast,
  busy,
  onCancel,
  onContinue,
}: {
  cast: Character[]
  busy?: boolean
  onCancel: () => void
  onContinue: (character: Character, depth: 'standard' | 'enrich') => void
}) {
  const [id, setId] = useState(cast[0]?.id ?? '')
  const [depth, setDepth] = useState<'standard' | 'enrich'>('standard')
  const picked = cast.find((c) => c.id === id)

  return (
    <ModalShell title="Update workshop cast" onClose={busy ? undefined : onCancel}>
      <p className="mb-3 text-xs text-anima-muted">
        Merge workshop details into an existing linked card (review before save).
      </p>
      <ul className="mb-3 max-h-44 space-y-1 overflow-y-auto">
        {cast.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className={`w-full rounded-lg px-2.5 py-2 text-left text-sm ${
                id === c.id
                  ? 'bg-anima-gold/15 text-anima-gold'
                  : 'text-anima-text hover:bg-white/[0.03]'
              }`}
              onClick={() => setId(c.id)}
            >
              {c.name}
            </button>
          </li>
        ))}
      </ul>
      <div className="mb-4 space-y-1 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="radio"
            checked={depth === 'standard'}
            onChange={() => setDepth('standard')}
          />
          Standard update
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            checked={depth === 'enrich'}
            onChange={() => setDepth('enrich')}
          />
          Add more workshop details
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className="rounded-full px-4 py-2 text-sm text-anima-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!picked || busy}
          className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
          onClick={() => picked && onContinue(picked, depth)}
        >
          Update
        </button>
      </div>
    </ModalShell>
  )
}

export function StartRoleplaySheet({
  onCancel,
  onSolo,
  onGroup,
}: {
  onCancel: () => void
  onSolo: () => void
  onGroup: () => void
}) {
  return (
    <ModalShell title="Start roleplay" onClose={onCancel}>
      <p className="mb-4 text-xs text-anima-muted">
        Manual pick — choose any library cast. Distinct from Play this world
        (which uses linked cast + chat kit).
      </p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          className="rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black"
          onClick={onSolo}
        >
          Solo
        </button>
        <button
          type="button"
          className="rounded-xl border border-anima-gold/40 py-2.5 text-sm text-anima-gold"
          onClick={onGroup}
        >
          Group
        </button>
        <button
          type="button"
          className="rounded-full px-4 py-2 text-sm text-anima-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </ModalShell>
  )
}

export function ChatKitSheet({
  workshop,
  onClose,
  onSave,
}: {
  workshop: WorldWorkshop
  onClose: () => void
  onSave: (kit: WorkshopChatKit) => void
}) {
  const [kit, setKit] = useState<WorkshopChatKit>(
    () => workshop.chatKit ?? emptyChatKit(),
  )
  const [characters, setCharacters] = useState<Character[]>([])
  const [personas, setPersonas] = useState<Persona[]>([])

  useEffect(() => {
    void (async () => {
      const [chars, pers] = await Promise.all([
        characterService.loadCharacters(),
        personaService.loadPersonas(),
      ])
      const linked = new Set(workshop.linkedCharacterIds)
      const cast = [
        ...chars.filter((c) => linked.has(c.id)),
        ...chars.filter(
          (c) => c.sourceWorkshopId === workshop.id && !linked.has(c.id),
        ),
      ]
      setCharacters(cast.length ? cast : chars)
      setPersonas(pers.filter((p) => p.id !== '__plain_user__'))
    })()
  }, [workshop.id, workshop.linkedCharacterIds])

  const toggleCast = (id: string) => {
    setKit((prev) => {
      const has = prev.defaultCastOrder.includes(id)
      return {
        ...prev,
        defaultCastOrder: has
          ? prev.defaultCastOrder.filter((x) => x !== id)
          : [...prev.defaultCastOrder, id],
      }
    })
  }

  return (
    <ModalShell title="Default chat kit" onClose={onClose}>
      <p className="mb-3 text-xs text-anima-muted">
        Used by Play this world. Leave cast empty to use linked characters.
      </p>
      <label className="mb-3 flex items-center gap-2 text-sm text-anima-text">
        <input
          type="checkbox"
          checked={kit.defaultLorebookEnabled}
          onChange={(e) =>
            setKit((p) => ({ ...p, defaultLorebookEnabled: e.target.checked }))
          }
        />
        Attach linked lorebook when playing
      </label>
      <label className="mb-3 flex items-center gap-2 text-sm text-anima-text">
        <input
          type="checkbox"
          checked={kit.autoReply}
          onChange={(e) =>
            setKit((p) => ({ ...p, autoReply: e.target.checked }))
          }
        />
        Auto-reply in group chats
      </label>
      <label className="mb-3 block text-xs text-anima-muted">
        Default persona
        <select
          className="mt-1 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text"
          value={kit.defaultPersonaId ?? ''}
          onChange={(e) =>
            setKit((p) => ({
              ...p,
              defaultPersonaId: e.target.value || null,
            }))
          }
        >
          <option value="">Workshop linked / app default</option>
          {personas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="mb-3">
        <p className="mb-1 text-xs text-anima-muted">Default cast order</p>
        <ul className="max-h-36 space-y-1 overflow-y-auto">
          {characters.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-2 text-sm text-anima-text">
                <input
                  type="checkbox"
                  checked={kit.defaultCastOrder.includes(c.id)}
                  onChange={() => toggleCast(c.id)}
                />
                {c.name}
              </label>
            </li>
          ))}
          {!characters.length ? (
            <li className="text-xs text-anima-muted">No cast yet.</li>
          ) : null}
        </ul>
      </div>
      <label className="mb-4 block text-xs text-anima-muted">
        Default Author’s Note
        <AutoGrowTextarea
          className="mt-1 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm leading-relaxed text-anima-text"
          minRows={3}
          maxRows={10}
          value={kit.defaultAuthorsNote}
          onChange={(e) =>
            setKit((p) => ({ ...p, defaultAuthorsNote: e.target.value }))
          }
          placeholder="Leave blank to use World context: &lt;summary&gt;"
        />
      </label>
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
          onClick={() => onSave(kit)}
        >
          Save kit
        </button>
      </div>
    </ModalShell>
  )
}
