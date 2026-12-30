import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { call, type Status } from '../lib/api'
import { date, dateTime } from '../lib/format'
import { Avatar, Modal, useUi } from '../components/ui'
import { ChatImage } from '../components/ChatView'

interface AdminUser {
  id: string; username: string; display_name: string; avatar_path: string | null; email: string; status: Status
  reason: string | null; until: string | null; is_admin: boolean; last_seen: string; created_at: string; reports: number
}
interface Report {
  id: number; body: string; image_path: string | null; reason: string; reporter: string | null; reported_id: string | null
  reported: string | null; reported_status: Status; message_live: boolean; resolved_at: string | null; created_at: string
}
interface ContextLine { id: number; sender: string; body: string; has_image: boolean; created_at: string; deleted: boolean; reported: boolean }
interface Group { id: string; name: string; owner: string | null; members: number; messages: number; created_at: string }
interface LogLine { id: number; admin_name: string; action: string; target: string; detail: string | null; created_at: string }
interface Limit { ids: string[]; label: string; status: 'restricted' | 'suspended' }

const TABS = ['Users', 'Reports', 'Groups', 'Activity'] as const
const STATS = [['users', 'Users'], ['online', 'Online now'], ['limited', 'Restricted or suspended'], ['groups', 'Groups'], ['messages_24h', 'Messages, last 24 hours'], ['open_reports', 'Open reports']] as const

function StatusTag({ status }: { status: Status }) {
  const look = { active: 'text-accent', restricted: 'bg-sun text-[#13231e]', suspended: 'bg-[#8f1d17] text-white' }[status]
  return <span className={`rounded px-2 py-0.5 text-sm font-semibold capitalize ${look}`}>{status}</span>
}

/** Loads a list, and gives back a reload function. */
function useList<T>(fn: string, args: Record<string, unknown> = {}) {
  const { run } = useUi()
  const [rows, setRows] = useState<T[]>()
  const key = JSON.stringify(args)
  const load = useCallback(() => run(async () => setRows(await call<T[]>(fn, JSON.parse(key)))), [fn, key, run])
  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t) }, [load])
  return [rows, load] as const
}

