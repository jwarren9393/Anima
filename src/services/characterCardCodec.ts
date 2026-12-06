/**
 * SillyTavern character card codec — Flutter CharacterCardCodec (import focus).
 * PNG: scan tEXt chunks for `chara` / `ccv3` (prefer ccv3), base64 → JSON.
 */

import {
  characterFromJson,
  type Character,
} from '../models/character'

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10]

export function looksLikePng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) return false
  }
  return true
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  )
}

function parseTextChunk(
  data: Uint8Array,
): { key: string; value: string } | null {
  let sep = -1
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 0) {
      sep = i
      break
    }
  }
  if (sep <= 0 || sep >= data.length - 1) return null
  const decoder = new TextDecoder('latin1')
  return {
    key: decoder.decode(data.subarray(0, sep)),
    value: decoder.decode(data.subarray(sep + 1)),
  }
}

function decodeBase64Utf8(payload: string): string {
  const trimmed = payload.trim()
  try {
    const binary = atob(trimmed)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    if (trimmed.startsWith('{')) return trimmed
    throw new Error('Could not decode PNG card text chunk (base64/JSON).')
  }
}

/** Pull card JSON text from PNG tEXt `chara` / `ccv3` (prefer ccv3). */
export function extractJsonFromPng(bytes: Uint8Array): string | null {
  if (!looksLikePng(bytes)) return null
  let offset = 8
  let chara: string | null = null
  let ccv3: string | null = null

  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset)
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    )
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > bytes.length) break

    if (type === 'tEXt') {
      const decoded = parseTextChunk(bytes.subarray(dataStart, dataEnd))
      if (decoded) {
        const key = decoded.key.toLowerCase()
        if (key === 'chara') chara = decoded.value
        if (key === 'ccv3') ccv3 = decoded.value
      }
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  const payload = ccv3 ?? chara
  if (!payload?.trim()) return null
  return decodeBase64Utf8(payload)
}

export function fromCardMap(
  root: Record<string, unknown>,
  preferredId?: string,
): Character {
  const spec = String(root.spec ?? '').toLowerCase()
  let data: Record<string, unknown>
  if (
    spec.includes('chara_card_v2') ||
    spec.includes('chara_card_v3') ||
    (root.data && typeof root.data === 'object' && !Array.isArray(root.data))
  ) {
    data = { ...(root.data as Record<string, unknown>) }
  } else {
    data = { ...root }
  }

  const id =
    preferredId?.trim() ||
    String(root.id ?? '').trim() ||
    `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

  return characterFromJson({
    ...data,
    id,
    name: data.name ?? root.name ?? '',
  })
}

export function parseCardJsonString(
  raw: string,
  preferredId?: string,
): Character {
  const decoded = JSON.parse(raw.trim()) as unknown
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new Error('Character card JSON must be an object.')
  }
  return fromCardMap(decoded as Record<string, unknown>, preferredId)
}

/** Parse JSON UTF-8 or SillyTavern PNG card bytes. */
export function parseCardBytes(
  bytes: Uint8Array,
  preferredId?: string,
): Character {
  if (looksLikePng(bytes)) {
    const jsonText = extractJsonFromPng(bytes)
    if (!jsonText) {
      throw new Error(
        'This PNG does not contain a SillyTavern character card (missing “chara” / “ccv3” text chunk).',
      )
    }
    return parseCardJsonString(jsonText, preferredId)
  }
  const text = new TextDecoder('utf-8').decode(bytes).trim()
  return parseCardJsonString(text, preferredId)
}

// --- PNG writers (tests + optional future export) ---

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i]!
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const len = data.length
  const out = new Uint8Array(12 + len)
  const view = new DataView(out.buffer)
  view.setUint32(0, len)
  out.set(typeBytes, 4)
  out.set(data, 8)
  const crcBuf = new Uint8Array(4 + len)
  crcBuf.set(typeBytes, 0)
  crcBuf.set(data, 4)
  view.setUint32(8 + len, crc32(crcBuf))
  return out
}

function textChunkPayload(key: string, value: string): Uint8Array {
  const keyBytes = new TextEncoder().encode(key)
  const valueBytes = new TextEncoder().encode(value)
  const out = new Uint8Array(keyBytes.length + 1 + valueBytes.length)
  out.set(keyBytes, 0)
  out[keyBytes.length] = 0
  out.set(valueBytes, keyBytes.length + 1)
  return out
}

/** Inject/replace chara/ccv3 tEXt chunks before IEND. */
export function injectTextChunks(
  pngBytes: Uint8Array,
  texts: { key: string; value: string }[],
): Uint8Array {
  if (!looksLikePng(pngBytes)) {
    throw new Error('Avatar must be a PNG for card export.')
  }
  const replaceKeys = new Set(texts.map((t) => t.key.toLowerCase()))
  const parts: Uint8Array[] = [pngBytes.subarray(0, 8)]
  let offset = 8
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset)
    const type = String.fromCharCode(
      pngBytes[offset + 4]!,
      pngBytes[offset + 5]!,
      pngBytes[offset + 6]!,
      pngBytes[offset + 7]!,
    )
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > pngBytes.length) break
    const chunkEnd = dataEnd + 4

    if (type === 'IEND') {
      for (const text of texts) {
        parts.push(pngChunk('tEXt', textChunkPayload(text.key, text.value)))
      }
      parts.push(pngBytes.subarray(offset, chunkEnd))
      break
    }

    if (type === 'tEXt') {
      const decoded = parseTextChunk(pngBytes.subarray(dataStart, dataEnd))
      const key = decoded?.key.toLowerCase() ?? ''
      if (replaceKeys.has(key)) {
        offset = chunkEnd
        continue
      }
    }

    parts.push(pngBytes.subarray(offset, chunkEnd))
    offset = chunkEnd
  }

  let total = 0
  for (const p of parts) total += p.length
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** Minimal 1×1 RGB PNG (no card text). */
export function minimalSolidPng(): Uint8Array {
  // Precomputed 1x1 teal PNG (IHDR+IDAT+IEND) — tiny fixture.
  const b64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Build a SillyTavern-style PNG card embedding JSON as base64 `chara` (+ optional ccv3). */
export function buildCardPng(
  cardJson: string,
  options?: { asV3?: boolean; basePng?: Uint8Array },
): Uint8Array {
  const b64 = btoa(unescape(encodeURIComponent(cardJson)))
  const texts = [{ key: 'chara', value: b64 }]
  if (options?.asV3) {
    const v3 = cardJson.includes('chara_card_v3')
      ? cardJson
      : cardJson.replace('chara_card_v2', 'chara_card_v3').replace(
          '"spec_version": "2.0"',
          '"spec_version": "3.0"',
        )
    texts.push({
      key: 'ccv3',
      value: btoa(unescape(encodeURIComponent(v3))),
    })
  }
  return injectTextChunks(options?.basePng ?? minimalSolidPng(), texts)
}
