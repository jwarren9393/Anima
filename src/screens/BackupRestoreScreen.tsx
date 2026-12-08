import { useRef, useState } from 'react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import {
  AppBackupException,
  backupService,
  type AppBackupSummary,
} from '../services/backupService'

function formatSummary(s: AppBackupSummary): string {
  const parts = [
    `${s.fileCount} files`,
    `${s.avatarCount} avatars`,
    `${s.settingsCount} settings`,
  ]
  if (s.chatBackgroundCount > 0) {
    parts.splice(2, 0, `${s.chatBackgroundCount} backgrounds`)
  }
  if (s.trashCount > 0) {
    parts.push(`${s.trashCount} archive`)
  }
  return parts.join(' · ')
}

export function BackupRestoreScreen() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<{
    bytes: Uint8Array
    summary: AppBackupSummary
    fileName: string
  } | null>(null)

  async function onCreateBackup() {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { json, summary } = await backupService.createBackup()
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      a.href = url
      a.download = `anima-${stamp}.anima-backup`
      a.click()
      URL.revokeObjectURL(url)
      setMessage(`Backup created (${formatSummary(summary)}). API key was not included.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function onPickFile(file: File | null) {
    if (!file) return
    setBusy(true)
    setError(null)
    setMessage(null)
    setPending(null)
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      const payload = await backupService.inspectBackup(buf)
      setPending({
        bytes: buf,
        summary: payload.summary,
        fileName: file.name,
      })
      setMessage(
        `Ready to restore “${file.name}” (${formatSummary(payload.summary)}). This replaces library data in this browser. Your API key stays as-is.`,
      )
    } catch (e) {
      setError(
        e instanceof AppBackupException
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      )
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function onConfirmRestore() {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const summary = await backupService.restoreBackup(pending.bytes)
      setMessage(
        `Restore complete (${formatSummary(summary)}). Open Home to see library counts, then API & connection.`,
      )
      setPending(null)
    } catch (e) {
      setError(
        e instanceof AppBackupException
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <StickyPageHeader>
      <header className="flex items-start gap-2">
        <SettingsBackLink />
        <div>
          <h2 className="text-xl font-medium text-anima-text">Backup / restore</h2>
          <p className="mt-1 text-sm text-anima-muted">
            Portable <code>.anima-backup</code> files (
            <code>anima_backup_v1</code>), including older Anima backups. API key
            is never imported or exported.
          </p>
        </div>
      </header>
      </StickyPageHeader>

      <section className="space-y-3 rounded-2xl border border-anima-border bg-anima-surface/80 p-5">
        <h3 className="text-sm font-medium text-anima-text">Create backup</h3>
        <p className="text-sm text-anima-muted">
          Downloads a JSON whitelist of documents, avatars, chat backgrounds, and
          non-secret settings from IndexedDB.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onCreateBackup()}
          className="rounded-lg bg-anima-gold px-4 py-2 text-sm font-medium text-anima-bg disabled:opacity-50"
        >
          Create backup
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-anima-border bg-anima-surface/80 p-5">
        <h3 className="text-sm font-medium text-anima-text">Restore backup</h3>
        <p className="text-sm text-anima-muted">
          Pick a file exported from Anima (this app or an older backup). Replaces
          chats, characters, personas, lore, workshops, drafts, roadway cache,
          settings, and images in this browser.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".anima-backup,application/json,.json"
          className="block w-full text-sm text-anima-muted file:mr-3 file:rounded-lg file:border-0 file:bg-anima-panel file:px-3 file:py-2 file:text-anima-text"
          onChange={(e) => void onPickFile(e.target.files?.[0] ?? null)}
        />
        {pending && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirmRestore()}
            className="rounded-lg border border-anima-gold/50 bg-anima-gold/15 px-4 py-2 text-sm font-medium text-anima-gold disabled:opacity-50"
          >
            Confirm restore of {pending.fileName}
          </button>
        )}
      </section>

      {message && (
        <p className="rounded-lg border border-anima-border bg-anima-panel/80 px-3 py-2 text-sm text-anima-text">
          {message}
        </p>
      )}
      {error && (
        <p className="rounded-lg border border-anima-danger/40 bg-anima-danger/10 px-3 py-2 text-sm text-anima-danger">
          {error}
        </p>
      )}
    </div>
  )
}
