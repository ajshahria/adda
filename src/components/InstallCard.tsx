import { useState, useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import { APP_NAME } from '../config'

// Chrome and Edge send this once they are ready to install the app. Safari and Firefox never do.
interface InstallEvent extends Event { prompt: () => Promise<unknown> }
let ready: InstallEvent | null = null
const listeners = new Set<() => void>()
const set = (e: InstallEvent | null) => { ready = e; listeners.forEach((l) => l()) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as InstallEvent) }) // our card replaces Chrome's own banner
addEventListener('appinstalled', () => set(null))
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

const HIDDEN = 'adda-install-hidden'

export default function InstallCard({ className }: { className: string }) {
  const event = useSyncExternalStore(subscribe, () => ready)
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN) !== null)
  if (!event || hidden) return null
  return (
    <aside aria-label={`Install ${APP_NAME}`} className={`flex items-center gap-3 border-line p-3 ${className}`}>
      <img src="/icon.svg" alt="" className="size-10 rounded-xl" />
      <p className="min-w-0 flex-1 leading-tight"><b className="block">Get the app</b><span className="text-sm text-muted">Opens in one tap</span></p>
      <button className="btn-main" onClick={() => { set(null); void event.prompt() }}>Install</button>
      <button className="icon-btn" aria-label="Not now" title="Not now" onClick={() => { localStorage.setItem(HIDDEN, '1'); setHidden(true) }}><X size={18} /></button>
    </aside>
  )
}
