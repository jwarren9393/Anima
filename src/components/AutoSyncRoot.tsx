import type { ReactNode } from 'react'
import { useAutoSync } from '../sync/useAutoSync'

/** Mounts Ledger-style auto-sync (dormant until Cloud sync is configured). */
export function AutoSyncRoot({ children }: { children: ReactNode }) {
  useAutoSync()
  return children
}
