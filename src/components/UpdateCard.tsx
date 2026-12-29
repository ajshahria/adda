import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, X } from 'lucide-react'
import { APP_NAME } from '../config'
import { markVersionTold, release, update, useNewerVersion, versionTold, WHATS_NEW } from '../lib/version'

/** Offers a newer version while an old one is open, and says once what is new after an update. */
export default function UpdateCard({ className }: { className: string }) {
  const newer = useNewerVersion()
  const [told, setTold] = useState(versionTold)
  if (!newer && told) return null
  return (
    <aside aria-label="App update" className={`flex items-center gap-2 border-line p-3 ${className}`}>
      {newer ? <>
        <p className="min-w-0 flex-1 leading-tight"><b className="block">{APP_NAME} {newer} is ready</b><span className="text-sm text-muted">Takes a second. Unsent text is kept.</span></p>
        <button className="btn-main" onClick={update}>Update</button>
      </> : <>
        <Link to={WHATS_NEW} className="flex min-w-0 flex-1 items-center gap-2 leading-tight">
          <span className="min-w-0 flex-1"><b className="block">New in {APP_NAME} {release.version}</b><span className="text-sm text-muted">{release.summary}</span></span>
          <ChevronRight size={20} className="shrink-0 text-muted" />
        </Link>
        <button className="icon-btn" aria-label="Got it" title="Got it" onClick={() => { markVersionTold(); setTold(true) }}><X size={18} /></button>
      </>}
    </aside>
  )
}
