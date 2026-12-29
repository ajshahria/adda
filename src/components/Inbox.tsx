import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { BellOff, Check, CheckCheck, Pin, SquarePen, UsersRound } from 'lucide-react'
import type { Account, Conversation, Person } from '../lib/api'
import { shortWhen } from '../lib/format'
import { drafts } from '../lib/drafts'
import { Avatar, Modal } from './ui'

const FILTERS = ['All', 'Unread', 'Groups'] as const

function Row({ chat, me }: { chat: Conversation; me: Account }) {
  const unread = Number(chat.unread)
  const draft = drafts.get(`${me.id}/${chat.id}`)?.trim()
  const mine = chat.last_text !== null && chat.last_sender === me.id
  const Tick = chat.seen ? CheckCheck : Check
  return (
    <NavLink to={`/chat/${chat.id}`} className={({ isActive }) => `mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 ${isActive ? 'bg-ground' : 'hover:bg-ground/60'}`}>
      <Avatar name={chat.title} path={chat.avatar_path} online={chat.online} size={52} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-lg leading-snug ${unread ? 'font-bold' : 'font-semibold'}`}>{chat.title}</span>
          <span className={`shrink-0 text-sm ${unread ? 'font-semibold text-brand' : 'text-muted'}`}>{chat.last_text && shortWhen(chat.last_at)}</span>
        </span>
        <span className="flex items-center gap-1.5">
          {!draft && mine && <Tick size={16} className={`shrink-0 ${chat.seen ? 'text-brand' : 'text-muted'}`} aria-label={chat.seen ? 'Seen' : 'Sent'} />}
          <span className={`min-w-0 flex-1 truncate ${unread ? 'font-semibold' : 'text-muted'}`}>
            {draft ? <><span className="font-semibold text-danger">Draft:</span> {draft}</> : chat.last_text ?? (chat.kind === 'group' ? 'New group' : 'Say hello')}
          </span>
          {chat.muted && <BellOff size={16} className="shrink-0 text-muted" aria-label="Muted" />}
          {chat.pinned && <Pin size={16} className="shrink-0 text-muted" aria-label="Pinned" />}
          {unread > 0 && <span className="min-w-6 shrink-0 rounded-full bg-sun px-1.5 text-center text-sm font-semibold text-[#13231e]" aria-label={`${unread} unread`}>{unread}</span>}
        </span>
      </span>
    </NavLink>
  )
}

interface Props {
  me: Account; chats?: Conversation[]; openId?: string
  onNew: () => void; onFindFriends: () => void
}

export default function Inbox({ me, chats, openId, onNew, onFindFriends }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<typeof FILTERS[number]>('All')
  const q = query.trim().toLowerCase()
  const shown = chats?.filter((c) => c.title.toLowerCase().includes(q)
    && (filter === 'All' || (filter === 'Groups' ? c.kind === 'group' : Number(c.unread) > 0 || c.id === openId))) // the open chat stays while you read it

  if (!chats) {
    return <div role="status" aria-label="Loading chats" className="space-y-5 p-4">{[1, 2, 3, 4].map((n) => (
      <div key={n} className="flex animate-pulse items-center gap-3">
        <span className="size-13 rounded-full bg-line" /><span className="flex-1 space-y-2"><span className="block h-4 w-1/2 rounded bg-line" /><span className="block h-3 w-4/5 rounded bg-line" /></span>
      </div>
    ))}</div>
  }
  if (!chats.length) {
    return (
      <div className="px-6 py-12 text-center">
        <p className="font-display text-xl font-bold">No chats yet</p>
        <p className="mt-1 mb-4 text-muted">Add a friend first. Once they accept, you can start talking.</p>
        <button className="btn-main" onClick={onFindFriends}>Find friends</button>
      </div>
    )
  }
  return (
    <div className="relative flex h-full flex-col">
      <div className="space-y-3 px-4 pt-3 pb-2">
        <input className="field" type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="flex gap-2" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`min-h-9 rounded-full px-4 font-semibold ${filter === f ? 'bg-brand text-onbrand' : 'bg-ground text-muted hover:text-ink'}`}>{f}</button>
          ))}
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-20">
        {shown!.map((c) => <li key={c.id}><Row chat={c} me={me} /></li>)}
        {!shown!.length && <li className="px-4 py-8 text-center text-muted">{q ? `No chats match “${query.trim()}”.` : filter === 'Unread' ? 'You are all caught up.' : 'No groups yet.'}</li>}
      </ul>
      <button className="btn-main absolute right-4 bottom-4 min-h-12 rounded-2xl shadow-lg" onClick={onNew}><SquarePen size={20} />New chat</button>
    </div>
  )
}

export function NewChat({ friends, limited, onClose, onChat, onGroup, onFindFriends }: {
  friends: Person[]; limited: boolean; onClose: () => void; onChat: (id: string) => void; onGroup: () => void; onFindFriends: () => void
}) {
  const row = 'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-ground disabled:opacity-50'
  return (
    <Modal title="New chat" onClose={onClose}>
      <button className={`${row} font-semibold text-brand`} disabled={limited} onClick={onGroup}>
        <span className="grid size-11 place-items-center rounded-full border-2 border-dashed border-brand"><UsersRound size={20} /></span>New group
      </button>
      <ul>{friends.map((f) => (
        <li key={f.id}><button className={row} onClick={() => onChat(f.id)}>
          <Avatar name={f.display_name} path={f.avatar_path} online={f.online} />
          <span className="min-w-0"><b className="block truncate">{f.display_name}</b><span className="block truncate text-sm text-muted">@{f.username}</span></span>
        </button></li>
      ))}</ul>
      <button className="btn-soft mt-3 w-full" onClick={onFindFriends}>Find more friends</button>
    </Modal>
  )
}
