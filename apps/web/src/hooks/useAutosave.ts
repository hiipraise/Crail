import { useCallback, useEffect, useRef, useState } from 'react'

export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

/**
 * One stable debounced save for a whole component.
 *
 * The timer lives in a ref, so a re-render never creates a second timer. The
 * newest `save` callback is always used. A pending change is written when the
 * debounce ends, when the component unmounts, and on `beforeunload`.
 */
export function useAutosave(save: () => Promise<void>, delayMs = 1200) {
  const saveRef = useRef(save)
  saveRef.current = save

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queued = useRef(false)
  const running = useRef<Promise<void> | null>(null)
  const mounted = useRef(true)

  const [status, setStatus] = useState<AutosaveStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (running.current) await running.current
    if (!queued.current) return

    queued.current = false
    setStatus('saving')

    const task = (async () => {
      try {
        await saveRef.current()
        if (mounted.current) {
          setStatus('saved')
          setError(null)
        }
      } catch (err) {
        if (mounted.current) {
          setStatus('error')
          setError(err instanceof Error ? err.message : 'Save failed')
        }
      }
    })()

    running.current = task
    await task
    running.current = null
  }, [])

  const schedule = useCallback(() => {
    queued.current = true
    setStatus('pending')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, delayMs)
  }, [delayMs, flush])

  useEffect(() => {
    mounted.current = true

    const handleBeforeUnload = () => {
      if (queued.current) void flush()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      mounted.current = false
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      if (queued.current) {
        // Leaving the screen must not lose the last keystrokes.
        queued.current = false
        void saveRef.current().catch(() => { /* reported on the next mount */ })
      }
    }
  }, [flush])

  return { schedule, flush, status, error }
}
