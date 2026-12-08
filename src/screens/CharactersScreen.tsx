import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, MoreVertical } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { useNavigate } from 'react-router-dom'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { TokenBadge } from '../components/TokenBadge'
import { UiIcon } from '../components/UiIcon'
import { type Character } from '../models/character'
import {
  ALL_CATEGORIES_FILTER,
  characterCategoryService,
  type CharacterCategoryState,
} from '../services/characterCategoryService'
import { avatarService } from '../services/avatarService'
import { looksLikePng, parseCardBytes } from '../services/characterCardCodec'
import { characterService } from '../services/characterService'
import { estimateTokens } from '../utils/tokenEstimate'

function cardTokens(c: Character): number {
  return estimateTokens(
    [
      c.name,
      c.description,
      c.personality,
      c.scenario,
      c.firstMes,
      c.mesExample,
      c.systemPrompt,
      c.postHistoryInstructions,
      ...(c.alternateGreetings ?? []),
    ].join('\n'),
  )
}

export function CharactersScreen() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [characters, setCharacters] = useState<Character[]>([])
  const [catState, setCatState] = useState<CharacterCategoryState | null>(null)
  const [categoryId, setCategoryId] = useState(ALL_CATEGORIES_FILTER)
  const [fullOnly, setFullOnly] = useState(false)
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setCharacters(await characterService.loadCharacters())
    setCatState(await characterCategoryService.loadState())
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const visible = useMemo(() => {
    let list = characters
    if (catState) {
      list = characterCategoryService.filterCharacters(
        list,
        catState,
        categoryId,
      )
    }
    if (fullOnly) list = characterCategoryService.filterFullCardsOnly(list)
    const q = filter.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q),
    )
  }, [characters, catState, categoryId, fullOnly, filter])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const c = await characterService.create()
      navigate(`/settings/characters/${c.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create character')
    } finally {
      setBusy(false)
    }
  }

  const onImportFile = async (file: File) => {
    setError('')
    setBusy(true)
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      if (looksLikePng(buf) || /\.png$/i.test(file.name)) {
        const id = `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        const card = parseCardBytes(buf, id)
        if (!card.name.trim()) {
          setError('Imported PNG card has no name.')
          return
        }
        const avatarFileName = await avatarService.saveBytes(
          card.id,
          buf,
          'image/png',
        )
        card.avatarFileName = avatarFileName
        await characterService.upsert(card)
        await reload()
        return
      }

      const text = new TextDecoder('utf-8').decode(buf)
      const parsed = JSON.parse(text) as unknown
      const cards = characterService.importFromJson(parsed)
      if (!cards.length) {
        setError('No character cards found in that file.')
        return
      }
      const all = await characterService.loadCharacters()
      for (const card of cards) {
        const clash = all.some((c) => c.id === card.id)
        if (clash) {
          card.id = `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        }
        all.unshift(card)
      }
      await characterService.saveCharacters(all)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  const addCategory = async () => {
    const name = window.prompt('New category name')?.trim()
    if (!name) return
    await characterCategoryService.upsertCategory(name)
    await reload()
  }

  const assignCategories = async (character: Character) => {
    if (!catState) return
    if (catState.categories.length === 0) {
      window.alert('Create a category first (Category dropdown → New…).')
      return
    }
    const current = characterCategoryService.categoriesForCharacter(
      catState,
      character.id,
    )
    const lines = catState.categories
      .map(
        (c, i) =>
          `${i + 1}. ${c.name}${current.includes(c.id) ? ' [on]' : ''}`,
      )
      .join('\n')
    const raw = window.prompt(
      `Toggle categories for ${character.name}.\nEnter numbers to assign (comma-separated), or leave blank to clear.\n\n${lines}`,
      current
        .map((id) => catState.categories.findIndex((c) => c.id === id) + 1)
        .filter((n) => n > 0)
        .join(','),
    )
    if (raw == null) return
    const picks = raw
      .split(/[,;\s]+/)
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isFinite(n) && n >= 1)
    const ids = picks
      .map((n) => catState.categories[n - 1]?.id)
      .filter((id): id is string => Boolean(id))
    await characterCategoryService.setCategoriesForCharacter(character.id, ids)
    await reload()
  }

  return (
    <div className="space-y-4 pb-8">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <SettingsBackLink />
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          Characters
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
          accept="application/json,.json,image/png,.png"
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
        Import SillyTavern cards (.json or .png). PNG cards keep the image as
        the avatar. Organize with categories — the same character can be in
        several lists.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={categoryId}
          onChange={(e) => {
            if (e.target.value === '__new__') {
              void addCategory()
              return
            }
            setCategoryId(e.target.value)
          }}
          className="min-w-[10rem] flex-1 rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text"
        >
          <option value={ALL_CATEGORIES_FILTER}>All characters</option>
          {(catState?.categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="__new__">+ New category…</option>
        </select>
        <button
          type="button"
          onClick={() => setFullOnly(false)}
          className={
            !fullOnly
              ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-semibold text-black'
              : 'rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold'
          }
        >
          <span className="inline-flex items-center gap-1">
            {!fullOnly ? <UiIcon icon={Check} size={12} className="text-black" /> : null}
            All
          </span>
        </button>
        <button
          type="button"
          onClick={() => setFullOnly(true)}
          className={
            fullOnly
              ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-semibold text-black'
              : 'rounded-full border border-anima-gold/40 px-3 py-1.5 text-xs text-anima-gold'
          }
        >
          Full cards only
        </button>
      </div>

      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter characters…"
        className="w-full rounded-xl border border-anima-border bg-anima-surface/80 px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
      />

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}

      {visible.length === 0 ? (
        <p className="text-sm text-anima-muted">
          No characters yet. Create one or restore a backup.
        </p>
      ) : (
        <ul className="divide-y divide-anima-border/80 overflow-hidden rounded-2xl border border-anima-border bg-anima-surface/60">
          {visible.map((c) => (
            <li key={c.id} className="flex items-stretch">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left hover:bg-white/[0.03]"
                onClick={() => navigate(`/settings/characters/${c.id}`)}
              >
                <AnimaAvatar
                  fileName={c.avatarFileName}
                  name={c.name}
                  interactive={false}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-anima-gold">
                      {c.name}
                    </span>
                    <TokenBadge tokens={cardTokens(c)} />
                    {c.temporary ? (
                      <span className="rounded-full bg-white/10 px-1.5 text-[10px] text-anima-muted">
                        temp
                      </span>
                    ) : null}
                  </div>
                  <div className="truncate text-xs text-anima-muted">
                    {c.description || c.personality || 'Character card'}
                  </div>
                </div>
              </button>
              <button
                type="button"
                title="Categories"
                className="px-3 text-anima-muted hover:text-anima-gold"
                onClick={() => void assignCategories(c)}
                aria-label="Categories"
              >
                <UiIcon icon={MoreVertical} size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
