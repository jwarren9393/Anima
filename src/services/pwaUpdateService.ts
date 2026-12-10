import { registerSW } from 'virtual:pwa-register'

type UpdateListener = (needRefresh: boolean) => void

export type PwaUpdateController = {
  subscribe: (listener: UpdateListener) => () => void
  markNeedRefresh: () => void
  dismiss: () => void
  setUpdater: (fn: (reloadPage?: boolean) => Promise<void>) => void
  setRegistration: (reg: ServiceWorkerRegistration | undefined) => void
  checkForUpdate: (now?: number) => Promise<void>
  applyUpdate: () => Promise<void>
  isReady: () => boolean
}

const CHECK_THROTTLE_MS = 30_000

/** Create an isolated PWA update state controller (exported for unit tests). */
export function createPwaUpdateController(): PwaUpdateController {
  let needRefresh = false
  let dismissed = false
  let lastCheckAt = 0
  let registration: ServiceWorkerRegistration | undefined
  let updateFn: ((reloadPage?: boolean) => Promise<void>) | undefined
  const listeners = new Set<UpdateListener>()

  const isReady = () => needRefresh && !dismissed

  const emit = () => {
    const ready = isReady()
    for (const listener of listeners) {
      listener(ready)
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      listener(isReady())
      return () => {
        listeners.delete(listener)
      }
    },
    markNeedRefresh() {
      needRefresh = true
      dismissed = false
      emit()
    },
    dismiss() {
      dismissed = true
      emit()
    },
    setUpdater(fn) {
      updateFn = fn
    },
    setRegistration(reg) {
      registration = reg
    },
    async checkForUpdate(now = Date.now()) {
      if (!registration) return
      if (now - lastCheckAt < CHECK_THROTTLE_MS) return
      lastCheckAt = now
      try {
        await registration.update()
      } catch {
        // Offline or network blip — ignore quietly.
      }
    },
    async applyUpdate() {
      if (!updateFn) return
      await updateFn(true)
    },
    isReady,
  }
}

const controller = createPwaUpdateController()
let initialized = false

/** Register the service worker in prompt mode and check for updates on app resume. */
export function initPwaUpdateMonitor(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      controller.markNeedRefresh()
    },
    onRegisteredSW(_swUrl, reg) {
      controller.setRegistration(reg)
      if (reg?.waiting) {
        controller.markNeedRefresh()
      }
    },
  })
  controller.setUpdater(updateSW)

  const onResume = () => {
    if (document.visibilityState === 'visible') {
      void controller.checkForUpdate()
    }
  }
  window.addEventListener('focus', () => {
    void controller.checkForUpdate()
  })
  document.addEventListener('visibilitychange', onResume)
}

export function subscribePwaUpdate(listener: UpdateListener): () => void {
  return controller.subscribe(listener)
}

export function checkForPwaUpdate(): Promise<void> {
  return controller.checkForUpdate()
}

export function applyPwaUpdate(): Promise<void> {
  return controller.applyUpdate()
}

export function dismissPwaUpdate(): void {
  controller.dismiss()
}
