import { Link } from 'react-router-dom'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { useEffect, useState } from 'react'
import { db } from '../db/animaDb'
import {
  isSyncReady,
  normalizeWorkerUrl,
  type SyncConfig,
} from '../sync/config'
import {
  forgetSyncConfig,
  loadSyncConfig,
  saveSyncConfig,
} from '../sync/configStore'
import { createHttpTransport } from '../sync/httpTransport'
import {
  describeSyncError,
  syncNow,
  useSyncRunning,
} from '../sync/syncService'

type Notice = { tone: 'ok' | 'err'; text: string } | null

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/** Settings → Cloud sync — Boundless/Ledger-style Worker + R2. */
export function CloudSyncScreen() {
  const running = useSyncRunning()
  const [config, setConfig] = useState<SyncConfig | null>(null)
  const [workerUrl, setWorkerUrl] = useState('')
  const [token, setToken] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [notice, setNotice] = useState<Notice>(null)
  const [testing, setTesting] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)

  useEffect(() => {
    void loadSyncConfig(db).then((c) => {
      setConfig(c)
      setWorkerUrl(c.workerUrl)
      setToken(c.token)
      setPassphrase(c.passphrase)
    })
  }, [])

  async function reload() {
    const c = await loadSyncConfig(db)
    setConfig(c)
    return c
  }

  async function persist(
    patch: Partial<SyncConfig> = {},
  ): Promise<string | null> {
    const url = normalizeWorkerUrl(workerUrl)
    if (!url.ok) {
      setNotice({ tone: 'err', text: url.message })
      return null
    }
    if (!token.trim()) {
      setNotice({
        tone: 'err',
        text: 'Enter the sync token (the SYNC_TOKEN you set on the Worker).',
      })
      return null
    }
    const next = await saveSyncConfig(db, {
      workerUrl: url.url,
      token: token.trim(),
      passphrase,
      ...patch,
    })
    setConfig(next)
    setWorkerUrl(url.url)
    return url.url
  }

  async function test() {
    setNotice(null)
    const url = await persist()
    if (!url) return
    setTesting(true)
    try {
      const r = await createHttpTransport(url, token.trim()).ping()
      setNotice({
        tone: 'ok',
        text: r.hasData
          ? `Connected. The cloud already holds data (${fmtBytes(r.size ?? 0)}).`
          : 'Connected. The cloud is empty — the first sync will upload this device’s data.',
      })
    } catch (e) {
      setNotice({ tone: 'err', text: describeSyncError(e) })
    } finally {
      setTesting(false)
    }
  }

  async function runNow() {
    setNotice(null)
    if (!(await persist())) return
    const report = await syncNow(db)
    await reload()
    if (report.status === 'ok') {
      const r = report.result
      setNotice({
        tone: 'ok',
        text: `Synced. ${r.pulled} item${r.pulled === 1 ? '' : 's'} updated here, ${r.removed} removed here${r.uploaded ? ', cloud updated' : ''}.`,
      })
    } else if (report.status === 'error') {
      setNotice({ tone: 'err', text: report.message })
    } else {
      setNotice({ tone: 'err', text: 'Turn on Cloud sync first.' })
    }
  }

  async function toggle(on: boolean) {
    setNotice(null)
    if (!on) {
      const next = await saveSyncConfig(db, { enabled: false })
      setConfig(next)
      return
    }
    if (!(await persist({ enabled: true }))) return
    await runNow()
  }

  async function forget() {
    await forgetSyncConfig(db)
    setWorkerUrl('')
    setToken('')
    setPassphrase('')
    setConfirmForget(false)
    setConfig(await loadSyncConfig(db))
    setNotice({
      tone: 'ok',
      text: 'Sync settings removed from this device. Your library and the cloud copy are untouched.',
    })
  }

  if (!config) {
    return (
      <div className="mx-auto max-w-2xl p-4 text-sm text-anima-muted">
        Loading…
      </div>
    )
  }

  const ready = isSyncReady(config)

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-10">
      <StickyPageHeader>
      <header className="flex items-start gap-2">
        <Link
          to="/settings"
          className="mt-0.5 rounded-full p-2 text-anima-gold hover:bg-anima-gold/10"
          aria-label="Back"
        >
          ←
        </Link>
        <div>
          <h2 className="text-xl font-medium text-anima-text">Cloud sync</h2>
          <p className="mt-1 text-sm text-anima-muted">
            Optional. Uses your own Cloudflare Worker + R2 bucket. Your NanoGPT
            API key, avatars, and chat backgrounds stay on this device only.
          </p>
        </div>
      </header>
      </StickyPageHeader>

      <section className="space-y-4 rounded-2xl border border-anima-border bg-anima-surface/80 p-5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-anima-text">
            Sync this device with the cloud
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            aria-label="Enable cloud sync"
            onClick={() => void toggle(!config.enabled)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              config.enabled ? 'bg-anima-gold' : 'bg-anima-panel'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition-transform ${
                config.enabled ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-anima-muted">
          <span
            className={`rounded-full px-2 py-0.5 ${
              ready
                ? 'bg-emerald-950 text-emerald-300'
                : 'bg-anima-panel text-anima-muted'
            }`}
          >
            {ready ? 'On' : config.enabled ? 'Incomplete' : 'Off'}
          </span>
          {config.lastSyncedAt ? (
            <span>
              Last synced {new Date(config.lastSyncedAt).toLocaleString()}
              {config.lastSummary
                ? ` · ${config.lastSummary.total} items`
                : ''}
            </span>
          ) : null}
        </div>

        {config.lastError ? (
          <p
            role="alert"
            className="rounded-lg border border-anima-danger/40 bg-anima-danger/10 px-3 py-2 text-sm text-anima-danger"
          >
            Last sync failed: {config.lastError}
          </p>
        ) : null}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-anima-muted">
            Sync Worker URL
          </span>
          <input
            value={workerUrl}
            onChange={(e) => setWorkerUrl(e.target.value)}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://anima-sync.your-account.workers.dev"
            className="w-full rounded-lg border border-anima-border bg-anima-panel px-3 py-2 text-sm text-anima-text"
          />
          <span className="text-xs text-anima-muted">
            Your sync Worker, e.g. https://anima-sync.&lt;account&gt;.workers.dev
            — not the app address.
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-anima-muted">
            Sync token
          </span>
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="paste token"
            className="w-full rounded-lg border border-anima-border bg-anima-panel px-3 py-2 text-sm text-anima-text"
          />
          <span className="text-xs text-anima-muted">
            The SYNC_TOKEN secret on the Worker. Stored only here — never in
            backups or the cloud snapshot.
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-anima-muted">
            Encryption passphrase (optional)
          </span>
          <input
            type="password"
            autoComplete="new-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="leave empty for no encryption"
            className="w-full rounded-lg border border-anima-border bg-anima-panel px-3 py-2 text-sm text-anima-text"
          />
          <span className="text-xs text-anima-muted">
            Encrypts on this device before upload (AES-256-GCM). Same passphrase
            on every device — if lost, the cloud copy cannot be read.
          </span>
        </label>

        {notice ? (
          <p
            role={notice.tone === 'err' ? 'alert' : 'status'}
            className={`rounded-lg px-3 py-2 text-sm ${
              notice.tone === 'ok'
                ? 'border border-emerald-800/50 bg-emerald-950/40 text-emerald-300'
                : 'border border-anima-danger/40 bg-anima-danger/10 text-anima-danger'
            }`}
          >
            {notice.text}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={testing || running}
            onClick={() => void test()}
            className="rounded-lg border border-anima-border bg-anima-panel px-3 py-2 text-sm text-anima-text disabled:opacity-50"
          >
            {testing ? 'Testing…' : 'Test connection'}
          </button>
          <button
            type="button"
            disabled={running || !config.enabled}
            onClick={() => void runNow()}
            className="rounded-lg bg-anima-gold px-3 py-2 text-sm font-medium text-anima-bg disabled:opacity-50"
          >
            {running ? 'Syncing…' : 'Sync now'}
          </button>
          {!confirmForget ? (
            <button
              type="button"
              disabled={!config.workerUrl && !config.token && !config.passphrase}
              onClick={() => setConfirmForget(true)}
              className="rounded-lg px-3 py-2 text-sm text-anima-muted hover:text-anima-text disabled:opacity-50"
            >
              Forget settings…
            </button>
          ) : (
            <span className="flex flex-wrap items-center gap-2 rounded-lg bg-anima-panel px-3 py-2 text-xs text-anima-muted">
              Remove address, token and passphrase from this device? (Cloud
              stays.)
              <button
                type="button"
                onClick={() => void forget()}
                className="rounded bg-anima-danger/20 px-2 py-1 text-anima-danger"
              >
                Yes, forget
              </button>
              <button
                type="button"
                onClick={() => setConfirmForget(false)}
                className="rounded px-2 py-1 text-anima-text"
              >
                Cancel
              </button>
            </span>
          )}
        </div>

        <p className="text-xs text-anima-muted">
          Syncs chats, characters, personas, lore, workshops, drafts, roadway
          cache, and non-secret settings. Newest file wins; settings use a
          single stamp. Auto-syncs on open, return to foreground, reconnect, and
          ~20 s after edits. See docs/cloudflare-setup.md.
        </p>
      </section>
    </div>
  )
}
