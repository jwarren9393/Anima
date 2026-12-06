import { describe, expect, it } from 'vitest'
import {
  applyPreset,
  onBubbleForeground,
  resolvedRpActionText,
  resolvedRpDialogueText,
} from './uiStyle'

describe('uiStyle chat colors', () => {
  it('picks dark ink on light bubbles and light ink on dark bubbles', () => {
    expect(onBubbleForeground('#d9cbb0')).toBe('#1A1400')
    expect(onBubbleForeground('#8a7320')).toBe('#F4F0E6')
    expect(onBubbleForeground('#ffffff')).toBe('#1A1400')
    expect(onBubbleForeground('#0b0b0d')).toBe('#F4F0E6')
  })

  it('resolves RP action/dialogue defaults from palette', () => {
    const ivory = applyPreset('ivory_ink')
    expect(resolvedRpActionText(ivory.palette)).toBe('#5a4a28')
    expect(resolvedRpDialogueText(ivory.palette)).toBe(ivory.palette.text)

    const obsidian = applyPreset('obsidian_gold')
    expect(resolvedRpActionText(obsidian.palette)).toBe('#e8d48b')
    expect(resolvedRpDialogueText(obsidian.palette)).toBe('#f2efe8')
  })
})
