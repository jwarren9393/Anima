import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { StickyPageHeader } from '../components/StickyPageHeader'
import { SettingsBackLink } from '../components/SettingsBackLink'
import { AnimaAvatar } from '../components/AnimaAvatar'
import { RpRichText } from '../components/RpRichText'
import { UiIcon } from '../components/UiIcon'
import {
  THEME_PRESETS,
  applyPreset,
  applyUiStyleToDocument,
  resolvedRpActionText,
  resolvedRpDialogueText,
  type UiStyleSettings,
} from '../models/uiStyle'
import { uiStyleService } from '../services/uiStyleService'
import {
  chatBubbleClassName,
  chatBubbleStyle,
} from '../utils/chatBubbleStyles'

type Chip = 'presets' | 'layout' | 'colors' | 'fonts' | 'avatars'

const CHIPS: { id: Chip; label: string }[] = [
  { id: 'presets', label: 'Presets' },
  { id: 'layout', label: 'Layout' },
  { id: 'colors', label: 'Colors' },
  { id: 'fonts', label: 'Fonts' },
  { id: 'avatars', label: 'Avatars' },
]

const COLOR_ROWS: { key: keyof UiStyleSettings['palette']; label: string }[] = [
  { key: 'accent', label: 'Accent' },
  { key: 'accentDeep', label: 'Accent deep' },
  { key: 'header', label: 'Header / app bar' },
  { key: 'surface', label: 'Menu / surface' },
  { key: 'surfaceHigh', label: 'Surface high' },
  { key: 'border', label: 'Border / edges' },
  { key: 'text', label: 'Main text' },
  { key: 'textMuted', label: 'Muted text' },
  { key: 'userBubble', label: 'Your bubble' },
  { key: 'aiBubble', label: 'AI bubble' },
  { key: 'rpActionText', label: 'RP action text (*asterisks*)' },
  { key: 'rpDialogueText', label: 'RP dialogue text ("quotes")' },
  { key: 'background', label: 'Background' },
]

const FONT_OPTIONS = [
  { value: 'outfit', label: 'Outfit' },
  { value: 'plusJakartaSans', label: 'Plus Jakarta Sans' },
  { value: 'inter', label: 'Inter' },
  { value: 'merriweather', label: 'Merriweather' },
  { value: 'sourceSerif4', label: 'Source Serif' },
  { value: 'system', label: 'System' },
]

function paletteColorValue(
  style: UiStyleSettings,
  key: keyof UiStyleSettings['palette'],
): string {
  if (key === 'rpActionText') return resolvedRpActionText(style.palette)
  if (key === 'rpDialogueText') return resolvedRpDialogueText(style.palette)
  const raw = style.palette[key]
  return typeof raw === 'string' && raw ? raw : '#000000'
}

