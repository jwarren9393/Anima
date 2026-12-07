import { useSyncExternalStore } from 'react'
import { db, type AnimaDatabase } from '../db/animaDb'
import { normalizeWorkerUrl } from './config'
import { loadSyncConfig, saveSyncConfig } from './configStore'
import { SyncError } from './errors'
import {
  createHttpTransport,
  type SyncTransport,
} from './httpTransport'
import {
  pullFromCloud,
  pushToCloud,
  type SyncResult,
} from './syncEngine'

export type SyncReport =
  | { status: 'dormant' }
  | { status: 'ok'; result: SyncResult }
  | { status: 'error'; message: string }

let running: Promise<SyncReport> | null = null
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((l) => l())
}

export function useSyncRunning(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    () => running !== null,
    () => false,
  )
}

async function withLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return task()
  return locks.request('anima-sync', task)
}

export function describeSyncError(error: unknown): string {
  if (error instanceof SyncError) return error.message
  return error instanceof Error
    ? `Sync failed: ${error.message}`
    : 'Sync failed for an unknown reason.'
}

function runManual(
  direction: 'pull' | 'push',
  database: AnimaDatabase = db,
  makeTransport: (
    url: string,
    token: string,
  ) => SyncTransport = createHttpTransport,
): Promise<SyncReport> {
  if (running) return running
  const current = (async (): Promise<SyncReport> => {
    const config = await loadSyncConfig(database)
    const url = normalizeWorkerUrl(config.workerUrl)
    if (!url.ok) return { status: 'dormant' }
    if (!config.token.trim()) return { status: 'dormant' }
    try {
      const fn = direction === 'pull' ? pullFromCloud : pushToCloud
      const result = await withLock(() =>
        fn(database, {
          passphrase: config.passphrase,
          transport: makeTransport(url.url, config.token),
        }),
      )
      await saveSyncConfig(database, {
        lastSyncedAt: result.at,
        lastError: null,
        lastSummary: {
          pulled: direction === 'pull' ? result.total : 0,
          removed: 0,
          uploaded: direction === 'push',
          total: result.total,
        },
      })
      return { status: 'ok', result }
    } catch (e) {
      const message = describeSyncError(e)
      await saveSyncConfig(database, { lastError: message }).catch(() => undefined)
      return { status: 'error', message }
    }
  })().finally(() => {
    running = null
    notify()
  })
  running = current
  notify()
  return current
}

/** Pull cloud → overwrite local (except textScale). */
export function syncPull(
  database?: AnimaDatabase,
  makeTransport?: (url: string, token: string) => SyncTransport,
): Promise<SyncReport> {
  return runManual('pull', database, makeTransport)
}

/** Push local → overwrite cloud. */
export function syncPush(
  database?: AnimaDatabase,
  makeTransport?: (url: string, token: string) => SyncTransport,
): Promise<SyncReport> {
  return runManual('push', database, makeTransport)
}

/** @deprecated — use syncPull or syncPush instead. */
export function syncNow(
  database?: AnimaDatabase,
  makeTransport?: (url: string, token: string) => SyncTransport,
): Promise<SyncReport> {
  return syncPush(database, makeTransport)
}
