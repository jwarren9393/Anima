import { useState } from 'react'
import {
  parseWorkshopMessageSegments,
  workshopCardBadge,
  workshopCardCopyText,
  type WorkshopMessageSegment,
} from '../services/workshopCardBlocks'
import { copyText } from '../utils/clipboard'
import { RpRichText } from './RpRichText'

function CardBlock({
  segment,
  copyKey,
  copiedKey,
  onCopied,
}: {
  segment: Extract<WorkshopMessageSegment, { kind: 'card' }>
  copyKey: string
  copiedKey: string | null
  onCopied: (key: string) => void
}) {
  const copied = copiedKey === copyKey
  return (
    <div
      className="rounded-xl border border-anima-gold/35 bg-anima-surface/70 px-3 py-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1.5 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-anima-gold">
            {workshopCardBadge(segment.cardKind)}
          </div>
          {segment.title ? (
            <div className="mt-0.5 text-sm font-medium text-anima-text">
              {segment.title}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="shrink-0 rounded-lg border border-anima-border px-2 py-1 text-[11px] font-medium text-anima-gold hover:bg-white/5"
          onClick={() => {
            void (async () => {
              const ok = await copyText(workshopCardCopyText(segment))
              if (ok) onCopied(copyKey)
            })()
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-anima-text">
        {segment.body}
      </p>
    </div>
  )
}

/** Workshop bubble body — splits Narrator/Director/option cards into copyable blocks. */
export function WorkshopMessageBody({
  text,
  onGold = false,
  onEdit,
  onOpenMenu,
  disabled,
}: {
  text: string
  onGold?: boolean
  onEdit: () => void
  onOpenMenu: () => void
  disabled?: boolean
}) {
  const segments = parseWorkshopMessageSegments(text)
  const hasCards = segments.some((s) => s.kind === 'card')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const isUser = onGold

  const markCopied = (key: string) => {
    setCopiedKey(key)
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur))
    }, 1500)
  }

  if (!hasCards) {
    return (
      <button
        type="button"
        disabled={disabled}
        title="Tap to edit · Long press for options"
        onClick={onEdit}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!disabled) onOpenMenu()
        }}
        className={
          isUser
            ? 'max-w-[92%] rounded-2xl bg-anima-gold px-3 py-2 text-left text-sm text-black disabled:opacity-60'
            : 'max-w-[92%] rounded-2xl bg-anima-panel px-3 py-2 text-left text-sm text-anima-text ring-1 ring-anima-border disabled:opacity-60'
        }
      >
        <RpRichText text={text} isUser={isUser} />
      </button>
    )
  }

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        if (!disabled) onOpenMenu()
      }}
      className={
        isUser
          ? 'max-w-[92%] space-y-2 rounded-2xl bg-anima-gold/15 px-3 py-2.5 ring-1 ring-anima-gold/40'
          : 'max-w-[92%] space-y-2 rounded-2xl bg-anima-panel px-3 py-2.5 ring-1 ring-anima-border'
      }
    >
      {segments.map((seg, i) => {
        if (seg.kind === 'prose') {
          return (
            <button
              key={`p-${i}`}
              type="button"
              disabled={disabled}
              title="Tap to edit message"
              onClick={onEdit}
              className="block w-full text-left text-sm text-anima-text disabled:opacity-60"
            >
              <RpRichText text={seg.text} />
            </button>
          )
        }
        return (
          <CardBlock
            key={`c-${i}`}
            segment={seg}
            copyKey={`${i}:${seg.title}`}
            copiedKey={copiedKey}
            onCopied={markCopied}
          />
        )
      })}
      <button
        type="button"
        disabled={disabled}
        className="text-[11px] text-anima-muted underline-offset-2 hover:text-anima-gold hover:underline disabled:opacity-40"
        onClick={onEdit}
      >
        Edit full message
      </button>
    </div>
  )
}
