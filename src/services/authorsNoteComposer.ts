/** Port of `lib/services/authors_note_composer.dart`. */

import {
  EXPLICIT_VOCABULARY_RULE,
  needsVocabularyRule,
} from '../models/explicitSceneGuidance'
import { resolveSceneMoods } from '../models/sceneMoodPresets'

/** Merges per-chat scene moods with the manual Author's Note field. */
export class AuthorsNoteComposer {
  static effectiveNote(options: {
    manualAuthorsNote: string
    activeSceneMoodIds: Iterable<string>
  }): string {
    const parts: string[] = []
    for (const preset of resolveSceneMoods(options.activeSceneMoodIds)) {
      const text = preset.text.trim()
      if (text) parts.push(text)
    }
    const manual = options.manualAuthorsNote.trim()
    if (manual) parts.push(manual)
    const moodIds = [...options.activeSceneMoodIds]
    if (needsVocabularyRule(moodIds)) {
      parts.push(EXPLICIT_VOCABULARY_RULE.trim())
    }
    return parts.join('\n\n')
  }

  static hasEffectiveNote(options: {
    manualAuthorsNote: string
    activeSceneMoodIds: Iterable<string>
  }): boolean {
    if (options.manualAuthorsNote.trim()) return true
    for (const id of options.activeSceneMoodIds) {
      if (id.trim()) return true
    }
    return false
  }
}
