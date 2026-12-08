/**
 * Optional Workshop → Canon seed (Phase 6b / §19.3).
 * Opt-in on "Play this world" — seeds public Canon + opening Now, and
 * registers entityLabels for 'user' + cast immediately (Card chips on turn 1).
 */

import type { Character } from '../models/character'
import {
  emptyChatMemoryState,
  USER_ENTITY_ID,
  upsertEntityLabel,
  type ChatMemoryState,
  type CanonFact,
  type NowCheckpoint,
} from '../models/memoryV2'

export function seedMemoryFromWorkshop(options: {
  worldSummary: string
  cast: Character[]
  personaName: string
  locationHint?: string
}): ChatMemoryState {
  const nowIso = new Date().toISOString()
  const summary = options.worldSummary.trim()
  const persona = options.personaName.trim() || 'User'

  let state = emptyChatMemoryState({
    foldCount: 0,
    coveredThroughMessageId: null,
    migratedFromLegacyAt: undefined,
  })

  state = upsertEntityLabel(state, USER_ENTITY_ID, persona)
  for (const c of options.cast) {
    state = upsertEntityLabel(state, c.id, c.name.trim() || c.id)
  }

  const presentEntityIds = [
    USER_ENTITY_ID,
    ...options.cast.map((c) => c.id),
  ]

  const now: NowCheckpoint = {
    asOfMessageId: '',
    location: (options.locationHint ?? '').trim() || 'Opening scene',
    timeLabel: 'Story start',
    presentEntityIds,
    sceneSummary: summary
      ? summary.length > 400
        ? `${summary.slice(0, 397)}…`
        : summary
      : 'Workshop playthrough begins.',
    updatedAt: nowIso,
  }

  const canon: CanonFact[] = []
  if (summary) {
    canon.push({
      id: `fact_workshop_world_${Date.now().toString(36)}`,
      type: 'world',
      text: summary.length > 500 ? `${summary.slice(0, 497)}…` : summary,
      knownBy: 'public',
      importance: 4,
      status: 'open',
      entities: options.cast.map((c) => c.id),
      sourceMessageIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      lastMentionedFold: 0,
      userBoosted: true,
    })
  }

  for (const c of options.cast) {
    const blurb = [c.description?.trim(), c.personality?.trim()]
      .filter(Boolean)
      .join(' ')
      .trim()
    if (!blurb) continue
    const text =
      blurb.length > 280
        ? `${c.name.trim()}: ${blurb.slice(0, 260)}…`
        : `${c.name.trim()}: ${blurb}`
    canon.push({
      id: `fact_workshop_cast_${c.id}`,
      type: 'other',
      text,
      knownBy: 'public',
      importance: 3,
      status: 'open',
      entities: [c.id],
      sourceMessageIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      lastMentionedFold: 0,
    })
  }

  return {
    ...state,
    now,
    canon,
  }
}
