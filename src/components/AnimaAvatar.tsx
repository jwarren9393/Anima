import { useEffect, useRef, useState } from 'react'
import { db } from '../db/animaDb'
import { blobRowId } from '../db/schema'
import { AvatarFullscreen } from './AvatarFullscreen'

/**
 * Avatar image or initials.
 * When interactive (default): tap opens fullscreen; long-press / right-click
 * runs onLongPress (e.g. open character card from chat).
 */
export function AnimaAvatar({
  fileName,
  name,
  size = 40,
  interactive = true,
  onTap,
  onLongPress,
  className = '',
}: {
  fileName?: string | null
  name: string
  size?: number
  /** When true, tap opens fullscreen unless onTap is set. */
  interactive?: boolean
  onTap?: () => void
  onLongPress?: () => void
  className?: string
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const longPressTimer = useRef<number | null>(null)
  const longPressFired = useRef(false)
  const initial = (name.trim()[0] ?? '?').toUpperCase()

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

  const clearLongPress = () => {
    if (longPressTimer.current != null) {
      window.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }

  const handleTap = () => {
    if (longPressFired.current) {
      longPressFired.current = false
      return
    }
    if (onTap) {
      onTap()
      return
    }
    if (interactive) setFullscreen(true)
  }

  const canInteract = interactive || !!onTap || !!onLongPress

  const px = `calc(${size}px * var(--anima-avatar-scale, 1))`
  const radius = 'var(--anima-avatar-radius, 9999px)'
  const core = (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden bg-anima-panel text-sm font-medium text-anima-gold ring-1 ring-anima-border ${className}`}
      style={{ width: px, height: px, borderRadius: radius }}
      aria-hidden={!canInteract}
    >
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initial
      )}
    </div>
  )

  if (!canInteract) {
    return core
  }

  return (
    <>
      <button
        type="button"
        className="shrink-0 p-0"
        style={{ borderRadius: radius }}
        title={
          onLongPress
            ? 'Tap for full portrait · long-press to open card'
            : interactive
              ? 'Tap for full portrait'
              : undefined
        }
        aria-label={name.trim() || 'Avatar'}
        onClick={(e) => {
          e.stopPropagation()
          handleTap()
        }}
        onPointerDown={(e) => {
          if (!onLongPress || e.button !== 0) return
          longPressFired.current = false
          clearLongPress()
          longPressTimer.current = window.setTimeout(() => {
            longPressFired.current = true
            onLongPress()
          }, 450)
        }}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onContextMenu={(e) => {
          if (!onLongPress) return
          e.preventDefault()
          e.stopPropagation()
          onLongPress()
        }}
      >
        {core}
      </button>
      {fullscreen ? (
        <AvatarFullscreen
          fileName={fileName}
          label={name}
          onClose={() => setFullscreen(false)}
        />
      ) : null}
    </>
  )
}
