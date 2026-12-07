import { describe, expect, it } from 'vitest'
import { AppBackupException, AppBackupService } from './backupService'
import { BACKUP_FORMAT_ID } from '../db/schema'

describe('AppBackupService.decode (inspect)', () => {
  const service = new AppBackupService()

  it('rejects non-anima JSON', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ format: 'nope' }))
    await expect(service.inspectBackup(bytes)).rejects.toBeInstanceOf(
      AppBackupException,
    )
  })

  it('accepts minimal anima_backup_v1', async () => {
    const payload = {
      format: BACKUP_FORMAT_ID,
      createdAt: '2026-11-27T00:00:00.000Z',
      files: {
        'anima_settings.json': JSON.stringify({ ok: true }),
      },
      avatars: {},
      settings: {
        nanogpt_model: 'openai/gpt-4o-mini',
        nanogpt_api_key: 'should-be-stripped',
      },
    }
    const bytes = new TextEncoder().encode(JSON.stringify(payload))
    const inspected = await service.inspectBackup(bytes)
    expect(inspected.summary.fileCount).toBe(1)
    expect(inspected.summary.trashCount).toBe(0)
    expect(inspected.trash).toEqual([])
    expect(inspected.settings.nanogpt_model).toBe('openai/gpt-4o-mini')
    expect(inspected.settings.nanogpt_api_key).toBeUndefined()
  })

  it('accepts trash entries in anima_backup_v1', async () => {
    const payload = {
      format: BACKUP_FORMAT_ID,
      createdAt: '2026-12-07T00:00:00.000Z',
      files: {},
      avatars: {},
      settings: {},
      trash: [
        {
          id: 'trash_1',
          kind: 'character',
          deletedAt: 1_700_000_000_000,
          title: 'Mira',
          preview: 'A scout',
          payload: JSON.stringify({
            character: { id: 'char_1', name: 'Mira' },
          }),
        },
      ],
    }
    const bytes = new TextEncoder().encode(JSON.stringify(payload))
    const inspected = await service.inspectBackup(bytes)
    expect(inspected.summary.trashCount).toBe(1)
    expect(inspected.trash[0]?.title).toBe('Mira')
    expect(inspected.trash[0]?.kind).toBe('character')
  })
})
