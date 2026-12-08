/** Port of Flutter UiStyleSettings / ThemePresets — enough for Theme Studio. */

export type VisualStyle = 'glass' | 'solid'
export type BackgroundMode = 'solid' | 'gradient' | 'softGlow'

export type ThemePalette = {
  background: string
  backgroundAlt: string
  surface: string
  surfaceHigh: string
  /** Soft edge lines — panels, AI bubble ring, dividers */
  border: string
  accent: string
  accentDeep: string
  header: string
  text: string
  textMuted: string
  userBubble: string
  aiBubble: string
  /** *actions* in chat — defaults to accent when unset */
  rpActionText?: string
  /** "dialogue" in chat — defaults to main text when unset */
  rpDialogueText?: string
  brightness: 'dark' | 'light'
}

export type UiStyleSettings = {
  presetId: string
  visualStyle: VisualStyle
  backgroundMode: BackgroundMode
  palette: ThemePalette
  headingFont: string
  bodyFont: string
  textScale: number
  headingScale: number
  cornerRadius: number
  avatarShape: 'circle' | 'roundedRect'
  avatarSize: number
}

export type ThemePreset = {
  id: string
  name: string
  description: string
  visualStyle: VisualStyle
  backgroundMode: BackgroundMode
  palette: ThemePalette
  /** When set, applyPreset uses these instead of classic Outfit / 16px defaults. */
  headingFont?: string
  bodyFont?: string
  cornerRadius?: number
  avatarShape?: 'circle' | 'roundedRect'
}

/** Classic glass dark — Obsidian Gold and siblings. */
const OBSIDIAN: ThemePalette = {
  background: '#0b0b0d',
  backgroundAlt: '#121218',
  surface: '#141418',
  surfaceHigh: '#1a1a20',
  border: '#2a2a32',
  accent: '#d4af37',
  accentDeep: '#c9a227',
  header: '#0b0b0d',
  text: '#f2efe8',
  textMuted: '#9a958a',
  userBubble: '#8a7320',
  aiBubble: '#141418',
  rpActionText: '#e8d48b',
  rpDialogueText: '#f2efe8',
  brightness: 'dark',
}

/** Clothbound dusk — default literary dark. */
const HEARTHBOUND: ThemePalette = {
  background: '#141210',
  backgroundAlt: '#1a1814',
  surface: '#1e1c18',
  surfaceHigh: '#26231e',
  border: '#35312a',
  accent: '#a8925a',
  accentDeep: '#8a7548',
  header: '#141210',
  text: '#e8e0d0',
  textMuted: '#9a9184',
  userBubble: '#4a4538',
  aiBubble: '#1e1c18',
  rpActionText: '#b8a878',
  rpDialogueText: '#f3ead8',
  brightness: 'dark',
}

const MIRKWOOD: ThemePalette = {
  background: '#121614',
  backgroundAlt: '#161c19',
  surface: '#1a211e',
  surfaceHigh: '#222b27',
  border: '#2e3833',
  accent: '#7a8f72',
  accentDeep: '#5f7359',
  header: '#121614',
  text: '#dde4dc',
  textMuted: '#8a9488',
  userBubble: '#3a4a40',
  aiBubble: '#1a211e',
  rpActionText: '#9aab90',
  rpDialogueText: '#eef3ea',
  brightness: 'dark',
}

const RIVENDELL: ThemePalette = {
  background: '#ebe6dc',
  backgroundAlt: '#e2ddd2',
  surface: '#f5f1e8',
  surfaceHigh: '#faf7f0',
  border: '#d4cec0',
  accent: '#3d4a3a',
  accentDeep: '#2a3428',
  header: '#ebe6dc',
  text: '#2a261e',
  textMuted: '#6e675c',
  userBubble: '#d5cdb8',
  aiBubble: '#f5f1e8',
  rpActionText: '#4a5a40',
  rpDialogueText: '#1c1812',
  brightness: 'light',
}

/** Contrast ink for bubble backgrounds (Flutter AnimaUiTheme._onColor). */
export function onBubbleForeground(backgroundHex: string): string {
  const hex = backgroundHex.trim().replace('#', '')
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#F4F0E6'
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return luminance > 0.55 ? '#1A1400' : '#F4F0E6'
}

