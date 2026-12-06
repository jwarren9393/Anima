/** How much new text the field wand should add (Flutter FieldWandExpansion). */
export type FieldWandExpansion = 'light' | 'medium' | 'deep'

export type FieldWandChoice = {
  expansion: FieldWandExpansion
  /** Extra freeform direction, like chat rewrite guidance. */
  customGuidance?: string
}

export const FIELD_WAND_EXPANSIONS: {
  id: FieldWandExpansion
  title: string
  subtitle: string
  promptInstruction: string
}[] = [
  {
    id: 'light',
    title: 'Quick expand',
    subtitle: 'Add a few sentences from what is already on the card.',
    promptInstruction:
      'Add only a SHORT addition (roughly 1–3 sentences). Do not repeat ' +
      'what is already in the field or other card fields.',
  },
  {
    id: 'medium',
    title: 'More detail',
    subtitle: 'Add a solid paragraph of new relevant detail.',
    promptInstruction:
      'Add a FULL PARAGRAPH of new relevant detail. Do not repeat existing ' +
      'wording unless needed for continuity.',
  },
  {
    id: 'deep',
    title: 'Deep fill',
    subtitle:
      'Fill in everything implied — relationships, beats, texture.',
    promptInstruction:
      'Add SUBSTANTIAL new detail — sensory specifics, relationships, ' +
      'history beats, speech quirks, and scene texture that were left out ' +
      'for brevity. Several short paragraphs are fine. Do not pad with ' +
      'generic filler.',
  },
]

export function expansionPromptInstruction(
  expansion: FieldWandExpansion,
): string {
  return (
    FIELD_WAND_EXPANSIONS.find((e) => e.id === expansion)?.promptInstruction ??
    FIELD_WAND_EXPANSIONS[0]!.promptInstruction
  )
}

export function expansionBusyLabel(expansion: FieldWandExpansion): string {
  switch (expansion) {
    case 'light':
      return 'Quick expand…'
    case 'medium':
      return 'Adding detail…'
    case 'deep':
      return 'Deep fill…'
  }
}
