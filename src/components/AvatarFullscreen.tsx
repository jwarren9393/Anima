import { useEffect, useState } from 'react'
import { db } from '../db/animaDb'
import { blobRowId } from '../db/schema'

/** Full-screen portrait. Tap anywhere (or Close) to dismiss. */
export function AvatarFullscreen({
  fileName,
  label,
  onClose,
}: {
  fileName?: string | null
  label?: string
  onClose: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const initial = (label?.trim()[0] ?? '?').toUpperCase()

  useEffect(() => {
    let revoked: string | null = null
    let cancelled = false
    void (async () => {
      if (!fileName) {
        setUrl(null)
        return
      }
      const row = await db.blobs.get(blobRowId('avatar', fileName))
      if (cancelled) return
      if (!row) {
        setUrl(null)
        return
      }
      const objectUrl = URL.createObjectURL(row.blob)
      revoked = objectUrl
      setUrl(objectUrl)
    })()
    return () => {
      cancelled = true
      if (revoked) URL.revokeObjectURL(revoked)
    }
  }, [fileName])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-black/95"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={label?.trim() || 'Avatar'}
    >
      <div className="flex justify-end p-3">
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-sm text-white/70 hover:bg-white/10"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-5 pb-12">
        {url ? (
          <img
            src={url}
            alt={label?.trim() || 'Avatar'}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="flex h-48 w-48 items-center justify-center rounded-full bg-anima-panel text-5xl font-semibold text-anima-gold ring-1 ring-anima-border">
            {initial}
          </div>
        )}
      </div>
      {label?.trim() ? (
        <p className="pb-6 text-center text-sm text-white/70">{label.trim()}</p>
      ) : null}
    </div>
  )
}