export function resolvedRpActionText(palette: ThemePalette): string {
  return palette.rpActionText?.trim() || palette.accent
}

export function resolvedRpDialogueText(palette: ThemePalette): string {
  return palette.rpDialogueText?.trim() || palette.text
}

/** Classic chrome when a preset omits font / radius overrides. */
const CLASSIC_HEADING_FONT = 'outfit'
const CLASSIC_BODY_FONT = 'plusJakartaSans'
const CLASSIC_CORNER_RADIUS = 16

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'hearthbound',
    name: 'Hearthbound',
    description:
      'Solid · Clothbound dusk — charcoal, moss, warm brass ink (default).',
    visualStyle: 'solid',
    backgroundMode: 'gradient',
    palette: HEARTHBOUND,
    headingFont: 'merriweather',
    bodyFont: 'sourceSerif4',
    cornerRadius: 20,
    avatarShape: 'roundedRect',
  },
  {
    id: 'mirkwood_slate',
    name: 'Mirkwood Slate',
    description: 'Solid · Cool forest slate — quiet green-gray under the canopy.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: MIRKWOOD,
    headingFont: 'sourceSerif4',
    bodyFont: 'plusJakartaSans',
    cornerRadius: 18,
  },
  {
    id: 'rivendell_vellum',
    name: 'Rivendell Vellum',
    description:
      'Solid · Light clothbound paper with slate ink — printed-page contrast.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: RIVENDELL,
    headingFont: 'merriweather',
    bodyFont: 'sourceSerif4',
    cornerRadius: 20,
  },
  {
    id: 'obsidian_gold',
    name: 'Obsidian Gold',
    description: 'Glass · Classic dark glass with warm gold accents.',
    visualStyle: 'glass',
    backgroundMode: 'softGlow',
    palette: OBSIDIAN,
    headingFont: CLASSIC_HEADING_FONT,
    bodyFont: CLASSIC_BODY_FONT,
    cornerRadius: CLASSIC_CORNER_RADIUS,
    avatarShape: 'circle',
  },
  {
    id: 'midnight_sapphire',
    name: 'Midnight Sapphire',
    description: 'Glass · Deep navy glass with cool sapphire highlights.',
    visualStyle: 'glass',
    backgroundMode: 'gradient',
    palette: {
      ...OBSIDIAN,
      background: '#070b14',
      backgroundAlt: '#0c1220',
      surface: '#10182a',
      surfaceHigh: '#162038',
      border: '#243048',
      accent: '#5b8def',
      accentDeep: '#3d6fd4',
      userBubble: '#2a4a8a',
      rpActionText: '#9bb7ff',
    },
  },
  {
    id: 'emerald_noir',
    name: 'Emerald Noir',
    description: 'Glass · Black glass with emerald glow.',
    visualStyle: 'glass',
    backgroundMode: 'softGlow',
    palette: {
      ...OBSIDIAN,
      accent: '#3dba7a',
      accentDeep: '#2a9a62',
      userBubble: '#1f6b48',
      rpActionText: '#8fe0b4',
    },
  },
  {
    id: 'rose_aurora',
    name: 'Rose Aurora',
    description: 'Glass · Soft dusk glass with rose and lilac light.',
    visualStyle: 'glass',
    backgroundMode: 'gradient',
    palette: {
      ...OBSIDIAN,
      background: '#120810',
      border: '#3a2434',
      accent: '#e08ab8',
      accentDeep: '#c45f96',
      userBubble: '#8a3d68',
      rpActionText: '#f0b8d4',
    },
  },
  {
    id: 'slate_minimal',
    name: 'Slate Minimal',
    description: 'Solid · Clean solid dark slate — no glass blur.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: {
      ...OBSIDIAN,
      background: '#121418',
      surface: '#1a1d22',
      border: '#2c323a',
      accent: '#8a9bb0',
      accentDeep: '#6d7e94',
      userBubble: '#3a4555',
      rpActionText: '#b0c0d4',
    },
  },
  {
    id: 'ivory_ink',
    name: 'Ivory Ink',
    description: 'Solid · Readable light paper look with ink accents.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: {
      background: '#f4f1ea',
      backgroundAlt: '#ebe6dc',
      surface: '#ffffff',
      surfaceHigh: '#f7f4ee',
      border: '#d9d2c4',
      accent: '#2c2418',
      accentDeep: '#1a140e',
      header: '#f4f1ea',
      text: '#1a140e',
      textMuted: '#6a6358',
      userBubble: '#d9cbb0',
      aiBubble: '#ffffff',
      rpActionText: '#5a4a28',
      brightness: 'light',
    },
  },
  {
    id: 'cyber_violet',
    name: 'Cyber Violet',
    description: 'Solid · Bold neon violet on a solid dark canvas.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: {
      ...OBSIDIAN,
      background: '#0a0612',
      border: '#2a1838',
      accent: '#b44dff',
      accentDeep: '#8e2fd9',
      userBubble: '#5a1f8a',
      rpActionText: '#d9a0ff',
    },
  },
  {
    id: 'forest_dusk',
    name: 'Forest Dusk',
    description: 'Solid · Earthy solid greens and warm amber.',
    visualStyle: 'solid',
    backgroundMode: 'solid',
    palette: {
      ...OBSIDIAN,
      background: '#0c100c',
      border: '#2a3228',
      accent: '#c4a35a',
      accentDeep: '#a8883e',
      userBubble: '#4a5a30',
      rpActionText: '#d4c48a',
    },
  },
]

