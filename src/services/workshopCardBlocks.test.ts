import { describe, expect, it } from 'vitest'
import {
  parseWorkshopMessageSegments,
  workshopCardCopyText,
} from './workshopCardBlocks'

describe('parseWorkshopMessageSegments', () => {
  it('parses fenced narrator cards', () => {
    const text = `Here are three openings:

=== NARRATOR CARD ===
The Quiet Morning
Mist hangs over the Merrowlands. Oswin waits by the dock.
=== END CARD ===

=== NARRATOR CARD ===
The Visitor Arrives
Hooves strike cobble. Ser Corwin dismounts.
=== END CARD ===

Paste whichever you like.`

    const segs = parseWorkshopMessageSegments(text)
    expect(segs.filter((s) => s.kind === 'card')).toHaveLength(2)
    expect(segs[0]).toMatchObject({ kind: 'prose' })
    expect(segs[1]).toMatchObject({
      kind: 'card',
      cardKind: 'narrator',
      title: 'The Quiet Morning',
    })
    expect(workshopCardCopyText(segs[1] as Extract<(typeof segs)[number], { kind: 'card' }>)).toContain(
      'Mist hangs',
    )
    expect(segs.at(-1)).toMatchObject({ kind: 'prose' })
  })

  it('parses labeled Narrator card — headings', () => {
    const text = `Try these:

Narrator card — Dawn at the gate
Birds stir. The gate creaks.

Narrator card — Market square
Vendors shout. A child runs past.`

    const segs = parseWorkshopMessageSegments(text)
    const cards = segs.filter((s) => s.kind === 'card')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toMatchObject({
      cardKind: 'narrator',
      title: 'Dawn at the gate',
    })
  })

  it('falls back to Option N blocks for bunched dumps', () => {
    const text = `I drafted three Narrator cards:

**Option 1: The Quiet Morning (Melancholy)**
*A soft opening.*
> Mist on the water. Oswin alone.

**Option 2: The Visitor Arrives (Tension)**
*Political entry.*
> Ser Corwin rides in hard.

**Option 3: Remnant Heavy**
*Atmosphere.*
> Old stones remember blood.`

    const segs = parseWorkshopMessageSegments(text)
    const cards = segs.filter((s) => s.kind === 'card')
    expect(cards).toHaveLength(3)
    expect(cards[0]).toMatchObject({ cardKind: 'option' })
    expect(workshopCardCopyText(cards[0] as Extract<(typeof segs)[number], { kind: 'card' }>)).toContain(
      'Mist on the water',
    )
    expect(workshopCardCopyText(cards[0] as Extract<(typeof segs)[number], { kind: 'card' }>)).not.toContain(
      '>',
    )
  })

  it('leaves ordinary replies as a single prose segment', () => {
    const text = 'Harbor city with three factions and a rainy tone.'
    expect(parseWorkshopMessageSegments(text)).toEqual([
      { kind: 'prose', text },
    ])
  })
})