function LimitDialog({ limit, onClose, onDone }: { limit: Limit; onClose: () => void; onDone: () => void }) {
  const { run } = useUi()
  const verb = limit.status === 'restricted' ? 'Restrict' : 'Suspend'
  return (
    <Modal title={`${verb} ${limit.label}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const hours = Number(f.get('hours')) || null
        if (await run(() => call('admin_set_status', { people: limit.ids, new_status: limit.status, why: f.get('why'), hours }), limit.status === 'restricted' ? 'Restricted' : 'Suspended')) onDone()
      }}>
        <p className="text-muted">{limit.status === 'restricted' ? 'They can log in and read, but cannot send messages, add friends or create groups.' : 'They cannot use the app at all until the suspension ends.'}</p>
        <label className="block"><span className="mb-1 block font-semibold">How long</span>
          <select name="hours" className="field" defaultValue="168"><option value="24">1 day</option><option value="168">7 days</option><option value="720">30 days</option><option value="">Until I restore it</option></select></label>
        <label className="block"><span className="mb-1 block font-semibold">Reason (they will see this)</span><input name="why" className="field" maxLength={200} /></label>
        <button className="btn-main w-full">{verb}</button>
      </form>
    </Modal>
  )
}

function UsersTab({ changed }: { changed: () => void }) {
  const { run, confirm } = useUi()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [limit, setLimit] = useState<Limit | null>(null)
  const [users, load] = useList<AdminUser>('admin_users', { q: q.trim(), only_status: status || null })
  const chosen = users?.filter((u) => picked.includes(u.id)) ?? [] // only people still on screen
  const label = chosen.length === 1 ? `@${chosen[0].username}` : `${chosen.length} accounts`
  const ids = chosen.map((u) => u.id)
  const done = () => { setLimit(null); setPicked([]); void load(); changed() }
  const selectable = users?.filter((u) => !u.is_admin) ?? []

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <input className="field max-w-sm flex-1" type="search" aria-label="Search users" placeholder="Name, username or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field w-auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option><option value="active">Active</option><option value="restricted">Restricted</option><option value="suspended">Suspended</option>
        </select>
      </div>
      <div className="sticky top-0 z-10 mb-2 flex min-h-14 flex-wrap items-center gap-2 bg-ground py-2">
        <label className="mr-auto flex items-center gap-3 pl-3 font-semibold">
          <input type="checkbox" className="size-5 accent-brand" disabled={!selectable.length} checked={selectable.length > 0 && chosen.length === selectable.length}
            onChange={(e) => setPicked(e.target.checked ? selectable.map((u) => u.id) : [])} />
          {chosen.length ? `${chosen.length} selected` : 'Select all'}
        </label>
        {chosen.length > 0 && <>
          <button className="btn-main" onClick={() => setLimit({ ids, label, status: 'restricted' })}>Restrict</button>
          <button className="btn-soft" onClick={() => setLimit({ ids, label, status: 'suspended' })}>Suspend</button>
          {chosen.some((u) => u.status !== 'active') && <button className="btn-soft" onClick={async () => { if (await run(() => call('admin_set_status', { people: ids, new_status: 'active' }), 'Restored')) done() }}>Restore</button>}
          {chosen.length === 1 && <button className="btn-danger" onClick={async () => {
            if (await confirm(`Delete ${label}?`, 'This removes the account for good and cannot be undone. Their messages stay as “Deleted user”.', 'Delete account') && await run(() => call('admin_delete_user', { person: ids[0] }), 'Account deleted')) done()
          }}>Delete</button>}
        </>}
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-panel">{users?.map((u) => (
        <li key={u.id}>
          <label className={`grid grid-cols-[auto_auto_1fr_auto] items-center gap-3 px-3 py-3 md:grid-cols-[auto_auto_1.4fr_1.4fr_auto_7rem] ${u.is_admin ? 'cursor-default' : 'hover:bg-ground/60'}`}>
            <input type="checkbox" className="size-5 accent-brand" aria-label={`Select ${u.username}`} disabled={u.is_admin} checked={picked.includes(u.id)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, u.id] : picked.filter((x) => x !== u.id))} />
            <Avatar name={u.display_name} path={u.avatar_path} size={36} />
            <span className="min-w-0"><b className="block truncate">{u.display_name}</b><span className="block truncate text-sm text-muted">@{u.username}{Number(u.reports) > 0 && `, reported ${u.reports}×`}</span></span>
            <span className="min-w-0 text-sm max-md:col-span-2 max-md:col-start-3 max-md:row-start-2">
              <span className="block truncate">{u.email}</span>
              <span className="block truncate text-muted">Joined {date(u.created_at)}</span>
            </span>
            <span className="max-w-56 text-right text-sm max-md:col-start-4 max-md:row-start-1">
              {u.is_admin ? <span className="font-semibold">Admin</span> : <StatusTag status={u.status} />}
            </span>
            <span className="truncate text-sm text-muted max-md:hidden">{u.until ? `to ${date(u.until)}` : u.status !== 'active' ? 'No end date' : ''}</span>
          </label>
        </li>
      ))}</ul>
      {users?.length === 0 && <p className="py-6 text-muted">No users match.</p>}
      {limit && <LimitDialog limit={limit} onClose={() => setLimit(null)} onDone={done} />}
    </>
  )
}

function ReportsTab({ changed }: { changed: () => void }) {
  const { run } = useUi()
  const [all, setAll] = useState(false)
  const [context, setContext] = useState<ContextLine[] | null>(null)
  const [limit, setLimit] = useState<Limit | null>(null)
  const [reports, load] = useList<Report>('admin_reports', { include_resolved: all })
  const resolve = async (r: Report, remove: boolean) => {
    if (await run(() => call('admin_resolve_report', { report: r.id, remove_message: remove }), remove ? 'Message removed' : 'Report closed')) { void load(); changed() }
  }
  return (
    <>
      <label className="mb-4 flex items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={all} onChange={(e) => setAll(e.target.checked)} />Show closed reports</label>
      {reports?.length === 0 && <p className="text-muted">Nothing to review.</p>}
      <ul className="space-y-3">{reports?.map((r) => (
        <li key={r.id} className="rounded-xl border border-line bg-panel p-4">
          <p className="text-sm text-muted">Report #{r.id}, {dateTime(r.created_at)}, by @{r.reporter ?? 'deleted user'}{r.resolved_at && ', closed'}</p>
          <blockquote className="my-3 rounded-2xl rounded-bl-sm bg-ground px-4 py-2 break-words whitespace-pre-wrap">
            <b className="block text-sm">@{r.reported ?? 'deleted user'}</b>{r.image_path && <ChatImage path={r.image_path} />}{r.body}
          </blockquote>
          <p className="mb-3">Reason: {r.reason}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-soft" onClick={() => run(async () => setContext(await call<ContextLine[]>('admin_report_context', { report: r.id })))}>Read around it</button>
            {r.reported_id && <button className="btn-soft" onClick={() => setLimit({ ids: [r.reported_id!], label: `@${r.reported}`, status: 'restricted' })}>Restrict @{r.reported}</button>}
            {r.message_live && <button className="btn-danger" onClick={() => resolve(r, true)}>Remove message</button>}
            {!r.resolved_at && <button className="btn-soft" onClick={() => resolve(r, false)}>Close report</button>}
          </div>
        </li>
      ))}</ul>
      {context && (
        <Modal title="Messages around the report" onClose={() => setContext(null)}>
          {context.length === 0 && <p className="text-muted">The original chat no longer exists.</p>}
          <ol className="space-y-2">{context.map((m) => (
            <li key={m.id} className={`rounded-lg px-3 py-2 ${m.reported ? 'bg-sun/30' : 'bg-ground'}`}>
              <b className="text-sm">@{m.sender}</b> <span className="text-sm text-muted">{dateTime(m.created_at)}{m.reported && ', reported'}</span>
              <p className="break-words whitespace-pre-wrap">{m.deleted ? <i>Deleted</i> : <>{m.has_image && '[Photo] '}{m.body}</>}</p>
            </li>
          ))}</ol>
        </Modal>
      )}
      {limit && <LimitDialog limit={limit} onClose={() => setLimit(null)} onDone={() => { setLimit(null); void load(); changed() }} />}
    </>
  )
}

function GroupsTab({ changed }: { changed: () => void }) {
  const { run, confirm } = useUi()
  const [groups, load] = useList<Group>('admin_groups')
  if (groups?.length === 0) return <p className="text-muted">No groups yet.</p>
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel">{groups?.map((g) => (
      <li key={g.id} className="flex items-center gap-3 p-3">
        <Avatar name={g.name} size={36} />
        <span className="min-w-0 flex-1"><b className="block truncate">{g.name}</b><span className="block text-sm text-muted">{g.members} members, {g.messages} messages, owner @{g.owner ?? 'none'}, since {date(g.created_at)}</span></span>
        <button className="btn-danger" onClick={async () => {
          if (await confirm(`Delete “${g.name}”?`, 'The group and all its messages are removed for everyone. This cannot be undone.', 'Delete group') && await run(() => call('admin_delete_group', { conv: g.id }), 'Group deleted')) { void load(); changed() }
        }}>Delete</button>
      </li>
    ))}</ul>
  )
}

function ActivityTab() {
  const [log] = useList<LogLine>('admin_activity')
  if (log?.length === 0) return <p className="text-muted">No admin actions yet.</p>
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-panel">{log?.map((l) => (
      <li key={l.id} className="p-3"><b>{l.action}</b> {l.target}{l.detail && <span> ({l.detail})</span>}<span className="block text-sm text-muted">@{l.admin_name}, {dateTime(l.created_at)}</span></li>
    ))}</ul>
  )
}

export default function Admin() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Users')
  const { run } = useUi()
  const [stats, setStats] = useState<Record<string, number>>({})
  const loadStats = useCallback(() => { void run(async () => setStats(await call('admin_stats'))) }, [run])
  useEffect(loadStats, [loadStats])
  return (
    <main className="mx-auto max-w-5xl p-4 pb-16 md:p-8">
      <header className="mb-5 flex items-center gap-2"><Link to="/" className="icon-btn -ml-2" aria-label="Back to chats"><ArrowLeft size={22} /></Link><h1 className="font-display text-3xl font-bold">Admin</h1></header>
      <dl className="mb-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">{STATS.map(([k, label]) => (
        <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-sm text-muted">{label}</dt><dd className="font-display text-3xl font-bold tabular-nums">{stats[k] ?? '–'}</dd></div>
      ))}</dl>
      <div role="tablist" className="mb-4 flex gap-5 border-b border-line">{TABS.map((t) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`border-b-2 py-2 font-semibold ${tab === t ? 'border-accent' : 'border-transparent text-muted'}`}>{t}{t === 'Reports' && stats.open_reports > 0 && ` (${stats.open_reports})`}</button>
      ))}</div>
      {tab === 'Users' && <UsersTab changed={loadStats} />}
      {tab === 'Reports' && <ReportsTab changed={loadStats} />}
      {tab === 'Groups' && <GroupsTab changed={loadStats} />}
      {tab === 'Activity' && <ActivityTab />}
    </main>
  )
}
