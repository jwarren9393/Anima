import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UI_STYLE,
  applyPreset,
  onBubbleForeground,
  resolvedRpActionText,
  resolvedRpDialogueText,
  uiStyleFromJson,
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

describe('literary presets', () => {
  it('defaults to Hearthbound with serif fonts and soft border', () => {
    expect(DEFAULT_UI_STYLE.presetId).toBe('hearthbound')
    expect(DEFAULT_UI_STYLE.visualStyle).toBe('solid')
    expect(DEFAULT_UI_STYLE.backgroundMode).toBe('gradient')
    expect(DEFAULT_UI_STYLE.cornerRadius).toBe(20)
    expect(DEFAULT_UI_STYLE.headingFont).toBe('merriweather')
    expect(DEFAULT_UI_STYLE.bodyFont).toBe('sourceSerif4')
    expect(DEFAULT_UI_STYLE.palette.border).toBe('#35312a')
    expect(DEFAULT_UI_STYLE.avatarShape).toBe('roundedRect')
  })

  it('applies Mirkwood Slate and Rivendell Vellum chrome', () => {
    const mirk = applyPreset('mirkwood_slate')
    expect(mirk.visualStyle).toBe('solid')
    expect(mirk.backgroundMode).toBe('solid')
    expect(mirk.cornerRadius).toBe(18)
    expect(mirk.headingFont).toBe('sourceSerif4')
    expect(mirk.bodyFont).toBe('plusJakartaSans')
    expect(mirk.palette.border).toBe('#2e3833')
    expect(mirk.palette.brightness).toBe('dark')

    const riv = applyPreset('rivendell_vellum')
    expect(riv.cornerRadius).toBe(20)
    expect(riv.palette.brightness).toBe('light')
    expect(riv.palette.border).toBe('#d4cec0')
    expect(riv.headingFont).toBe('merriweather')
    expect(riv.bodyFont).toBe('sourceSerif4')
  })

  it('keeps Obsidian Gold classic chrome when selected', () => {
    const o = applyPreset('obsidian_gold')
    expect(o.visualStyle).toBe('glass')
    expect(o.backgroundMode).toBe('softGlow')
    expect(o.cornerRadius).toBe(16)
    expect(o.headingFont).toBe('outfit')
    expect(o.bodyFont).toBe('plusJakartaSans')
    expect(o.palette.border).toBe('#2a2a32')
    expect(o.avatarShape).toBe('circle')
  })

  it('preserves saved ui_style_json without rewriting missing border from palette', () => {
    const saved = uiStyleFromJson({
      presetId: 'obsidian_gold',
      visualStyle: 'glass',
      backgroundMode: 'softGlow',
      palette: {
        background: '#0b0b0d',
        surface: '#141418',
        accent: '#d4af37',
        text: '#f2efe8',
        userBubble: '#8a7320',
        aiBubble: '#141418',
        brightness: 'dark',
      },
      headingFont: 'outfit',
      bodyFont: 'plusJakartaSans',
      cornerRadius: 16,
      avatarShape: 'circle',
    })
    expect(saved.presetId).toBe('obsidian_gold')
    expect(saved.visualStyle).toBe('glass')
    expect(saved.backgroundMode).toBe('softGlow')
    expect(saved.palette.border).toBe('#2a2a32')
    expect(saved.cornerRadius).toBe(16)
  })
})
