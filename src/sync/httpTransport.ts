import { SyncError } from './errors'

export type RemoteSnapshot = { body: string; etag: string }
export type PushResult = { ok: true; etag: string } | { ok: false; reason: 'conflict' }
export type PingResult = { hasData: boolean; size?: number }

export type SyncTransport = {
  ping(): Promise<PingResult>
  pull(): Promise<RemoteSnapshot | null>
  push(body: string, etag: string | null): Promise<PushResult>
}

const NOT_A_WORKER =
  'The address is not the sync Worker. Use the Worker address (it looks like https://anima-sync.<account>.workers.dev), not the address of the app itself.'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

async function serverMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown }
    if (typeof data.error === 'string' && data.error) return data.error
  } catch {
    /* ignore */
  }
  return `HTTP ${res.status}`
}

async function failure(res: Response): Promise<SyncError> {
  if (res.status === 401 || res.status === 403) {
    return new SyncError(
      'auth',
      'The sync server rejected the access token. Check that it matches the SYNC_TOKEN secret on your Worker.',
    )
  }
  if (res.status === 404) {
    return new SyncError(
      'not-found',
      'The sync server did not recognise the request. Check the Worker address.',
    )
  }
  if (res.status === 413) {
    return new SyncError('too-large', 'The data is too large for the sync server.')
  }
  return new SyncError(
    'server',
    `The sync server reported a problem: ${await serverMessage(res)}`,
  )
}

export function createHttpTransport(
  workerUrl: string,
  token: string,
  fetchImpl?: FetchLike,
): SyncTransport {
  const base = workerUrl.replace(/\/+$/, '')
  const doFetch: FetchLike =
    fetchImpl ?? ((input, init) => globalThis.fetch(input, init))

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await doFetch(`${base}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          ...(init.headers as Record<string, string> | undefined),
        },
      })
    } catch {
      throw new SyncError(
        'network',
        'Could not reach the sync server. Check your internet connection, the Worker address, and that the Worker lets this site in (ALLOWED_ORIGIN).',
      )
    }
  }

  return {
    async ping() {
      const res = await call('/ping')
      if (!res.ok) throw await failure(res)
      const data = (await res.json().catch(() => null)) as {
        ok?: unknown
        hasData?: unknown
        size?: unknown
      } | null
      if (!data || data.ok !== true) throw new SyncError('not-found', NOT_A_WORKER)
      return {
        hasData: data.hasData === true,
        size: typeof data.size === 'number' ? data.size : undefined,
      }
    },

    async pull() {
      const res = await call('/sync')
      if (res.status === 404) {
        const data = (await res.json().catch(() => ({}))) as { empty?: unknown }
        if (data.empty === true) return null
        throw await failure(res)
      }
      if (!res.ok) throw await failure(res)
      const etag = res.headers.get('ETag')
      if (!etag) {
        throw new SyncError(
          'server',
          `The sync server did not send a version tag (ETag). ${NOT_A_WORKER}`,
        )
      }
      return { body: await res.text(), etag }
    },

    async push(body, etag) {
      const res = await call('/sync', {
        method: 'PUT',
        body,
        headers: {
          'Content-Type': 'application/json',
          ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }),
        },
      })
      if (res.status === 412) return { ok: false, reason: 'conflict' }
      if (!res.ok) throw await failure(res)
      return { ok: true, etag: res.headers.get('ETag') ?? '' }
    },
  }
}
