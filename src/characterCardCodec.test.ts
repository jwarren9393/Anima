import { describe, expect, it } from 'vitest'
import {
  buildCardPng,
  extractJsonFromPng,
  injectTextChunks,
  looksLikePng,
  minimalSolidPng,
  parseCardBytes,
  parseCardJsonString,
} from './services/characterCardCodec'

const sampleCard = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: 'Mira Vale',
    description: 'Dock smuggler',
    personality: 'Wry',
    first_mes: 'Evening.',
    mes_example: '<START>',
  },
}

function b64Json(obj: unknown): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
}

describe('Character card PNG/JSON codec', () => {
  it('parses V2 JSON cards', () => {
    const c = parseCardJsonString(JSON.stringify(sampleCard), 'char_fixed')
    expect(c.id).toBe('char_fixed')
    expect(c.name).toBe('Mira Vale')
    expect(c.description).toBe('Dock smuggler')
    expect(c.firstMes).toBe('Evening.')
  })

  it('recognizes PNG signature', () => {
    expect(looksLikePng(minimalSolidPng())).toBe(true)
    expect(looksLikePng(new Uint8Array([1, 2, 3]))).toBe(false)
  })

  it('embeds and extracts chara tEXt from PNG', () => {
    const json = JSON.stringify(sampleCard)
    const png = buildCardPng(json)
    expect(looksLikePng(png)).toBe(true)
    const extracted = extractJsonFromPng(png)
    expect(extracted).toBeTruthy()
    const parsed = JSON.parse(extracted!) as typeof sampleCard
    expect(parsed.data.name).toBe('Mira Vale')
  })

  it('prefers ccv3 over chara when both exist', () => {
    const both = injectTextChunks(minimalSolidPng(), [
      {
        key: 'chara',
        value: b64Json({
          spec: 'chara_card_v2',
          data: { name: 'FromChara', description: 'a' },
        }),
      },
      {
        key: 'ccv3',
        value: b64Json({
          spec: 'chara_card_v3',
          data: { name: 'FromCcv3', description: 'a' },
        }),
      },
    ])
    const card = parseCardBytes(both, 'id1')
    expect(card.name).toBe('FromCcv3')
  })

  it('parseCardBytes reads PNG cards end-to-end', () => {
    const png = buildCardPng(JSON.stringify(sampleCard))
    const card = parseCardBytes(png, 'png_char')
    expect(card.id).toBe('png_char')
    expect(card.name).toBe('Mira Vale')
    expect(card.personality).toBe('Wry')
  })

  it('throws on PNG without card chunks', () => {
    expect(() => parseCardBytes(minimalSolidPng())).toThrow(/missing/i)
  })
})
