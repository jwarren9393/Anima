import { describe, expect, it } from 'vitest'
import { diffCounts, mergeSnapshots, snapshotsEqual } from './merge'
import { emptySnapshot, type SyncSnapshot } from './snapshot'

function snap(partial: Partial<SyncSnapshot>): SyncSnapshot {
  return { ...emptySnapshot(), ...partial }
}

describe('mergeSnapshots', () => {
  it('keeps the newer file by fileUpdatedAt', () => {
    const local = snap({
      files: { 'anima_chats.json': 'local' },
      fileUpdatedAt: { 'anima_chats.json': 100 },
    })
    const remote = snap({
      files: { 'anima_chats.json': 'remote' },
      fileUpdatedAt: { 'anima_chats.json': 200 },
    })
    const merged = mergeSnapshots(local, remote)
    expect(merged.files['anima_chats.json']).toBe('remote')
    expect(merged.fileUpdatedAt['anima_chats.json']).toBe(200)
  })

  it('ties break toward local', () => {
    const local = snap({
      files: { 'anima_chats.json': 'local' },
      fileUpdatedAt: { 'anima_chats.json': 100 },
    })
    const remote = snap({
      files: { 'anima_chats.json': 'remote' },
      fileUpdatedAt: { 'anima_chats.json': 100 },
    })
    expect(mergeSnapshots(local, remote).files['anima_chats.json']).toBe('local')
  })

  it('unions files present on only one side', () => {
    const local = snap({
      files: { 'anima_chats.json': 'c' },
      fileUpdatedAt: { 'anima_chats.json': 1 },
    })
    const remote = snap({
      files: { 'anima_personas.json': 'p' },
      fileUpdatedAt: { 'anima_personas.json': 2 },
    })
    const merged = mergeSnapshots(local, remote)
    expect(merged.files['anima_chats.json']).toBe('c')
    expect(merged.files['anima_personas.json']).toBe('p')
  })

  it('picks settings by settingsUpdatedAt', () => {
    const local = snap({
      settings: { nanogpt_model: 'a' },
      settingsUpdatedAt: 10,
    })
    const remote = snap({
      settings: { nanogpt_model: 'b' },
      settingsUpdatedAt: 20,
    })
    expect(mergeSnapshots(local, remote).settings.nanogpt_model).toBe('b')
    expect(mergeSnapshots(remote, local).settings.nanogpt_model).toBe('b')
  })
})

describe('diffCounts / equality', () => {
  it('counts pulled file changes', () => {
    const before = snap({
      files: { 'anima_chats.json': 'old' },
      fileUpdatedAt: { 'anima_chats.json': 1 },
    })
    const after = snap({
      files: { 'anima_chats.json': 'new' },
      fileUpdatedAt: { 'anima_chats.json': 2 },
    })
    expect(diffCounts(before, after)).toEqual({ pulled: 1, removed: 0 })
    expect(snapshotsEqual(before, after)).toBe(false)
    expect(snapshotsEqual(before, before)).toBe(true)
  })
})
