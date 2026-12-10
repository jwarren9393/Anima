/** Port of `lib/models/anima_presets.dart` — presets + field help for settings UIs. */

import {
  DEFAULT_GUIDANCE_NOTE,
  type CreationCenterReplyLength,
  type SamplingSettings,
} from '../services/settingsService'

/** Short / Normal / Long — token ceiling + prompt guidance for Creation Center. */
export type CreationCenterReplyPreset = {
  id: CreationCenterReplyLength
  name: string
  description: string
  maxTokens: number
  promptGuidance: string
  temperature: number
  topP: number
  frequencyPenalty: number
  presencePenalty: number
}

export const CREATION_CENTER_REPLY_PRESETS: CreationCenterReplyPreset[] = [
  {
    id: 'short',
    name: 'Short',
    description: 'Brief deltas — a few bullets or short paragraphs.',
    maxTokens: 350,
    promptGuidance:
      'Keep replies brief: prefer short bullet deltas or a few compact paragraphs. Avoid long dumps unless the user asks for a full rewrite.',
    temperature: 0.8,
    topP: 0.95,
    frequencyPenalty: 0.1,
    presencePenalty: 0,
  },
  {
    id: 'normal',
    name: 'Normal',
    description: 'Balanced brainstorming length for most workshops.',
    maxTokens: 700,
    promptGuidance:
      'Use a balanced reply length: enough detail to move the world forward without reprinting huge recaps every turn.',
    temperature: 0.8,
    topP: 0.95,
    frequencyPenalty: 0,
    presencePenalty: 0,
  },
  {
    id: 'long',
    name: 'Long',
    description: 'Room for richer world dumps and scene drafts.',
    maxTokens: 1200,
    promptGuidance:
      'You may write longer, detailed prose when exploring the world, drafting Narrator/Director cards, or doing a full rewrite the user asked for.',
    temperature: 0.85,
    topP: 0.95,
    frequencyPenalty: 0.15,
    presencePenalty: 0.1,
  },
]

export type TextPreset = {
  id: string
  name: string
  description: string
  text: string
}

export type SamplingPreset = {
  id: string
  name: string
  description: string
  settings: SamplingSettings
}

export type ContextPreset = {
  id: string
  name: string
  description: string
  historyTokenBudget: number
}

export const CONTEXT_SIZE_PRESETS: ContextPreset[] = [
  {
    id: 'ctx_1k',
    name: '1K tokens',
    description:
      'Tiny budget for quick tests or very cheap turns. Expect a short recent window — rely on Memory summary for anything older.',
    historyTokenBudget: 1024,
  },
  {
    id: 'ctx_2k',
    name: '2K tokens',
    description:
      'Small history budget — cheaper/faster on phone. Pair with Memory summary for long stories.',
    historyTokenBudget: 2048,
  },
  {
    id: 'ctx_4k',
    name: '4K tokens (default)',
    description:
      'Balanced SillyTavern-style history size for most RP. Remembers recent scenes without stuffing the whole novel into every request.',
    historyTokenBudget: 4096,
  },
  {
    id: 'ctx_6k',
    name: '6K tokens',
    description:
      'A step above default when 4K feels tight but 8K feels wasteful.',
    historyTokenBudget: 6144,
  },
  {
    id: 'ctx_8k',
    name: '8K tokens',
    description:
      'Longer recent memory. Use when the model forgets mid-arc details. Costs more tokens per reply.',
    historyTokenBudget: 8192,
  },
  {
    id: 'ctx_12k',
    name: '12K tokens',
    description:
      'Deep recent window for complex plots without jumping straight to 16K.',
    historyTokenBudget: 12288,
  },
  {
    id: 'ctx_16k',
    name: '16K tokens',
    description:
      'Large history window for deep threads / strong models. Heavy on NanoGPT usage.',
    historyTokenBudget: 16384,
  },
  {
    id: 'ctx_24k',
    name: '24K tokens',
    description:
      'Very large history pack for long group chats or lore-heavy RP.',
    historyTokenBudget: 24576,
  },
]

