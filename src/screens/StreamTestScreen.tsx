import { useEffect, useState } from 'react'
import { nanoGptService } from '../services/nanogptService'
import { settingsService } from '../services/settingsService'
import {
  NanoGptCancelledException,
  NanoGptException,
} from '../types/nanogpt'

export function StreamTestScreen() {
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState(
    'Write two short sentences about a rainy café. Stream slowly.',
  )
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void settingsService.getModel().then(setModel)
  }, [])

  async function onSend() {
    setBusy(true)
    setStopped(false)
    setError(null)
    setReply('')
    try {
      const text = await nanoGptService.streamToString(
        {
          model: model || (await settingsService.getModel()),
          messages: [
            {
              role: 'system',
              content: 'You are a concise writing assistant for Anima PWA tests.',
            },
            { role: 'user', content: prompt },
          ],
          sampling: await settingsService.getSampling(),
        },
        (full) => setReply(full),
      )
      setReply(text)
    } catch (e) {
      if (e instanceof NanoGptCancelledException) {
        setStopped(true)
      } else {
        setError(e instanceof NanoGptException ? e.message : String(e))
      }
    } finally {
      setBusy(false)
    }
  }

  function onStop() {
    nanoGptService.cancelActiveStream()
    setStopped(true)
    setBusy(false)
  }

  async function onCompleteOnce() {
    setBusy(true)
    setError(null)
    setStopped(false)
    try {
      const text = await nanoGptService.complete({
        model: model || (await settingsService.getModel()),
        messages: [{ role: 'user', content: prompt }],
        sampling: await settingsService.getSampling(),
      })
      setReply(text)
    } catch (e) {
      setError(e instanceof NanoGptException ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h2 className="text-xl font-medium text-anima-gold">Stream test</h2>
        <p className="mt-1 text-sm text-anima-muted">
          Proves SSE streaming + Stop (partial text kept) against NanoGPT with your
          saved key and model.
        </p>
      </div>

      <label className="block text-sm text-anima-muted">
        Model
        <input
          value={model}
          onChange={(e) => setModel(e.target.value)}
          className="mt-1 w-full rounded-lg border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text"
        />
      </label>

      <label className="block text-sm text-anima-muted">
        Prompt
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={4}
          className="mt-1 w-full rounded-lg border border-anima-border bg-anima-bg px-3 py-2 text-sm text-anima-text"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        {!busy ? (
          <button
            type="button"
            onClick={() => void onSend()}
            className="rounded-lg bg-anima-gold px-4 py-2 text-sm font-medium text-anima-bg"
          >
            Stream reply
          </button>
        ) : (
          <button
            type="button"
            onClick={onStop}
            className="rounded-lg bg-anima-danger px-4 py-2 text-sm font-medium text-white"
          >
            Stop
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void onCompleteOnce()}
          className="rounded-lg border border-anima-border px-4 py-2 text-sm text-anima-muted disabled:opacity-40"
        >
          Complete (non-stream)
        </button>
      </div>

      {(busy || stopped) && (
        <p className="text-xs text-anima-muted">
          {busy
            ? 'Generating… tap Stop to cancel (keeps partial text).'
            : 'Stopped — partial text kept below.'}
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-anima-danger/40 bg-anima-danger/10 px-3 py-2 text-sm text-anima-danger">
          {error}
        </p>
      )}

      <div className="min-h-40 whitespace-pre-wrap rounded-2xl border border-anima-border bg-anima-panel/70 p-4 text-sm leading-relaxed text-anima-text">
        {reply || (
          <span className="text-anima-muted">Reply streams here…</span>
        )}
      </div>
    </div>
  )
}
