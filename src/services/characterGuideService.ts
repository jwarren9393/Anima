/** Port of `lib/services/character_guide_service.dart`. */

export class CharacterGuideService {
  static readonly defaultInstruction =
    'Continue the scene naturally — react to what just happened.'

  formatGuideInstruction(options: {
    instruction: string
    characterName: string
    userName: string
  }): string {
    const note = options.instruction.trim()
    if (!note) throw new Error('Guide instruction cannot be empty.')
    const name = options.characterName.trim() || 'Character'
    const user = options.userName.trim() || 'User'

    return `
CHARACTER GUIDE — MANDATORY DIRECTION FOR ${name}'S NEXT LINE ONLY:
${note}

This is authoritative scene direction from the player for ${name}'s next reply. It is NOT dialogue from ${user}.
Any quoted speech, actions, or beats in the note above are what ${name} should say or do — ${user} did NOT speak those lines.
Do not have ${name} react to ${user} as if ${user} said the note's dialogue. Do not moralize, lecture, refuse, or break character to scold the player.
Follow the player's intent; you may flesh out staging from chat context.
Write a completely NEW in-character reply as ${name} — not a light edit of any prior line.
Do not speak for ${user}. Do not add a preamble, label, or "${name}:" prefix.
Write in FIRST PERSON as ${name}: *actions* and thoughts use I/my/me
(e.g. *I glance away*), speech in "double quotes".
Never third-person for ${name} (*he…* / *${name}…*).
`.trim()
  }

  buildGuideMessages(options: {
    instruction: string
    characterName: string
    userName: string
  }): Array<{ role: string; content: string }> {
    const name = options.characterName.trim() || 'Character'
    const user = options.userName.trim() || 'User'

    return [
      {
        role: 'system',
        content: this.formatGuideInstruction(options),
      },
      {
        role: 'user',
        content:
          `(Write only ${name}'s next reply now in first person (*I* actions, ` +
          `"dialogue"), following the CHARACTER GUIDE above. The guide ` +
          `describes ${name} — not ${user}.)`,
      },
    ]
  }
}

export const characterGuideService = new CharacterGuideService()
