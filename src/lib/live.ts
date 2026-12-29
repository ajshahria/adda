import { useCallback, useEffect, useRef } from 'react'
import { supabase } from './api'

export interface Signal {
  kind: 'message' | 'read' | 'conversation' | 'friends' | 'account' | 'all'
  conversation_id?: string | null
}

const listeners = new Set<(s: Signal) => void>()
const emit = (s: Signal) => listeners.forEach((fn) => fn(s))

/** Calls `fn` on every live signal. 'all' means "we may have missed something, reload". */
export function useSignals(fn: (s: Signal) => void) {
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn })
  useEffect(() => {
    const l = (s: Signal) => ref.current(s)
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])
}

/** For a list that is asked for often. Gives null for a slow answer that arrives after a newer one. */
export function useNewest() {
  const asked = useRef(0), answered = useRef(0)
  return useCallback(async <T,>(ask: () => Promise<T>): Promise<T | null> => {
    const n = ++asked.current
    const answer = await ask()
    if (n < answered.current) return null
    answered.current = n
    return answer
  }, [])
}

/** Opens this user's private signal channel. Mounted once. */
export function useLiveConnection(userId: string) {
  useEffect(() => {
    const channel = supabase
      .channel(`user:${userId}`, { config: { private: true } })
      .on('broadcast', { event: 'changed' }, ({ payload }) => emit(payload as Signal))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') emit({ kind: 'all' }) // what happened before this moment sent no signal here
      })
    const wake = () => { if (document.visibilityState === 'visible') emit({ kind: 'all' }) }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      void supabase.removeChannel(channel)
    }
  }, [userId])
}
