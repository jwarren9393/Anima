import { describe, expect, it } from 'vitest'
import { emptyCharacter } from './models/character'
import { needsVocabularyRule } from './models/explicitSceneGuidance'
import { resolveSceneMoods } from './models/sceneMoodPresets'
import { AuthorsNoteComposer } from './services/authorsNoteComposer'
import { NarratorService } from './services/narratorService'
import { PresenceService } from './services/presenceService'

describe('AuthorsNoteComposer', () => {
  it('merges active scene moods before manual note', () => {
    const note = AuthorsNoteComposer.effectiveNote({
      manualAuthorsNote: 'Keep replies short.',
      activeSceneMoodIds: ['drunk', 'tense'],
    })
    expect(note).toContain('SCENE MOOD — DRUNK')
    expect(note).toContain('SCENE MOOD — TENSE')
    expect(note.endsWith('Keep replies short.')).toBe(true)
  })

  it('includes Real voice and Period voice moods', () => {
    const moods = resolveSceneMoods(['no_porn_script', 'period_voice_adult'])
    expect(moods.map((m) => m.id)).toEqual([
      'no_porn_script',
      'period_voice_adult',
    ])
    const note = AuthorsNoteComposer.effectiveNote({
      manualAuthorsNote: '',
      activeSceneMoodIds: ['no_porn_script', 'period_voice_adult'],
    })
    expect(note).toContain('REAL VOICE / ANTI-SCRIPT')
    expect(note).toContain('PERIOD VOICE / ADULT REGISTER')
  })

  it('adds vocabulary law for explicit moods', () => {
    expect(needsVocabularyRule(['explicit'])).toBe(true)
    const note = AuthorsNoteComposer.effectiveNote({
      manualAuthorsNote: '',
      activeSceneMoodIds: ['explicit'],
    })
    expect(note).toContain('EXPLICIT VOCABULARY LAW')
  })

  it('hasEffectiveNote is true when only moods are active', () => {
    expect(
      AuthorsNoteComposer.hasEffectiveNote({
        manualAuthorsNote: '',
        activeSceneMoodIds: ['happy'],
      }),
    ).toBe(true)
    expect(
      AuthorsNoteComposer.hasEffectiveNote({
        manualAuthorsNote: '',
        activeSceneMoodIds: [],
      }),
    ).toBe(false)
  })
})

describe('Impersonate history visibility', () => {
  it('presence filter for an absent cast member would wipe the live scene', () => {
    // Documents why Impersonate must NOT run group presence filtering as the
    // speaking card — Edric already left, so filtering as Edric hides Mira's
    // latest line (the context the player needs to answer).
    const presence = new PresenceService()
    const mira = emptyCharacter({ id: 'm1', name: 'Mira' })
    const edric = emptyCharacter({ id: 'e1', name: 'Edric' })
    const messages = [
      {
        id: 'n1',
        role: 'narrator' as const,
        text: 'Edric leaves. Mira and Jay stay in the study alone.',
      },
      {
        id: 'a1',
        role: 'assistant' as const,
        text: '*I close the door.* "Finally."',
        speakerId: mira.id,
        speakerName: 'Mira',
      },
    ]
    const filtered = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [edric, mira],
      userName: 'Jay',
    })
    expect(filtered.some((m) => m.id === 'a1')).toBe(false)
    expect(messages.some((m) => m.id === 'a1')).toBe(true)
  })

  it('addresses narrator backdrop to the player during Impersonate', () => {
    const messages = [
      { id: 'n1', role: 'narrator' as const, text: 'The study is quiet.' },
      { id: 'u1', role: 'user' as const, text: 'I wait.' },
      {
        id: 'a1',
        role: 'assistant' as const,
        text: 'Okay.',
        speakerName: 'Mira',
      },
    ]
    const block = new NarratorService().activeSceneLawBlock({
      messages,
      activeNarratorId: 'n1',
      userName: 'Jay',
      charName: 'Mira',
      speakingAsName: 'Jay',
      isGroup: true,
      physicallyPresent: new Set(['jay', 'mira']),
    })
    expect(block).toContain('NARRATOR BACKDROP')
    expect(block).toContain('You (Jay)')
  })
})

describe('NarratorService group scene law', () => {
  const narrator = new NarratorService()
  const presence = new PresenceService()

  it('strips secret clauses for unaware cast in group law', () => {
    const text =
      'The hall is quiet. He has no idea that Amanda fooled around with him last night. Neither does Ashley.'
    const law = narrator.formatGroupSceneLaw({
      text,
      userName: 'Jay',
      speakingAsName: 'Ashley',
      physicallyPresent: new Set(['ashley', 'amanda', 'jay']),
      inScene: true,
      castNames: ['Ashley', 'Amanda', 'Jay'],
    })
    expect(law).toContain('PLAYER NARRATOR — SCENE LAW')
    expect(law.toLowerCase()).not.toContain('fooled around')
  })

  it('includes movement deltas as present / departed lines', () => {
    const snapshot = presence.resolveNarratorScene({
      narratorText: 'Jay leaves. Jaisha Diamond comes downstairs.',
      castNames: new Set(['jay', 'jaisha diamond', 'ashley']),
      user: 'jay',
      previousPresent: new Set(['jay', 'ashley']),
    })
    expect(snapshot.departed.has('jay')).toBe(true)
    expect(snapshot.arriving.has('jaisha diamond')).toBe(true)

    const law = narrator.formatGroupSceneLaw({
      text: 'Jay leaves. Jaisha Diamond comes downstairs.',
      userName: 'Jay',
      speakingAsName: 'Ashley',
      physicallyPresent: snapshot.present,
      departedPresent: snapshot.departed,
      narratorBeatFor: snapshot.arriving,
      inScene: true,
    })
    expect(law).toContain('NOT physically present')
    expect(law.toLowerCase()).toContain('jay')
    expect(law).toContain('Active narrator beat belongs to')
  })

  it('switches to once-per-scene backdrop after chat continues', () => {
    const messages = [
      { id: 'n1', role: 'narrator' as const, text: 'Rain on the roof. Mira enters.' },
      { id: 'u1', role: 'user' as const, text: 'Come in.' },
      {
        id: 'a1',
        role: 'assistant' as const,
        text: 'Okay.',
        speakerName: 'Mira',
      },
    ]
    const block = narrator.activeSceneLawBlock({
      messages,
      activeNarratorId: 'n1',
      userName: 'Jay',
      charName: 'Mira',
      isGroup: true,
      speakingAsName: 'Mira',
      physicallyPresent: new Set(['mira', 'jay']),
    })
    expect(block).toContain('NARRATOR BACKDROP')
    expect(block).toContain('already played')
  })
})
