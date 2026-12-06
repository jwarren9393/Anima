/** Port of `lib/services/chat_style_rules.dart` — always-on prompt style law. */

export const MODERN_CHAT_TONE_RULE = `Modern chat tone (absolute — always apply):
When {{user}} uses internet slang (lol, lmao, bruh, haha, etc.) or emojis, treat them as casual reactions, narration, or tone — NOT words {{char}} should say out loud unless {{user}} clearly put them in spoken dialogue.
Mirror the vibe through *actions* and natural speech. Do not have {{char}} literally say "lmao" or name emojis unless that is genuinely in-character for them.
`

export const FIRST_PERSON_PERSPECTIVE_RULE = `Perspective (absolute — always apply for this reply):
Write ONLY as {{speaker}} in FIRST PERSON.
In *asterisk* actions and thoughts, use I/my/me — never he/she/they or {{speaker}}'s name for {{speaker}}'s own body, thoughts, or actions.
Correct: *I smile and step closer.* Wrong: *He smiles.* / *{{speaker}} steps closer.*
Spoken lines stay in "double quotes" as usual.
Do not narrate other people's private thoughts. Do not switch into third-person novel narration for {{speaker}}.
`

export class ChatStyleRules {
  formatModernChatToneRule(options: {
    charName: string
    userName: string
  }): string {
    const char = options.charName.trim() || 'Character'
    const user = options.userName.trim() || 'User'
    return MODERN_CHAT_TONE_RULE.replaceAll('{{char}}', char)
      .replaceAll('{{user}}', user)
      .trim()
  }

  formatFirstPersonPerspectiveRule(options: { speakerName: string }): string {
    const speaker = options.speakerName.trim() || 'the speaker'
    return FIRST_PERSON_PERSPECTIVE_RULE.replaceAll(
      '{{speaker}}',
      speaker,
    ).trim()
  }
}

export const chatStyleRules = new ChatStyleRules()
