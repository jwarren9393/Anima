/** Pull a JSON object out of a model reply (strips ``` fences if present). */
export function extractJsonObject(raw: string): Record<string, unknown> {
  let text = raw.trim()
  if (!text) throw new Error('The AI returned an empty reply.')

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence?.[1]) text = fence[1].trim()

  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new Error('The AI reply was not valid JSON.')
  }
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    throw new Error('The AI reply was not valid JSON.')
  }
}

export function strField(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const v = obj[key]
    if (v == null) continue
    if (typeof v === 'string') return v.trim()
    if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  }
  return ''
}

export function dataMap(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  const data = obj.data
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return data as Record<string, unknown>
  }
  return obj
}
