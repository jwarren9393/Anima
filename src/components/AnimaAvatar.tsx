import { useEffect, useState } from 'react'
import { db } from '../db/animaDb'
import { blobRowId } from '../db/schema'

export function AnimaAvatar({
  fileName,
  name,
  size = 40,
}: {
  fileName?: string | null
  name: string
  size?: number
}) {
  const [url, setUrl] = useState<string | null>(null)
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

  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-anima-panel text-sm font-medium text-anima-gold ring-1 ring-anima-border"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initial
      )}
    </div>
  )
}
