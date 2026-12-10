/**
 * Map Living Memory fold engine/API strings to plain-English chat copy,
 * while keeping the raw technical string for Memory Card debugging.
 */

export type FoldErrorCopy = {
  /** Shown in the chat banner. */
  message: string
  /** Raw engine / API string for Memory Card "Last fold error". */
  detail: string
  retryable: boolean
}

function isNetworkish(raw: string): boolean {
  return (
    /could not reach|took too long|network|fetch failed|Failed to fetch/i.test(
      raw,
    ) || /NanoGPT returned an error/i.test(raw)
  )
}

function isAuthOrBilling(raw: string): boolean {
  return /API key|payment|rate limit|rejected the API key/i.test(raw)
}

function isSchemaOrJson(raw: string): boolean {
  return (
    /Pass [12]|not valid JSON|JSON missing|append_episode|add_fact|update_now|Unknown op|Unhandled op|requires |must be an object|ops array|claims array/i.test(
      raw,
    ) || raw.includes('MemoryPatchValidationError')
  )
}

/**
 * Classify a fold failure for UI. Schema/JSON/network issues are retryable;
 * only hard local problems (missing chat) are not.
 */
export function describeFoldError(raw: string): FoldErrorCopy {
  const detail = (raw || 'Memory fold failed').trim() || 'Memory fold failed'

  if (/^Chat not found$/i.test(detail)) {
    return {
      message: 'This chat could not be found.',
      detail,
      retryable: false,
    }
  }

  if (/^Nothing to fold yet$/i.test(detail)) {
    return {
      message: 'Nothing new to fold yet — keep chatting first.',
      detail,
      retryable: false,
    }
  }

  if (isAuthOrBilling(detail)) {
    return {
      message:
        'NanoGPT rejected the request (API key, payment, or rate limit). Check Settings → API.',
      detail,
      retryable: true,
    }
  }

  if (isNetworkish(detail)) {
    return {
      message: 'Could not reach NanoGPT for a memory fold. Check your connection and try again.',
      detail,
      retryable: true,
    }
  }

  if (/empty reply/i.test(detail)) {
    return {
      message: 'The memory model returned an empty reply. Tap Retry to try again.',
      detail,
      retryable: true,
    }
  }

  if (isSchemaOrJson(detail)) {
    return {
      message:
        'The memory model returned a bad structure. Tap Retry to try again.',
      detail,
      retryable: true,
    }
  }

  return {
    message: 'Memory fold failed. Tap Retry to try again.',
    detail,
    retryable: true,
  }
}
