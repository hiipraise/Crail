import { useCallback, useEffect, useRef, useState } from 'react'

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

export interface AutosaveOptions {
  delay?: number
  enabled?: boolean
}

export interface Autosave {
  status: SaveStatus
  error: string | null
  /** Queue a save after the delay. Call this on every edit. */
  schedule: () => void
  /** Save now if something is waiting. Safe to await. */
  flush: () => Promise<void>
}

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'The browser could not save your work.'

/**
 * One debounced save function that survives re-renders, with a status that
 * mirrors the real promise.
 *
 * The save callback must reach storage before its first `await`, so the
 * `beforeunload` flush can persist the last keystrokes.
 */
export function useAutosave(
  save: () => Promise<unknown>,
  options: AutosaveOptions = {}
): Autosave {
  const { delay = 1500, enabled = true } = options

  const saveRef = useRef(save)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const statusRef = useRef<SaveStatus>('idle')
  const runningRef = useRef(false)
  const queuedRef = useRef(false)
  const aliveRef = useRef(true)

  const [status, setStatus] = useState<SaveStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const updateStatus = useCallback((next: SaveStatus) => {
    statusRef.current = next
    if (aliveRef.current) setStatus(next)
  }, [])

  useEffect(() => {
    saveRef.current = save
  })

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const flush = useCallback(async () => {
    clearTimer()
    if (runningRef.current) {
      queuedRef.current = true
      return
    }
    // Nothing waiting: do not write the same chapter again.
    if (statusRef.current !== 'pending' && statusRef.current !== 'error') return

    runningRef.current = true
    try {
      do {
        queuedRef.current = false
        updateStatus('saving')
        try {
          await saveRef.current()
          updateStatus('saved')
          if (aliveRef.current) setError(null)
        } catch (err) {
          updateStatus('error')
          if (aliveRef.current) setError(errorMessage(err))
        }
      } while (queuedRef.current)
    } finally {
      runningRef.current = false
    }
  }, [clearTimer, updateStatus])

  const flushRef = useRef(flush)
  useEffect(() => {
    flushRef.current = flush
  })

  const schedule = useCallback(() => {
    if (!enabled) return
    updateStatus('pending')
    clearTimer()
    timerRef.current = setTimeout(() => {
      void flushRef.current()
    }, delay)
  }, [clearTimer, delay, enabled, updateStatus])

  useEffect(() => {
    aliveRef.current = true
    const onLeave = () => {
      void flushRef.current()
    }
    window.addEventListener('beforeunload', onLeave)
    window.addEventListener('pagehide', onLeave)
    return () => {
      aliveRef.current = false
      clearTimer()
      window.removeEventListener('beforeunload', onLeave)
      window.removeEventListener('pagehide', onLeave)
      void flushRef.current()
    }
  }, [clearTimer])

  return { status, error, schedule, flush }
}
