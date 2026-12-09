// One place that talks to browser storage.
// A failed write never throws from here: it returns a result the caller can show.

export type WriteFailure = 'quota' | 'unavailable' | 'unknown'

export type WriteResult =
  | { ok: true }
  | { ok: false; failure: WriteFailure; message: string }

export class StorageError extends Error {
  readonly failure: WriteFailure

  constructor(failure: WriteFailure, message: string) {
    super(message)
    this.name = 'StorageError'
    this.failure = failure
  }
}

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (error as { code?: number }).code === 22
  )
}

function isBlockedError(error: unknown): boolean {
  return error instanceof Error && error.name === 'SecurityError'
}

export function readJson(key: string): unknown | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function writeJson(key: string, value: unknown): WriteResult {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return { ok: true }
  } catch (error) {
    if (isQuotaError(error)) {
      return {
        ok: false,
        failure: 'quota',
        message: 'Browser storage is full. Your work is kept in this tab only.'
      }
    }
    if (isBlockedError(error)) {
      return {
        ok: false,
        failure: 'unavailable',
        message: 'This browser blocks local storage. Your work is kept in this tab only.'
      }
    }
    return { ok: false, failure: 'unknown', message: 'The browser could not save your work.' }
  }
}
