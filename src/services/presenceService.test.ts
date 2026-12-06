import { describe, expect, it } from 'vitest'
import type { Character } from '../models/character'
import { emptyCharacter } from '../models/character'
import type { ChatMessage } from '../models/chat'
import {
  NarratorSceneSnapshot,
  PresenceService,
  presenceService,
} from './presenceService'
import {
  isLikelyPrivateThought,
  observableRpTextForOthers,
} from '../utils/rpObservableText'

const presence = new PresenceService()

function char(id: string, name: string): Character {
  return emptyCharacter({ id, name })
}

function msg(
  id: string,
  role: ChatMessage['role'],
  text: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return { id, role, text, ...extra }
}

describe('PresenceService history', () => {
  it('hides private scene from uninvolved cast', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [
      msg('n1', 'narrator', 'You pull Mira aside into the study, alone.'),
      msg('u1', 'user', 'Listen closely.'),
      msg('a1', 'assistant', 'I hear you.', {
        speakerId: mira.id,
        speakerName: 'Mira',
      }),
    ]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [mira, edric],
      userName: 'Alex',
    })

    expect(history).toEqual([])
  })

  it('targeted user line hidden from unaddressed cast', () => {
    const mira = char('m1', 'Mira')
    const king = char('k1', 'King Aethlor')
    const messages = [msg('u1', 'user', 'Mira, meet me after court.')]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: king,
      participants: [king, mira],
      userName: 'Aedric',
    })

    expect(history).toEqual([])
  })

  it('keeps shared scene for present characters', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [
      msg('n1', 'narrator', 'Edric and Mira stand together in the hall.'),
      msg('u1', 'user', 'Both of you, listen.'),
      msg('a1', 'assistant', 'Yes?', {
        speakerId: edric.id,
        speakerName: 'Edric',
      }),
    ]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: mira,
      participants: [mira, edric],
      userName: 'Alex',
    })

    expect(history).toHaveLength(3)
  })

  it('solo chat keeps user and character history', () => {
    const luna = char('l1', 'Luna')
    const messages = [
      msg('u1', 'user', 'Hello.'),
      msg('a1', 'assistant', 'Hi.', { speakerName: 'Luna' }),
    ]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: luna,
      participants: [luna],
      userName: 'Alex',
    })

    expect(history).toHaveLength(2)
  })

  it('narrator line hidden from characters not in that beat', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [msg('n1', 'narrator', 'Mira waits in the garden.')]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [mira, edric],
      userName: 'Alex',
    })

    expect(history).toEqual([])
  })

  it('solo chat keeps full history without filtering', () => {
    const luna = char('l1', 'Luna')
    const messages = [
      msg('n1', 'narrator', 'Mira waits in the garden alone.'),
      msg('u1', 'user', 'Secret for Mira.'),
    ]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: luna,
      participants: [luna],
      userName: 'Alex',
    })

    expect(history).toHaveLength(2)
  })

  it('narrator first name matches full cast name for presence', () => {
    const ashley = char('a1', 'Ashley Diamond')
    const jaisha = char('j1', 'Jaisha Diamond')
    const messages = [
      msg(
        'n1',
        'narrator',
        'Ashley walks into the kitchen smiling at the two of them on the floor.',
      ),
    ]

    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: ashley,
      participants: [ashley, jaisha],
      userName: 'Jay',
    })

    expect(history).toHaveLength(1)
    expect(history[0]!.role).toBe('narrator')
  })

  it('narrator everyone phrase includes full cast', () => {
    const ashley = char('a1', 'Ashley Diamond')
    const jaisha = char('j1', 'Jaisha Diamond')
    const bam = char('b1', 'Bam')
    const present = presence.physicallyPresentFromLatestNarrator({
      messages: [
        msg('n1', 'narrator', 'Everyone is in the living room for movie night.'),
      ],
      participants: [ashley, jaisha, bam],
      userName: 'Jay',
    })
    expect(present.has('jay')).toBe(true)
    expect(present.has('ashley diamond')).toBe(true)
    expect(present.has('jaisha diamond')).toBe(true)
    expect(present.has('bam')).toBe(true)
  })

  it('narrator departure keeps other cast and removes leaver', () => {
    const ashley = char('a1', 'Ashley Diamond')
    const jaisha = char('j1', 'Jaisha Diamond')
    const bam = char('b1', 'Bam')
    const jessica = char('s1', 'Jessica')
    const participants = [ashley, jaisha, bam, jessica]
    const priorMessages = [
      msg('n0', 'narrator', 'Everyone is in the kitchen.'),
      msg('u1', 'user', 'Morning.'),
    ]
    const snapshot = presence.sceneSnapshotFromLatestNarrator({
      messages: [
        ...priorMessages,
        msg(
          'n1',
          'narrator',
          'Jay leaves the house and Jaisha comes back downstairs.',
        ),
      ],
      participants,
      userName: 'Jay',
    })
    expect(snapshot).toBeInstanceOf(NarratorSceneSnapshot)
    expect(snapshot.departed.has('jay')).toBe(true)
    expect(snapshot.arriving.has('jaisha diamond')).toBe(true)
    expect(snapshot.present.has('jay')).toBe(false)
    expect(snapshot.present.has('ashley diamond')).toBe(true)
    expect(snapshot.present.has('jaisha diamond')).toBe(true)
    expect(snapshot.present.has('bam')).toBe(true)
    expect(snapshot.present.has('jessica')).toBe(true)
  })

  it('director messages are never visible to characters', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [msg('d1', 'director', 'Mira should hide the key.')]
    const history = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: mira,
      participants: [mira, edric],
      userName: 'Alex',
    })
    expect(history).toEqual([])
  })

  it('castJoinedAt: late joiner sees post-join messages but not Director', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [
      msg('n1', 'narrator', 'Mira waits in the garden alone.'),
      msg('u1', 'user', 'Mira, a secret.'),
      msg('u2', 'user', 'Now everyone is here.'),
      msg('d1', 'director', 'Edric should smile.'),
      msg('a1', 'assistant', 'Hello.', { speakerName: 'Mira' }),
    ]

    const withoutJoin = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [mira, edric],
      userName: 'Alex',
    })
    const withJoin = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [mira, edric],
      userName: 'Alex',
      joinedAtMessageCount: 2,
    })

    expect(withoutJoin.map((m) => m.id)).not.toContain('u1')
    expect(withJoin.map((m) => m.id)).toEqual(['u2', 'a1'])
  })

  it('filterHistoryForSpeakers unions visibility across beat speakers', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const bam = char('b1', 'Bam')
    const messages = [
      msg('n1', 'narrator', 'Mira waits in the garden alone.'),
      msg('u1', 'user', 'Edric, come here.'),
    ]
    const history = presence.filterHistoryForSpeakers({
      history: messages,
      allMessages: messages,
      speakers: [edric, bam],
      participants: [mira, edric, bam],
      userName: 'Alex',
    })
    expect(history.map((m) => m.id)).toEqual(['u1'])
  })

  it('ensureLastUserMessageIncluded re-adds hidden last user line in order', () => {
    const mira = char('m1', 'Mira')
    const edric = char('e1', 'Edric')
    const messages = [
      msg('u0', 'user', 'Hello both.'),
      msg('a1', 'assistant', 'Hi.', { speakerName: 'Mira' }),
      msg('u1', 'user', 'Mira, meet me later.'),
    ]
    const visible = presence.filterHistoryForCharacter({
      history: messages,
      allMessages: messages,
      focusCharacter: edric,
      participants: [mira, edric],
      userName: 'Alex',
    })
    expect(visible.map((m) => m.id)).not.toContain('u1')
    const merged = presence.ensureLastUserMessageIncluded({
      visibleHistory: visible,
      allMessages: messages,
      endExclusive: messages.length,
    })
    expect(merged.map((m) => m.id)).toContain('u1')
    expect(merged[merged.length - 1]!.id).toBe('u1')
  })
})

