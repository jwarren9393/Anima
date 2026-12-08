import { useEffect, useMemo, useState } from 'react'
import { MoreVertical } from 'lucide-react'
import { AnimaAvatar } from './AnimaAvatar'
import { AutoGrowTextarea } from './AutoGrowTextarea'
import { UiIcon } from './UiIcon'
import { nanoGptService } from '../services/nanogptService'
import { avatarService } from '../services/avatarService'
import { settingsService } from '../services/settingsService'
import {
  imageModelDisplayName,
  preferredSquareResolution,
  type NanoGptImageModelInfo,
} from '../types/nanogpt'

function modelLabel(
  model: NanoGptImageModelInfo,
  subscriptionOnly: boolean,
): string {
  const bits = [imageModelDisplayName(model)]
  if (model.subscriptionIncluded || subscriptionOnly) {
    bits.push('Included')
  } else {
    bits.push('Paid')
    if (model.pricePerImageUsd != null) {
      bits.push(`$${model.pricePerImageUsd.toFixed(3)}`)
    }
  }
  if (model.nsfw) bits.push('NSFW')
  return bits.join(' · ')
}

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
  const [models, setModels] = useState<NanoGptImageModelInfo[]>([])
  const [subscriptionOnly, setSubscriptionOnly] = useState(false)
  const [loadingModels, setLoadingModels] = useState(true)
  const [modelsError, setModelsError] = useState('')
  const [creditsHint, setCreditsHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null)
  const [previewMime, setPreviewMime] = useState('image/png')

  const selected = useMemo(
    () => models.find((m) => m.id === model) ?? null,
    [models, model],
  )

  useEffect(() => {
    void (async () => {
      const saved = await settingsService.getImageModel()
      const subOnly = await settingsService.getUseSubscriptionApi()
      setSubscriptionOnly(subOnly)
      try {
        const list = await nanoGptService.listImageModels({
          subscriptionOnly: subOnly,
        })
        let next = saved
        if (list.length && !list.some((m) => m.id === next)) {
          next = list[0]!.id
        }
        setModels(list)
        setModel(next)
      } catch (e) {
        setModelsError(
          e instanceof Error ? e.message : 'Could not load image models',
        )
        setModel(saved)
      } finally {
        setLoadingModels(false)
      }

      try {
        const credits = await nanoGptService.fetchCreditUsage()
        const images = credits.dailyImages
        if (images) {
          setCreditsHint(
            `${Math.round(images.remaining)} / ${Math.round(images.limit)} daily images remaining`,
          )
        }
      } catch {
        // optional
      }
    })()
  }, [])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const confirmPaidIfNeeded = (info: NanoGptImageModelInfo | null) => {
    if (subscriptionOnly) return true
    if (!info || info.subscriptionIncluded) return true
    const price = info.pricePerImageUsd
    const priceText =
      price == null
        ? 'This model may charge wallet money.'
        : `This model is about $${price.toFixed(3)} per image (wallet).`
    return window.confirm(
      `“${imageModelDisplayName(info)}” is not on NanoGPT’s subscription image list.\n\n` +
        `${priceText}\n\n` +
        'Continue only if you are okay spending real money. ' +
        'To stay on subscription allowance, turn on Use subscription API in Settings → API & connection.',
    )
  }

  const generate = async () => {
    if (!prompt.trim()) {
      setError('Write a prompt first.')
      return
    }
    if (!model.trim()) {
      setError('Choose an image model in Settings → API & connection.')
      return
    }
    if (!confirmPaidIfNeeded(selected)) return

    setBusy(true)
    setError('')
    try {
      await settingsService.setImageModel(model.trim())
      const resolution = selected
        ? preferredSquareResolution(selected)
        : undefined
      const result = await nanoGptService.generateImage({
        prompt: prompt.trim(),
        model: model.trim(),
        resolution,
        subscriptionOnly,
      })
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      const blob = new Blob([result.bytes.buffer as ArrayBuffer], {
        type: result.mimeType,
      })
      setPreviewUrl(URL.createObjectURL(blob))
      setPreviewBytes(result.bytes)
      setPreviewMime(result.mimeType)

      try {
        const credits = await nanoGptService.fetchCreditUsage()
        const images = credits.dailyImages
        if (images) {
          setCreditsHint(
            `${Math.round(images.remaining)} / ${Math.round(images.limit)} daily images remaining`,
          )
        }
      } catch {
        // optional
      }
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
            {subscriptionOnly
              ? 'Subscription mode: only NanoGPT subscription image models are shown (image allowance, not wallet money).'
              : 'Subscription mode is off — paid image models can charge wallet money. Turn on Use subscription API in Settings to hide them.'}
          </p>
          {creditsHint ? (
            <p className="mt-1 text-xs text-anima-gold/80">{creditsHint}</p>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {error ? <p className="text-sm text-anima-danger">{error}</p> : null}
          {modelsError ? (
            <p className="text-sm text-anima-muted">{modelsError}</p>
          ) : null}
          <label className="block text-xs text-anima-muted">Prompt</label>
          <AutoGrowTextarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            minRows={4}
            maxRows={12}
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm leading-relaxed text-anima-text outline-none focus:border-anima-gold/60"
          />
          <label className="block text-xs text-anima-muted">Image model</label>
          {loadingModels ? (
            <p className="text-sm text-anima-muted">Loading models…</p>
          ) : models.length > 0 ? (
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {modelLabel(m, subscriptionOnly)}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text outline-none focus:border-anima-gold/60"
              placeholder="model id"
            />
          )}
          {selected?.resolutions?.length ? (
            <p className="text-xs text-anima-muted">
              Resolution: {preferredSquareResolution(selected) ?? 'default'}
            </p>
          ) : null}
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
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  const runExport = async (name: string) => {
    try {
      const msg = await avatarService.exportDownload(name)
      setStatus(msg)
      setMenuFor(null)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Export failed')
    }
  }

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
            Tap to use. Open the menu for export or delete (long-press also
            works).
          </p>
          {status ? (
            <p className="mt-1 text-xs text-anima-gold">{status}</p>
          ) : null}
        </div>
        <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto p-3">
          {files.length === 0 ? (
            <p className="col-span-3 text-sm text-anima-muted">No avatars yet.</p>
          ) : (
            files.map((name) => (
              <div
                key={name}
                className={
                  name === current
                    ? 'relative overflow-hidden rounded-xl border-2 border-anima-gold'
                    : 'relative overflow-hidden rounded-xl border border-anima-border'
                }
              >
                <button
                  type="button"
                  onClick={() => onPick(name)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenuFor(name)
                  }}
                  className="flex aspect-square w-full items-center justify-center bg-anima-bg"
                >
                  <AnimaAvatar
                    fileName={name}
                    name=""
                    size={96}
                    interactive={false}
                  />
                </button>
                <button
                  type="button"
                  aria-label="Avatar actions"
                  className="absolute right-1 top-1 rounded-md bg-black/55 px-1.5 py-0.5 text-xs text-white"
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenuFor(name)
                  }}
                >
                  <UiIcon icon={MoreVertical} size={14} className="text-white" />
                </button>
              </div>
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

      {menuFor ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center"
          onClick={() => setMenuFor(null)}
        >
          <div
            className="w-full max-w-sm rounded-t-2xl border border-anima-border bg-anima-surface p-3 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-2 truncate px-1 text-xs text-anima-muted">
              {menuFor}
            </p>
            <button
              type="button"
              className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/5"
              onClick={() => {
                onPick(menuFor)
                setMenuFor(null)
              }}
            >
              Use this avatar
            </button>
            <button
              type="button"
              className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-anima-text hover:bg-white/5"
              onClick={() => void runExport(menuFor)}
            >
              Export / download
            </button>
            <button
              type="button"
              className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-anima-danger hover:bg-white/5"
              onClick={() => {
                if (window.confirm(`Delete ${menuFor}?`)) {
                  onDelete(menuFor)
                  setMenuFor(null)
                }
              }}
            >
              Delete
            </button>
            <button
              type="button"
              className="mt-1 w-full rounded-xl py-2 text-sm text-anima-muted"
              onClick={() => setMenuFor(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