export const DEFAULT_UI_STYLE: UiStyleSettings = {
  presetId: 'hearthbound',
  visualStyle: 'solid',
  backgroundMode: 'gradient',
  palette: HEARTHBOUND,
  headingFont: 'merriweather',
  bodyFont: 'sourceSerif4',
  textScale: 1,
  headingScale: 1,
  cornerRadius: 20,
  avatarShape: 'roundedRect',
  avatarSize: 40,
}

export function presetById(id: string): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id)
}

export function applyPreset(id: string): UiStyleSettings {
  const p = presetById(id) ?? THEME_PRESETS[0]!
  return {
    ...DEFAULT_UI_STYLE,
    presetId: p.id,
    visualStyle: p.visualStyle,
    backgroundMode: p.backgroundMode,
    palette: { ...p.palette },
    headingFont: p.headingFont ?? CLASSIC_HEADING_FONT,
    bodyFont: p.bodyFont ?? CLASSIC_BODY_FONT,
    cornerRadius: p.cornerRadius ?? CLASSIC_CORNER_RADIUS,
    avatarShape: p.avatarShape ?? 'circle',
  }
}

export function uiStyleFromJson(raw: unknown): UiStyleSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_UI_STYLE }
  const j = raw as Record<string, unknown>
  const presetIdRaw = String(j.presetId ?? 'hearthbound')
  const base = applyPreset(presetIdRaw)
  const pal = (j.palette as Record<string, unknown> | undefined) ?? {}
  return {
    ...base,
    // Keep saved custom / legacy ids as-is (do not rewrite stored JSON).
    presetId: presetIdRaw || base.presetId,
    visualStyle:
      j.visualStyle === 'solid'
        ? 'solid'
        : j.visualStyle === 'glass'
          ? 'glass'
          : base.visualStyle,
    backgroundMode:
      j.backgroundMode === 'solid'
        ? 'solid'
        : j.backgroundMode === 'gradient'
          ? 'gradient'
          : j.backgroundMode === 'softGlow'
            ? 'softGlow'
            : base.backgroundMode,
    palette: {
      ...base.palette,
      background: String(pal.background ?? base.palette.background),
      backgroundAlt: String(pal.backgroundAlt ?? base.palette.backgroundAlt),
      surface: String(pal.surface ?? base.palette.surface),
      surfaceHigh: String(pal.surfaceHigh ?? base.palette.surfaceHigh),
      border: String(pal.border ?? base.palette.border),
      accent: String(pal.accent ?? base.palette.accent),
      accentDeep: String(pal.accentDeep ?? base.palette.accentDeep),
      header: String(pal.header ?? base.palette.header),
      text: String(pal.text ?? base.palette.text),
      textMuted: String(pal.textMuted ?? base.palette.textMuted),
      userBubble: String(pal.userBubble ?? base.palette.userBubble),
      aiBubble: String(pal.aiBubble ?? base.palette.aiBubble),
      rpActionText: pal.rpActionText
        ? String(pal.rpActionText)
        : base.palette.rpActionText,
      rpDialogueText: pal.rpDialogueText
        ? String(pal.rpDialogueText)
        : base.palette.rpDialogueText,
      brightness:
        pal.brightness === 'light'
          ? 'light'
          : pal.brightness === 'dark'
            ? 'dark'
            : base.palette.brightness,
    },
    headingFont: String(j.headingFont ?? base.headingFont),
    bodyFont: String(j.bodyFont ?? base.bodyFont),
    textScale: Number(j.textScale ?? 1) || 1,
    headingScale: Number(j.headingScale ?? 1) || 1,
    cornerRadius:
      Number(j.cornerRadius ?? base.cornerRadius ?? CLASSIC_CORNER_RADIUS) ||
      CLASSIC_CORNER_RADIUS,
    avatarShape:
      j.avatarShape === 'roundedRect'
        ? 'roundedRect'
        : j.avatarShape === 'circle'
          ? 'circle'
          : base.avatarShape,
    avatarSize: Number(j.avatarSize ?? 40) || 40,
  }
}

