/** Lightweight line-level diff for Fix last review (collapses unchanged runs). */

export type DiffLine = {
  kind: 'same' | 'removed' | 'added'
  text: string
}

export type DiffHunkItem =
  | DiffLine
  | { kind: 'collapsed'; count: number }

/** Compute a line-by-line LCS diff between two strings. */
export function diffLines(before: string, after: string): DiffLine[] {
  if (before === after) {
    return before ? before.split('\n').map((text) => ({ kind: 'same', text })) : []
  }
  const a = before.split('\n')
  const b = after.split('\n')
  const m = a.length
  const n = b.length

  // LCS length table (flat Int32Array for speed and low memory)
  const dp = new Int32Array((m + 1) * (n + 1))
  const stride = n + 1
  for (let i = m - 1; i >= 0; i--) {
    const ai = a[i]!
    const row = i * stride
    const nextRow = (i + 1) * stride
    for (let j = n - 1; j >= 0; j--) {
      dp[row + j] =
        ai === b[j]
          ? 1 + dp[nextRow + j + 1]!
          : Math.max(dp[nextRow + j]!, dp[row + j + 1]!)
    }
  }

  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i]! })
      i++
      j++
    } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + j + 1]!) {
      out.push({ kind: 'removed', text: a[i]! })
      i++
    } else {
      out.push({ kind: 'added', text: b[j]! })
      j++
    }
  }
  while (i < m) {
    out.push({ kind: 'removed', text: a[i]! })
    i++
  }
  while (j < n) {
    out.push({ kind: 'added', text: b[j]! })
    j++
  }
  return out
}

/** Collapse long runs of unchanged lines, keeping `context` lines around edits. */
export function collapseUnchangedLines(
  lines: DiffLine[],
  context = 1,
): DiffHunkItem[] {
  const hasChange = lines.some((l) => l.kind !== 'same')
  if (!hasChange) return []

  const keep = new Uint8Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.kind !== 'same') {
      const start = Math.max(0, i - context)
      const end = Math.min(lines.length - 1, i + context)
      for (let k = start; k <= end; k++) keep[k] = 1
    }
  }

  const result: DiffHunkItem[] = []
  let skipped = 0
  for (let i = 0; i < lines.length; i++) {
    if (keep[i]) {
      if (skipped > 0) {
        result.push({ kind: 'collapsed', count: skipped })
        skipped = 0
      }
      result.push(lines[i]!)
    } else {
      skipped++
    }
  }
  if (skipped > 0) {
    result.push({ kind: 'collapsed', count: skipped })
  }
  return result
}
