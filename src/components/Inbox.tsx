import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { BellOff, Pin, UserPlus } from 'lucide-react'
import type { Account, Conversation, Person } from '../lib/api'
import { drafts } from '../lib/drafts'
import { Avatar } from './ui'

export function UnreadBadge({ count, className = '' }: { count: number; className?: string }) {
  if (!count) return null
  return <span className={`min-w-5 rounded-full bg-alert px-1.5 text-center text-xs leading-5 font-semibold text-white ${className}`} aria-label={`${count} unread`}>{count}</span>
}

const TILE = 'group flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-center hover:bg-ground'
const NAME = 'line-clamp-2 w-full text-sm leading-tight break-words'

function ChatCircle({ chat, me }: { chat: Conversation; me: Account }) {
  const unread = Number(chat.unread)
  const draft = drafts.get(`${me.id}/${chat.id}`)?.trim()
  return (
    <NavLink to={`/chat/${chat.id}`} title={chat.last_text ?? undefined} className={({ isActive }) => `${TILE} ${isActive ? 'bg-ground' : ''}`}>
      <span className="relative">
        <Avatar name={chat.title} path={chat.avatar_path} online={chat.online} size={64} />
        <UnreadBadge count={unread} className="absolute -top-1 -right-1 ring-4 ring-panel" />
      </span>
      <span className={`${NAME} ${unread ? 'font-semibold text-white' : ''}`}>{chat.title}</span>
      {(draft || chat.pinned || chat.muted) && (
        <span className="flex items-center gap-1 text-xs text-muted">
          {chat.pinned && <Pin size={12} aria-label="Pinned" />}{chat.muted && <BellOff size={12} aria-label="Muted" />}{draft && <b className="text-danger">Draft</b>}
        </span>
      )}
    </NavLink>
  )
}

interface Props {
  me: Account; kind: Conversation['kind']; chats?: Conversation[]; friends: Person[]
  onFriend: (id: string) => void; onAdd: () => void
}

/** Friends or groups as circles. Tap one to enter the chat. */
export default function Inbox({ me, kind, chats, friends, onFriend, onAdd }: Props) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const grid = (children: ReactNode) => <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1 px-3 pb-6">{children}</ul>

  if (!chats) {
    return <div role="status" aria-label="Loading chats" className="pt-4">{grid([1, 2, 3, 4, 5, 6].map((n) => (
      <li key={n} className="flex animate-pulse flex-col items-center gap-2 py-2"><span className="size-16 rounded-full bg-line" /><span className="h-3 w-12 rounded bg-line" /></li>
    )))}</div>
  }
  const mine = chats.filter((c) => c.kind === kind)
  const shown = mine.filter((c) => c.title.toLowerCase().includes(q))
  const silent = kind === 'direct' ? friends.filter((f) => !mine.some((c) => c.other_id === f.id)) : [] // friends without a chat yet
  const silentShown = silent.filter((f) => `${f.display_name} ${f.username}`.toLowerCase().includes(q))
  const total = mine.length + silent.length
  return (
    <>
      {total > 0 && <div className="px-4 pt-1 pb-3">
        <input className="field" type="search" aria-label="Search chats" placeholder={kind === 'group' ? 'Find a group' : 'Find a friend'} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>}
      {grid(<>
        {kind === 'direct' && !q && <li><button className={`${TILE} text-muted hover:text-ink`} onClick={onAdd}>
          <span className="grid size-16 place-items-center rounded-full border-2 border-dashed border-muted"><UserPlus size={24} /></span><span className={NAME}>Add friend</span>
        </button></li>}
        {shown.map((c) => <li key={c.id}><ChatCircle chat={c} me={me} /></li>)}
        {silentShown.map((f) => <li key={f.id}><button className={TILE} onClick={() => onFriend(f.id)}>
          <Avatar name={f.display_name} path={f.avatar_path} online={f.online} size={64} /><span className={NAME}>{f.display_name}</span>
        </button></li>)}
      </>)}
      {!shown.length && !silentShown.length && (
        <p className="px-6 text-center text-muted">{q ? `Nothing matches “${query.trim()}”.` : kind === 'group' ? 'No groups yet. Tap New group above to start one.' : 'No friends yet. Add a friend, and once they accept you can start talking.'}</p>
      )}
    </>
  )
}

/** On phones: every chat as a small circle above the open one, to switch without going back. */
export function ChatStrip({ chats, openId }: { chats: Conversation[]; openId: string }) {
  const open = useRef<HTMLAnchorElement>(null)
  useEffect(() => { open.current?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [openId])
  return (
    <nav aria-label="Switch chat" className="flex shrink-0 gap-3 overflow-x-auto bg-rail px-3 py-2.5 md:hidden">
      {chats.map((c) => (
        <NavLink key={c.id} ref={c.id === openId ? open : undefined} to={`/chat/${c.id}`} replace aria-label={c.title} title={c.title}
          className={({ isActive }) => `relative shrink-0 rounded-full ${isActive ? 'ring-2 ring-accent ring-offset-2 ring-offset-rail' : ''}`}>
          <Avatar name={c.title} path={c.avatar_path} online={c.online} size={44} />
          <UnreadBadge count={Number(c.unread)} className="absolute -top-1 -right-1 ring-2 ring-rail" />
        </NavLink>
      ))}
    </nav>
  )
}
