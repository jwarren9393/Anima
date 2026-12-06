import { describe, expect, it } from 'vitest'
import {
  applySmartComposerPunctuation,
  normalizeEllipses,
  normalizeEmDashes,
} from './textPunctuation'

describe('normalizeEmDashes', () => {
  it('converts double hyphens', () => {
    expect(normalizeEmDashes('Wait--what?')).toBe('Wait—what?')
    expect(normalizeEmDashes('a--b--c')).toBe('a—b—c')
    expect(normalizeEmDashes('---')).toBe('—-')
    expect(normalizeEmDashes('----')).toBe('——')
  })

  it('leaves text without double hyphens', () => {
    expect(normalizeEmDashes('Hello—already')).toBe('Hello—already')
    expect(normalizeEmDashes('single-dash')).toBe('single-dash')
    expect(normalizeEmDashes('')).toBe('')
  })
})

describe('normalizeEllipses', () => {
  it('converts three dots to ellipsis', () => {
    expect(normalizeEllipses('Wait...')).toBe('Wait…')
    expect(normalizeEllipses('um... what?')).toBe('um… what?')
  })

  it('leaves longer dotted runs alone', () => {
    expect(normalizeEllipses('......')).toBe('......')
  })
})

describe('applySmartComposerPunctuation', () => {
  it('applies dash then ellipsis', () => {
    expect(applySmartComposerPunctuation('Wait-- um...')).toBe('Wait— um…')
  })
})
