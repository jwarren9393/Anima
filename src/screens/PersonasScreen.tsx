import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { Link, useNavigate } from 'react-router-dom'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { TokenBadge } from '../components/TokenBadge'
import { personaPromptText, type Persona } from '../models/persona'
import { personaService } from '../services/personaService'
import { settingsService } from '../services/settingsService'
import { estimateTokens } from '../utils/tokenEstimate'

export function PersonasScreen() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [personas, setPersonas] = useState<Persona[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    const [list, active] = await Promise.all([
      personaService.loadPersonas(),
      settingsService.getActivePersonaId(),
    ])
    setPersonas(list)
    setActiveId(active)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const sorted = useMemo(() => personas, [personas])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const p = await personaService.create()
      navigate(`/settings/personas/${p.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create persona')
    } finally {
      setBusy(false)
    }
  }

  const setDefault = async (id: string) => {
    await settingsService.setActivePersonaId(id)
    setActiveId(id)
  }

  const onImportFile = async (file: File) => {
    setError('')
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as unknown
      const cards = personaService.importFromJson(parsed)
      if (!cards.length) {
        setError('No personas found in that file.')
        return
      }
      const all = await personaService.loadPersonas()
      for (const card of cards) {
        if (all.some((p) => p.id === card.id)) {
          card.id = `persona_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        }
        all.unshift(card)
      }
      await personaService.savePersonas(all)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed')
    }
  }

  return (
    <div className="space-y-4 pb-8">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <Link
          to="/settings"
          className="rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          Personas
        </h1>
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-sm text-anima-gold hover:bg-anima-gold/10"
          onClick={() => fileRef.current?.click()}
        >
          Import
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-full bg-anima-gold px-3 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          onClick={() => void create()}
        >
          + New
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void onImportFile(f)
          }}
        />
      </header>
      </StickyPageHeader>

      <p className="text-xs text-anima-muted">
        Personas are who <em>you</em> are in chat (&#123;&#123;user&#125;&#125;). The
        default is used when you start a new chat. Plain User is always available
        without saving a card.
      </p>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      {sorted.length === 0 ? (
        <p className="text-sm text-anima-muted">
          No personas yet. Create one or import a JSON file.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border/80 overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/60">
          {sorted.map((p) => {
            const isDefault = activeId === p.id
            return (
              <li key={p.id} className="flex items-stretch">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left hover:bg-white/[0.03]"
                  onClick={() => navigate(`/settings/personas/${p.id}`)}
                >
                  <AnimaAvatar
                    fileName={p.avatarFileName}
                    name={p.name}
                    interactive={false}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-anima-text">
                        {p.name}
                      </span>
                      <TokenBadge tokens={estimateTokens(personaPromptText(p))} />
                      {isDefault ? (
                        <span className="rounded-full bg-anima-gold/20 px-1.5 text-[10px] font-medium text-anima-gold">
                          default
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-anima-muted">
                      {p.description || 'Persona card'}
                    </div>
                  </div>
                </button>
                {!isDefault ? (
                  <button
                    type="button"
                    className="shrink-0 px-3 text-xs text-anima-gold hover:bg-anima-gold/10"
                    onClick={() => void setDefault(p.id)}
                  >
                    Set default
                  </button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