describe('PresenceService memory', () => {
  it('filters secret known by tag including pin marker', () => {
    const memory = `## Scene
- Location: The tower
## Ledger
- [pin] Secret (known by Mira, Aedric): The hidden key
- Secret (known by Edric): He saw the letter
`

    const miraMemory = presence.filterMemoryForCharacter({
      memory,
      characterName: 'Mira',
      userName: 'Alex',
      castNames: ['Mira', 'Edric', 'Alex'],
    })
    expect(miraMemory).toContain('hidden key')
    expect(miraMemory).not.toContain('saw the letter')
    expect(miraMemory).toContain('## Scene')
    expect(miraMemory).toContain('[pin]')

    const edricMemory = presence.filterMemoryForCharacter({
      memory,
      characterName: 'Edric',
      userName: 'Alex',
      castNames: ['Mira', 'Edric', 'Alex'],
    })
    expect(edricMemory).toContain('saw the letter')
    expect(edricMemory).toContain('tower')
    expect(edricMemory).not.toContain('hidden key')
  })

  it('keeps public location bullets for everyone', () => {
    const out = presence.filterMemoryForCharacter({
      memory: '- Location: Harbor district',
      characterName: 'Edric',
      userName: 'Alex',
      castNames: ['Mira', 'Edric'],
    })
    expect(out).toContain('Harbor')
  })

  it('hides untagged private events naming other cast', () => {
    const out = presence.filterMemoryForCharacter({
      memory: '- Event: Mira slipped the letter to Aedric in private.',
      characterName: 'Edric',
      userName: 'Alex',
      castNames: ['Mira', 'Edric', 'Alex'],
    })
    expect(out.trim()).toBe('')
  })

  it('hides untagged events with no cast names', () => {
    const out = presence.filterMemoryForCharacter({
      memory: '- Event: Someone whispered a secret in the hall.',
      characterName: 'Edric',
      userName: 'Alex',
      castNames: ['Mira', 'Edric'],
    })
    expect(out.trim()).toBe('')
  })

  it('filterMemoryForSpeakers unions per-speaker slices', () => {
    const memory = `- Secret (known by Mira): A
- Secret (known by Edric): B
- Secret (known by Bam): C`
    const out = presence.filterMemoryForSpeakers({
      memory,
      speakers: [char('m1', 'Mira'), char('e1', 'Edric')],
      userName: 'Alex',
      castNames: ['Mira', 'Edric', 'Bam'],
    })
    expect(out).toContain('A')
    expect(out).toContain('B')
    expect(out).not.toContain('C')
  })

  it('formatFilteredMemoryForPrompt wraps memory for the character', () => {
    expect(
      presence.formatFilteredMemoryForPrompt({
        filteredMemory: '   ',
        charName: 'Mira',
      }),
    ).toBe('')
    const out = presence.formatFilteredMemoryForPrompt({
      filteredMemory: '- Location: Tower',
      charName: 'Mira',
    })
    expect(out.startsWith('Memory index (facts Mira personally knows')).toBe(true)
    expect(out).toContain('- Location: Tower')
    expect(out).toContain('If a fact is not listed, Mira does not know it.')
  })
})

