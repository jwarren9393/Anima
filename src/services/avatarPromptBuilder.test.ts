import { describe, expect, it } from 'vitest'
import {
  preferredSquareResolution,
  type NanoGptImageModelInfo,
} from '../types/nanogpt'
import {
  buildCharacterAvatarPrompt,
  buildPersonaAvatarPrompt,
} from './avatarPromptBuilder'

describe('avatarPromptBuilder', () => {
  it('prefers visual appearance lines over backstory', () => {
    const prompt = buildCharacterAvatarPrompt({
      name: 'Mira',
      description:
        'She has silver hair and green eyes. Her childhood was hard. She seeks revenge on the council.',
      personality: 'stern and quiet',
    })
    expect(prompt).toContain('Portrait avatar of Mira')
    expect(prompt.toLowerCase()).toContain('silver hair')
    expect(prompt.toLowerCase()).not.toContain('childhood')
  })

  it('uses persona appearance when provided', () => {
    const prompt = buildPersonaAvatarPrompt({
      name: 'Jay',
      appearance: 'Short black hair, leather jacket, warm smile',
      description: 'Grew up in a port city and hates politics.',
    })
    expect(prompt).toContain('leather jacket')
    expect(prompt.toLowerCase()).not.toContain('politics')
  })
})

describe('preferredSquareResolution', () => {
  it('picks 1024x1024 when listed', () => {
    const model: Pick<NanoGptImageModelInfo, 'resolutions'> = {
      resolutions: ['1280x720', '1024x1024', '512x512'],
    }
    expect(preferredSquareResolution(model)).toBe('1024x1024')
  })

  it('falls back to first square-ish size', () => {
    expect(
      preferredSquareResolution({ resolutions: ['768*768', '1024x576'] }),
    ).toBe('768*768')
  })
})
