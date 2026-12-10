import { describe, expect, it } from 'vitest'
import { collapseUnchangedLines, diffLines } from './textDiff'

describe('textDiff', () => {
  it('detects added and removed lines', () => {
    const before = 'Line 1\nLine 2\nLine 3'
    const after = 'Line 1\nLine 2 edited\nLine 3\nLine 4'
    const diff = diffLines(before, after)
    expect(diff).toEqual([
      { kind: 'same', text: 'Line 1' },
      { kind: 'removed', text: 'Line 2' },
      { kind: 'added', text: 'Line 2 edited' },
      { kind: 'same', text: 'Line 3' },
      { kind: 'added', text: 'Line 4' },
    ])
  })

  it('collapses long unchanged runs around edits', () => {
    const before = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].join('\n')
    const after = ['A', 'B', 'C', 'D2', 'E', 'F', 'G'].join('\n')
    const hunks = collapseUnchangedLines(diffLines(before, after), 1)
    expect(hunks).toEqual([
      { kind: 'collapsed', count: 2 },
      { kind: 'same', text: 'C' },
      { kind: 'removed', text: 'D' },
      { kind: 'added', text: 'D2' },
      { kind: 'same', text: 'E' },
      { kind: 'collapsed', count: 2 },
    ])
  })

  it('returns empty hunks when there are no changes', () => {
    const hunks = collapseUnchangedLines(diffLines('Same\nText', 'Same\nText'))
    expect(hunks).toEqual([])
  })
})
