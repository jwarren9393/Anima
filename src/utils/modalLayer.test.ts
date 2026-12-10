/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acquireModalLayer,
  modalLayerDepthForTests,
  resetModalLayerForTests,
} from './modalLayer'

describe('modalLayer', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>'
    resetModalLayerForTests()
  })

  afterEach(() => {
    resetModalLayerForTests()
  })

  it('locks body overflow and marks #root inert while a layer is open', () => {
    const root = document.getElementById('root')!
    expect(root.inert).toBe(false)

    const release = acquireModalLayer(() => {})
    expect(modalLayerDepthForTests()).toBe(1)
    expect(document.body.style.overflow).toBe('hidden')
    expect(root.inert).toBe(true)

    release()
    expect(modalLayerDepthForTests()).toBe(0)
    expect(document.body.style.overflow).toBe('')
    expect(root.inert).toBe(false)
  })

  it('ref-counts nested layers and only unlocks after the last release', () => {
    const a = acquireModalLayer(() => {})
    const b = acquireModalLayer(() => {})
    expect(modalLayerDepthForTests()).toBe(2)
    expect(document.getElementById('root')!.inert).toBe(true)

    a()
    expect(modalLayerDepthForTests()).toBe(1)
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.getElementById('root')!.inert).toBe(true)

    b()
    expect(modalLayerDepthForTests()).toBe(0)
    expect(document.getElementById('root')!.inert).toBe(false)
  })

  it('Escape invokes only the topmost handler', () => {
    const lower = vi.fn()
    const upper = vi.fn()
    acquireModalLayer(lower)
    acquireModalLayer(upper)

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(upper).toHaveBeenCalledTimes(1)
    expect(lower).not.toHaveBeenCalled()
  })
})
