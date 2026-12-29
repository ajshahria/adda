import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { APP_NAME } from '../config'

const TOLD = 'adda-version'
/** This version needs no introduction on this device: it was shown, or the person is new here. */
export const markVersionTold = () => localStorage.setItem(TOLD, __RELEASE__.version)

/** Offers a newer version while an old one is open, and says once what is new after an update. */
export default function UpdateCard({ className }: { className: string }) {
  const [live, setLive] = useState(__RELEASE__)
  const [told, setTold] = useState(() => localStorage.getItem(TOLD) === __RELEASE__.version)
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()).then(setLive, () => {}) // offline: try again later
    }
    check()
    const t = setInterval(check, 10 * 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [])

  const newer = live.version !== __RELEASE__.version
  if (!newer && told) return null
  return (
    <aside aria-label="App update" className={`flex items-center gap-3 border-line p-3 ${className}`}>
      <p className="min-w-0 flex-1 leading-tight">
        <b className="block">{newer ? `${APP_NAME} ${live.version} is ready` : `New in ${APP_NAME} ${live.version}`}</b>
        <span className="text-sm text-muted">{live.whatsNew}</span>
      </p>
      {newer
        ? <button className="btn-main" onClick={() => location.reload()}>Update</button>
        : <button className="icon-btn" aria-label="Got it" title="Got it" onClick={() => { markVersionTold(); setTold(true) }}><X size={18} /></button>}
    </aside>
  )
}
