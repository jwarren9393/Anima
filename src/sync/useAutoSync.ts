import { useEffect, useRef } from 'react'
import { onLocalChange } from '../db/animaDb'
import { syncNow } from './syncService'

const MIN_GAP_MS = 2 * 60_000
const AFTER_EDIT_DELAY_MS = 20_000
const AFTER_EDIT_MIN_GAP_MS = 30_000

/**
 * Sync when the app opens, returns to the foreground, comes back online,
 * and shortly after local library edits. No-op while sync is off / incomplete.
 */
export function useAutoSync(): void {
  const lastRun = useRef(0)

  useEffect(() => {
    const trigger = (minGap: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
        return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      const now = Date.now()
      if (now - lastRun.current < minGap) return
      lastRun.current = now
      void syncNow()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') trigger(MIN_GAP_MS)
    }
    const onOnline = () => trigger(MIN_GAP_MS)

    let editTimer: ReturnType<typeof setTimeout> | undefined
    const stopListening = onLocalChange(() => {
      clearTimeout(editTimer)
      editTimer = setTimeout(
        () => trigger(AFTER_EDIT_MIN_GAP_MS),
        AFTER_EDIT_DELAY_MS,
      )
    })

    trigger(0)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      clearTimeout(editTimer)
      stopListening()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [])
}
