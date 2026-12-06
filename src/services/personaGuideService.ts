/** Port of `lib/services/persona_guide_service.dart`. */

export class PersonaGuideService {
  static readonly defaultInstruction =
    'Continue naturally as the player — react to what just happened.'

  formatPlayerDirection(options: {
    instruction: string
    userName: string
    characterName: string
  }): string {
    const note = options.instruction.trim()
    if (!note) throw new Error('Player direction cannot be empty.')
    const user = options.userName.trim() || 'User'
    const name = options.characterName.trim() || 'Character'

    return `
PLAYER GUIDE — MANDATORY DIRECTION FOR ${user}'S NEXT MESSAGE ONLY:
${note}

You are writing ${user}'s next message. The direction above is what ${user} says, does, or feels — it is NOT dialogue from ${name}.
Follow that intent, and flesh it out naturally from the chat context.
Write ONLY ${user}'s message in FIRST PERSON: *actions* and thoughts use I/my/me
(e.g. *I cross my arms*), speech in "double quotes".
Never third-person for ${user} (*he…* / *${user}…*).
Do not write ${name}'s lines, do not reply as ${name}, and do not mention or quote this guide.
Do not start with "${user}:" — the app already labels who is speaking.
`.trim()
  }
}

export const personaGuideService = new PersonaGuideService()
