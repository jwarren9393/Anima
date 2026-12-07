export type SyncErrorCode =
  | 'network'
  | 'auth'
  | 'not-found'
  | 'server'
  | 'too-large'
  | 'bad-remote'
  | 'needs-passphrase'
  | 'wrong-passphrase'
  | 'conflict'
  | 'empty'
  | 'not-configured'

/** Sync problem — message is safe to show in Settings. */
export class SyncError extends Error {
  readonly code: SyncErrorCode

  constructor(code: SyncErrorCode, message: string) {
    super(message)
    this.name = 'SyncError'
    this.code = code
  }
}
