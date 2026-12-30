import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import { APP_NAME } from '../config'
import { date } from '../lib/format'
import { markVersionTold, release, update, useNewerVersion } from '../lib/version'
import releases from '../releases.json'
import { Page } from '../components/ui'

/** Where an update notification leads. */
export default function WhatsNew() {
  const newer = useNewerVersion()
  useEffect(markVersionTold, [])
  return (
    <Page title="What's new">
      <section className="card flex items-center gap-4 p-5">
        <img src="/icon.svg" alt="" className="size-14 rounded-2xl" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-bold">{APP_NAME} {release.version}</p>
          {newer ? <p className="text-muted">Version {newer} is ready.</p>
            : <p className="flex items-center gap-1.5 text-accent"><CircleCheck size={18} className="shrink-0" />Up to date</p>}
        </div>
        {newer ? <button className="btn-main" onClick={update}>Update</button> : <Link to="/" className="btn-main">Open chats</Link>}
      </section>
      {releases.map((r) => (
        <section key={r.version} className="card p-5">
          <h2 className="font-display text-lg font-bold">Version {r.version}</h2>
          <p className="mb-3 text-sm text-muted">{date(`${r.date}T12:00`)}</p>
          <ul className="list-disc space-y-1.5 pl-5 marker:text-accent">{r.changes.map((c) => <li key={c}>{c}</li>)}</ul>
        </section>
      ))}
    </Page>
  )
}
