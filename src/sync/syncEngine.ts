import type { AnimaDatabase } from '../db/animaDb'
import { decodeRemote, encodeRemote } from './envelope'
import { SyncError } from './errors'
import type { SyncTransport } from './httpTransport'
import { diffCounts, mergeSnapshots, snapshotsEqual } from './merge'
import {
  countItems,
  emptySnapshot,
  isEmptySnapshot,
  transformLocal,
  type SyncSnapshot,
} from './snapshot'

export type SyncResult = {
  at: number
  pulled: number
  removed: number
  uploaded: boolean
  remoteWasEmpty: boolean
  total: number
}

export async function mergeIntoLocal(
  database: AnimaDatabase,
  incoming: SyncSnapshot,
): Promise<{ merged: SyncSnapshot; pulled: number; removed: number }> {
  const { before, after } = await transformLocal(database, (local) => {
    const merged = mergeSnapshots(local, incoming)
    return snapshotsEqual(local, merged) ? null : merged
  })
  return { merged: after, ...diffCounts(before, after) }
}

/**
 * One sync round:
 *   1. download cloud snapshot (decrypt + validate)
 *   2. merge into this device (file LWW + settings stamp)
 *   3. upload if changed — ETag conflict → retry
 *
 * API key, sync credentials, avatars, and chat backgrounds are never included.
 */
export async function runSync(
  database: AnimaDatabase,
  options: {
    passphrase: string
    transport: SyncTransport
    now?: () => number
    maxAttempts?: number
  },
): Promise<SyncResult> {
  const { passphrase, transport } = options
  const now = options.now ?? Date.now
  const maxAttempts = options.maxAttempts ?? 4

  let pulled = 0
  let removed = 0
  let remoteWasEmpty = false

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const remote = await transport.pull()
    remoteWasEmpty = remote === null
    const incoming = remote
      ? await decodeRemote(remote.body, passphrase)
      : emptySnapshot()

    const merge = await mergeIntoLocal(database, incoming)
    pulled += merge.pulled
    removed += merge.removed
    const { merged } = merge
    const done = (uploaded: boolean): SyncResult => ({
      at: now(),
      pulled,
      removed,
      uploaded,
      remoteWasEmpty,
      total: countItems(merged),
    })

    if (remote && snapshotsEqual(incoming, merged)) return done(false)
    if (!remote && isEmptySnapshot(merged)) return done(false)

    const pushed = await transport.push(
      await encodeRemote(merged, passphrase),
      remote?.etag ?? null,
    )
    if (pushed.ok) return done(true)
  }

  throw new SyncError(
    'conflict',
    'Another device kept changing the cloud data while syncing. Try again in a moment.',
  )
}
