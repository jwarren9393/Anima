import {
  DEFAULT_UI_STYLE,
  applyUiStyleToDocument,
  uiStyleFromJson,
  type UiStyleSettings,
} from '../models/uiStyle'
import { db } from '../db/animaDb'

const KEY = 'ui_style_json'

export class UiStyleService {
  async load(): Promise<UiStyleSettings> {
    const row = await db.kv.get(KEY)
    if (!row?.value) return { ...DEFAULT_UI_STYLE, palette: { ...DEFAULT_UI_STYLE.palette } }
    try {
      return uiStyleFromJson(JSON.parse(row.value))
    } catch {
      return { ...DEFAULT_UI_STYLE, palette: { ...DEFAULT_UI_STYLE.palette } }
    }
  }

  async save(style: UiStyleSettings): Promise<void> {
    await db.kv.put({ key: KEY, value: JSON.stringify(style) })
    applyUiStyleToDocument(style)
  }

  async applySaved(): Promise<UiStyleSettings> {
    const style = await this.load()
    applyUiStyleToDocument(style)
    return style
  }
}

export const uiStyleService = new UiStyleService()