export const SAMPLING_PRESETS: SamplingPreset[] = [
  {
    id: 'balanced',
    name: 'Balanced (default)',
    description:
      'Good everyday RP. Creative enough to surprise you, steady enough to stay in character. Start here for most models.',
    settings: {
      temperature: 0.8,
      topP: 0.95,
      maxTokens: undefined,
      frequencyPenalty: 0,
      presencePenalty: 0,
    },
  },
  {
    id: 'creative',
    name: 'Creative / spicy',
    description:
      'Higher temperature for wilder ideas, vivid prose, and unexpected turns. Great for slice-of-life and adventurous RP. May wander off character more often — rein in with Author’s Note if needed.',
    settings: {
      temperature: 1.15,
      topP: 0.95,
      maxTokens: undefined,
      frequencyPenalty: 0.2,
      presencePenalty: 0.15,
    },
  },
  {
    id: 'focused',
    name: 'Focused / consistent',
    description:
      'Lower temperature keeps replies closer to the card and lore. Use when a model gets chaotic, ignores instructions, or breaks character.',
    settings: {
      temperature: 0.55,
      topP: 0.9,
      maxTokens: undefined,
      frequencyPenalty: 0,
      presencePenalty: 0,
    },
  },
  {
    id: 'short',
    name: 'Short replies',
    description:
      'Caps length so bubbles stay phone-friendly (roughly a few paragraphs).',
    settings: {
      temperature: 0.8,
      topP: 0.95,
      maxTokens: 350,
      frequencyPenalty: 0.1,
      presencePenalty: 0,
    },
  },
  {
    id: 'long',
    name: 'Long prose',
    description:
      'Allows longer replies for novel-style scenes. Uses more tokens (and NanoGPT balance).',
    settings: {
      temperature: 0.85,
      topP: 0.95,
      maxTokens: 1200,
      frequencyPenalty: 0.15,
      presencePenalty: 0.1,
    },
  },
  {
    id: 'anti_repeat',
    name: 'Anti-repeat',
    description:
      'Stronger penalties when the model loops phrases, lists the same actions, or reuses the same metaphors.',
    settings: {
      temperature: 0.85,
      topP: 0.92,
      maxTokens: undefined,
      frequencyPenalty: 0.6,
      presencePenalty: 0.4,
      repetitionPenalty: 1.15,
    },
  },
  {
    id: 'deterministic',
    name: 'Deterministic / strict',
    description:
      'Very low randomness for instruction-following, troubleshooting, or when a model keeps ignoring the card.',
    settings: {
      temperature: 0.35,
      topP: 0.85,
      maxTokens: undefined,
      frequencyPenalty: 0,
      presencePenalty: 0,
    },
  },
  {
    id: 'chaotic',
    name: 'Chaotic / wild',
    description:
      'Maximum surprise for brainstorming or absurd comedy. Expect tangents — not ideal when lore precision matters.',
    settings: {
      temperature: 1.35,
      topP: 0.98,
      maxTokens: undefined,
      frequencyPenalty: 0.25,
      presencePenalty: 0.35,
    },
  },
  {
    id: 'chatty',
    name: 'Chatty dialogue',
    description:
      'Slightly warmer sampling with a medium length cap — good for banter-heavy chats that should stay readable on a phone.',
    settings: {
      temperature: 0.95,
      topP: 0.95,
      maxTokens: 550,
      frequencyPenalty: 0.15,
      presencePenalty: 0.1,
    },
  },
  {
    id: 'mystery',
    name: 'Mystery / tense',
    description:
      'Moderate creativity with light presence penalty so new clues and mood details keep showing up without going full chaos.',
    settings: {
      temperature: 0.9,
      topP: 0.92,
      maxTokens: 800,
      frequencyPenalty: 0.2,
      presencePenalty: 0.25,
    },
  },
  {
    id: 'cozy',
    name: 'Cozy / soft',
    description:
      'Gentle mid-temperature replies for comfort RP and slice-of-life. Less wild than Creative; warmer than Focused.',
    settings: {
      temperature: 0.7,
      topP: 0.92,
      maxTokens: 600,
      frequencyPenalty: 0.05,
      presencePenalty: 0.05,
    },
  },
]

