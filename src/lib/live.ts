import { useEffect, useRef } from 'react'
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

/** Opens this user's private signal channel. Mounted once. */
export function useLiveConnection(userId: string) {
  useEffect(() => {
    let first = true
    const channel = supabase
      .channel(`user:${userId}`, { config: { private: true } })
      .on('broadcast', { event: 'changed' }, ({ payload }) => emit(payload as Signal))
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        if (!first) emit({ kind: 'all' }) // reconnected
        first = false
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
