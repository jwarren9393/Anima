import {
  DOCUMENT_FILE_NAMES,
  type DocumentFileName,
} from '../db/schema'
import { stable, type SyncSnapshot } from './snapshot'

/**
 * Combine this device with a cloud copy.
 *
 * - Each library **file**: newest `fileUpdatedAt` wins the whole file (tie → local).
 * - **Settings** bag: newest `settingsUpdatedAt` wins the whole bag (tie → local).
 * - Missing on one side: keep the other side's copy (union). Deletions of whole
 *   library files are rare and do not propagate in this pass.
 */
export function mergeSnapshots(
  local: SyncSnapshot,
  incoming: SyncSnapshot,
): SyncSnapshot {
  const files: Record<string, string> = {}
  const fileUpdatedAt: Record<string, number> = {}

  const names = new Set<string>([
    ...Object.keys(local.files),
    ...Object.keys(incoming.files),
    ...DOCUMENT_FILE_NAMES,
  ])

  for (const name of names) {
    const localContent = local.files[name]
    const remoteContent = incoming.files[name]
    const localAt = local.fileUpdatedAt[name] ?? 0
    const remoteAt = incoming.fileUpdatedAt[name] ?? 0

    if (localContent == null && remoteContent == null) continue
    if (localContent == null && remoteContent != null) {
      files[name] = remoteContent
      fileUpdatedAt[name] = remoteAt
      continue
    }
    if (remoteContent == null && localContent != null) {
      files[name] = localContent
      fileUpdatedAt[name] = localAt
      continue
    }
    // both present
    if (remoteAt > localAt) {
      files[name] = remoteContent!
      fileUpdatedAt[name] = remoteAt
    } else {
      files[name] = localContent!
      fileUpdatedAt[name] = localAt
    }
  }

  let settings: Record<string, string>
  let settingsUpdatedAt: number
  if (incoming.settingsUpdatedAt > local.settingsUpdatedAt) {
    settings = { ...incoming.settings }
    settingsUpdatedAt = incoming.settingsUpdatedAt
  } else {
    settings = { ...local.settings }
    settingsUpdatedAt = local.settingsUpdatedAt
  }

  // Merge trash: union by id, prefer newer deletedAt on collision
  const trashMap = new Map<string, (typeof local.trash)[0]>()
  for (const item of local.trash) trashMap.set(item.id, item)
  for (const item of incoming.trash) {
    const existing = trashMap.get(item.id)
    if (!existing || item.deletedAt > existing.deletedAt) {
      trashMap.set(item.id, item)
    }
  }
  const trash = [...trashMap.values()]

  return { files, fileUpdatedAt, settings, settingsUpdatedAt, trash }
}

export function diffCounts(
  before: SyncSnapshot,
  after: SyncSnapshot,
): { pulled: number; removed: number } {
  let pulled = 0
  let removed = 0
  const names = new Set([
    ...Object.keys(before.files),
    ...Object.keys(after.files),
  ]) as Set<DocumentFileName | string>
  for (const name of names) {
    const prev = before.files[name]
    const next = after.files[name]
    if (prev == null && next != null) pulled++
    else if (prev != null && next == null) removed++
    else if (prev != null && next != null && prev !== next) pulled++
  }
  if (stable(before.settings) !== stable(after.settings)) {
    if (Object.keys(after.settings).length === 0 && Object.keys(before.settings).length > 0) {
      removed++
    } else {
      pulled++
    }
  }
  return { pulled, removed }
}

export function snapshotsEqual(a: SyncSnapshot, b: SyncSnapshot): boolean {
  return stable(a) === stable(b)
}
