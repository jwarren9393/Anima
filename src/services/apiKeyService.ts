import { db } from '../db/animaDb'

const API_KEY_STORAGE = 'nanogpt_api_key'

/** NanoGPT API key — IndexedDB only, never included in `.anima-backup`. */
export class ApiKeyService {
  async getApiKey(): Promise<string | null> {
    const row = await db.kv.get(API_KEY_STORAGE)
    const value = row?.value?.trim()
    return value ? value : null
  }

  async hasApiKey(): Promise<boolean> {
    return (await this.getApiKey()) != null
  }

  async saveApiKey(key: string): Promise<void> {
    const trimmed = key.trim()
    if (!trimmed) {
      await db.kv.delete(API_KEY_STORAGE)
      return
    }
    await db.kv.put({ key: API_KEY_STORAGE, value: trimmed })
  }

  async clearApiKey(): Promise<void> {
    await db.kv.delete(API_KEY_STORAGE)
  }
}

export const apiKeyService = new ApiKeyService()
