import { useEffect, useState } from 'react'
import type { Character } from '../models/character'
import type { Persona } from '../models/persona'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { characterService } from '../services/characterService'
import { personaService } from '../services/personaService'
import { formatCharacterSourceBlock } from '../services/characterCollaborator'
import { formatPersonaSourceBlock } from '../services/personaCollaborator'

export type CrossReferencePick = {
  sourceLabel: string
  sourceBlock: string
  notes: string
}

export function CrossReferenceSourceSheet({
  excludeCharacterId,
  excludePersonaId,
  busy,
  onCancel,
  onConfirm,
}: {
  excludeCharacterId?: string | null
  excludePersonaId?: string | null
  busy?: boolean
  onCancel: () => void
  onConfirm: (pick: CrossReferencePick) => void
}) {
  const [tab, setTab] = useState<'characters' | 'personas'>('characters')
  const [characters, setCharacters] = useState<Character[]>([])
  const [personas, setPersonas] = useState<Persona[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void (async () => {
      const [chars, pers] = await Promise.all([
        characterService.loadCharacters(),
        personaService.loadPersonas(),
      ])
      setCharacters(
        chars.filter((c) => c.id !== excludeCharacterId && !c.temporary),
      )
      setPersonas(
        pers.filter(
          (p) => p.id !== excludePersonaId && p.id !== '__plain_user__',
        ),
      )
      setLoading(false)
    })()
  }, [excludeCharacterId, excludePersonaId])

  const confirm = () => {
    if (!selectedId) return
    if (tab === 'characters') {
      const c = characters.find((x) => x.id === selectedId)
      if (!c) return
      onConfirm({
        sourceLabel: `Character · ${c.name}`,
        sourceBlock: formatCharacterSourceBlock(c),
        notes,
      })
      return
    }
    const p = personas.find((x) => x.id === selectedId)
    if (!p) return
    onConfirm({
      sourceLabel: `Persona · ${p.name}`,
      sourceBlock: formatPersonaSourceBlock(p),
      notes,
    })
  }

  const list = tab === 'characters' ? characters : personas

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-anima-border bg-anima-surface p-4">
        <h2 className="mb-1 text-lg font-semibold text-anima-text">
          Base on another card
        </h2>
        <p className="mb-3 text-xs text-anima-muted">
          Borrow shared-world facts from a character or persona. Your card stays
          the target identity.
        </p>
        <div className="mb-3 flex gap-2">
          <button
            type="button"
            className={`rounded-full px-3 py-1.5 text-xs ${
              tab === 'characters'
                ? 'bg-anima-gold text-black'
                : 'border border-anima-border text-anima-muted'
            }`}
            onClick={() => {
              setTab('characters')
              setSelectedId('')
            }}
          >
            Characters
          </button>
          <button
            type="button"
            className={`rounded-full px-3 py-1.5 text-xs ${
              tab === 'personas'
                ? 'bg-anima-gold text-black'
                : 'border border-anima-border text-anima-muted'
            }`}
            onClick={() => {
              setTab('personas')
              setSelectedId('')
            }}
          >
            Personas
          </button>
        </div>
        {loading ? (
          <p className="text-sm text-anima-muted">Loading…</p>
        ) : (
          <ul className="mb-3 max-h-48 space-y-1 overflow-y-auto">
            {list.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`w-full rounded-lg px-2.5 py-2 text-left text-sm ${
                    selectedId === item.id
                      ? 'bg-anima-gold/15 text-anima-gold'
                      : 'text-anima-text hover:bg-white/[0.03]'
                  }`}
                  onClick={() => setSelectedId(item.id)}
                >
                  {item.name}
                </button>
              </li>
            ))}
            {!list.length ? (
              <li className="px-2 text-sm text-anima-muted">None available.</li>
            ) : null}
          </ul>
        )}
        <label className="mb-4 block text-xs text-anima-muted">
          How should they connect? (optional)
          <AutoGrowTextarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            minRows={3}
            maxRows={10}
            className="mt-1 w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
            placeholder="Rivals in the same guild; she remembers his debt…"
          />
        </label>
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
            disabled={busy || !selectedId}
            className="rounded-full bg-anima-gold px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
            onClick={confirm}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  )
}
