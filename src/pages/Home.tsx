import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import { BellOff, LogOut, MessageCircle, ShieldCheck, Users, UsersRound } from 'lucide-react'
import { call, type Account, type Conversation, type Person } from '../lib/api'
import { useSignals } from '../lib/live'
import { logOut } from '../lib/push'
import { dateTime, shortWhen } from '../lib/format'
import { Avatar, useUi } from '../components/ui'
import { APP_NAME } from '../config'
import People from '../components/People'
import ChatView from '../components/ChatView'
import { NewGroup } from '../components/Groups'
import Profile from '../components/Profile'
import InstallCard from '../components/InstallCard'

export default function Home({ me, reload }: { me: Account; reload: () => Promise<void> }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { run } = useUi()
  const [tab, setTab] = useState<'chats' | 'people'>('chats')
  const [chats, setChats] = useState<Conversation[]>()
  const [people, setPeople] = useState<Person[]>()
  const [dialog, setDialog] = useState<'group' | 'profile' | null>(null)

  const loadChats = useCallback(() => run(async () => setChats(await call<Conversation[]>('my_conversations'))), [run])
  const loadPeople = useCallback(() => run(async () => setPeople(await call<Person[]>('my_people'))), [run])
  useEffect(() => {
    const all = () => { void loadChats(); void loadPeople() }
    all()
    const t = setInterval(() => { if (document.visibilityState === 'visible') all() }, 60_000) // keeps "online" fresh
    return () => clearInterval(t)
  }, [loadChats, loadPeople])
  useSignals((s) => {
    if (s.kind === 'read') return
    void loadChats()
    if (s.kind === 'friends' || s.kind === 'all') void loadPeople()
  })

  const open = chats?.find((c) => c.id === id)
  const unread = chats?.reduce((n, c) => n + Number(c.unread), 0) ?? 0
  const requests = people?.filter((p) => p.relation === 'incoming').length ?? 0
  const limited = me.status === 'restricted'
  useEffect(() => { document.title = unread ? `(${unread}) ${APP_NAME}` : APP_NAME }, [unread])
  useEffect(() => { if (id && chats && !open) navigate('/', { replace: true }) }, [id, chats, open, navigate])

  const openDirect = (person: string) => run(async () => {
    const conv = await call<string>('open_direct', { other: person })
    await loadChats(); setTab('chats'); navigate(`/chat/${conv}`)
  })

  const tabButton = (value: 'chats' | 'people', label: string, Icon: typeof Users, count: number) => (
    <button role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
      className={`flex flex-1 items-center justify-center gap-2 border-b-2 py-3 font-semibold ${tab === value ? 'border-brand text-ink' : 'border-transparent text-muted'}`}>
      <Icon size={18} />{label}
      {count > 0 && <span className="rounded-full bg-sun px-2 text-sm text-[#13231e]">{count}</span>}
    </button>
  )

  return (
    <div className="grid h-dvh md:grid-cols-[22rem_1fr]">
      <aside className={`${id ? 'max-md:hidden' : ''} flex min-h-0 flex-col border-r border-line bg-panel`}>
        <header className="flex items-center gap-1 px-4 pt-3 pb-1">
          <p className="mr-auto font-display text-2xl font-bold text-brand">{APP_NAME}</p>
          {me.is_admin && <Link to="/admin" className="icon-btn" aria-label="Admin panel" title="Admin panel"><ShieldCheck size={20} /></Link>}
          <button className="icon-btn" aria-label="Log out" title="Log out" onClick={() => logOut('local')}><LogOut size={20} /></button>
          <button className="ml-1 rounded-full" aria-label="Your profile" onClick={() => setDialog('profile')}><Avatar name={me.display_name} path={me.avatar_path} size={36} /></button>
        </header>
        <div role="tablist" className="flex border-b border-line">
          {tabButton('chats', 'Chats', MessageCircle, unread)}
          {tabButton('people', 'Friends', Users, requests)}
        </div>
        {limited && (
          <p className="border-b border-line bg-sun/20 px-4 py-3">
            <b>Your account is restricted.</b> You can read but not send{me.until ? ` until ${dateTime(me.until)}` : ''}.{me.reason && ` Reason: ${me.reason}`}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {tab === 'people' ? <People people={people} limited={limited} onChat={openDirect} onChange={() => { void loadPeople(); void loadChats() }} /> : (
            <>
              <button className="flex w-full items-center gap-3 px-4 py-3 text-left font-semibold text-brand hover:bg-ground disabled:opacity-50" disabled={limited} onClick={() => setDialog('group')}>
                <span className="grid size-11 place-items-center rounded-full border-2 border-dashed border-brand"><UsersRound size={20} /></span>New group
              </button>
              {chats?.length === 0 && (
                <div className="px-4 py-6">
                  <p className="mb-3 text-muted">No chats yet. Add a friend first, and once they accept you can start talking.</p>
                  <button className="btn-main" onClick={() => setTab('people')}>Find friends</button>
                </div>
              )}
              <ul>{chats?.map((c) => (
                <li key={c.id}>
                  <NavLink to={`/chat/${c.id}`} className={({ isActive }) => `flex items-center gap-3 px-4 py-3 ${isActive ? 'bg-ground' : 'hover:bg-ground/60'}`}>
                    <Avatar name={c.title} path={c.avatar_path} online={c.online} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <b className="truncate">{c.title}</b><span className="shrink-0 text-sm text-muted">{c.last_text && shortWhen(c.last_at)}</span>
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={`truncate ${Number(c.unread) ? 'font-semibold' : 'text-muted'}`}>{c.last_text ? `${c.last_sender === me.id ? 'You: ' : ''}${c.last_text}` : c.kind === 'group' ? 'New group' : 'Say hello'}</span>
                        {c.muted && <BellOff size={16} className="ml-auto shrink-0 text-muted" aria-label="Muted" />}
                        {Number(c.unread) > 0 && <span className="rounded-full bg-sun px-2 text-sm font-semibold text-[#13231e]" aria-label={`${c.unread} unread`}>{c.unread}</span>}
                      </span>
                    </span>
                  </NavLink>
                </li>
              ))}</ul>
            </>
          )}
        </div>
        <InstallCard className="border-t pb-[max(0.75rem,env(safe-area-inset-bottom))]" />
      </aside>

      <div className={`${id ? '' : 'max-md:hidden'} min-h-0 min-w-0`}>
        {open
          ? <ChatView key={open.id} chat={open} me={me} friends={people?.filter((p) => p.relation === 'friend') ?? []} onRead={loadChats} />
          : <div className="grid h-full place-items-center p-6 text-muted">{!id && 'Pick a chat to start reading.'}</div>}
      </div>

      {dialog === 'group' && <NewGroup friends={people?.filter((p) => p.relation === 'friend') ?? []} onClose={() => setDialog(null)}
        onCreated={async (conv) => { setDialog(null); await loadChats(); navigate(`/chat/${conv}`) }} />}
      {dialog === 'profile' && <Profile me={me} onClose={() => setDialog(null)} onSaved={reload} />}
    </div>
  )
}