export function applyUiStyleToDocument(style: UiStyleSettings): void {
  const root = document.documentElement
  const p = style.palette
  root.style.setProperty('--color-anima-bg', p.background)
  root.style.setProperty('--color-anima-surface', p.surface)
  root.style.setProperty('--color-anima-panel', p.surfaceHigh)
  root.style.setProperty('--color-anima-border', p.border)
  root.style.setProperty('--color-anima-gold', p.accent)
  root.style.setProperty('--color-anima-gold-soft', p.accentDeep)
  root.style.setProperty('--color-anima-text', p.text)
  root.style.setProperty('--color-anima-muted', p.textMuted)
  root.style.setProperty('--anima-user-bubble', p.userBubble)
  root.style.setProperty('--anima-ai-bubble', p.aiBubble)
  root.style.setProperty(
    '--anima-user-bubble-fg',
    onBubbleForeground(p.userBubble),
  )
  root.style.setProperty(
    '--anima-ai-bubble-fg',
    onBubbleForeground(p.aiBubble),
  )
  root.style.setProperty('--anima-rp-action', resolvedRpActionText(p))
  root.style.setProperty('--anima-rp-dialogue', resolvedRpDialogueText(p))
  root.style.setProperty('--anima-text-scale', String(style.textScale))
  root.style.setProperty(
    '--anima-heading-scale',
    String(style.headingScale || 1),
  )
  root.style.setProperty('--anima-radius', `${style.cornerRadius}px`)
  root.style.setProperty(
    '--anima-avatar-radius',
    style.avatarShape === 'roundedRect' ? '22%' : '9999px',
  )
  root.style.setProperty(
    '--anima-avatar-scale',
    String((style.avatarSize || 40) / 40),
  )
  root.style.setProperty(
    '--anima-glass-blur',
    style.visualStyle === 'glass' ? '14px' : '0px',
  )
  root.dataset.animaBrightness = p.brightness
  root.dataset.animaBgMode = style.backgroundMode
  root.dataset.animaVisual = style.visualStyle

  const fontMap: Record<string, string> = {
    outfit: '"Outfit", ui-sans-serif, system-ui, sans-serif',
    plusJakartaSans: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    inter: '"Inter", ui-sans-serif, system-ui, sans-serif',
    merriweather: '"Merriweather", ui-serif, Georgia, serif',
    sourceSerif4: '"Source Serif 4", ui-serif, Georgia, serif',
    system: 'ui-sans-serif, system-ui, sans-serif',
  }
  root.style.setProperty(
    '--font-anima-sans',
    fontMap[style.bodyFont] ?? fontMap.system!,
  )
  root.style.setProperty(
    '--font-anima-heading',
    fontMap[style.headingFont] ?? fontMap[style.bodyFont] ?? fontMap.system!,
  )
  root.style.fontSize = `${16 * style.textScale}px`
  root.style.colorScheme = p.brightness === 'light' ? 'light' : 'dark'

  const glow =
    style.backgroundMode === 'softGlow'
      ? `radial-gradient(1200px 600px at 50% -10%, ${p.accent}22, transparent 60%), ${p.background}`
      : style.backgroundMode === 'gradient'
        ? `linear-gradient(160deg, ${p.backgroundAlt}, ${p.background} 55%), ${p.background}`
        : p.background
  document.body.style.background = glow
  document.body.style.backgroundAttachment = 'fixed'
}