export function AppearanceSettingsScreen() {
  const [style, setStyle] = useState<UiStyleSettings | null>(null)
  const [chip, setChip] = useState<Chip>('presets')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void uiStyleService.load().then((s) => {
      setStyle(s)
      applyUiStyleToDocument(s)
    })
  }, [])

  const patch = (partial: Partial<UiStyleSettings>) => {
    setStyle((prev) => {
      if (!prev) return prev
      const next = { ...prev, ...partial }
      applyUiStyleToDocument(next)
      return next
    })
    setStatus('')
  }

  const patchPalette = (
    key: keyof UiStyleSettings['palette'],
    value: string,
  ) => {
    setStyle((prev) => {
      if (!prev) return prev
      const next = {
        ...prev,
        presetId: 'custom',
        palette: { ...prev.palette, [key]: value },
      }
      applyUiStyleToDocument(next)
      return next
    })
    setStatus('')
  }

  const save = async () => {
    if (!style) return
    setSaving(true)
    try {
      await uiStyleService.save(style)
      setStatus('Appearance saved.')
    } finally {
      setSaving(false)
    }
  }

  const reset = () => {
    const next = applyPreset('hearthbound')
    setStyle(next)
    applyUiStyleToDocument(next)
    setStatus('Reset to Hearthbound (tap Save to keep).')
  }

  if (!style) {
    return <p className="text-sm text-anima-muted">Loading…</p>
  }

  return (
    <div className="space-y-4 pb-24">
      <StickyPageHeader>
        <header className="flex items-center gap-2">
          <SettingsBackLink />
          <h1 className="flex-1 text-xl font-semibold text-anima-text">
            Appearance
          </h1>
          <button
            type="button"
            className="px-2 text-sm text-anima-gold"
            onClick={reset}
          >
            Reset
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="rounded-full bg-anima-gold px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </header>
      {status ? (
        <p className="mt-1.5 text-xs text-anima-gold">{status}</p>
      ) : null}
      </StickyPageHeader>

      <p className="text-xs text-anima-muted">
        Pick a global theme preset, then fine-tune colors, fonts, layout, and
        avatars. Changes preview live; tap Save to keep them.
      </p>



      <div className="overflow-hidden rounded-2xl border border-anima-border">
        <div className="border-b border-anima-border bg-anima-surface/80 px-4 py-2 text-xs font-semibold text-anima-muted">
          Chat preview — same bubbles &amp; avatars as chat (updates live)
        </div>
        <div
          className="space-y-3 p-4"
          style={{ background: 'var(--color-anima-bg)' }}
        >
          <div className="flex items-end justify-end gap-2">
            <div
              className={`max-w-[85%] ${chatBubbleClassName(true)}`}
              style={chatBubbleStyle(true)}
            >
              <RpRichText
                text={'*leans back with a grin* "Told you I\'d win."'}
                isUser
              />
            </div>
            <AnimaAvatar name="You" size={36} interactive={false} />
          </div>
          <div className="flex items-end justify-start gap-2">
            <AnimaAvatar name="Cast" size={36} interactive={false} />
            <div
              className={`max-w-[85%] ${chatBubbleClassName(false)}`}
              style={chatBubbleStyle(false)}
            >
              <RpRichText text={'*smiles* "Hello there."'} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setChip(c.id)}
            className={
              chip === c.id
                ? 'rounded-full bg-anima-gold px-3 py-1.5 text-xs font-semibold text-black'
                : 'rounded-full bg-anima-surface px-3 py-1.5 text-xs text-anima-muted'
            }
          >
            {c.label}
          </button>
        ))}
      </div>

      {chip === 'presets' ? (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-anima-text">Theme presets</h2>
          {THEME_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => patch(applyPreset(p.id))}
              className={
                style.presetId === p.id
                  ? 'flex w-full items-center gap-3 rounded-xl border border-anima-gold/50 bg-anima-gold/10 px-3 py-3 text-left'
                  : 'flex w-full items-center gap-3 rounded-xl border border-anima-border bg-anima-surface/50 px-3 py-3 text-left hover:bg-white/[0.03]'
              }
            >
              <span
                className="h-10 w-10 shrink-0 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${p.palette.accent}, ${p.palette.background})`,
                }}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-anima-text">
                  {p.name}
                </span>
                <span className="block text-xs text-anima-muted">
                  {p.description}
                </span>
              </span>
              {style.presetId === p.id ? (
                <UiIcon icon={Check} size={16} className="text-anima-gold" />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {chip === 'colors' ? (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-anima-text">Colors</h2>
          {COLOR_ROWS.map((row) => (
            <label
              key={row.key}
              className="flex items-center justify-between gap-3 py-2"
            >
              <span className="text-sm text-anima-text">{row.label}</span>
              <input
                type="color"
                value={paletteColorValue(style, row.key)}
                onChange={(e) => patchPalette(row.key, e.target.value)}
                className="h-10 w-14 cursor-pointer rounded-lg border border-anima-border bg-transparent"
              />
            </label>
          ))}
        </div>
      ) : null}

      {chip === 'fonts' ? (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-anima-text">Fonts &amp; size</h2>
          <label className="block text-xs text-anima-muted">Heading font</label>
          <select
            value={style.headingFont}
            onChange={(e) => patch({ headingFont: e.target.value })}
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text"
          >
            {FONT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label className="block text-xs text-anima-muted">Body font</label>
          <select
            value={style.bodyFont}
            onChange={(e) => patch({ bodyFont: e.target.value })}
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text"
          >
            {FONT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label className="block text-xs text-anima-muted">
            Text scale ({style.textScale.toFixed(2)}x)
          </label>
          <input
            type="range"
            min={0.85}
            max={1.35}
            step={0.05}
            value={style.textScale}
            onChange={(e) => patch({ textScale: Number(e.target.value) })}
            className="w-full accent-[#d4af37]"
          />
          <p className="text-[11px] text-anima-muted">
            Scales UI and chat text app-wide (saved with Appearance).
          </p>
        </div>
      ) : null}

      {chip === 'layout' ? (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-anima-text">Layout</h2>
          <label className="block text-xs text-anima-muted">Visual style</label>
          <select
            value={style.visualStyle}
            onChange={(e) =>
              patch({
                visualStyle: e.target.value === 'solid' ? 'solid' : 'glass',
                presetId: 'custom',
              })
            }
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text"
          >
            <option value="glass">Glass — soft blur on panels</option>
            <option value="solid">Solid — opaque panels, no blur</option>
          </select>
          <label className="block text-xs text-anima-muted">
            Background mode
          </label>
          <select
            value={style.backgroundMode}
            onChange={(e) =>
              patch({
                backgroundMode: e.target
                  .value as UiStyleSettings['backgroundMode'],
                presetId: 'custom',
              })
            }
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text"
          >
            <option value="softGlow">Soft glow</option>
            <option value="gradient">Gradient</option>
            <option value="solid">Solid</option>
          </select>
          <label className="block text-xs text-anima-muted">
            Corner roundness ({style.cornerRadius}px)
          </label>
          <input
            type="range"
            min={8}
            max={24}
            step={1}
            value={style.cornerRadius}
            onChange={(e) =>
              patch({
                cornerRadius: Number(e.target.value),
                presetId: 'custom',
              })
            }
            className="w-full accent-[#d4af37]"
          />
        </div>
      ) : null}

      {chip === 'avatars' ? (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-anima-text">Avatars</h2>
          <label className="block text-xs text-anima-muted">Shape</label>
          <select
            value={style.avatarShape}
            onChange={(e) =>
              patch({
                avatarShape:
                  e.target.value === 'roundedRect' ? 'roundedRect' : 'circle',
                presetId: 'custom',
              })
            }
            className="w-full rounded-xl border border-anima-border bg-anima-bg px-3 py-2.5 text-sm text-anima-text"
          >
            <option value="circle">Circle</option>
            <option value="roundedRect">Rounded rectangle</option>
          </select>
          <label className="block text-xs text-anima-muted">
            Chat avatar size ({style.avatarSize}px base)
          </label>
          <input
            type="range"
            min={28}
            max={56}
            step={2}
            value={style.avatarSize}
            onChange={(e) =>
              patch({
                avatarSize: Number(e.target.value),
                presetId: 'custom',
              })
            }
            className="w-full accent-[#d4af37]"
          />
          <p className="text-[11px] text-anima-muted">
            Applies to chat and lists. Preview above uses the live shape &amp;
            scale.
          </p>
        </div>
      ) : null}
    </div>
  )
}
