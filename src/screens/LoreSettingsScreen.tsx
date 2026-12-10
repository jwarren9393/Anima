import { useEffect, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { Link, useLocation } from 'react-router-dom'
import { readReturnTo, settingsNavState } from '../utils/settingsNav'
import {
  SettingsField,
  SettingsToggle,
} from '../components/PresetPicker'
import { settingsService } from '../services/settingsService'
import { worldInfoService } from '../services/worldInfoService'

export function LoreSettingsScreen() {
  const location = useLocation()
  const navState = settingsNavState(readReturnTo(location.state, '/'))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [bookCount, setBookCount] = useState(0)
  const [enabledCount, setEnabledCount] = useState(0)
  const [scanDepth, setScanDepth] = useState('4')
  const [tokenBudget, setTokenBudget] = useState('512')
  const [recursive, setRecursive] = useState(false)

  useEffect(() => {
    void (async () => {
      const lore = await settingsService.getLoreSettings()
      setScanDepth(String(lore.scanDepth))
      setTokenBudget(String(lore.tokenBudget))
      setRecursive(lore.recursiveScanning)
      const books = await worldInfoService.loadBooks()
      setBookCount(books.length)
      setEnabledCount(books.filter((b) => b.enabled).length)
      setLoading(false)
    })()
  }, [])

  const save = async () => {
    setError('')
    setStatus('')
    const depth = Number(scanDepth)
    const budget = Number(tokenBudget)
    if (!Number.isFinite(depth) || depth < 1 || depth > 50) {
      setError('Scan depth must be 1–50.')
      return
    }
    if (!Number.isFinite(budget) || budget < 10 || budget > 4000) {
      setError('Token budget must be 10–4000.')
      return
    }
    setSaving(true)
    try {
      await settingsService.saveLoreSettings({
        scanDepth: depth,
        tokenBudget: budget,
        recursiveScanning: recursive,
      })
      setStatus('World Info settings saved.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  return (
    <div className="space-y-5 pb-24">
      <StickyPageHeader>
      <header className="flex items-center gap-2">
        <SettingsBackLink />
        <h1 className="flex-1 text-xl font-semibold text-anima-text">
          World Info &amp; lore
        </h1>
      </header>
      {status ? (
        <p className="mt-1.5 text-xs text-anima-gold">{status}</p>
      ) : null}
      </StickyPageHeader>

      {error ? <p className="text-sm text-anima-danger">{error}</p> : null}


      <h2 className="text-sm font-semibold text-anima-text">Global lorebooks</h2>
      <p className="text-xs text-anima-muted">
        {enabledCount} of {bookCount} enabled. Pick books per chat at start or
        Manage cast — they are not forced on for every chat from Settings.
      </p>
      <Link
        to="/settings/lore/books"
        state={navState}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-anima-gold py-3 text-sm font-semibold text-black"
      >
        Manage global lorebooks ({bookCount})
      </Link>

      <h2 className="text-sm font-semibold text-anima-text">Scan behavior</h2>
      <SettingsField
        label="Scan depth (messages)"
        value={scanDepth}
        onChange={setScanDepth}
        help="How many recent messages to check for keywords. Default 4."
      />
      <SettingsField
        label="Token budget"
        value={tokenBudget}
        onChange={setTokenBudget}
        help="Max lore size per turn (approximate). Default 512."
      />
      <SettingsToggle
        label="Recursive scanning"
        subtitle="Let matched lore trigger related entries. All entries still share the same token budget."
        checked={recursive}
        onChange={setRecursive}
      />

      <button
        type="button"
        disabled={saving}
        onClick={() => void save()}
        className="w-full rounded-xl bg-anima-gold py-3 text-sm font-semibold text-black disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save World Info settings'}
      </button>

      <h2 className="text-sm font-semibold text-anima-text">
        Per-character lorebooks
      </h2>
      <p className="text-xs text-anima-muted">
        Open a character → edit the card. Embedded character_book from imported
        ST cards is kept on the character JSON (editor lore tab lands later).
      </p>
      <Link
        to="/settings/characters"
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-anima-gold/40 py-3 text-sm text-anima-gold"
      >
        Edit character cards
      </Link>
    </div>
  )
}
