import type { AnimaDatabase } from '../db/animaDb'
import { decodeRemote, encodeRemote } from './envelope'
import { SyncError } from './errors'
import type { SyncTransport } from './httpTransport'
import { countItems, readSnapshot } from './snapshot'
import { applyFullSnapshot } from './apply'

export type SyncResult = {
  at: number
  total: number
  direction: 'pull' | 'push'
}

/**
 * Pull: download cloud snapshot → overwrite local (except textScale + API key + sync creds).
 */
export async function pullFromCloud(
  database: AnimaDatabase,
  options: {
    passphrase: string
    transport: SyncTransport
    now?: () => number
  },
): Promise<SyncResult> {
  const { passphrase, transport } = options
  const now = options.now ?? Date.now

  const remote = await transport.pull()
  if (!remote) {
    throw new SyncError(
      'empty',
      'The cloud is empty — there is nothing to pull. Push from a device first.',
    )
  }

  const incoming = await decodeRemote(remote.body, passphrase)
  await applyFullSnapshot(database, incoming)

  return {
    at: now(),
    total: countItems(incoming),
    direction: 'pull',
  }
}

/**
 * Push: read local snapshot → overwrite cloud. ETag conflict → retry.
 */
export async function pushToCloud(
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

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const local = await readSnapshot(database)
    const remote = await transport.pull()
    const etag = remote?.etag ?? null

    const pushed = await transport.push(
      await encodeRemote(local, passphrase),
      etag,
    )
    if (pushed.ok) {
      return {
        at: now(),
        total: countItems(local),
        direction: 'push',
      }
    }
    // conflict — retry with fresh read
  }

  throw new SyncError(
    'conflict',
    'Another device kept changing the cloud data while pushing. Try again in a moment.',
  )
}

/** Legacy — remove. The old merge-based runSync is replaced by pull/push. */
export async function runSync(
  database: AnimaDatabase,
  options: {
    passphrase: string
    transport: SyncTransport
    now?: () => number
    maxAttempts?: number
  },
): Promise<SyncResult> {
  // Default to push for backward compat (called nowhere now)
  return pushToCloud(database, options)
}
