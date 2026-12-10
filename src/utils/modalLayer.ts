/**
 * Ref-counted body scroll lock + #root inert for portaled modals.
 * Nested sheets (e.g. Manage cast → Temporary character) share one lock.
 */

export type ModalEscapeHandler = () => void

type StackEntry = {
  id: number
  onEscape: ModalEscapeHandler | null
}

let nextId = 1
const stack: StackEntry[] = []
let savedBodyOverflow = ''
let savedHtmlOverflow = ''
let escapeBound = false

function appRoot(): HTMLElement | null {
  return document.getElementById('root')
}

function applyLock() {
  const body = document.body
  const html = document.documentElement
  savedBodyOverflow = body.style.overflow
  savedHtmlOverflow = html.style.overflow
  body.style.overflow = 'hidden'
  html.style.overflow = 'hidden'
  const root = appRoot()
  if (root) root.inert = true
}

function releaseLock() {
  document.body.style.overflow = savedBodyOverflow
  document.documentElement.style.overflow = savedHtmlOverflow
  savedBodyOverflow = ''
  savedHtmlOverflow = ''
  const root = appRoot()
  if (root) root.inert = false
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  const top = stack[stack.length - 1]
  if (!top?.onEscape) return
  e.preventDefault()
  e.stopPropagation()
  top.onEscape()
}

function bindEscape() {
  if (escapeBound) return
  document.addEventListener('keydown', onKeyDown, true)
  escapeBound = true
}

function unbindEscape() {
  if (!escapeBound) return
  document.removeEventListener('keydown', onKeyDown, true)
  escapeBound = false
}

/** Acquire ownership of the screen. Returns a release function. */
export function acquireModalLayer(onEscape: ModalEscapeHandler | null): () => void {
  const id = nextId++
  if (stack.length === 0) applyLock()
  stack.push({ id, onEscape })
  bindEscape()
  return () => {
    const idx = stack.findIndex((e) => e.id === id)
    if (idx >= 0) stack.splice(idx, 1)
    if (stack.length === 0) {
      releaseLock()
      unbindEscape()
    }
  }
}

/** Test helpers — not for product UI. */
export function modalLayerDepthForTests(): number {
  return stack.length
}

export function resetModalLayerForTests(): void {
  stack.length = 0
  unbindEscape()
  document.body.style.overflow = ''
  document.documentElement.style.overflow = ''
  const root = appRoot()
  if (root) root.inert = false
  savedBodyOverflow = ''
  savedHtmlOverflow = ''
}