describe('PresenceService boundary prompts', () => {
  it('formatKnowledgeBoundary applies macros and defaults', () => {
    const out = presence.formatKnowledgeBoundary({
      charName: 'Mira',
      userName: 'Alex',
    })
    expect(out.startsWith('Knowledge boundaries (absolute')).toBe(true)
    expect(out).toContain('You are Mira.')
    expect(out).toContain("Alex's agency stays intact")
    expect(out).not.toContain('{{')

    const fallback = presence.formatKnowledgeBoundary({ charName: ' ', userName: '' })
    expect(fallback).toContain('You are Character.')
    expect(fallback).toContain("User's agency")
  })

  it('formatPlayerPerspectiveBoundary writes as the player', () => {
    const out = presence.formatPlayerPerspectiveBoundary({
      charName: 'Mira',
      userName: 'Alex',
    })
    expect(out.startsWith('Player perspective (absolute')).toBe(true)
    expect(out).toContain('You are writing ONLY as Alex (the player). You are NOT Mira.')
    expect(out).not.toContain('{{')
  })

  it('exports a shared presenceService instance', () => {
    expect(presenceService).toBeInstanceOf(PresenceService)
    expect(presenceService.sceneLookback).toBe(12)
  })
})

describe('sanitizeStagingTextForCharacter', () => {
  const narrator =
    'The next morning, Michael comes downstairs and sees the girls sleeping on the couch. ' +
    'He has no idea that Amanda fooled around with him last night. Neither does Ashley.'
  const cast = ['Michael Heart', 'Amanda Williams', 'Ashley Heart']

  it('Ashley does not receive secret clauses', () => {
    const out = presence.sanitizeStagingTextForCharacter({
      text: narrator,
      focusCharacterName: 'Ashley Heart',
      castNames: cast,
    })
    expect(out).toContain('comes downstairs')
    expect(out).not.toContain('no idea')
    expect(out).not.toContain('fool')
    expect(out).not.toContain('Neither does Ashley')
  })

  it('Amanda keeps secret she is named in', () => {
    const out = presence.sanitizeStagingTextForCharacter({
      text: narrator,
      focusCharacterName: 'Amanda Williams',
      castNames: cast,
    })
    expect(out).toContain('no idea')
    expect(out).toContain('Amanda')
  })

  it('Michael drops obliviousness sentence with secret', () => {
    const out = presence.sanitizeStagingTextForCharacter({
      text: narrator,
      focusCharacterName: 'Michael Heart',
      castNames: cast,
    })
    expect(out).toContain('comes downstairs')
    expect(out).not.toContain('fool')
  })
})

