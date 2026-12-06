import { db } from '../db/animaDb'
import { blobRowId, mimeFromFileName } from '../db/schema'

export class AvatarService {
  async saveBytes(
    stem: string,
    bytes: Uint8Array,
    mimeType = 'image/png',
  ): Promise<string> {
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png'
    const fileName = `${stem}_${Date.now()}.${ext}`
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType })
    await db.blobs.put({
      id: blobRowId('avatar', fileName),
      kind: 'avatar',
      fileName,
      mimeType,
      blob,
      updatedAt: Date.now(),
    })
    return fileName
  }

  async saveFile(stem: string, file: File): Promise<string> {
    const buf = new Uint8Array(await file.arrayBuffer())
    return this.saveBytes(stem, buf, file.type || 'image/png')
  }

  async listHistory(stem: string): Promise<string[]> {
    const prefix = `${stem}_`
    const rows = await db.blobs.where('kind').equals('avatar').toArray()
    return rows
      .map((r) => r.fileName)
      .filter((name) => name === stem || name.startsWith(prefix) || name.startsWith(`${stem}.`))
      .sort()
      .reverse()
  }

  /** History for id stem plus exact `{id}.png` style names. */
  async listForId(id: string): Promise<string[]> {
    const rows = await db.blobs.where('kind').equals('avatar').toArray()
    const idLower = id.toLowerCase()
    return rows
      .map((r) => r.fileName)
      .filter((name) => {
        const base = name.replace(/\.(png|jpe?g|webp|gif)$/i, '')
        return (
          base === id ||
          base.startsWith(`${id}_`) ||
          name.toLowerCase().startsWith(idLower)
        )
      })
      .sort((a, b) => b.localeCompare(a))
  }

  async deleteFile(fileName: string): Promise<void> {
    await db.blobs.delete(blobRowId('avatar', fileName))
  }

  async getBytes(
    fileName: string,
  ): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    const row = await db.blobs.get(blobRowId('avatar', fileName))
    if (!row?.blob) return null
    const buf = new Uint8Array(await row.blob.arrayBuffer())
    return {
      bytes: buf,
      mimeType: row.mimeType || mimeFromFileName(fileName),
    }
  }

  /** Trigger a browser download (web stand-in for Gallery / Downloads export). */
  async exportDownload(fileName: string): Promise<string> {
    const data = await this.getBytes(fileName)
    if (!data) throw new Error('Avatar file not found.')
    const blob = new Blob([data.bytes.buffer as ArrayBuffer], {
      type: data.mimeType,
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName.split(/[/\\]/).pop() || fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    return `Downloaded ${a.download}`
  }

  async pickFromDevice(stem: string): Promise<string | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/png,image/jpeg,image/webp,image/gif'
      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) {
          resolve(null)
          return
        }
        void this.saveFile(stem, file).then(resolve).catch(() => resolve(null))
      }
      input.click()
    })
  }

  mimeFor(fileName: string): string {
    return mimeFromFileName(fileName)
  }
}

export const avatarService = new AvatarService()
