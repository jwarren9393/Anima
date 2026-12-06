import { useEffect, useState } from 'react'
import { AnimaAvatar } from './AnimaAvatar'
import { nanoGptService } from '../services/nanogptService'
import { settingsService } from '../services/settingsService'

export function GenerateAvatarSheet({
  title = 'Generate avatar',
  initialPrompt,
  onAccept,
  onClose,
}: {
  title?: string
  initialPrompt: string
  onAccept: (bytes: Uint8Array, mimeType: string) => void | Promise<void>
  onClose: () => void
}) {
  const [prompt, setPrompt] = useState(initialPrompt)
  const [model, setModel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null)
  const [previewMime, setPreviewMime] = useState('image/png')

  useEffect(() => {
    void settingsService.getImageModel().then(setModel)
  }, [])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const generate = async () => {
    if (!prompt.trim()) {
      setError('Write a prompt first.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await nanoGptService.generateImage({
        prompt: prompt.trim(),
        model: model.trim() || undefined,
      })
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      const blob = new Blob([result.bytes.buffer as ArrayBuffer], {
        type: result.mimeType,
      })
      setPreviewUrl(URL.createObjectURL(blob))
      setPreviewBytes(result.bytes)
      setPreviewMime(result.mimeType)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Image generation failed')
    } finally {
      setBusy(false)
    }
  }

  const accept = async () => {
    if (!previewBytes) return
    setBusy(true)
    try {
      await onAccept(previewBytes, previewMime)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save avatar')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-anima-border px-4 py-3">
          <h2 className="text-sm font-semibold text-anima-text">{title}</h2>
          <p className="mt-1 text-xs text-anima-muted">
            Uses your image model from API settings. NanoGPT may charge for
            each generation.
          </p>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
          <label className="block text-xs text-anima-muted">Prompt</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={5}
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
          />
          <label className="block text-xs text-anima-muted">Image model</label>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
          />
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Preview"
              className="mx-auto max-h-64 rounded-xl border border-anima-gold/40"
            />
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-anima-border p-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void generate()}
            className="flex-1 rounded-xl bg-anima-gold py-2.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {busy ? 'Working…' : previewUrl ? 'Generate again' : 'Generate'}
          </button>
          {previewBytes ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void accept()}
              className="flex-1 rounded-xl border border-anima-gold/50 py-2.5 text-sm text-anima-gold disabled:opacity-50"
            >
              Accept
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl py-2 text-sm text-anima-muted hover:bg-white/5"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

export function AvatarHistorySheet({
  files,
  current,
  onPick,
  onDelete,
  onClose,
}: {
  files: string[]
  current?: string | null
  onPick: (fileName: string) => void
  onDelete: (fileName: string) => void
  onClose: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-hidden rounded-t-2xl border border-anima-border bg-anima-surface sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-anima-border px-4 py-3">
          <h2 className="text-sm font-semibold text-anima-text">
            Avatar history
          </h2>
          <p className="mt-1 text-xs text-anima-muted">
            Past generations stay here. Tap to use one again.
          </p>
        </div>
        <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto p-3">
          {files.length === 0 ? (
            <p className="col-span-3 text-sm text-anima-muted">No avatars yet.</p>
          ) : (
            files.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onPick(name)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  if (window.confirm(`Delete ${name}?`)) onDelete(name)
                }}
                className={
                  name === current
                    ? 'overflow-hidden rounded-xl border-2 border-anima-gold'
                    : 'overflow-hidden rounded-xl border border-anima-border'
                }
              >
                <div className="flex aspect-square items-center justify-center bg-anima-bg">
                  <AnimaAvatar fileName={name} name="" size={96} />
                </div>
              </button>
            ))
          )}
        </div>
        <button
          type="button"
          className="w-full border-t border-anima-border py-3 text-sm text-anima-gold"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </div>
  )
}