describe('observableRpTextForOthers', () => {
  it('strips internal thought asterisks but keeps dialogue and visible actions', () => {
    const raw =
      '*I follow her up the stairs.* "Yeah, I know." *My hands are still shaking.*'
    const out = observableRpTextForOthers(raw)
    expect(out).toContain('Yeah, I know')
    expect(out).toContain('follow her up the stairs')
    expect(out).not.toContain('still shaking')
  })

  it('keeps visible actions toward another person', () => {
    expect(observableRpTextForOthers('*I reach out to shake his hand.*')).toContain(
      'shake his hand',
    )
    expect(
      observableRpTextForOthers('*I rub the top of her head playfully.*'),
    ).toContain('rub the top of her head')
  })

  it('keeps solo visible physical actions', () => {
    expect(observableRpTextForOthers('*I groan into the couch cushion.*')).toContain(
      'groan into the couch',
    )
  })

  it('isLikelyPrivateThought classifies internal vs visible', () => {
    expect(isLikelyPrivateThought("I can't believe I did that")).toBe(true)
    expect(isLikelyPrivateThought('My hands are still shaking')).toBe(true)
    expect(isLikelyPrivateThought('I reach out to shake his hand')).toBe(false)
    expect(isLikelyPrivateThought('I rub the top of her head')).toBe(false)
    expect(isLikelyPrivateThought('I groan into the couch cushion')).toBe(false)
  })
})

describe('observableMessageTextForCharacter', () => {
  it('returns own text unchanged and filters other speakers', () => {
    const raw = '"Hi." *My heart is racing.*'
    expect(
      presence.observableMessageTextForCharacter({
        text: raw,
        messageSpeakerName: 'Mira',
        observerCharacterName: 'Mira',
      }),
    ).toBe(raw)
    expect(
      presence.observableMessageTextForCharacter({
        text: raw,
        messageSpeakerName: 'Mira',
        observerCharacterName: 'Edric',
      }),
    ).toBe('"Hi."')
  })
})