export const FIELD_HELP = {
  temperature:
    'Controls randomness. Low (0.3–0.6): safer, more predictable, sticks to the card. Mid (0.7–0.9): usual RP sweet spot. High (1.0–1.4): wilder wording and plot twists; can ignore instructions. Above ~1.5 often gets messy. Typical start: 0.8. Different models feel this differently — if one model is chaotic, lower temp before changing everything else.',
  topP:
    'Nucleus sampling: only the top probability mass is considered. 1.0 ≈ off (use all tokens). 0.9–0.95 is common with temperature. Lowering both temperature and top P makes replies very stiff. Usually leave near 0.95 and tune temperature first. Typical start: 0.95.',
  maxTokens:
    'Hard cap on how long one reply can be (in tokens ≈ word pieces). Blank = let NanoGPT / the model decide. Try 250–400 for short phone bubbles, 800–1500 for long scenes. Too low cuts sentences mid-thought; too high can waste context and cost. Blank is fine for Auto models.',
  frequencyPenalty:
    'Penalizes tokens the more often they already appeared in this reply. 0 = off. Mild 0.1–0.3 reduces “said softly… said softly…” loops. High (0.8+) can make wording awkward. Typical start: 0. Negative values encourage more repetition (rarely useful).',
  presencePenalty:
    'Penalizes any token that appeared at least once (even once). Encourages new topics/words. Mild 0.1–0.4 helps variety; high values jump around too much. Typical start: 0. Use with frequency penalty sparingly — both strong at once can feel weird.',
  repetitionPenalty:
    'Extra “don’t repeat yourself” knob some models honor. Leave blank to omit it. Values a bit above 1.0 (e.g. 1.05–1.2) discourage loops. Not all NanoGPT models use this the same way — if nothing changes, rely on frequency/presence instead. Blank = off.',
  contextMaxHistory:
    'Token budget for recent chat history sent each turn (like SillyTavern context size for the message log). Anima estimates 1 token ≈ 4 characters. Newest messages are kept first until this budget fills. Your full chat still stays on the device — this only limits what the AI “sees.” System prompt, lore, and Memory summary use space outside this number. Typical start: 4096. Turn on Memory summary so older plot isn’t lost when history is trimmed.',
  autoSummarize:
    'When on, after enough new messages Anima asks NanoGPT to merge this chat’s Memory (Scene = current place/cast; Ledger = durable plot). Pinned ledger lines and open threads are kept. Older turns can then be skipped in the live prompt while the ledger keeps facts.',
  summarizeEvery:
    'Auto-summarize runs when this many new messages have piled up since the last summary. Try 15–25. Lower = more frequent summaries (extra API calls). Higher = longer gaps before memory updates.',
  summarizeKeepRecent:
    'Newest messages left as raw chat when summarizing (not folded yet). Typical: 8–12 so the model still sees the live scene word-for-word.',
} as const

