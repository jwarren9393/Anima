/**
 * Play this world plan — Flutter WorkshopHubService.buildPlayWorldPlan.
 */

import type { Character } from '../models/character'
import { emptyChatKit, type WorldWorkshop } from '../models/workshop'
import type { GlobalLorebook } from './worldInfoService'

export type PlayWorldPlan = {
  characters: Character[]
  personaId: string | null
  lorebookIds: string[] | null
  authorsNote: string
  autoReply: boolean
  title: string | null
  sourceWorkshopId: string
}

function defaultAuthorsNoteFromWorkshop(workshop: WorldWorkshop): string {
  const summary = workshop.worldSummary?.trim() ?? ''
  if (summary) return `World context: ${summary}`
  return ''
}

/**
 * Resolve cast, lore, persona, and Author’s Note for Play this world.
 * Uses chat-kit defaults when present; otherwise linked cast / persona / summary.
 */
export function buildPlayWorldPlan(options: {
  workshop: WorldWorkshop
  allCharacters: Character[]
  linkedLorebook?: GlobalLorebook | null
}): PlayWorldPlan {
  const { workshop, allCharacters, linkedLorebook } = options
  const kit = workshop.chatKit ?? emptyChatKit()
  const castOrder =
    kit.defaultCastOrder.length > 0
      ? kit.defaultCastOrder
      : workshop.linkedCharacterIds

  const cast: Character[] = []
  const pushUnique = (c: Character) => {
    if (!cast.some((x) => x.id === c.id)) cast.push(c)
  }

  for (const id of castOrder) {
    const found = allCharacters.find((ch) => ch.id === id)
    if (found) pushUnique(found)
  }
  if (!cast.length) {
    for (const id of workshop.linkedCharacterIds) {
      const found = allCharacters.find((ch) => ch.id === id)
      if (found) pushUnique(found)
    }
  }
  for (const c of allCharacters) {
    if (c.sourceWorkshopId === workshop.id) pushUnique(c)
  }

  let lorebookIds: string[] | null = null
  if (
    kit.defaultLorebookEnabled &&
    workshop.exportedLorebookId &&
    linkedLorebook
  ) {
    lorebookIds = [linkedLorebook.id]
  }

  const note = kit.defaultAuthorsNote.trim()
  return {
    characters: cast,
    personaId: kit.defaultPersonaId ?? workshop.linkedPersonaId ?? null,
    lorebookIds,
    authorsNote: note || defaultAuthorsNoteFromWorkshop(workshop),
    autoReply: kit.autoReply,
    title: workshop.title.trim() || null,
    sourceWorkshopId: workshop.id,
  }
}
