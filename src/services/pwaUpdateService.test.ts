import { describe, expect, it, vi } from 'vitest'

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(),
}))

import { createPwaUpdateController } from './pwaUpdateService'

describe('pwaUpdateService', () => {
  it('notifies subscribers when an update is ready and supports dismiss', () => {
    const ctrl = createPwaUpdateController()
    const seen: boolean[] = []
    const unsub = ctrl.subscribe((ready) => seen.push(ready))

    expect(seen).toEqual([false])

    ctrl.markNeedRefresh()
    expect(seen).toEqual([false, true])

    ctrl.dismiss()
    expect(seen).toEqual([false, true, false])

    // A subsequent update notification re-surfaces the banner.
    ctrl.markNeedRefresh()
    expect(seen).toEqual([false, true, false, true])

    unsub()
  })

  it('throttles update checks and calls updateSW(true) on apply', async () => {
    const ctrl = createPwaUpdateController()
    const updateMock = vi.fn().mockResolvedValue(undefined)
    const updaterMock = vi.fn().mockResolvedValue(undefined)

    ctrl.setRegistration({
      update: updateMock,
    } as unknown as ServiceWorkerRegistration)
    ctrl.setUpdater(updaterMock)

    await ctrl.checkForUpdate(100_000)
    await ctrl.checkForUpdate(105_000)
    await ctrl.checkForUpdate(135_000)
    expect(updateMock).toHaveBeenCalledTimes(2)

    await ctrl.applyUpdate()
    expect(updaterMock).toHaveBeenCalledWith(true)
  })
})