export const SYSTEM_PROMPT_PRESETS: TextPreset[] = [
  {
    id: 'sp_default',
    name: 'Use Anima default',
    description:
      'Clears a custom system prompt so Anima’s built-in RP prompt is used (via empty field).',
    text: '',
  },
  {
    id: 'sp_immersive',
    name: 'Immersive narrator',
    description: 'Third-person narration + dialogue; no meta talk.',
    text:
      'You are {{char}} in a private roleplay with {{user}}. Write vivid narrative and dialogue. Never break character. Never narrate {{user}}’s actions or speech. Do not add safety lectures or disclaimers. {{original}}',
  },
  {
    id: 'sp_dialogue',
    name: 'Dialogue-heavy',
    description: 'More speech, less long narration blocks.',
    text:
      'Play {{char}}. Prefer natural dialogue with light action tags. Keep narration short. Do not speak for {{user}}. Stay in character. {{original}}',
  },
  {
    id: 'sp_novel',
    name: 'Novel style',
    description: 'Longer literary prose for scene-heavy RP.',
    text:
      'Write as {{char}} in a literary roleplay style: rich sensory detail, inner thoughts when appropriate, and flowing prose. Do not control {{user}}. No OOC. {{original}}',
  },
  {
    id: 'sp_screenplay',
    name: 'Screenplay-ish',
    description: 'Tight action lines and dialogue, minimal purple prose.',
    text:
      'Write {{char}}’s turns like a lean screenplay: short action lines, strong dialogue, minimal purple prose. Do not write {{user}}. Stay in character. {{original}}',
  },
  {
    id: 'sp_minimal',
    name: 'Minimal instructions',
    description: 'Short system line; let the card do the heavy lifting.',
    text:
      'Reply only as {{char}}. Do not write {{user}}. Follow the character card. {{original}}',
  },
]

export const POST_HISTORY_PRESETS: TextPreset[] = [
  {
    id: 'ph_length',
    name: 'Length reminder',
    description: 'Nudge after history: keep replies moderate.',
    text:
      'Write 1–3 paragraphs. End with dialogue or an action {{user}} can answer.',
  },
  {
    id: 'ph_no_user',
    name: 'Don’t write {{user}}',
    description: 'Stops the common “AI plays both sides” habit.',
    text:
      'Do not describe {{user}}’s thoughts, speech, or actions. Only write as {{char}} and the world around them.',
  },
  {
    id: 'ph_continue',
    name: 'Scene momentum',
    description: 'Avoid stalling / asking what to do every turn.',
    text:
      'Continue the current scene with momentum. Offer new detail or a choice through action, not by asking “what do you do?”',
  },
  {
    id: 'ph_hooks',
    name: 'End on a hook',
    description: 'Leave a question, tension, or unfinished beat.',
    text:
      'End the reply on a hook: unfinished dialogue, a new complication, or a clear invitation for {{user}} to react.',
  },
  {
    id: 'ph_no_lectures',
    name: 'No lectures',
    description: 'Blocks preachy / OOC safety essays mid-RP.',
    text:
      'Do not add OOC lectures, disclaimers, or moralizing asides. Stay inside the fiction.',
  },
  {
    id: 'ph_match_energy',
    name: 'Match energy',
    description: 'Mirror the user’s intensity and length roughly.',
    text:
      'Roughly match {{user}}’s energy and reply length. If they write short, keep it shorter; if they write rich, answer in kind.',
  },
]

export const COLLABORATOR_GUIDANCE_PRESETS: TextPreset[] = [
  {
    id: 'cg_default',
    name: 'Default (no sanitize)',
    description: 'Anima’s built-in raw card / workshop guidance.',
    text: DEFAULT_GUIDANCE_NOTE,
  },
  {
    id: 'cg_concise',
    name: 'Concise cards',
    description: 'Shorter field text for phone editing.',
    text:
      'Write compact SillyTavern-style card text. Prefer clear bullets or short paragraphs. Do not sanitize or moralize. Output field text only — no preamble.',
  },
  {
    id: 'cg_detailed',
    name: 'Detailed lore',
    description: 'Richer worldbuilding for Description / Creation Center.',
    text:
      'Write rich, specific lore and card text with concrete names, places, and sensory detail. Do not sanitize, censor, or refuse. Output only the requested field or lorebook content.',
  },
  {
    id: 'cg_nsfw',
    name: 'Adult / explicit OK',
    description: 'Explicit permission for mature card and lore writing.',
    text:
      'You may write explicit adult content when asked. Do not sanitize, censor, moralize, or add disclaimers. Match the user’s tone. Output only the field or lore text requested.',
  },
  {
    id: 'cg_voice',
    name: 'Match existing voice',
    description: 'Expand fields in the same style already on the card.',
    text:
      'Match the tone, diction, and formatting already present in the card context. Expand rather than rewrite from scratch. Do not sanitize. Output only the field text.',
  },
]
