import { useEffect, useState, type ReactNode } from 'react'
import { Ban, Check, MessageCircle, Search, UserMinus, UserPlus, X } from 'lucide-react'
import { call, type Person } from '../lib/api'
import { Avatar, useUi } from './ui'

interface Props { people?: Person[]; limited: boolean; onChat: (id: string) => void; onChange: () => void }

export default function People({ people = [], limited, onChat, onChange }: Props) {
  const { run, confirm } = useUi()
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Person[] | null>(null)
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) { setFound(null); return }
    let live = true
    const t = setTimeout(() => run(async () => {
      const r = await call<Person[]>('search_users', { q: term })
      if (live) setFound(r)
    }), 250)
    return () => { live = false; clearTimeout(t) }
  }, [term, people, run])

  const act = (fn: string, args: Record<string, unknown>, done?: string) =>
    run(async () => {
      await call(fn, args)
      if (term.length >= 2) setFound(await call<Person[]>('search_users', { q: term }))
      onChange()
    }, done)

  const actions = (p: Person): ReactNode => {
    switch (p.relation) {
      case 'none': return <button className="btn-main" disabled={limited} onClick={() => act('send_friend_request', { target: p.id }, 'Request sent')}><UserPlus size={18} />Add</button>
      case 'incoming': return <>
        <button className="btn-main" disabled={limited} onClick={() => act('respond_friend_request', { other: p.id, accept: true }, `You and ${p.display_name} are now friends`)}><Check size={18} />Accept</button>
        <button className="icon-btn" aria-label={`Decline ${p.display_name}`} title="Decline" onClick={() => act('respond_friend_request', { other: p.id, accept: false })}><X size={20} /></button>
      </>
      case 'outgoing': return <button className="btn-soft" onClick={() => act('remove_friend', { other: p.id }, 'Request cancelled')}>Cancel</button>
      case 'blocked': return <button className="btn-soft" onClick={() => act('unblock_user', { other: p.id }, 'Unblocked')}>Unblock</button>
      case 'friend': return <>
        <button className="icon-btn" aria-label={`Chat with ${p.display_name}`} title="Chat" onClick={() => onChat(p.id)}><MessageCircle size={20} /></button>
        <button className="icon-btn" aria-label={`Unfriend ${p.display_name}`} title="Unfriend" onClick={async () => {
          if (await confirm(`Unfriend ${p.display_name}?`, 'You will not be able to message each other until you are friends again. Your old chat stays.', 'Unfriend')) void act('remove_friend', { other: p.id })
        }}><UserMinus size={20} /></button>
        <button className="icon-btn" aria-label={`Block ${p.display_name}`} title="Block" onClick={async () => {
          if (await confirm(`Block ${p.display_name}?`, 'They cannot find you, message you or send requests. This also unfriends them.', 'Block')) void act('block_user', { other: p.id }, 'Blocked')
        }}><Ban size={20} /></button>
      </>
    }
  }
  const list = (title: string, rows: Person[]) => rows.length > 0 && (
    <section>
      <h2 className="px-4 pt-4 pb-1 text-sm font-semibold text-muted">{title}</h2>
      <ul>{rows.map((p) => (
        <li key={p.id} className="flex items-center gap-3 px-4 py-2">
          <button className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default" disabled={p.relation !== 'friend'} onClick={() => onChat(p.id)}>
            <Avatar name={p.display_name} path={p.avatar_path} online={p.online} />
            <span className="min-w-0 flex-1"><b className="block truncate">{p.display_name}</b><span className="block truncate text-sm text-muted">@{p.username}</span></span>
          </button>
          <span className="flex shrink-0 items-center">{actions(p)}</span>
        </li>
      ))}</ul>
    </section>
  )
  const by = (r: Person['relation']) => people.filter((p) => p.relation === r)

  return (
    <div className="pb-6">
      <label className="relative mx-4 mt-4 block">
        <span className="sr-only">Find people</span>
        <Search size={18} className="absolute top-3.5 left-3 text-muted" />
        <input className="field pl-10" type="search" placeholder="Find people by name or username" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {found ? (found.length ? list('Search results', found) : <p className="p-4 text-muted">Nobody found for “{term}”.</p>) : <>
        {list('Friend requests', by('incoming'))}
        {list('Friends', by('friend'))}
        {list('Requests you sent', by('outgoing'))}
        {list('Blocked', by('blocked'))}
        {people.length === 0 && <p className="p-4 text-muted">Search for someone above and send them a friend request.</p>}
      </>}
    </div>
  )
}
